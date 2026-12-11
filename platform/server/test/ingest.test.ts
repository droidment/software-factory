import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import AdmZip from 'adm-zip';
import { createWorkspace, safeJoinWithin, stageZipUpload } from '../src/ingest.js';

const factoryRepoRoot = resolve(import.meta.dirname, '..', '..', '..');

test('safeJoinWithin rejects zip-slip traversal and absolute paths', () => {
  const root = join(tmpdir(), 'sf-zip-root');
  assert.throws(() => safeJoinWithin(root, '../evil.txt'), /traversal|escapes/i);
  assert.throws(() => safeJoinWithin(root, 'foo/../../evil.txt'), /traversal|escapes/i);
  assert.throws(() => safeJoinWithin(root, '/etc/passwd'), /Unsafe archive entry/i);
  assert.throws(() => safeJoinWithin(root, 'C:\\Windows\\system32'), /Unsafe archive entry/i);
  const ok = safeJoinWithin(root, 'webapp/manifest.json');
  assert.ok(ok.endsWith(join('webapp', 'manifest.json')));
});

test('stageZipUpload rejects malicious zip-slip archives and extracts valid ones', () => {
  const work = join(tmpdir(), `sf-ingest-test-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  try {
    const evilZipPath = join(work, 'evil.zip');
    const evilZip = new AdmZip();
    evilZip.addFile('aa/bb/escaped.txt', Buffer.from('pwned'));
    const rawBuf = Buffer.from(evilZip.toBuffer().toString('latin1').replaceAll('aa/bb/escaped.txt', '../../escaped.txt'), 'latin1');
    writeFileSync(evilZipPath, rawBuf);

    assert.throws(
      () => stageZipUpload(evilZipPath, join(work, 'out-evil')),
      /traversal|escapes/i,
    );

    const goodZipPath = join(work, 'good.zip');
    const goodZip = new AdmZip();
    goodZip.addFile('my-ui5-app/webapp/manifest.json', Buffer.from('{"sap.app":{"id":"demo.app"}}'));
    goodZip.writeZip(goodZipPath);

    const extracted = stageZipUpload(goodZipPath, join(work, 'out-good'));
    assert.ok(existsSync(join(extracted, 'webapp', 'manifest.json')));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('createWorkspace initializes git repo, runs install.mjs, and writes SAPUI5-to-Rust config', async () => {
  const work = join(tmpdir(), `sf-ws-test-${Date.now()}`);
  const srcDir = join(work, 'src');
  const dataDir = join(work, 'data');
  mkdirSync(join(srcDir, 'webapp'), { recursive: true });
  writeFileSync(
    join(srcDir, 'webapp', 'manifest.json'),
    JSON.stringify({ 'sap.app': { id: 'demo.ui5', title: 'Demo UI5' } }),
  );

  try {
    const ws = await createWorkspace({
      dataDir,
      factoryRepoRoot,
      name: 'demo-ui5',
      sourceType: 'zip',
      stagedDir: srcDir,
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
    });

    assert.ok(existsSync(join(ws.repoDir, '.git')));
    assert.ok(existsSync(join(ws.repoDir, 'sapui5-src', 'webapp', 'manifest.json')));
    assert.ok(existsSync(join(ws.repoDir, 'sapui5-inventory.json')));
    assert.ok(existsSync(join(ws.repoDir, 'factory', 'bin', 'job.mjs')));

    const cfg = JSON.parse(readFileSync(join(ws.repoDir, 'factory', 'factory.config.json'), 'utf8'));
    assert.ok(Array.isArray(cfg.checks));
    assert.ok(cfg.checks.some((c: { name: string }) => c.name === 'clippy'));
    assert.ok(cfg.checks.some((c: { name: string }) => c.name === 'trunk-build'));
    assert.equal(cfg.models.intake, 'gemini-2.5-flash');
    assert.equal(cfg.models.builder, 'gemini-2.5-pro');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
