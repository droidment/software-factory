import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import type {
  SapUi5ControllerInfo,
  SapUi5DataSourceInfo,
  SapUi5EntityInfo,
  SapUi5Inventory,
  SapUi5RouteInfo,
  SapUi5ViewInfo,
} from '../types.js';

function walkFiles(rootDir: string): string[] {
  const results: string[] = [];
  const skip = new Set(['.git', 'node_modules', 'dist', 'target', '.factory']);
  function visit(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else {
        results.push(full);
      }
    }
  }
  if (existsSync(rootDir)) visit(rootDir);
  return results;
}

function findAppRoot(baseDir: string, allFiles: string[]): string {
  // Prefer the directory holding manifest.json nearest to the root (e.g., webapp/ or root)
  const manifests = allFiles
    .filter((f) => basename(f) === 'manifest.json')
    .sort((a, b) => a.length - b.length);
  if (manifests.length > 0) {
    return dirname(manifests[0]);
  }
  const components = allFiles
    .filter((f) => /^Component\.(js|ts)$/i.test(basename(f)))
    .sort((a, b) => a.length - b.length);
  if (components.length > 0) {
    return dirname(components[0]);
  }
  return baseDir;
}

function parseXmlView(filePath: string, relPath: string): SapUi5ViewInfo {
  const xml = readFileSync(filePath, 'utf8');
  const kind: 'view' | 'fragment' = relPath.toLowerCase().endsWith('.fragment.xml')
    ? 'fragment'
    : 'view';

  const ctrlMatch = xml.match(/controllerName\s*=\s*["']([^"']+)["']/);
  const controllerName = ctrlMatch ? ctrlMatch[1] : null;

  // Collect UI5 XML element tag names (ignoring closing tags, XML declarations, comments)
  const controlsSet = new Set<string>();
  const tagRegex = /<([a-zA-Z_][\w.-]*(?::[a-zA-Z_][\w.-]*)?)(?=[\s/>])/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(xml)) !== null) {
    const tag = match[1];
    const shortName = tag.includes(':') ? tag.split(':')[1] : tag;
    if (!['View', 'FragmentDefinition', 'core:FragmentDefinition', 'mvc:View'].includes(tag)) {
      controlsSet.add(shortName);
    }
  }

  // Extract SAPUI5 data bindings like {i18n>title}, {/Products}, {path: '...'}
  const bindingsSet = new Set<string>();
  const bindingRegex = /\{([^{}]{1,120})\}/g;
  while ((match = bindingRegex.exec(xml)) !== null) {
    const expr = match[1].trim();
    if (expr && !expr.startsWith('!')) {
      bindingsSet.add(expr);
    }
  }

  // Extract common event handler attributes
  const handlersSet = new Set<string>();
  const eventAttrs = [
    'press',
    'change',
    'liveChange',
    'search',
    'select',
    'selectionChange',
    'itemPress',
    'navButtonPress',
    'submit',
    'confirm',
    'cancel',
    'updateFinished',
    'routeMatched',
  ];
  const eventRegex = new RegExp(`\\b(?:${eventAttrs.join('|')})\\s*=\\s*["']([^"']+)["']`, 'g');
  while ((match = eventRegex.exec(xml)) !== null) {
    handlersSet.add(match[1].replace(/^\./, ''));
  }

  const base = basename(relPath).replace(/\.(view|fragment)\.xml$/i, '');
  return {
    path: relPath,
    name: base,
    kind,
    controllerName,
    controls: [...controlsSet].slice(0, 40),
    bindings: [...bindingsSet].slice(0, 40),
    eventHandlers: [...handlersSet],
  };
}

function parseController(filePath: string, relPath: string): SapUi5ControllerInfo {
  const src = readFileSync(filePath, 'utf8');
  const extendMatch = src.match(/Controller\.extend\(\s*["']([^"']+)["']/);
  const name = extendMatch
    ? extendMatch[1]
    : basename(relPath).replace(/\.controller\.(js|ts)$/i, '');

  const hooks = ['onInit', 'onBeforeRendering', 'onAfterRendering', 'onExit'].filter((h) =>
    new RegExp(`\\b${h}\\s*(?::\\s*(?:async\\s*)?function|\\([^)]*\\)\\s*\\{)`).test(src),
  );

  const handlersSet = new Set<string>();
  const fnRegex = /^\s*(?:async\s+)?([a-zA-Z_$][\w$]*)\s*(?::\s*(?:async\s*)?function\s*\(|\([^)]*\)\s*\{)/gm;
  let match: RegExpExecArray | null;
  const hookSet = new Set(['onInit', 'onBeforeRendering', 'onAfterRendering', 'onExit', 'if', 'for', 'while', 'switch', 'catch']);
  while ((match = fnRegex.exec(src)) !== null) {
    if (!hookSet.has(match[1])) {
      handlersSet.add(match[1]);
    }
  }

  const usesOData = /ODataModel|odata|getModel\s*\(|create\s*\(|read\s*\(|submitBatch|bindList|bindContext/i.test(src);
  const usesRouter = /getRouter|navTo|getRoute|attachPatternMatched/i.test(src);

  return {
    path: relPath,
    name,
    lifecycleHooks: hooks,
    handlers: [...handlersSet].slice(0, 40),
    usesOData,
    usesRouter,
  };
}

function parseMetadataXml(xml: string): SapUi5EntityInfo[] {
  const entities: SapUi5EntityInfo[] = [];
  const entityRegex = /<EntityType\b[^>]*Name\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/EntityType>/gi;
  let match: RegExpExecArray | null;
  while ((match = entityRegex.exec(xml)) !== null) {
    const name = match[1];
    const body = match[2];

    const keys: string[] = [];
    const keyBlock = body.match(/<Key>([\s\S]*?)<\/Key>/i);
    if (keyBlock) {
      const propRefRegex = /<PropertyRef\b[^>]*Name\s*=\s*["']([^"']+)["']/gi;
      let kMatch: RegExpExecArray | null;
      while ((kMatch = propRefRegex.exec(keyBlock[1])) !== null) {
        keys.push(kMatch[1]);
      }
    }

    const properties: Array<{ name: string; type: string; nullable: boolean }> = [];
    const propRegex = /<Property\b([^>]*)\/?>/gi;
    let pMatch: RegExpExecArray | null;
    while ((pMatch = propRegex.exec(body)) !== null) {
      const attrs = pMatch[1];
      const pName = attrs.match(/\bName\s*=\s*["']([^"']+)["']/i)?.[1];
      const pType = attrs.match(/\bType\s*=\s*["']([^"']+)["']/i)?.[1] || 'Edm.String';
      const nullableRaw = attrs.match(/\bNullable\s*=\s*["']([^"']+)["']/i)?.[1];
      if (pName) {
        properties.push({
          name: pName,
          type: pType,
          nullable: nullableRaw ? nullableRaw.toLowerCase() !== 'false' : true,
        });
      }
    }

    entities.push({ name, properties, keys });
  }
  return entities;
}

export function analyzeSapUi5Directory(baseDir: string): SapUi5Inventory {
  const allFiles = walkFiles(baseDir);
  const appRoot = findAppRoot(baseDir, allFiles);
  const warnings: string[] = [];

  const rel = (p: string) => relative(baseDir, p).replace(/\\/g, '/');

  let appId = basename(baseDir);
  let title = appId;
  let description = '';
  let ui5Version: string | null = null;
  let ui5Libs: string[] = [];
  let rootView: string | null = null;
  const routes: SapUi5RouteInfo[] = [];
  const dataSources: SapUi5DataSourceInfo[] = [];

  const manifestFile = join(appRoot, 'manifest.json');
  if (existsSync(manifestFile)) {
    try {
      const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
      const sapApp = manifest['sap.app'] || {};
      const sapUi5 = manifest['sap.ui5'] || {};

      appId = sapApp.id || appId;
      title = sapApp.title || appId;
      description = sapApp.description || '';
      ui5Version = sapUi5.dependencies?.minUI5Version || null;
      ui5Libs = Object.keys(sapUi5.dependencies?.libs || {});
      rootView =
        typeof sapUi5.rootView === 'string'
          ? sapUi5.rootView
          : sapUi5.rootView?.viewName || null;

      for (const [dsName, ds] of Object.entries<Record<string, unknown>>(sapApp.dataSources || {})) {
        const settings = (ds.settings as Record<string, unknown>) || {};
        dataSources.push({
          name: dsName,
          uri: String(ds.uri || ''),
          type: String(ds.type || 'OData'),
          odataVersion: String(settings.odataVersion || '2.0'),
          localUri: settings.localUri ? String(settings.localUri) : null,
        });
      }

      const rawRoutes = sapUi5.routing?.routes;
      if (Array.isArray(rawRoutes)) {
        for (const r of rawRoutes) {
          const target = Array.isArray(r.target) ? r.target.join(', ') : String(r.target || '');
          routes.push({
            name: String(r.name || ''),
            pattern: String(r.pattern ?? ''),
            target,
          });
        }
      }
    } catch (err) {
      warnings.push(`Could not parse manifest.json: ${(err as Error).message}`);
    }
  } else {
    warnings.push('No manifest.json found; inferred structure from views and controllers.');
  }

  const views: SapUi5ViewInfo[] = [];
  const controllers: SapUi5ControllerInfo[] = [];
  const entities: SapUi5EntityInfo[] = [];
  const i18nLocales = new Set<string>();
  const i18nKeys = new Set<string>();
  const i18nValues = new Map<string, string>();
  const mockDataFiles: string[] = [];

  for (const file of allFiles) {
    const r = rel(file);
    const lower = r.toLowerCase();
    if (lower.endsWith('.view.xml') || lower.endsWith('.fragment.xml')) {
      try {
        views.push(parseXmlView(file, r));
      } catch (err) {
        warnings.push(`Failed parsing XML view ${r}: ${(err as Error).message}`);
      }
    } else if (/\.controller\.(js|ts)$/i.test(lower)) {
      try {
        controllers.push(parseController(file, r));
      } catch (err) {
        warnings.push(`Failed parsing controller ${r}: ${(err as Error).message}`);
      }
    } else if (/i18n(?:_([a-zA-Z_-]+))?\.properties$/i.test(basename(r))) {
      const m = basename(r).match(/i18n(?:_([a-zA-Z_-]+))?\.properties$/i);
      const locale = m?.[1] || 'default';
      i18nLocales.add(locale);
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
        const eq = trimmed.indexOf('=');
        if (eq > 0) {
          const k = trimmed.slice(0, eq).trim();
          const v = trimmed.slice(eq + 1).trim();
          i18nKeys.add(k);
          if (locale === 'default' || !i18nValues.has(k)) {
            i18nValues.set(k, v);
          }
        }
      }
    } else if (lower.endsWith('metadata.xml')) {
      try {
        entities.push(...parseMetadataXml(readFileSync(file, 'utf8')));
      } catch (err) {
        warnings.push(`Failed parsing metadata XML ${r}: ${(err as Error).message}`);
      }
    } else if (lower.includes('mockdata/') && lower.endsWith('.json')) {
      mockDataFiles.push(r);
    }
  }

  const resolveI18nPlaceholder = (val: string) =>
    val.replace(/\{\{([^{}]+)\}\}/g, (_all, key) => i18nValues.get(String(key).trim()) || _all);
  title = resolveI18nPlaceholder(title);
  description = resolveI18nPlaceholder(description);

  const score = views.length * 2 + controllers.length * 2 + entities.length + routes.length;
  const complexity: 'low' | 'medium' | 'high' =
    score <= 8 ? 'low' : score <= 24 ? 'medium' : 'high';

  return {
    rootPath: rel(appRoot) || '.',
    appId,
    title,
    description,
    ui5Version,
    ui5Libs,
    rootView,
    views,
    controllers,
    routes,
    dataSources,
    entities,
    i18nLocales: [...i18nLocales],
    i18nKeyCount: i18nKeys.size,
    i18nSampleKeys: [...i18nKeys].slice(0, 20),
    mockDataFiles,
    totalFiles: allFiles.length,
    complexity,
    warnings,
  };
}

export function renderInventoryMarkdown(inv: SapUi5Inventory): string {
  const lines: string[] = [
    `# SAPUI5 Static Inventory: ${inv.title} (\`${inv.appId}\`)`,
    '',
    `- **App Root:** \`${inv.rootPath}\``,
    `- **UI5 Version:** ${inv.ui5Version || 'unknown'}`,
    `- **Complexity:** ${inv.complexity} (${inv.totalFiles} files, ${inv.views.length} views/fragments, ${inv.controllers.length} controllers, ${inv.routes.length} routes, ${inv.entities.length} OData entities)`,
    `- **Libraries:** ${inv.ui5Libs.length ? inv.ui5Libs.map((l) => `\`${l}\``).join(', ') : 'none listed'}`,
    `- **i18n:** ${inv.i18nKeyCount} keys across locales: ${inv.i18nLocales.join(', ') || 'none'}`,
    '',
  ];

  if (inv.routes.length) {
    lines.push('## Routes', '| Name | Pattern | Target |', '|---|---|---|');
    for (const r of inv.routes) {
      lines.push(`| ${r.name} | \`${r.pattern || '(empty)'}\` | ${r.target} |`);
    }
    lines.push('');
  }

  if (inv.dataSources.length) {
    lines.push('## Data Sources', '| Name | Type | Version | URI | Local Metadata |', '|---|---|---|---|---|');
    for (const ds of inv.dataSources) {
      lines.push(`| ${ds.name} | ${ds.type} | ${ds.odataVersion} | \`${ds.uri}\` | ${ds.localUri ? `\`${ds.localUri}\`` : '-'} |`);
    }
    lines.push('');
  }

  if (inv.entities.length) {
    lines.push('## OData Entities');
    for (const e of inv.entities) {
      const props = e.properties.map((p) => `${p.name}: ${p.type}`).slice(0, 12).join(', ');
      lines.push(`- **${e.name}** (keys: ${e.keys.join(', ') || 'none'}): ${props}${e.properties.length > 12 ? ', ...' : ''}`);
    }
    lines.push('');
  }

  if (inv.views.length) {
    lines.push('## Views & Fragments');
    for (const v of inv.views) {
      lines.push(`- **${v.name}** (${v.kind}) \`${v.path}\` — controls: ${v.controls.slice(0, 10).join(', ') || 'none'}; handlers: ${v.eventHandlers.join(', ') || 'none'}`);
    }
    lines.push('');
  }

  if (inv.controllers.length) {
    lines.push('## Controllers');
    for (const c of inv.controllers) {
      lines.push(`- **${c.name}** \`${c.path}\` — hooks: ${c.lifecycleHooks.join(', ') || 'none'}; handlers: ${c.handlers.slice(0, 12).join(', ') || 'none'}`);
    }
    lines.push('');
  }

  if (inv.warnings.length) {
    lines.push('## Warnings', ...inv.warnings.map((w) => `- ${w}`), '');
  }

  return lines.join('\n');
}
