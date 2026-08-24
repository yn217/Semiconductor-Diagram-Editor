import { describe, expect, it } from 'vitest';
import { ApplicationSession, MoveSymbolCommand, ResizeSymbolCommand } from '../../packages/application/src/index';
import type { DomainCommand } from '../../packages/application/src/index';
import { saveCadDocument } from '../../packages/core/src/index';
import { createHierarchyDocument } from '../fixtures/core/hierarchy-document';

function snapshot(session: ApplicationSession) {
  const state = session.state;
  return {
    source: saveCadDocument(state.document), revision: state.revision, dirty: state.dirty,
    undoDepth: state.undoDepth, redoDepth: state.redoDepth,
  };
}

describe('ApplicationSession command ownership', () => {
  it('commits a move as one transaction without changing other symbols or module frames', () => {
    const initial = createHierarchyDocument();
    const session = new ApplicationSession(initial);
    const result = session.execute(new MoveSymbolCommand('cmd_move-1', 'mod_top', 'sym_source', { x: 200, y: 180 }));
    expect(result.status).toBe('committed');
    expect(session.state).toMatchObject({ dirty: true, undoDepth: 1, redoDepth: 0 });
    expect(session.state.document.modules.mod_top?.symbols.sym_source?.position).toEqual({ x: 200, y: 180 });
    expect(session.state.document.modules.mod_top?.symbols.sym_sink).toEqual(initial.modules.mod_top?.symbols.sym_sink);
    expect(session.state.document.modules.mod_top?.frame).toEqual(initial.modules.mod_top?.frame);
    if (result.status === 'committed') {
      expect(result.transaction.changedEntityIds).toEqual(['sym_source']);
      expect(result.transaction.affectedNetIds).toEqual(['net_data']);
    }
  });

  it('preserves unchanged entity identity through a local structural-sharing update', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const beforeDocument = session.state.document;
    const beforeSink = beforeDocument.modules.mod_top?.symbols.sym_sink;
    const beforeFrame = beforeDocument.modules.mod_top?.frame;
    session.execute(new MoveSymbolCommand('cmd_move-local', 'mod_top', 'sym_source', { x: 205, y: 185 }));
    expect(session.state.document.modules.mod_top?.symbols.sym_sink).toBe(beforeSink);
    expect(session.state.document.modules.mod_top?.frame).toBe(beforeFrame);
    session.undo();
    expect(session.state.document).toBe(beforeDocument);
  });

  it('undoes and redoes the exact semantic document and dirty baseline', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const before = saveCadDocument(session.state.document);
    session.execute(new ResizeSymbolCommand('cmd_resize-1', 'mod_top', 'sym_source', { width: 150, height: 90 }));
    const after = saveCadDocument(session.state.document);
    expect(session.undo().status).toBe('applied');
    expect(saveCadDocument(session.state.document)).toBe(before);
    expect(session.state).toMatchObject({ dirty: false, undoDepth: 0, redoDepth: 1 });
    expect(session.redo().status).toBe('applied');
    expect(saveCadDocument(session.state.document)).toBe(after);
    expect(session.state).toMatchObject({ dirty: true, undoDepth: 1, redoDepth: 0 });
  });

  it('leaves document, history, revision and dirty unchanged after rejection', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const before = snapshot(session);
    const result = session.execute(new ResizeSymbolCommand('cmd_invalid-1', 'mod_top', 'sym_source', { width: 0, height: 10 }));
    expect(result).toMatchObject({ status: 'rejected', reasons: [{ code: 'INVALID_ARGUMENT' }] });
    expect(snapshot(session)).toEqual(before);
  });

  it('rejects a command candidate that violates Core semantic validation', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const before = snapshot(session);
    const invalidCommand: DomainCommand = {
      id: 'cmd_semantic-invalid',
      description: 'Break top module reference',
      plan: (document) => ({
        accepted: true,
        document: { ...document, topModuleId: 'mod_missing' },
        changedEntityIds: [document.id],
      }),
    };
    expect(session.execute(invalidCommand)).toMatchObject({ status: 'rejected', reasons: [{ code: 'VALIDATION_FAILED' }] });
    expect(snapshot(session)).toEqual(before);
  });

  it('rejects no-op commands without producing history or dirty state', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const source = session.state.document.modules.mod_top!.symbols.sym_source!.position;
    expect(session.execute(new MoveSymbolCommand('cmd_no-op', 'mod_top', 'sym_source', source))).toMatchObject({
      status: 'rejected', reasons: [{ code: 'NO_CHANGES' }],
    });
    expect(session.state).toMatchObject({ dirty: false, undoDepth: 0, redoDepth: 0, revision: 0 });
  });

  it('does not clear redo history when a command is rejected', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    session.execute(new MoveSymbolCommand('cmd_move-2', 'mod_top', 'sym_source', { x: 210, y: 180 }));
    session.undo();
    const before = snapshot(session);
    session.execute(new MoveSymbolCommand('cmd_missing', 'mod_top', 'sym_missing', { x: 0, y: 0 }));
    expect(snapshot(session)).toEqual(before);
    expect(session.redo().status).toBe('applied');
  });

  it('previews and cancels without changing persistent state, history or dirty', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const before = snapshot(session);
    const result = session.preview(new MoveSymbolCommand('cmd_preview-1', 'mod_top', 'sym_source', { x: 300, y: 200 }));
    expect(result.status).toBe('previewed');
    if (result.status === 'previewed') {
      expect(result.preview.document.modules.mod_top?.symbols.sym_source?.position).toEqual({ x: 300, y: 200 });
      expect(session.cancelPreview(result.preview)).toEqual({ status: 'canceled' });
    }
    expect(snapshot(session)).toEqual(before);
  });

  it('applies a current preview as exactly one transaction', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const result = session.preview(new MoveSymbolCommand('cmd_preview-2', 'mod_top', 'sym_source', { x: 320, y: 220 }));
    expect(result.status).toBe('previewed');
    if (result.status !== 'previewed') return;
    expect(session.applyPreview(result.preview).status).toBe('committed');
    expect(session.state).toMatchObject({ dirty: true, undoDepth: 1, redoDepth: 0 });
    expect(session.state.document.modules.mod_top?.symbols.sym_source?.position).toEqual({ x: 320, y: 220 });
  });

  it('rejects stale preview apply without changing the newer state', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const preview = session.preview(new MoveSymbolCommand('cmd_preview-3', 'mod_top', 'sym_source', { x: 320, y: 220 }));
    expect(preview.status).toBe('previewed');
    session.execute(new MoveSymbolCommand('cmd_newer', 'mod_top', 'sym_sink', { x: 500, y: 200 }));
    const before = snapshot(session);
    if (preview.status === 'previewed') {
      expect(session.applyPreview(preview.preview)).toMatchObject({ status: 'rejected', reasons: [{ code: 'STALE_PREVIEW' }] });
    }
    expect(snapshot(session)).toEqual(before);
  });

  it('executes a successful batch atomically as one transaction', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const before = saveCadDocument(session.state.document);
    const result = session.executeBatch('cmd_batch-1', 'Move and resize source', [
      new MoveSymbolCommand('cmd_batch-move', 'mod_top', 'sym_source', { x: 240, y: 160 }),
      new ResizeSymbolCommand('cmd_batch-resize', 'mod_top', 'sym_source', { width: 140, height: 90 }),
    ]);
    expect(result.status).toBe('committed');
    expect(session.state.undoDepth).toBe(1);
    expect(session.state.document.modules.mod_top?.symbols.sym_source).toMatchObject({ position: { x: 240, y: 160 }, size: { width: 140, height: 90 } });
    session.undo();
    expect(saveCadDocument(session.state.document)).toBe(before);
  });

  it('rejects an atomic batch without partially applying earlier commands', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const before = snapshot(session);
    const result = session.executeBatch('cmd_batch-2', 'Invalid batch', [
      new MoveSymbolCommand('cmd_batch-first', 'mod_top', 'sym_source', { x: 250, y: 170 }),
      new ResizeSymbolCommand('cmd_batch-invalid', 'mod_top', 'sym_source', { width: -1, height: 90 }),
    ]);
    expect(result.status).toBe('rejected');
    expect(snapshot(session)).toEqual(before);
  });

  it('exposes a deeply frozen document so callers cannot bypass commands', () => {
    const session = new ApplicationSession(createHierarchyDocument());
    const symbol = session.state.document.modules.mod_top?.symbols.sym_source;
    expect(Object.isFrozen(session.state.document)).toBe(true);
    expect(Object.isFrozen(symbol?.position)).toBe(true);
    expect(() => { (symbol!.position as { x: number }).x = 999; }).toThrow(TypeError);
    expect(session.state.document.modules.mod_top?.symbols.sym_source?.position.x).toBe(160);
  });
});
