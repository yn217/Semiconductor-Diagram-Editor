// @vitest-environment jsdom
/**
 * R6: useDiagramLayout の positionalEditRef 挙動を検証する。
 *
 * drag/resize commit (positionalEditRef.current === true) のときは ELK
 * (layoutDiagramWithElk) を一切呼ばず、base (決定論的な naive レイアウト) を
 * そのまま採用することを確認する。それ以外の編集では通常通り ELK が呼ばれる
 * 通常のdocument変更でもELKを自動起動しないことを確認する。
 *
 * @see R6_INTERACTION_SEPARATION_DESIGN.md
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

import type { FileReader } from '../../src/core/document/load';
import { loadProject } from '../../src/core/document/load';
import { registerBuiltinSymbols } from '../../src/core/symbols/defs';
import { createPortProvider } from '../../src/core/symbols/registry';
import { DEFAULT_SYMBOL_STYLE } from '../../src/core/symbols/style';

registerBuiltinSymbols();

// layoutDiagramWithElk を spy しつつ、実装は素通しにする (jsdom に Worker が
// なくても layoutDiagramWithElk 自体が呼ばれたかどうかだけを検証したいため)。
vi.mock('../../src/core/layout/layout', async () => {
  const actual = await vi.importActual<typeof import('../../src/core/layout/layout')>(
    '../../src/core/layout/layout',
  );
  return {
    ...actual,
    layoutDiagramWithElk: vi.fn(actual.layoutDiagramWithElk),
  };
});

const ROOT = process.cwd();
const read: FileReader = (p) => readFile(path.join(ROOT, p), 'utf8');
const PROJECT = 'examples/project.json';

describe('useDiagramLayout: R6 positionalEditRef', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips layoutDiagramWithElk (ELK) entirely when positionalEditRef.current is true', async () => {
    const { useDiagramLayout } = await import('../../src/ui/useDiagramLayout');
    const layoutModule = await import('../../src/core/layout/layout');

    const loaded = await loadProject(PROJECT, read, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });

    const positionalEditRef = { current: true };
    const { result } = renderHook(() => useDiagramLayout(loaded, {}, positionalEditRef));

    // Give any effects a chance to run.
    await waitFor(() => {
      expect(result.current?.layout).toBeDefined();
    });

    expect(layoutModule.layoutDiagramWithElk).not.toHaveBeenCalled();
    // The flag must be consumed (reset to false) after being read.
    expect(positionalEditRef.current).toBe(false);
    // base is used as-is; refined stays false.
    expect(result.current?.refined).toBe(false);
  });

  it('does not call layoutDiagramWithElk when positionalEditRef is not set', async () => {
    const { useDiagramLayout } = await import('../../src/ui/useDiagramLayout');
    const layoutModule = await import('../../src/core/layout/layout');

    const loaded = await loadProject(PROJECT, read, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });

    renderHook(() => useDiagramLayout(loaded, {}));

    await waitFor(() => expect(layoutModule.layoutDiagramWithElk).not.toHaveBeenCalled());
  });

  it('does not call layoutDiagramWithElk when positionalEditRef.current is false', async () => {
    const { useDiagramLayout } = await import('../../src/ui/useDiagramLayout');
    const layoutModule = await import('../../src/core/layout/layout');

    const loaded = await loadProject(PROJECT, read, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });

    const positionalEditRef = { current: false };
    renderHook(() => useDiagramLayout(loaded, {}, positionalEditRef));

    await waitFor(() => expect(layoutModule.layoutDiagramWithElk).not.toHaveBeenCalled());
  });

  it('runs ELK only after the explicit runAutoLayout command', async () => {
    const { useDiagramLayout } = await import('../../src/ui/useDiagramLayout');
    const layoutModule = await import('../../src/core/layout/layout');
    const loaded = await loadProject(PROJECT, read, {
      portProvider: createPortProvider(DEFAULT_SYMBOL_STYLE),
    });

    const { result } = renderHook(() => useDiagramLayout(loaded, {}));
    await waitFor(() => expect(result.current?.layout).toBeDefined());
    expect(layoutModule.layoutDiagramWithElk).not.toHaveBeenCalled();

    result.current?.runAutoLayout();
    await waitFor(() => expect(layoutModule.layoutDiagramWithElk).toHaveBeenCalledTimes(1));
  });
});
