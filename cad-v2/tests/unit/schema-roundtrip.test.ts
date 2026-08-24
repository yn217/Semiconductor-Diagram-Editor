import { readFile } from 'node:fs/promises';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_FORMAT_VERSION, SchemaMigrationError, SchemaValidationError, createStableEntityId,
  deserializeCadDocument, migrateToCurrent, serializeCadDocument,
} from '../../packages/schema/src/index';
import type { CadDocumentV1 } from '../../packages/schema/src/index';
import { createHierarchyDocument } from '../fixtures/core/hierarchy-document';

const emptyDocument: CadDocumentV1 = {
  formatVersion: CURRENT_FORMAT_VERSION, id: 'doc_roundtrip', name: 'Round trip', topModuleId: 'mod_top',
  modules: { mod_top: { id: 'mod_top', name: 'top', frame: { position: { x: 0, y: 0 }, size: { width: 640, height: 480 } }, ports: {}, symbols: {}, instances: {}, junctions: {}, nets: {}, constraints: {}, annotations: {} } },
  styles: { overrides: {} }, metadata: { owner: 'test' },
};

describe('versioned CAD schema', () => {
  it('publishes a valid draft 2020-12 JSON Schema with every persistent entity definition', async () => {
    const source = await readFile(new URL('../../packages/schema/cad-document.schema.json', import.meta.url), 'utf8');
    const schema = JSON.parse(source) as { $schema?: string; $defs?: Record<string, unknown> };
    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(Object.keys(schema.$defs ?? {})).toEqual(expect.arrayContaining([
      'module', 'port', 'symbol', 'instance', 'junction', 'net', 'constraint', 'annotation', 'styleOverride',
    ]));
    const validate = new Ajv2020({ allErrors: true }).compile(schema);
    expect(validate(emptyDocument), validate.errors?.map(({ instancePath, message }) => `${instancePath} ${message}`).join('\n')).toBe(true);
    expect(validate(createHierarchyDocument()), validate.errors?.map(({ instancePath, message }) => `${instancePath} ${message}`).join('\n')).toBe(true);
    expect(validate({ ...emptyDocument, formatVersion: 2 })).toBe(false);
  });

  it('serializes canonically and round-trips without identity loss', () => {
    const first = serializeCadDocument(emptyDocument);
    const restored = deserializeCadDocument(first);
    expect(restored).toEqual(emptyDocument);
    expect(serializeCadDocument(restored)).toBe(first);
    expect(restored.modules.mod_top?.id).toBe('mod_top');
  });

  it('migrates the retained v0 fixture deterministically without modifying input', async () => {
    const source = await readFile(new URL('../fixtures/schema/document-v0.json', import.meta.url), 'utf8');
    const legacy = JSON.parse(source) as unknown;
    const snapshot = JSON.stringify(legacy);
    const first = migrateToCurrent(legacy);
    expect(first).toEqual(migrateToCurrent(JSON.parse(source) as unknown));
    expect(JSON.stringify(legacy)).toBe(snapshot);
    expect(first).toMatchObject({ formatVersion: 1, styles: { overrides: {} }, metadata: {} });
    expect(first.modules.mod_top).toMatchObject({ ports: {}, symbols: {}, instances: {}, nets: {} });
  });

  it('rejects malformed, future-version, and invalid stable-ID input', () => {
    expect(() => deserializeCadDocument('{')).toThrow(SyntaxError);
    expect(() => migrateToCurrent({ formatVersion: 99, id: 'doc_x', name: 'x', topModuleId: 'mod_x', modules: {} })).toThrow(SchemaMigrationError);
    expect(() => createStableEntityId('Symbol', 'contains space')).toThrow(TypeError);
    expect(() => migrateToCurrent({ ...emptyDocument, id: 'not stable' })).toThrow(SchemaValidationError);
    expect(() => migrateToCurrent({ ...emptyDocument, modules: { wrong_key: emptyDocument.modules.mod_top } })).toThrow(SchemaValidationError);
  });
});
