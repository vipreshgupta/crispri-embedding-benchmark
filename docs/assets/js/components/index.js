/**
 * Block components: one module per block type in this folder. Each module registers its type when it
 * loads (registerComponent('<type>', {render})) - see core/registry.js and DEVELOPER.md, "Components".
 *
 * To add a block type: create `<type>.js` here and add '<type>' to MODULES. A module that only
 * registers something else (for example details renderers with registerDetails from core/details.js)
 * can be listed too; one outside this folder is listed by its relative path, e.g. '../details/model'.
 *
 * Modules are loaded independently: if one has a bug, only the blocks of that type show an error box
 * and the rest of the site keeps working.
 */
export const MODULES = [
  'markdown',
  'kpis',
  'findings',
  'benchmark-matrix',
  'bar-chart',
  'distribution',
  'model-cards',
  'metric-cards',
  'data-table',
  'heatmap',
  'scatter-explorer',
  'gene-explorer',
  'compare-models',
  'flow-diagram',
  'weights-chart',
  'contrast-table',
  'group-table',
  'xy-scatter',
  // S1 (seen knockdown, unseen cell line): heatmaps, text with live numbers, tables, UMAPs (s1-common.js is shared)
  's1-heatmap',
  's1-text',
  's1-tables',
  's1-umap',
  // details renderers (registerDetails) for the drawer; without them the core's simple fallbacks are used
  'details-entities',
  'details-gene',
];

/**
 * Modules that only improve something that already works (the details drawer has built-in fallbacks).
 * If one of them is missing or fails, the site logs a warning instead of an error and carries on.
 */
const OPTIONAL = new Set(['details-entities', 'details-gene']);

/** Load every module; resolves to a Map(name -> error) of the ones that failed. */
export async function loadComponents() {
  const failed = new Map();
  await Promise.all(MODULES.map(async (name) => {
    try {
      await import(`./${name}.js`);
    } catch (err) {
      failed.set(name, err);
      if (OPTIONAL.has(name)) console.warn(`[atlas] optional module ${name}.js did not load (the built-in fallback is used):`, err.message || err);
      else console.error(`[atlas] component module ${name}.js failed to load:`, err);
    }
  }));
  return failed;
}
