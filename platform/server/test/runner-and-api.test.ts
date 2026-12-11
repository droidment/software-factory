import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import AdmZip from 'adm-zip';
import { loadServerConfig } from '../src/config.js';
import { loadFactoryCore } from '../src/core-bridge.js';
import { createApp } from '../src/index.js';
import { calculateDetailedCost, estimateJobCostRange } from '../src/pricing.js';
import { executeAgentTool } from '../src/tools.js';
import { expectedArtifactFile, parseResultLine } from '../src/vertex-runner.js';

const factoryRepoRoot = resolve(import.meta.dirname, '..', '..', '..');

test('expectedArtifactFile maps every stage agent to its required job artifact', () => {
  assert.equal(expectedArtifactFile('factory-intake', 1, 1), 'intake.md');
  assert.equal(expectedArtifactFile('factory-decompose', 1, 1), 'tickets.json');
  assert.equal(expectedArtifactFile('factory-design', 1, 1), 'design.md');
  assert.equal(expectedArtifactFile('factory-spec', 1, 1), 'spec.md');
  assert.equal(expectedArtifactFile('factory-grill', 1, 3), 'grill-3.md');
  assert.equal(expectedArtifactFile('factory-builder', 2, 1), 'build-2.md');
  assert.equal(expectedArtifactFile('factory-reviewer-code', 2, 1), 'review-2-code.md');
  assert.equal(expectedArtifactFile('factory-approver', 2, 1), 'decision.md');
  assert.equal(expectedArtifactFile('factory-retro', 1, 1), null);
});

test('parseResultLine parses quoted, unquoted, and bare RESULT lines', () => {
  const r1 = parseResultLine(
    'Done.\nRESULT: decision=accept type=feature risk=medium pain=low surfaces=ui,logic reason="Ready to build"',
  );
  assert.ok(r1);
  assert.equal(r1.fields.decision, 'accept');
  assert.equal(r1.fields.surfaces, 'ui,logic');
  assert.equal(r1.fields.reason, 'Ready to build');

  const r2 = parseResultLine('RESULT: spec-written');
  assert.ok(r2);
  assert.equal(r2.bare, 'spec-written');

  assert.equal(parseResultLine('No result line here'), null);
});

test('pricing calculates detailed token breakdown and job cost range for Gemini 4 models', () => {
  // 1M prompt (200k cached), 100k output on gemini-4-neon ($3/M input, $0.15/M cached, $15/M output)
  const cost = calculateDetailedCost({
    model: 'gemini-4-neon',
    promptTokens: 1_000_000,
    cachedTokens: 200_000,
    outputTokens: 100_000,
    totalTokens: 1_100_000,
  });
  // 0.8 * 3.0 + 0.2 * 0.15 + 0.1 * 15.0 = 2.4 + 0.03 + 1.5 = 3.93
  assert.ok(Math.abs(cost - 3.93) < 1e-6);

  const est = estimateJobCostRange({
    modelFast: 'gemini-4-hydrogen',
    modelPro: 'gemini-4-neon',
    complexity: 'medium',
  });
  assert.ok(est.lowUsd > 0 && est.highUsd > est.lowUsd);
});

test('executeAgentTool blocks job.json writes, path escapes, reviewer code writes, and credentials', async () => {
  const work = join(tmpdir(), `sf-tools-test-${Date.now()}`);
  const worktree = join(work, 'wt');
  const jobDir = join(work, 'job');
  mkdirSync(worktree, { recursive: true });
  mkdirSync(jobDir, { recursive: true });
  writeFileSync(join(jobDir, 'job.json'), '{"id":"1"}');

  try {
    const core = await loadFactoryCore(factoryRepoRoot);
    const parsedGrill = core.parseGrill(
      '# Spec check, round 1: ASK\n\n## Verdict\nNeeds one choice.\n\n## Questions for a human\n1. **Pick framework?**\n   - Recommended: A\n   - Needs a human: yes, scope\n\n## Gaps the spec writer should close\nNone.\n\n## Claims checked\nNone.\n',
    );
    assert.ok(Array.isArray(parsedGrill.items));
    assert.equal(parsedGrill.items.length, 1);
    assert.equal(parsedGrill.items[0].section, 'question');

    // 1. Block writing job.json even for builder
    const resJobJson = await executeAgentTool(
      { agentName: 'factory-builder', round: 1, jobDir, worktree, repoDir: work, core },
      'write_file',
      { path: join(jobDir, 'job.json'), content: '{}' },
    );
    assert.match(String(resJobJson.error), /never modify job\.json/i);

    // 2. Block reviewer from writing source files
    const resRev = await executeAgentTool(
      { agentName: 'factory-reviewer-code', round: 1, jobDir, worktree, repoDir: work, core },
      'write_file',
      { path: 'src/lib.rs', content: 'pub fn x() {}' },
    );
    assert.match(String(resRev.error), /may only write "review-1-code\.md"/i);

    // 3. Allow reviewer to write its own review file
    const resRevOk = await executeAgentTool(
      { agentName: 'factory-reviewer-code', round: 1, jobDir, worktree, repoDir: work, core },
      'write_file',
      { path: join(jobDir, 'review-1-code.md'), content: '# Code review, round 1: PASS\n' },
    );
    assert.ok(!resRevOk.error);

    // 4. Block credentials assembled at runtime (never literal in test file)
    const fakeToken = ['ghp', '_', 'A'.repeat(36)].join('');
    const resSecret = await executeAgentTool(
      { agentName: 'factory-builder', round: 1, jobDir, worktree, repoDir: work, core },
      'write_file',
      { path: 'src/config.rs', content: `const TOKEN: &str = "${fakeToken}";` },
    );
    assert.match(String(resSecret.error), /secret rule/i);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('Express API serves health, recipes, governance, ZIP analysis, job creation, and ZIP export', async () => {
  const work = join(tmpdir(), `sf-api-test-${Date.now()}`);
  const dataDir = join(work, 'data');
  mkdirSync(work, { recursive: true });

  const baseCfg = loadServerConfig();
  const { app } = await createApp({
    ...baseCfg,
    dataDir,
    factoryRepoRoot,
    gcpProjectId: 'demo-gcp-project',
    vertexLocation: 'us-central1',
  });

  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolveReady, rejectReady) => {
      server.once('listening', () => resolveReady());
      server.once('error', rejectReady);
    });
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.vertex.configured, true);
    assert.equal(health.vertex.location, 'us-central1');

    const recipes = await (await fetch(`${baseUrl}/api/recipes`)).json();
    assert.equal(recipes.recipes[0].id, 'sapui5-to-rust');
    assert.equal(recipes.rustTargets.length, 3);

    const gov = await (await fetch(`${baseUrl}/api/governance`)).json();
    assert.ok(Array.isArray(gov.lessons));
    assert.ok(gov.scorecard?.detection?.planted > 0);

    // Build a sample SAPUI5 ZIP in memory and upload it
    const zip = new AdmZip();
    zip.addFile(
      'sample-fiori/webapp/manifest.json',
      Buffer.from(JSON.stringify({ 'sap.app': { id: 'fiori.products', title: 'Products App' } })),
    );
    zip.addFile(
      'sample-fiori/webapp/view/Main.view.xml',
      Buffer.from('<mvc:View xmlns:mvc="sap.ui.core.mvc" xmlns="sap.m"><List items="{/Products}"/></mvc:View>'),
    );
    const form = new FormData();
    form.append('file', new Blob([zip.toBuffer()], { type: 'application/zip' }), 'sample-fiori.zip');

    const analyzed = await (
      await fetch(`${baseUrl}/api/analyze/zip`, { method: 'POST', body: form })
    ).json();
    assert.ok(analyzed.stagingId);
    assert.equal(analyzed.inventory.appId, 'fiori.products');
    assert.equal(analyzed.inventory.views.length, 1);

    // Create workspace & job with autoStart: false (no live Vertex network call during test)
    const createdRes = await fetch(`${baseUrl}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stagingId: analyzed.stagingId,
        name: 'fiori-products',
        sourceType: 'zip',
        autoStart: false,
        options: {
          recipeId: 'sapui5-to-rust',
          rustTarget: 'wasm-spa',
          rustFramework: 'leptos',
          odataMode: 'mock-and-proxy',
          planReview: 'high-pain',
          specReview: true,
          autoMerge: false,
          modelFast: 'gemini-2.5-flash',
          modelPro: 'gemini-2.5-pro',
        },
      }),
    });
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();
    assert.equal(created.job.stage, 'intake');
    assert.ok(existsSync(join(created.workspace.repoDir, 'sapui5-src', 'webapp', 'manifest.json')));

    const list = await (await fetch(`${baseUrl}/api/jobs`)).json();
    assert.equal(list.jobs.length, 1);

    const detail = await (
      await fetch(`${baseUrl}/api/jobs/${created.workspace.id}/${created.job.id}`)
    ).json();
    assert.ok(detail.artifacts.includes('issue.md'));

    const dl = await fetch(`${baseUrl}/api/jobs/${created.workspace.id}/${created.job.id}/download`);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'application/zip');
    const zipBytes = await dl.arrayBuffer();
    assert.ok(zipBytes.byteLength > 0);
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(work, { recursive: true, force: true });
  }
});
