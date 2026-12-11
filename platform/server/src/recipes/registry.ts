import { BLENDED_PRICING_MAP } from '../pricing.js';
import type { JobLaunchOptions, RecipeDefinition, RecipeId } from './types.js';
import { getGreenfieldGateChecks } from './greenfield/prompts.js';
import { RUST_TARGETS, getRustGateChecks } from './sapui5-to-rust/targets.js';
import { detectWorkspaceChecks } from './generic.js';

export const RECIPES: Record<RecipeId, RecipeDefinition> = {
  'sapui5-to-rust': {
    id: 'sapui5-to-rust',
    name: 'SAPUI5 → Rust Converter',
    tagline: 'Ingest SAPUI5 / Fiori repos or ZIPs and generate tested, idiomatic Rust apps',
    description:
      'Runs deterministic static analysis over manifest.json, XML views, controllers, OData metadata, and i18n bundles, then orchestrates the full Software Factory pipeline to produce a verified Rust WASM SPA, Axum SSR app, or Native Desktop app.',
    featured: true,
    supportedTargets: ['wasm-spa', 'fullstack-ssr', 'native-desktop'],
    defaultOptions: {
      recipeId: 'sapui5-to-rust',
      rustTarget: 'wasm-spa',
      rustFramework: 'leptos',
      odataMode: 'mock-and-proxy',
      planReview: 'high-pain',
      specReview: true,
      autoMerge: false,
    },
  },
  'generic-software': {
    id: 'generic-software',
    name: 'Generic Software Factory',
    tagline: 'Run the deterministic multi-agent factory pipeline on any Git repo or ZIP',
    description:
      'Universal factory mode: describe a feature, bugfix, or refactor on any codebase. Runs intake, design, spec, grilling, worktree build, gate checks, parallel specialist reviews, and lessons memory.',
    featured: false,
    supportedTargets: [],
    defaultOptions: {
      recipeId: 'generic-software',
      planReview: 'high-pain',
      specReview: true,
      autoMerge: false,
    },
  },
  'collaborative-greenfield': {
    id: 'collaborative-greenfield',
    name: 'Collaborative Spec → Full-Stack Build',
    tagline: 'Co-author specifications with domain experts & AI, then build React, SAPUI5, Flutter, or Rust + Rust/ABAP RAP',
    description:
      'Turns a community-authored COLLABORATIVE_SPEC.md and architectural decisions into a full greenfield implementation on your chosen frontend & backend stack.',
    featured: true,
    supportedTargets: ['wasm-spa', 'fullstack-ssr', 'native-desktop'],
    defaultOptions: {
      recipeId: 'collaborative-greenfield',
      planReview: 'high-pain',
      specReview: true,
      autoMerge: false,
    },
  },
};

export function listRecipes(): RecipeDefinition[] {
  return Object.values(RECIPES);
}

export function buildWorkspaceFactoryConfig(
  baseConfig: Record<string, unknown>,
  repoDir: string,
  options: JobLaunchOptions,
): Record<string, unknown> {
  const isSapUi5 = options.recipeId === 'sapui5-to-rust';
  const isGreenfield = options.recipeId === 'collaborative-greenfield';
  const checks = isSapUi5
    ? getRustGateChecks(options.rustTarget)
    : isGreenfield
      ? getGreenfieldGateChecks(options.greenfieldStack)
      : detectWorkspaceChecks(repoDir);

  const cfg: Record<string, unknown> = {
    ...baseConfig,
    comments: false,
    planReview: options.planReview,
    specReview: options.specReview,
    checks,
    models: {
      intake: options.modelFast,
      decompose: options.modelPro,
      design: options.modelPro,
      spec: options.modelPro,
      grill: options.modelPro,
      builder: options.modelPro,
      approver: options.modelPro,
      reviewer: {
        low: options.modelFast,
        medium: options.modelFast,
        high: options.modelPro,
      },
    },
    approval: {
      ...((baseConfig.approval as Record<string, unknown>) || {}),
      autoMerge: options.autoMerge,
    },
    slop: {
      ...((baseConfig.slop as Record<string, unknown>) || {}),
      mode: 'fail',
      maxDiffLines: isSapUi5 || isGreenfield ? 8000 : 1200,
      maxNewFileLines: isSapUi5 || isGreenfield ? 1500 : 600,
      ignorePaths: isSapUi5
        ? ['sapui5-src/**', 'sapui5-inventory.json']
        : isGreenfield
          ? ['COLLABORATIVE_SPEC.md', 'DECISIONS.md']
          : [],
      generated: [
        'package-lock.json',
        'pnpm-lock.yaml',
        'yarn.lock',
        'Cargo.lock',
        '**/*.lock',
        '**/*.snap',
        '**/dist/**',
        '**/target/**',
        '**/*.min.*',
      ],
    },
    pricing: {
      ...BLENDED_PRICING_MAP,
    },
  };

  return cfg;
}

export { RUST_TARGETS };
