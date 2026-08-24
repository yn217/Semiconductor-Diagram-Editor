import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { packageNames, validateSpecifier } from './boundary-rules.mjs';

const workspace = path.resolve(import.meta.dirname, '..');
const violations = [];
let scannedFiles = 0;
let scannedManifests = 0;

async function walk(directory) {
  const result = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await walk(full));
    else if (/\.(?:ts|tsx|mts|cts)$/.test(entry.name)) result.push(full);
  }
  return result;
}

async function scanOwner(owner, directory) {
  for (const file of await walk(directory)) {
    scannedFiles += 1;
    const source = await fs.readFile(file, 'utf8');
    const info = ts.preProcessFile(source, true, true);
    const imports = [...info.importedFiles, ...info.typeReferenceDirectives, ...info.libReferenceDirectives];
    for (const imported of imports) {
      for (const violation of validateSpecifier(owner, imported.fileName)) {
        violations.push({ ...violation, file: path.relative(workspace, file).replaceAll('\\', '/') });
      }
    }
  }
}

async function scanManifest(owner, manifestPath) {
  scannedManifests += 1;
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const dependencySections = [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ];

  for (const section of dependencySections) {
    for (const specifier of Object.keys(manifest[section] ?? {})) {
      for (const violation of validateSpecifier(owner, specifier)) {
        violations.push({
          ...violation,
          file: path.relative(workspace, manifestPath).replaceAll('\\', '/'),
          section,
        });
      }
    }
  }
}

for (const owner of packageNames) {
  const directory = path.join(workspace, 'packages', owner, 'src');
  try { await scanOwner(owner, directory); }
  catch (error) { violations.push({ code: 'MISSING_PACKAGE_SOURCE', owner, detail: error.message }); }
  try { await scanManifest(owner, path.join(workspace, 'packages', owner, 'package.json')); }
  catch (error) { violations.push({ code: 'MISSING_PACKAGE_MANIFEST', owner, detail: error.message }); }
}
await scanOwner('web', path.join(workspace, 'apps', 'web', 'src'));
await scanManifest('web', path.join(workspace, 'apps', 'web', 'package.json'));

const coreTsconfig = JSON.parse(await fs.readFile(path.join(workspace, 'packages', 'core', 'tsconfig.json'), 'utf8'));
const coreLibs = (coreTsconfig.compilerOptions?.lib ?? []).map(value => String(value).toLowerCase());
if (coreLibs.some(value => value.includes('dom'))) {
  violations.push({ code: 'CORE_DOM_LIB', file: 'packages/core/tsconfig.json', libs: coreLibs });
}

if (violations.length) {
  console.error(JSON.stringify({ pass: false, scannedFiles, violations }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({
  pass: true,
  scannedFiles,
  scannedManifests,
  packages: packageNames.length,
  coreDomLib: false,
}, null, 2));
