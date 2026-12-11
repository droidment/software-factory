import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { loadServerConfig } from '../src/config.js';
import { createApp } from '../src/index.js';
import {
  detectMentionedPersona,
  parseAiCommunityResponse,
} from '../src/projects/ai-participant.js';
import {
  addDecision,
  addMessage,
  addProposal,
  createProject,
  exportProjectSpecMarkdown,
  listProjects,
  resolveDecision,
  resolveProposal,
  restoreSpecRevision,
  updateSpecSection,
  voteDecisionOption,
  voteProposal,
} from '../src/projects/store.js';
import { getGreenfieldGateChecks } from '../src/recipes/greenfield/prompts.js';

const factoryRepoRoot = resolve(import.meta.dirname, '..', '..', '..');

const humanA = {
  id: 'u-raj',
  name: 'Raj',
  role: 'SAP S/4HANA PM Lead',
  kind: 'human' as const,
};

const humanB = {
  id: 'u-elena',
  name: 'Elena',
  role: 'MRO Reliability Engineer',
  kind: 'human' as const,
};

test('AI persona detection and JSON/markdown response parsing', () => {
  assert.equal(detectMentionedPersona('Hey @sap-expert what API fits MRO?'), 'sap-expert');
  assert.equal(detectMentionedPersona('Can @architect review our offline queue?'), 'architect');
  assert.equal(detectMentionedPersona('@challenger tear this apart'), 'challenger');
  assert.equal(detectMentionedPersona('@ai summarize open questions'), 'co-author');
  assert.equal(detectMentionedPersona('plain human comment'), null);

  const parsedJson = parseAiCommunityResponse(
    '```json\n{"reply":"Use API_MAINTORDER.","proposal":{"sectionId":"integrations","summary":"Add API_MAINTORDER","rationale":"Clean Core","proposedContent":"Updated integrations content"},"openDecision":{"question":"Offline DB?","options":["SQLite","IndexedDB"]}}\n```',
  );
  assert.equal(parsedJson.reply, 'Use API_MAINTORDER.');
  assert.equal(parsedJson.proposal?.sectionId, 'integrations');
  assert.equal(parsedJson.openDecision?.options.length, 2);

  const fallback = parseAiCommunityResponse('Plain text answer from Gemini.');
  assert.equal(fallback.reply, 'Plain text answer from Gemini.');
  assert.equal(fallback.proposal, undefined);
});

test('getGreenfieldGateChecks configures stack-appropriate checks', () => {
  const reactRust = getGreenfieldGateChecks({ frontend: 'react', backend: 'rust-server' });
  assert.ok(reactRust.some((c) => c.name === 'backend-test'));
  assert.ok(reactRust.some((c) => c.name === 'frontend-react-build'));

  const flutterAbap = getGreenfieldGateChecks({ frontend: 'flutter', backend: 'abap-rap' });
  assert.ok(flutterAbap.some((c) => c.name === 'abap-rap-structure'));
  assert.ok(flutterAbap.some((c) => c.name === 'mock-odata-test'));
  assert.ok(flutterAbap.some((c) => c.name === 'frontend-flutter-structure'));
});

test('Project store lifecycle: template, spec edits, revisions, proposals, decisions, markdown export', () => {
  const dataDir = join(tmpdir(), `sf-proj-store-${Date.now()}`);
  mkdirSync(dataDir, { recursive: true });
  try {
    const project = createProject(dataDir, {
      name: 'Refinery S/4HANA MRO',
      summary: 'MRO workbench for plant turnaround.',
      templateId: 'sap-s4hana-mro',
      stack: { frontend: 'react', backend: 'abap-rap' },
      author: humanA,
    });
    assert.equal(project.sections.length, 7);
    assert.equal(project.decisions.length, 2);
    assert.equal(listProjects(dataDir).length, 1);

    // Edit & restore revision
    const v2 = updateSpecSection(
      dataDir,
      project.id,
      'overview',
      '### Revised Scope\nFocus on turnaround pumps.',
      'Narrowed MVP to pumps',
      humanA,
    );
    const rev1 = v2.revisions.find((r) => r.sectionId === 'overview' && r.version === 1)!;
    assert.equal(v2.sections.find((s) => s.id === 'overview')?.version, 2);

    const v3 = restoreSpecRevision(dataDir, project.id, rev1.id, humanB);
    assert.equal(v3.sections.find((s) => s.id === 'overview')?.version, 3);
    assert.ok(v3.members.some((m) => m.id === humanB.id));

    // Proposal -> vote -> accept updates section cleanly
    const propRes = addProposal(dataDir, project.id, {
      sectionId: 'acceptance',
      summary: 'Add pump vibration threshold test',
      proposedContent: '- [ ] Alert when pump vibration exceeds 7.1 mm/s',
      rationale: 'Safety critical',
      author: humanB,
    });
    const voted = voteProposal(dataDir, project.id, propRes.proposal.id, humanA);
    assert.equal(voted.proposal.votes.length, 2);

    const accepted = resolveProposal(dataDir, project.id, propRes.proposal.id, 'accepted', humanA);
    assert.equal(accepted.proposal.status, 'accepted');
    assert.ok(
      accepted.project.sections
        .find((s) => s.id === 'acceptance')
        ?.content.includes('7.1 mm/s'),
    );

    // Decision vote & resolve
    const decRes = addDecision(dataDir, project.id, {
      question: 'Primary barcode format?',
      options: ['GS1-128', 'QR Code'],
      author: humanA,
    });
    const decVoted = voteDecisionOption(
      dataDir,
      project.id,
      decRes.decision.id,
      decRes.decision.options[1].id,
      humanB,
    );
    assert.equal(decVoted.decision.options[1].votes.length, 1);
    const decResolved = resolveDecision(
      dataDir,
      project.id,
      decRes.decision.id,
      'QR Code',
      humanA,
    );
    assert.equal(decResolved.decision.status, 'resolved');

    // Message tracking AI cost
    const msgRes = addMessage(dataDir, project.id, {
      author: {
        id: 'ai-sap-expert',
        name: 'Gemini (SAP S/4HANA Expert)',
        role: 'SAP S/4HANA & EAM Specialist',
        kind: 'ai',
        persona: 'sap-expert',
      },
      body: 'Recommend BAPI/RAP draft table.',
      model: 'gemini-4-neon',
      tokens: 1500,
      promptTokens: 1000,
      outputTokens: 500,
      estimatedCostUsd: 0.0105,
    });
    assert.equal(msgRes.project.aiUsage.calls, 1);
    assert.equal(msgRes.project.aiUsage.tokens, 1500);

    const md = exportProjectSpecMarkdown(msgRes.project);
    assert.ok(md.includes('# Refinery S/4HANA MRO'));
    assert.ok(md.includes('ABAP RAP (Clean Core)'));
    assert.ok(md.includes('7.1 mm/s'));
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('HTTP API: projects CRUD, voting, markdown export & greenfield launch-build', async () => {
  const work = join(tmpdir(), `sf-proj-api-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  const config = loadServerConfig({
    PORT: '0',
    DATA_DIR: work,
    FACTORY_REPO_ROOT: factoryRepoRoot,
    WEB_DIST_DIR: join(work, 'no-web'),
    GCP_PROJECT_ID: '',
    MAX_CONCURRENCY: '1',
  });
  const { app } = await createApp(config);
  const server = app.listen(0, '127.0.0.1');

  try {
    await new Promise<void>((resolveReady, rejectReady) => {
      server.once('listening', () => resolveReady());
      server.once('error', rejectReady);
    });
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    const metaRes = await (await fetch(`${baseUrl}/api/projects/meta`)).json();
    assert.equal(metaRes.frontends.length, 4);
    assert.equal(metaRes.backends.length, 2);

    const createdRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Fleet MRO Portal',
        templateId: 'sap-s4hana-mro',
        stack: { frontend: 'flutter', backend: 'rust-server' },
        author: humanA,
      }),
    });
    assert.equal(createdRes.status, 201);
    const { project } = await createdRes.json();
    assert.equal(project.stack.frontend, 'flutter');
    assert.equal(project.stack.backend, 'rust-server');

    const msgRes = await fetch(`${baseUrl}/api/projects/${project.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        body: 'Let us support offline work order checklists.',
        author: humanB,
      }),
    });
    assert.equal(msgRes.status, 201);

    const mdRes = await fetch(`${baseUrl}/api/projects/${project.id}/export.md`);
    assert.equal(mdRes.status, 200);
    const mdText = await mdRes.text();
    assert.ok(mdText.includes('# Fleet MRO Portal'));

    // Launch greenfield Factory build with autoStart: false
    const launchRes = await fetch(`${baseUrl}/api/projects/${project.id}/launch-build`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        author: humanA,
        autoStart: false,
      }),
    });
    assert.equal(launchRes.status, 201);
    const launched = await launchRes.json();
    assert.equal(launched.workspace.recipeId, 'collaborative-greenfield');
    assert.equal(launched.workspace.sourceType, 'greenfield');
    assert.equal(launched.job.stage, 'intake');
    assert.equal(launched.project.linkedJobs.length, 1);

    const specPath = join(launched.workspace.repoDir, 'COLLABORATIVE_SPEC.md');
    assert.ok(existsSync(specPath));
    assert.ok(readFileSync(specPath, 'utf8').includes('Fleet MRO Portal'));

    const cfgPath = join(launched.workspace.repoDir, 'factory', 'factory.config.json');
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    assert.ok(cfg.checks.some((c: { name: string }) => c.name === 'backend-test'));
    assert.ok(cfg.checks.some((c: { name: string }) => c.name === 'frontend-flutter-structure'));
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(work, { recursive: true, force: true });
  }
});
