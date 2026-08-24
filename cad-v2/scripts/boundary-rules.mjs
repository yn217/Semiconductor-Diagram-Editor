export const packageNames = Object.freeze([
  'core', 'application', 'geometry', 'connectivity', 'router', 'layout', 'drc',
  'renderer-pixi', 'ui', 'design-system', 'ai-protocol', 'exporters', 'schema',
]);

const allowedInternal = Object.freeze({
  core: new Set(['geometry', 'schema']),
  application: new Set(['core', 'connectivity', 'router', 'layout', 'drc', 'schema']),
  geometry: new Set(),
  connectivity: new Set(['core', 'geometry']),
  router: new Set(['geometry', 'connectivity']),
  layout: new Set(['core', 'geometry']),
  drc: new Set(['core', 'geometry', 'connectivity']),
  'renderer-pixi': new Set(['core', 'geometry']),
  ui: new Set(['application']),
  'design-system': new Set(),
  'ai-protocol': new Set(['application', 'schema']),
  exporters: new Set(['core', 'geometry']),
  schema: new Set(),
  web: new Set(['ui', 'application', 'renderer-pixi', 'design-system']),
});

const coreForbiddenExternal = [
  'react', 'react-dom', 'pixi.js', '@storybook/', '@radix-ui/', 'shadcn', 'node:',
];

export function internalPackageOf(specifier) {
  const match = /^@cad-v2\/([^/]+)(?:\/|$)/.exec(specifier);
  return match?.[1];
}

export function validateSpecifier(owner, specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('/')) return [];
  const violations = [];
  const target = internalPackageOf(specifier);
  if (target && !allowedInternal[owner]?.has(target)) {
    violations.push({ code: 'FORBIDDEN_PACKAGE_EDGE', owner, target, specifier });
  }
  if (owner === 'core' && coreForbiddenExternal.some(prefix => specifier === prefix || specifier.startsWith(prefix))) {
    violations.push({ code: 'CORE_FORBIDDEN_EXTERNAL', owner, specifier });
  }
  return violations;
}

export function allowedTargets(owner) {
  return [...(allowedInternal[owner] ?? [])].sort();
}

