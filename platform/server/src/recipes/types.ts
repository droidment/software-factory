import type { ProjectStack } from '../projects/types.js';

export type RecipeId = 'sapui5-to-rust' | 'generic-software' | 'collaborative-greenfield';

export type RustTargetId = 'wasm-spa' | 'fullstack-ssr' | 'native-desktop';

export type RustFrameworkId =
  | 'leptos'
  | 'dioxus'
  | 'yew'
  | 'axum-htmx'
  | 'tauri'
  | 'slint'
  | 'iced';

export type ODataMode = 'mock-and-proxy' | 'client-only';

export interface SapUi5ViewInfo {
  path: string;
  name: string;
  kind: 'view' | 'fragment';
  controllerName: string | null;
  controls: string[];
  bindings: string[];
  eventHandlers: string[];
}

export interface SapUi5ControllerInfo {
  path: string;
  name: string;
  lifecycleHooks: string[];
  handlers: string[];
  usesOData: boolean;
  usesRouter: boolean;
}

export interface SapUi5RouteInfo {
  name: string;
  pattern: string;
  target: string;
}

export interface SapUi5DataSourceInfo {
  name: string;
  uri: string;
  type: string;
  odataVersion: string;
  localUri: string | null;
}

export interface SapUi5EntityInfo {
  name: string;
  properties: Array<{ name: string; type: string; nullable: boolean }>;
  keys: string[];
}

export interface SapUi5Inventory {
  rootPath: string;
  appId: string;
  title: string;
  description: string;
  ui5Version: string | null;
  ui5Libs: string[];
  rootView: string | null;
  views: SapUi5ViewInfo[];
  controllers: SapUi5ControllerInfo[];
  routes: SapUi5RouteInfo[];
  dataSources: SapUi5DataSourceInfo[];
  entities: SapUi5EntityInfo[];
  i18nLocales: string[];
  i18nKeyCount: number;
  i18nSampleKeys: string[];
  mockDataFiles: string[];
  totalFiles: number;
  complexity: 'low' | 'medium' | 'high';
  warnings: string[];
}

export interface JobLaunchOptions {
  recipeId: RecipeId;
  rustTarget: RustTargetId;
  rustFramework: RustFrameworkId;
  odataMode: ODataMode;
  greenfieldStack?: ProjectStack;
  customInstructions?: string;
  planReview: 'high-pain' | 'always' | 'never';
  specReview: boolean;
  autoMerge: boolean;
  modelFast: string;
  modelPro: string;
}

export interface WorkspaceMetadata {
  id: string;
  name: string;
  recipeId: RecipeId;
  sourceType: 'zip' | 'git' | 'greenfield';
  repoUrl?: string;
  branch?: string;
  repoDir: string;
  options: JobLaunchOptions;
  inventory: SapUi5Inventory | null;
  createdAt: string;
}

export interface RecipeDefinition {
  id: RecipeId;
  name: string;
  tagline: string;
  description: string;
  featured: boolean;
  supportedTargets: RustTargetId[];
  defaultOptions: Partial<JobLaunchOptions>;
}
