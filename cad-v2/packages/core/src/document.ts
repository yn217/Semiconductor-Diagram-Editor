import {
  CURRENT_FORMAT_VERSION,
  assertCadDocumentV1,
  deserializeCadDocument,
  serializeCadDocument,
} from '@cad-v2/schema';
import type { CadDocumentV1, EntityId, ModuleDto } from '@cad-v2/schema';
import { assertValidCadDocument } from './validation';

export interface NewDocumentOptions {
  readonly documentId: EntityId;
  readonly documentName: string;
  readonly topModuleId: EntityId;
  readonly topModuleName: string;
  readonly frameWidth?: number;
  readonly frameHeight?: number;
}

export function createEmptyCadDocument(options: NewDocumentOptions): CadDocumentV1 {
  const topModule: ModuleDto = {
    id: options.topModuleId,
    name: options.topModuleName,
    frame: {
      position: { x: 0, y: 0 },
      size: { width: options.frameWidth ?? 1200, height: options.frameHeight ?? 800 },
    },
    ports: {}, symbols: {}, instances: {}, junctions: {}, nets: {}, constraints: {}, annotations: {},
  };
  const document: CadDocumentV1 = {
    formatVersion: CURRENT_FORMAT_VERSION,
    id: options.documentId,
    name: options.documentName,
    topModuleId: topModule.id,
    modules: { [topModule.id]: topModule },
    styles: { overrides: {} },
    metadata: {},
  };
  assertCadDocumentV1(document);
  assertValidCadDocument(document);
  return document;
}

export function loadCadDocument(source: string): CadDocumentV1 {
  const document = deserializeCadDocument(source);
  assertValidCadDocument(document);
  return document;
}

export function saveCadDocument(document: CadDocumentV1): string {
  assertCadDocumentV1(document);
  assertValidCadDocument(document);
  return serializeCadDocument(document);
}

