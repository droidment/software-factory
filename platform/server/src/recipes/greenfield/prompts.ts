import { BACKEND_STACKS, FRONTEND_STACKS } from '../../projects/templates.js';
import type { ProjectRecord, ProjectStack } from '../../projects/types.js';
import type { GateCheckSpec } from '../sapui5-to-rust/targets.js';
import type { JobLaunchOptions } from '../types.js';

export function getGreenfieldGateChecks(stack?: ProjectStack): GateCheckSpec[] {
  const checks: GateCheckSpec[] = [];
  if (!stack) return checks;

  if (stack.backend === 'rust-server') {
    checks.push(
      { name: 'backend-fmt', cmd: 'cargo fmt --manifest-path backend/Cargo.toml -- --check' },
      {
        name: 'backend-clippy',
        cmd: 'cargo clippy --manifest-path backend/Cargo.toml --all-targets -- -D warnings',
      },
      { name: 'backend-test', cmd: 'cargo test --manifest-path backend/Cargo.toml' },
    );
  } else if (stack.backend === 'abap-rap') {
    checks.push({
      name: 'abap-rap-structure',
      cmd: 'sh -c \'find backend-abap-rap -type f \\( -name "*.ddls.asddls" -o -name "*.bdef.asbdef" -o -name "*.srvd.srvdsrv" \\) | grep -q .\'',
    });
    checks.push({
      name: 'mock-odata-test',
      cmd: 'sh -c \'if [ -f mock-odata/package.json ]; then cd mock-odata && npm ci --no-audit --no-fund && npm test; fi\'',
    });
  }

  if (stack.frontend === 'react') {
    checks.push({
      name: 'frontend-react-build',
      cmd: 'sh -c \'cd frontend && npm ci --no-audit --no-fund && (npm test --if-present || true) && npm run build\'',
    });
  } else if (stack.frontend === 'sapui5') {
    checks.push({
      name: 'frontend-sapui5-verify',
      cmd: 'sh -c \'test -f frontend/webapp/manifest.json && if [ -f frontend/package.json ]; then cd frontend && npm ci --no-audit --no-fund && npm test --if-present; fi\'',
    });
  } else if (stack.frontend === 'flutter') {
    checks.push({
      name: 'frontend-flutter-structure',
      cmd: 'sh -c \'test -f frontend/pubspec.yaml && test -f frontend/lib/main.dart\'',
    });
  } else if (stack.frontend === 'rust') {
    checks.push({
      name: 'frontend-rust-check',
      cmd: 'cargo check --manifest-path frontend/Cargo.toml',
    });
    if (stack.rustFrontendFramework !== 'tauri') {
      checks.push({
        name: 'frontend-wasm-build',
        cmd: 'sh -c \'cd frontend && trunk build\'',
      });
    }
  }

  return checks;
}

export function buildGreenfieldIssueTitle(project: ProjectRecord): string {
  const fe = FRONTEND_STACKS.find((f) => f.id === project.stack.frontend)?.label || project.stack.frontend;
  const be = BACKEND_STACKS.find((b) => b.id === project.stack.backend)?.label || project.stack.backend;
  return `Build ${project.name} (${fe} + ${be})`;
}

export function buildGreenfieldIssueBody(project: ProjectRecord): string {
  const fe = FRONTEND_STACKS.find((f) => f.id === project.stack.frontend)?.label || project.stack.frontend;
  const be = BACKEND_STACKS.find((b) => b.id === project.stack.backend)?.label || project.stack.backend;
  const openDecisions = project.decisions.filter((d) => d.status === 'open').length;
  const resolvedDecisions = project.decisions.filter((d) => d.status === 'resolved').length;

  return [
    `## Collaborative Solution Build`,
    `- **Project:** ${project.name} (\`${project.id}\`)`,
    `- **Domain:** ${project.domain}`,
    `- **Frontend Stack:** ${fe}${project.stack.rustFrontendFramework ? ` (${project.stack.rustFrontendFramework})` : ''}`,
    `- **Backend Stack:** ${be}`,
    `- **Decisions:** ${resolvedDecisions} resolved, ${openDecisions} open`,
    '',
    `## Instructions`,
    `Read \`COLLABORATIVE_SPEC.md\` and \`DECISIONS.md\` at the repository root as the authoritative product & architecture specification authored by the expert community and Gemini AI.`,
    project.stack.notes ? `\n### Stack Notes\n${project.stack.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function getFrontendGuidance(stack: ProjectStack): string {
  switch (stack.frontend) {
    case 'react':
      return [
        `- **Frontend (\`frontend/\` — React + TypeScript + Vite):**`,
        `  - Scaffold a clean React + TypeScript SPA in \`frontend/\` with \`package.json\` (\`dev\`, \`build\`, \`test\` scripts), strict TS, Tailwind CSS (or crisp clean styling), and a typed API client targeting \`/api/...\` or \`/odata/v4/...\`.`,
        `  - Include Vitest unit/component tests and ensure \`npm run build\` passes cleanly inside \`frontend/\`.`,
      ].join('\n');
    case 'sapui5':
      return [
        `- **Frontend (\`frontend/\` — SAPUI5 / Fiori):**`,
        `  - Scaffold a Fiori-compliant SAPUI5 app under \`frontend/webapp/\` with \`manifest.json\`, \`Component.js\`, XML Views (\`view/*.view.xml\`), Controllers (\`controller/*.controller.js\`), \`i18n/i18n.properties\`, and local mock/OData wiring.`,
        `  - Include \`frontend/package.json\` with Node-based unit/contract validation tests (` + '`npm test`' + `) and clean SAP Horizon UX patterns.`,
      ].join('\n');
    case 'flutter':
      return [
        `- **Frontend (\`frontend/\` — Flutter):**`,
        `  - Scaffold an idiomatic multi-platform Flutter app under \`frontend/\` with \`pubspec.yaml\`, \`lib/main.dart\`, typed models, API/OData client, offline-friendly state repository, Material 3 UI screens, and \`test/widget_test.dart\`.`,
        `  - Note: Flutter SDK is not installed in this Linux build container, so ensure Dart syntax/imports/pubspec are clean and self-consistent and complement them with backend/mock tests.`,
      ].join('\n');
    case 'rust':
      return stack.rustFrontendFramework === 'tauri'
        ? [
            `- **Frontend (\`frontend/\` — Rust Tauri v2 + Leptos):**`,
            `  - Ensure workspace \`Cargo.toml\` sets \`default-members = ["."]\`, includes \`src-tauri/icons/icon.ico\` + \`icon.png\`, uses self-contained seed paths inside \`src-tauri/data/\` (never \`../../../\`), configures Tauri CSP for WASM + IPC (\`'unsafe-inline' 'wasm-unsafe-eval'\`, \`connect-src 'self' ipc: http://ipc.localhost\`), and uses \`<link data-trunk rel="tailwind-css" ...>\` if Tailwind is used.`,
          ].join('\n')
        : [
            `- **Frontend (\`frontend/\` — Rust WASM SPA with Leptos + Trunk):**`,
            `  - Build a reactive Rust WASM SPA in \`frontend/\` with \`Cargo.toml\`, \`Trunk.toml\`, \`index.html\`, unit tests, and ensure \`cd frontend && trunk build\` emits a real \`.wasm\` bundle into \`frontend/dist/\`.`,
          ].join('\n');
  }
}

function getBackendGuidance(stack: ProjectStack): string {
  if (stack.backend === 'rust-server') {
    return [
      `- **Backend (\`backend/\` — Rust Axum Server):**`,
      `  - Create a tested Rust workspace/crate in \`backend/\` (\`backend/Cargo.toml\`) using Axum + Tokio + Serde.`,
      `  - Provide REST/OData V4-compatible JSON endpoints, seeded domain dataset (e.g., realistic SAP S/4HANA MRO notifications, work orders, equipment, spare parts when applicable), optimistic ETag/version concurrency checks, RBAC enforcement, CORS, and thorough \`cargo test\` + \`cargo clippy\` clean compliance.`,
    ].join('\n');
  }
  return [
    `- **Backend (\`backend-abap-rap/\` — Clean Core S/4HANA ABAP RAP + \`mock-odata/\`):**`,
    `  - Produce an abapGit-structured Clean Core ABAP RAP package under \`backend-abap-rap/src/\`:`,
    `    - Database tables / draft tables (\`*.tabl.xml\`) or released CDS interface references`,
    `    - Root & child CDS View Entities (\`*.ddls.asddls\`) with UI/OData annotations`,
    `    - Behavior Definition (\`*.bdef.asbdef\`) with \`managed\` or \`unmanaged\`, \`with draft;\`, ETag (\`etag master\`), validations, determinations, and actions`,
    `    - Behavior Pool ABAP class (\`*.clas.abap\`) + ABAP Unit test class (\`*.clas.testclasses.abap\`)`,
    `    - Service Definition (\`*.srvd.srvdsrv\`) and Service Binding metadata (\`*.srvb.xml\`)`,
    `    - Access Control DCL (\`*.dcls.asdcls\`) for SAP authorization checks`,
    `  - ALSO create a runnable Node.js local OData V4 mock server in \`mock-odata/\` (\`mock-odata/package.json\` with \`npm test\`) modeling the exact same entity sets, actions, and ETag semantics so the chosen Frontend can run & be tested immediately end-to-end.`,
  ].join('\n');
}

export function getGreenfieldAgentOverlay(agentName: string, options: JobLaunchOptions): string {
  const stack = options.greenfieldStack;
  if (!stack) {
    return [
      '## Collaborative Greenfield Context',
      'Read `COLLABORATIVE_SPEC.md` and `DECISIONS.md` at the repository root and implement the solution cleanly.',
    ].join('\n');
  }

  const feLabel = FRONTEND_STACKS.find((f) => f.id === stack.frontend)?.label || stack.frontend;
  const beLabel = BACKEND_STACKS.find((b) => b.id === stack.backend)?.label || stack.backend;

  const base = [
    `## Collaborative Greenfield Project Context`,
    `- **Chosen Frontend:** ${feLabel} (\`${stack.frontend}\`${stack.rustFrontendFramework ? `, framework=${stack.rustFrontendFramework}` : ''})`,
    `- **Chosen Backend:** ${beLabel} (\`${stack.backend}\`)`,
    `- **Authoritative Spec:** Always read \`COLLABORATIVE_SPEC.md\` and \`DECISIONS.md\` at the repository root before proposing architecture, writing specs, or building code.`,
    options.customInstructions ? `\n### Extra Community Notes\n${options.customInstructions}` : '',
    '',
    '### Required Directory & Stack Conventions',
    getFrontendGuidance(stack),
    getBackendGuidance(stack),
  ]
    .filter(Boolean)
    .join('\n');

  if (agentName === 'factory-builder') {
    return [
      base,
      '',
      '### Builder Verification Notes',
      '- Write clean modular code with unit/integration tests matching every acceptance criterion in `COLLABORATIVE_SPEC.md`.',
      '- Run the configured gate commands locally before completing build so the gate passes on round 1.',
    ].join('\n');
  }

  return base;
}
