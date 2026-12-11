import type { ODataMode, RustFrameworkId, RustTargetId } from '../types.js';

export interface RustTargetMeta {
  id: RustTargetId;
  label: string;
  description: string;
  defaultFramework: RustFrameworkId;
  frameworks: Array<{ id: RustFrameworkId; label: string; description: string }>;
  supportsLivePreview: boolean;
}

export const RUST_TARGETS: Record<RustTargetId, RustTargetMeta> = {
  'wasm-spa': {
    id: 'wasm-spa',
    label: 'Rust WASM SPA',
    description: 'Browser-native single-page application compiled to WebAssembly with live preview.',
    defaultFramework: 'leptos',
    frameworks: [
      { id: 'leptos', label: 'Leptos + Trunk', description: 'Fine-grained reactive Rust web framework (Recommended default).' },
      { id: 'dioxus', label: 'Dioxus + Trunk', description: 'React-like RSX components compiled to WASM.' },
      { id: 'yew', label: 'Yew + Trunk', description: 'Mature component-based Rust/WASM framework.' },
    ],
    supportsLivePreview: true,
  },
  'fullstack-ssr': {
    id: 'fullstack-ssr',
    label: 'Full-Stack Rust SSR',
    description: 'Axum HTTP server with server-rendered templates, HTMX interactivity, and API/OData proxy.',
    defaultFramework: 'axum-htmx',
    frameworks: [
      { id: 'axum-htmx', label: 'Axum + Askama + HTMX', description: 'Fast async Rust backend with type-checked templates.' },
    ],
    supportsLivePreview: false,
  },
  'native-desktop': {
    id: 'native-desktop',
    label: 'Native Desktop Rust',
    description: 'Cross-platform desktop application in Rust.',
    defaultFramework: 'tauri',
    frameworks: [
      { id: 'tauri', label: 'Tauri v2', description: 'Lightweight native shell with Rust backend commands.' },
      { id: 'slint', label: 'Slint', description: 'Declarative native UI toolkit compiled in Rust.' },
      { id: 'iced', label: 'Iced', description: 'Elm-inspired pure Rust native GUI.' },
    ],
    supportsLivePreview: false,
  },
};

export interface GateCheckSpec {
  name: string;
  cmd: string;
}

export function getRustGateChecks(target: RustTargetId): GateCheckSpec[] {
  const base: GateCheckSpec[] = [
    { name: 'fmt', cmd: 'cargo fmt --manifest-path rust-app/Cargo.toml --all -- --check' },
    { name: 'clippy', cmd: 'cargo clippy --manifest-path rust-app/Cargo.toml --all-targets -- -D warnings' },
    { name: 'test', cmd: 'cargo test --manifest-path rust-app/Cargo.toml' },
  ];

  if (target === 'wasm-spa') {
    base.push({
      name: 'trunk-build',
      cmd: 'cd rust-app && trunk build --release --public-url ./',
    });
  } else if (target === 'fullstack-ssr') {
    base.push({
      name: 'build',
      cmd: 'cargo build --manifest-path rust-app/Cargo.toml --release',
    });
  } else {
    base.push({
      name: 'check',
      cmd: 'cargo check --manifest-path rust-app/Cargo.toml --release',
    });
  }
  return base;
}

export function describeODataStrategy(mode: ODataMode): string {
  if (mode === 'mock-and-proxy') {
    return 'Generate strongly-typed Rust structs for every OData entity, an async OData/REST client with configurable SAP endpoint base URL, AND a built-in realistic mock data store (seeded from localService/mockdata or entity schemas) enabled by default when no SAP backend URL is configured so the app & Live Preview work immediately offline.';
  }
  return 'Generate strongly-typed Rust structs and an async OData/REST client module targeting the configured SAP service URIs, with clean error states when the endpoint is unreachable.';
}
