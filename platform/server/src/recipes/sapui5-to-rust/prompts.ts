import type { JobLaunchOptions, SapUi5Inventory } from '../types.js';
import { renderInventoryMarkdown } from './analyzer.js';
import { RUST_TARGETS, describeODataStrategy, getRustGateChecks } from './targets.js';

export function buildSapUi5IssueTitle(inventory: SapUi5Inventory, options: JobLaunchOptions): string {
  const targetLabel = RUST_TARGETS[options.rustTarget].label;
  return `Convert SAPUI5 app "${inventory.title || inventory.appId}" to ${targetLabel} (${options.rustFramework})`;
}

export function buildSapUi5IssueBody(inventory: SapUi5Inventory, options: JobLaunchOptions): string {
  const targetMeta = RUST_TARGETS[options.rustTarget];
  const frameworkMeta =
    targetMeta.frameworks.find((f) => f.id === options.rustFramework) || targetMeta.frameworks[0];
  const gateChecks = getRustGateChecks(options.rustTarget);

  const sections = [
    `Convert the SAPUI5 application located in \`sapui5-src/\` into a production-quality Rust application under \`rust-app/\`.`,
    '',
    '## Target Architecture',
    `- **Target Type:** ${targetMeta.label} (\`${options.rustTarget}\`)`,
    `- **Framework:** ${frameworkMeta.label} (\`${options.rustFramework}\`)`,
    `- **Output Directory:** \`rust-app/\` (must contain \`rust-app/Cargo.toml\`${options.rustTarget === 'wasm-spa' ? ' and `rust-app/index.html` + `rust-app/Trunk.toml` configured for relative `./` public URL' : ''})`,
    `- **OData Strategy:** ${describeODataStrategy(options.odataMode)}`,
    '',
    '## Required Quality & Gate Checks',
    'Every build must pass all configured deterministic checks in `factory/factory.config.json`:',
    ...gateChecks.map((c) => `- **${c.name}:** \`${c.cmd}\``),
    '',
    '## Functional Fidelity Expectations',
    '- Preserve all screens/views, navigation routes, master-detail / list-detail flows, search/filter/sort behaviors, forms, dialogs, and i18n labels from `sapui5-src/`.',
    '- Replace SAPUI5 XML views & JS controllers with clean, idiomatic Rust components, typed state management, and modern responsive CSS (clean SAP Horizon / Fiori-inspired enterprise styling).',
    '- Include unit and component tests covering domain models, OData client/mock deserialization, formatting helpers, and routing/state transitions.',
    '- Keep `sapui5-src/` and `sapui5-inventory.json` intact as read-only reference.',
  ];

  if (options.customInstructions?.trim()) {
    sections.push('', '## Additional User Instructions', options.customInstructions.trim());
  }

  sections.push('', '---', '', renderInventoryMarkdown(inventory));
  return sections.join('\n');
}

export function getSapUi5AgentOverlay(stage: string, options: JobLaunchOptions): string {
  const base = [
    '## Active Recipe: SAPUI5 → Rust Conversion',
    `- Original SAPUI5 source lives in \`sapui5-src/\` and static analysis is in \`sapui5-inventory.json\`. Do NOT modify \`sapui5-src/\`.`,
    `- Target Rust application lives in \`rust-app/\` (Target: \`${options.rustTarget}\`, Framework: \`${options.rustFramework}\`, OData: \`${options.odataMode}\`).`,
  ];

  if (options.rustTarget === 'wasm-spa') {
    base.push(
      '- For WASM SPA (`trunk build --release --public-url ./`): ensure `rust-app/index.html` exists with `<link data-trunk rel="css" href="styles.css"/>` (or inline/tailwind styles) and uses hash or relative routing so the app runs cleanly under a sub-path `/preview/<ws>/<job>/`.',
      '- Use `#[cfg(target_arch = "wasm32")]` guards where browser DOM/web-sys APIs are used so `cargo test` passes natively on Linux/x86_64 without needing a headless browser.',
    );
  }

  if (stage === 'factory-intake') {
    base.push(
      '- Note: This is a greenfield SAPUI5-to-Rust migration into `rust-app/`. Classify as `feature` (not `split` unless truly gigantic >20 views) and include `ui`, `logic` (and `data` if OData/mock models exist) in `surfaces`.',
    );
  } else if (stage === 'factory-builder') {
    base.push(
      '- Before finishing, verify `rust-app/` builds cleanly with `cargo fmt --manifest-path rust-app/Cargo.toml --all -- --check`, `cargo clippy --manifest-path rust-app/Cargo.toml --all-targets -- -D warnings`, `cargo test --manifest-path rust-app/Cargo.toml`' +
        (options.rustTarget === 'wasm-spa' ? ', and `cd rust-app && trunk build --release --public-url ./`.' : '.'),
    );
  }

  return base.join('\n');
}
