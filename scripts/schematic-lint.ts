import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { lintSchematic, type SchematicLintInput } from '../src/core/quality/schematicLint';

const args = process.argv.slice(2);
const formatIndex = args.indexOf('--format');
const format = formatIndex >= 0 ? args[formatIndex + 1] ?? 'text' : 'text';
const inputPath = args.find((arg) => !arg.startsWith('--') && args[args.indexOf(arg) - 1] !== '--format');

if (!inputPath) {
  console.error('Usage: npm run schematic:lint -- [--format text|json|markdown] <lint-input.json>');
  process.exitCode = 2;
} else {
  const input = JSON.parse(await readFile(resolve(inputPath), 'utf8')) as SchematicLintInput;
  const diagnostics = lintSchematic(input);
  const errors = diagnostics.filter((d) => d.severity === 'ERROR').length;
  const warnings = diagnostics.filter((d) => d.severity === 'WARNING').length;
  if (format === 'json') {
    console.log(JSON.stringify({ format: 'semiconductor-schematic-lint/v1', errors, warnings, diagnostics }, null, 2));
  } else if (format === 'markdown') {
    console.log(`# Schematic Quality Report\n\n- Errors: ${errors}\n- Warnings: ${warnings}\n\n| Severity | Rule | Target | Message |\n|---|---|---|---|`);
    for (const d of diagnostics) console.log(`| ${d.severity} | ${d.ruleId} | ${d.targetId ?? ''} | ${d.message.replaceAll('|', '\\|')} |`);
  } else {
    console.log(`Schematic Quality Report\nErrors: ${errors}\nWarnings: ${warnings}`);
    for (const d of diagnostics) console.log(`${d.severity} ${d.ruleId} ${d.targetId ?? ''} ${d.message}`);
  }
  if (errors > 0) process.exitCode = 1;
}
