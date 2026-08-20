/**
 * 入力プロファイルと viewBox 操作の検証 (仕様書 §11)。
 *
 * Checklist の「操作」節を1項目ずつ確かめる。特に
 * 「Text 入力中に単キー Shortcut を奪わない」は明示的に検証する。
 */

// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { renderHook, act } from '@testing-library/react';

import type { LayoutNode } from '../../src/core/layout/types';
import { useCanvasInteraction } from '../../src/interaction/useCanvasInteraction';

import {
  buildProfile,
  hasHardModifier,
  isTextEntryTarget,
  normalizeBinding,
  normalizeKeyEvent,
  normalizeMouseEvent,
  resolveKeyCommand,
  resolveMouseCommand,
} from '../../src/interaction/bindings';
import {
  clientToModel,
  directionalZoom,
  fitTo,
  panBy,
  unionRects,
  zoomIn,
  zoomOut,
  type Viewport,
} from '../../src/interaction/viewport';
import {
  canRedo,
  canUndo,
  EMPTY_HISTORY,
  pushHistory,
  redo,
  undo,
} from '../../src/state/history';
import { BUILTIN_DRAWING_DEFAULTS } from '../../src/core/document/builtinDefaults';

const VERDI = BUILTIN_DRAWING_DEFAULTS.inputProfile;

function key(k: string, mods: Partial<Record<'ctrl' | 'alt' | 'shift' | 'meta', boolean>> = {}) {
  return {
    key: k,
    ctrlKey: mods.ctrl ?? false,
    altKey: mods.alt ?? false,
    shiftKey: mods.shift ?? false,
    metaKey: mods.meta ?? false,
  };
}

describe('割当の正規化', () => {
  it('修飾子付きの表記を揃える', () => {
    expect(normalizeBinding('Shift+z')).toBe('shift+z');
    expect(normalizeBinding('Ctrl+f')).toBe('ctrl+f');
    expect(normalizeBinding('control+F')).toBe('ctrl+f');
  });

  it('修飾子を伴わない大文字は Shift 付きとみなす', () => {
    expect(normalizeBinding('F')).toBe('shift+f');
    expect(normalizeBinding('H')).toBe('shift+h');
  });

  it('他の修飾子があるときは大文字を Shift 扱いしない', () => {
    // Ctrl+F は Ctrl を押しながら f。Shift は要求しない
    expect(normalizeBinding('Ctrl+F')).toBe('ctrl+f');
  });

  it('小文字はそのまま', () => {
    expect(normalizeBinding('z')).toBe('z');
    expect(normalizeBinding('f')).toBe('f');
  });

  it('特殊キーを小文字化する', () => {
    expect(normalizeBinding('Escape')).toBe('escape');
  });

  it('区切り文字と同じ "+" をキーとして扱える', () => {
    expect(normalizeBinding('+')).toBe('+');
    expect(normalizeBinding('Ctrl++')).toBe('ctrl++');
    expect(normalizeBinding('-')).toBe('-');
  });

  it('空文字は割当にならない', () => {
    expect(normalizeBinding('')).toBe('');
    expect(normalizeBinding('   ')).toBe('');
  });

  it('イベントと割当が同じ正規形になる', () => {
    // Shift を押しながら z を叩くと key は 'Z' になる
    expect(normalizeKeyEvent(key('Z', { shift: true }))).toBe(normalizeBinding('Shift+z'));
    expect(normalizeKeyEvent(key('F', { shift: true }))).toBe(normalizeBinding('F'));
    expect(normalizeKeyEvent(key('f', { ctrl: true }))).toBe(normalizeBinding('Ctrl+F'));
    expect(normalizeKeyEvent(key('Escape'))).toBe(normalizeBinding('Escape'));
  });

  it('マウス操作も同じ規則で揃う', () => {
    expect(normalizeMouseEvent('wheel', key(''))).toBe('wheel');
    expect(normalizeMouseEvent('wheel', key('', { shift: true }))).toBe('shift+wheel');
    expect(normalizeMouseEvent('wheel', key('', { ctrl: true }))).toBe('ctrl+wheel');
    expect(normalizeMouseEvent('middleDrag', key(''))).toBe('middledrag');
  });
});

describe('Verdi Schematic プロファイル (Checklist: 操作)', () => {
  const profile = buildProfile(VERDI);

  it.each([
    ['Shift+z で Zoom In', key('Z', { shift: true }), 'view.zoomIn'],
    ['z で Zoom Out', key('z'), 'view.zoomOut'],
    ['f で Fit All', key('f'), 'view.fitAll'],
    ['F で Fit All', key('F', { shift: true }), 'view.fitAll'],
    ['Ctrl+F で Fit Selection', key('f', { ctrl: true }), 'view.fitSelection'],
    ['H で Hand', key('h'), 'tool.hand'],
    ['Esc で Select へ復帰', key('Escape'), 'tool.cancel'],
  ])('%s', (_name, event, expected) => {
    expect(resolveKeyCommand(profile, event)).toBe(expected);
  });

  it('Wheel で縦 Scroll、Shift+Wheel で横 Scroll', () => {
    expect(resolveMouseCommand(profile, 'wheel', key(''))).toBe('view.scrollVertical');
    expect(resolveMouseCommand(profile, 'wheel', key('', { shift: true }))).toBe(
      'view.scrollHorizontal',
    );
  });

  it('Ctrl+Wheel で Dynamic Zoom', () => {
    expect(resolveMouseCommand(profile, 'wheel', key('', { ctrl: true }))).toBe('view.dynamicZoom');
  });

  it('中ボタンドラッグで Pan', () => {
    expect(resolveMouseCommand(profile, 'middleDrag', key(''))).toBe('view.pan');
  });

  it('割当の無いキーは何も起こさない', () => {
    expect(resolveKeyCommand(profile, key('q'))).toBeUndefined();
  });

  it('プロファイルを差し替えると操作系ごと変わる', () => {
    const custom = buildProfile({ name: 'custom', keyboard: { '+': 'view.zoomIn', '-': 'view.zoomOut' } });
    expect(resolveKeyCommand(custom, key('+'))).toBe('view.zoomIn');
    // Verdi の割当は効かなくなる
    expect(resolveKeyCommand(custom, key('Z', { shift: true }))).toBeUndefined();
  });
});

describe('テキスト入力中の扱い (Checklist 明記項目)', () => {
  const profile = buildProfile(VERDI);

  /** DOM 無しで要素を模す。 */
  const fakeElement = (tag: string, attrs: Record<string, string> = {}) =>
    ({
      tagName: tag.toUpperCase(),
      getAttribute: (n: string) => attrs[n] ?? null,
      closest: () => null,
    }) as unknown as Element;

  it('input / textarea / select を入力欄と判定する', () => {
    expect(isTextEntryTarget(fakeElement('input'))).toBe(true);
    expect(isTextEntryTarget(fakeElement('textarea'))).toBe(true);
    expect(isTextEntryTarget(fakeElement('select'))).toBe(true);
    expect(isTextEntryTarget(fakeElement('svg'))).toBe(false);
    expect(isTextEntryTarget(null)).toBe(false);
  });

  it('contenteditable と role=textbox も入力欄とみなす', () => {
    expect(isTextEntryTarget(fakeElement('div', { contenteditable: 'true' }))).toBe(true);
    expect(isTextEntryTarget(fakeElement('div', { role: 'textbox' }))).toBe(true);
  });

  it('入力中は単キーショートカットを奪わない', () => {
    const input = fakeElement('input');
    // "z" は本来 Zoom Out だが、入力中は文字入力を優先する
    expect(resolveKeyCommand(profile, { ...key('z'), target: input })).toBeUndefined();
    expect(resolveKeyCommand(profile, { ...key('f'), target: input })).toBeUndefined();
    expect(resolveKeyCommand(profile, { ...key('Z', { shift: true }), target: input })).toBeUndefined();
  });

  it('入力中でも Ctrl 付きの割当は通す', () => {
    const input = fakeElement('input');
    expect(resolveKeyCommand(profile, { ...key('f', { ctrl: true }), target: input })).toBe(
      'view.fitSelection',
    );
  });

  it('Canvas 上では単キーが効く', () => {
    const canvas = fakeElement('svg');
    expect(resolveKeyCommand(profile, { ...key('z'), target: canvas })).toBe('view.zoomOut');
  });

  it('hasHardModifier が Shift のみを「硬い修飾子」に数えない', () => {
    expect(hasHardModifier('shift+z')).toBe(false);
    expect(hasHardModifier('ctrl+f')).toBe(true);
    expect(hasHardModifier('alt+x')).toBe(true);
    expect(hasHardModifier('z')).toBe(false);
  });
});

describe('viewBox 操作', () => {
  const base: Viewport = { x: 0, y: 0, w: 100, h: 100 };

  it('Zoom In で表示範囲が狭まり、中心が動かない', () => {
    const z = zoomIn(base);
    expect(z.w).toBeLessThan(base.w);
    expect(z.x + z.w / 2).toBeCloseTo(base.x + base.w / 2);
    expect(z.y + z.h / 2).toBeCloseTo(base.y + base.h / 2);
  });

  it('Zoom Out で表示範囲が広がる', () => {
    expect(zoomOut(base).w).toBeGreaterThan(base.w);
  });

  it('Zoom In と Zoom Out が往復する', () => {
    const back = zoomOut(zoomIn(base));
    expect(back.w).toBeCloseTo(base.w);
    expect(back.x).toBeCloseTo(base.x);
  });

  it('アンカー指定でその点が動かない', () => {
    const anchor = { x: 20, y: 80 };
    const z = zoomIn(base, anchor);

    // アンカーの相対位置が保たれる = 画面上で同じ場所に見える
    expect((anchor.x - z.x) / z.w).toBeCloseTo((anchor.x - base.x) / base.w);
    expect((anchor.y - z.y) / z.h).toBeCloseTo((anchor.y - base.y) / base.h);
  });

  it('極端な倍率でも破綻しない', () => {
    let v = base;
    for (let i = 0; i < 200; i++) v = zoomIn(v);
    expect(Number.isFinite(v.w)).toBe(true);
    expect(v.w).toBeGreaterThan(0);

    for (let i = 0; i < 400; i++) v = zoomOut(v);
    expect(Number.isFinite(v.w)).toBe(true);
  });

  it('Pan は倍率を変えない', () => {
    const p = panBy(base, 30, -10);
    expect(p.w).toBe(base.w);
    expect(p.h).toBe(base.h);
    expect(p.x).toBe(30);
    expect(p.y).toBe(-10);
  });

  it('Fit All は対象を包含する', () => {
    const rect = { x: 10, y: 20, w: 300, h: 100 };
    const v = fitTo(rect, { w: 800, h: 600 });

    expect(v.x).toBeLessThanOrEqual(rect.x);
    expect(v.y).toBeLessThanOrEqual(rect.y);
    expect(v.x + v.w).toBeGreaterThanOrEqual(rect.x + rect.w);
    expect(v.y + v.h).toBeGreaterThanOrEqual(rect.y + rect.h);
  });

  it('Fit All が表示領域の縦横比に合わせる', () => {
    const v = fitTo({ x: 0, y: 0, w: 300, h: 100 }, { w: 800, h: 400 });
    expect(v.w / v.h).toBeCloseTo(2, 1);
  });

  it('Fit Selection は選択の外接矩形を使う', () => {
    const rects = [
      { x: 0, y: 0, w: 10, h: 10 },
      { x: 90, y: 40, w: 10, h: 10 },
    ];
    expect(unionRects(rects)).toEqual({ x: 0, y: 0, w: 100, h: 50 });
    expect(unionRects([])).toBeUndefined();
  });

  it('Directional Zoom Area は左→右を拡大、右→左を矩形サイズに応じて縮小する', () => {
    const current: Viewport = { x: 0, y: 0, w: 1000, h: 800 };
    const rect = { x: 250, y: 200, w: 500, h: 400 };
    const zoomInViewport = directionalZoom(current, rect, { w: 1000, h: 800 }, 'in');
    const zoomOutViewport = directionalZoom(current, rect, { w: 1000, h: 800 }, 'out');
    expect(zoomInViewport.w).toBeLessThan(current.w);
    expect(zoomOutViewport.w).toBeCloseTo(2000, 0);
    expect(zoomOutViewport.x + zoomOutViewport.w / 2).toBeCloseTo(rect.x + rect.w / 2, 5);
    expect(zoomOutViewport.y + zoomOutViewport.h / 2).toBeCloseTo(rect.y + rect.h / 2, 5);
  });

  it('画面座標をモデル座標へ変換できる', () => {
    const v: Viewport = { x: 0, y: 0, w: 100, h: 100 };
    const bounds = { left: 0, top: 0, width: 200, height: 200 };

    // 中央を指せばモデルの中央
    expect(clientToModel(v, bounds, 100, 100)).toEqual({ x: 50, y: 50 });
    expect(clientToModel(v, bounds, 0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('縦横比が違っても中央合わせで変換する', () => {
    const v: Viewport = { x: 0, y: 0, w: 100, h: 100 };
    // 横長の領域。左右に余白ができる
    const p = clientToModel(v, { left: 0, top: 0, width: 400, height: 200 }, 200, 100);
    expect(p.x).toBeCloseTo(50);
    expect(p.y).toBeCloseTo(50);
  });
});

describe('Undo / Redo', () => {
  /** 履歴が載せるのは編集可能レイヤ一式。区別が付けばよいので v で印を付ける。 */
  const ov = (v: number) => ({
    circuit: undefined,
    drawingDefaults: undefined,
    overrides: { format: 'semiconductor-user-overrides', version: '1.0', v } as never,
    fileOverlay: {},
  });

  it('空の履歴では何も戻せない', () => {
    expect(canUndo(EMPTY_HISTORY)).toBe(false);
    expect(canRedo(EMPTY_HISTORY)).toBe(false);
    expect(undo(EMPTY_HISTORY)).toBeUndefined();
    expect(redo(EMPTY_HISTORY)).toBeUndefined();
  });

  it('操作を戻すと直前の状態に戻る', () => {
    const h = pushHistory(EMPTY_HISTORY, { label: '移動', before: ov(1), after: ov(2) });
    const r = undo(h)!;

    expect(r.layers).toEqual(ov(1));
    expect(r.label).toBe('移動');
    expect(canRedo(r.history)).toBe(true);
  });

  it('戻してからやり直すと元へ戻る', () => {
    const h = pushHistory(EMPTY_HISTORY, { label: '移動', before: ov(1), after: ov(2) });
    const back = undo(h)!;
    const forward = redo(back.history)!;

    expect(forward.layers).toEqual(ov(2));
    expect(canUndo(forward.history)).toBe(true);
    expect(canRedo(forward.history)).toBe(false);
  });

  it('複数手を順に戻せる', () => {
    let h = pushHistory(EMPTY_HISTORY, { label: 'A', before: ov(1), after: ov(2) });
    h = pushHistory(h, { label: 'B', before: ov(2), after: ov(3) });

    const first = undo(h)!;
    expect(first.layers).toEqual(ov(2));
    const second = undo(first.history)!;
    expect(second.layers).toEqual(ov(1));
  });

  it('新しい操作をすると redo を捨てる', () => {
    const h = pushHistory(EMPTY_HISTORY, { label: 'A', before: ov(1), after: ov(2) });
    const back = undo(h)!;
    const next = pushHistory(back.history, { label: 'C', before: ov(1), after: ov(9) });

    expect(canRedo(next)).toBe(false);
  });

  it('同じ mergeKey の連続操作を1手にまとめる', () => {
    const t = 1_000_000;
    let h = pushHistory(EMPTY_HISTORY, { label: 'ドラッグ', before: ov(1), after: ov(2), mergeKey: 'drag:a' }, t);
    h = pushHistory(h, { label: 'ドラッグ', before: ov(2), after: ov(3), mergeKey: 'drag:a' }, t + 100);
    h = pushHistory(h, { label: 'ドラッグ', before: ov(3), after: ov(4), mergeKey: 'drag:a' }, t + 200);

    expect(h.past).toHaveLength(1);
    // 1回戻すとドラッグ開始前へ一気に戻る
    expect(undo(h)!.layers).toEqual(ov(1));
  });

  it('時間が空けば別の手として積む', () => {
    const t = 1_000_000;
    let h = pushHistory(EMPTY_HISTORY, { label: 'ドラッグ', before: ov(1), after: ov(2), mergeKey: 'drag:a' }, t);
    h = pushHistory(h, { label: 'ドラッグ', before: ov(2), after: ov(3), mergeKey: 'drag:a' }, t + 5000);

    expect(h.past).toHaveLength(2);
  });

  it('mergeKey が違えば別の手として積む', () => {
    const t = 1_000_000;
    let h = pushHistory(EMPTY_HISTORY, { label: 'A', before: ov(1), after: ov(2), mergeKey: 'drag:a' }, t);
    h = pushHistory(h, { label: 'B', before: ov(2), after: ov(3), mergeKey: 'drag:b' }, t + 10);

    expect(h.past).toHaveLength(2);
  });

  it('履歴が無制限に伸びない', () => {
    let h = EMPTY_HISTORY;
    for (let i = 0; i < 500; i++) {
      h = pushHistory(h, { label: `x${i}`, before: ov(i), after: ov(i + 1) }, i * 10_000);
    }
    expect(h.past.length).toBeLessThanOrEqual(200);
  });
});

describe('シンボルドラッグのプレビュー動作', () => {
  /**
   * ドラッグ移動時、ドキュメント状態は pointermove では変更されず、
   * pointerup でのみ確定されることを検証 (仕様書 phase 12)。
   *
   * 実際のフック動作を駆動するテスト。React Testing Library の renderHook + act で、
   * 本物のハンドラを呼び出し、dragPreview 状態変化と onMoveSymbols コールバック
   * の呼び出しを検証する。
   */

  /**
   * Mock SVG Element for testing. Provides getBoundingClientRect and pointer capture methods.
   */
  function createMockSvgElement() {
    return {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        right: 500,
        bottom: 500,
        width: 500,
        height: 500,
        x: 0,
        y: 0,
      }),
      focus: vi.fn(),
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn(),
    };
  }

  /**
   * React synthetic event を作成するヘルパー。
   * 実際のイベントプロパティを持つオブジェクトを返す。
   */
  function createPointerEvent(
    clientX: number,
    clientY: number,
    pointerId: number,
    button: number = 0,
    buttons: number = button ? 1 : 0,
  ): React.PointerEvent {
    const mockElement = createMockSvgElement();
    return {
      clientX,
      clientY,
      pointerId,
      button,
      buttons,
      currentTarget: mockElement as any,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.PointerEvent;
  }

  function createKeyEvent(key: string): React.KeyboardEvent {
    return {
      key,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      target: {} as any,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as React.KeyboardEvent;
  }

  // Simple verification that the hook initializes
  it('Hook initializes with correct tool and returns handlers', () => {
    const options = {
      profile: VERDI,
      contentRect: { x: 0, y: 0, w: 500, h: 500 },
      selectionRects: [],
      undo: vi.fn(),
      redo: vi.fn(),
      clearSelection: vi.fn(),
      flat: [] as LayoutNode[],
      selection: new Set<string>(),
      onSelectionReplace: vi.fn(),
      onMoveSymbols: vi.fn(),
      onResizeSymbol: vi.fn(),
    };

    const { result } = renderHook(() => useCanvasInteraction(options));

    expect(result.current.tool).toBe('select');
    expect(result.current.handlers).toBeDefined();
    expect(result.current.dragPreview).toBeUndefined();
  });


  // ===== Scenario 1: Normal drag commits once on pointerup =====
  it('Scenario 1 - Normal drag: pointermove updates dragPreview, pointerup commits once', () => {
    // Setup: Single symbol positioned at origin
    // 部分的な mock: hitTest/drag が実際に読むフィールド (id/rect/ports) だけ与える
    const layoutNode1 = {
      id: 'sym1',
      rect: { x: 0, y: 0, w: 100, h: 100 },
      ports: new Map(),
    } as unknown as LayoutNode;

    const onMoveSymbols = vi.fn();
    const onResizeSymbol = vi.fn();
    const onSelectionReplace = vi.fn();

    // Viewport and canvas dimensions sized 1:1 for simpler math
    const options = {
      profile: VERDI,
      contentRect: { x: 0, y: 0, w: 500, h: 500 },
      selectionRects: [],
      undo: vi.fn(),
      redo: vi.fn(),
      clearSelection: vi.fn(),
      flat: [layoutNode1],
      selection: new Set(['sym1']),
      onSelectionReplace,
      onMoveSymbols,
      onResizeSymbol,
    };

    const { result } = renderHook(() => useCanvasInteraction(options));

    // Setup SVG element with proper DOMRect-like mock
    // Canvas 500x500 pixels displays model 500x500
    const mockSvgElement = {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        right: 500,
        bottom: 500,
        width: 500,
        height: 500,
        x: 0,
        y: 0,
      }),
      focus: () => {},
      setPointerCapture: () => {},
      releasePointerCapture: () => {},
    };

    act(() => {
      result.current.handlers.ref(mockSvgElement as unknown as SVGSVGElement);
    });

    // Act: pointerdown on sym1's CENTER (50,50) — a corner point like (10,10) falls
    // within HANDLE_HIT_PX of the "nw" resize handle (rect corner at 0,0), which makes
    // onPointerDown grab a resize-handle drag instead of a move-drag, and resize drags
    // never populate `dragPreview`. Using the rect's center avoids every handle safely.
    const pointerDownEvent = createPointerEvent(50, 50, 1, 0, 0);

    act(() => {
      result.current.handlers.onPointerDown(pointerDownEvent);
    });

    // Assert: No dragPreview yet (movement threshold not met, drag just initiated)
    expect(result.current.dragPreview).toBeUndefined();
    expect(onMoveSymbols).not.toHaveBeenCalled();

    // Act: pointermove to (60, 60) = 10px delta, exceeds DRAG_THRESHOLD_PX (4px)
    const pointerMoveEvent1 = createPointerEvent(60, 60, 1, 0, 1);

    act(() => {
      result.current.handlers.onPointerMove(pointerMoveEvent1);
    });

    // Assert: dragPreview is now set, but onMoveSymbols NOT called yet
    expect(result.current.dragPreview).toBeDefined();
    expect(result.current.dragPreview?.offsets.get('sym1')).toBeDefined();
    expect(onMoveSymbols).not.toHaveBeenCalled();

    const previewOffsetAfterFirstMove = result.current.dragPreview?.offsets.get('sym1');

    // Act: Another pointermove to (70, 70) = further movement
    const pointerMoveEvent2 = createPointerEvent(70, 70, 1, 0, 1);

    act(() => {
      result.current.handlers.onPointerMove(pointerMoveEvent2);
    });

    // Assert: dragPreview is updated, but still no onMoveSymbols call
    expect(result.current.dragPreview).toBeDefined();
    expect(onMoveSymbols).not.toHaveBeenCalled();

    // The offset should have changed (we moved further)
    const previewOffsetAfterSecondMove = result.current.dragPreview?.offsets.get('sym1');
    expect(previewOffsetAfterSecondMove).not.toEqual(previewOffsetAfterFirstMove);

    // Act: pointerup to finalize the drag
    const pointerUpEvent = createPointerEvent(70, 70, 1, 0, 0);

    act(() => {
      result.current.handlers.onPointerUp(pointerUpEvent);
    });

    // Assert: onMoveSymbols is called EXACTLY ONCE with final position
    expect(onMoveSymbols).toHaveBeenCalledTimes(1);
    const updates = onMoveSymbols.mock.calls[0]![0];
    expect(updates).toHaveLength(1);
    expect(updates[0].id).toBe('sym1');
    // Final position should be defined
    expect(updates[0].x).toBeDefined();
    expect(updates[0].y).toBeDefined();

    // Assert: dragPreview is cleared after pointerup
    expect(result.current.dragPreview).toBeUndefined();
  });

  // ===== Scenario 2: Escape cancel discards preview without mutation =====
  it('Scenario 2: Escape キー cancel で dragPreview クリア、onMoveSymbols は呼ばれない', () => {
    // 部分的な mock: hitTest/drag が実際に読むフィールド (id/rect/ports) だけ与える
    const layoutNode1 = {
      id: 'sym1',
      rect: { x: 0, y: 0, w: 100, h: 100 },
      ports: new Map(),
    } as unknown as LayoutNode;

    const onMoveSymbols = vi.fn();
    const onResizeSymbol = vi.fn();
    const onSelectionReplace = vi.fn();
    const clearSelection = vi.fn();

    const options = {
      profile: VERDI,
      contentRect: { x: 0, y: 0, w: 500, h: 500 },
      selectionRects: [],
      undo: vi.fn(),
      redo: vi.fn(),
      clearSelection,
      flat: [layoutNode1],
      selection: new Set(['sym1']),
      onSelectionReplace,
      onMoveSymbols,
      onResizeSymbol,
    };

    const { result } = renderHook(() => useCanvasInteraction(options));

    // Setup SVG element with proper DOMRect-like mock
    const mockSvgElement = {
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        right: 500,
        bottom: 500,
        width: 500,
        height: 500,
        x: 0,
        y: 0,
      }),
      focus: () => {},
      setPointerCapture: () => {},
      releasePointerCapture: () => {},
    };

    act(() => {
      result.current.handlers.ref(mockSvgElement as unknown as SVGSVGElement);
    });

    // Act: pointerdown to start drag, at sym1's CENTER (50,50) — see Scenario 1's
    // comment: a corner point like (10,10) grabs the "nw" resize handle instead.
    const pointerDownEvent = createPointerEvent(50, 50, 1, 0, 0);

    act(() => {
      result.current.handlers.onPointerDown(pointerDownEvent);
    });

    // Act: pointermove to trigger dragPreview (move to 60,60 = 10px delta)
    const pointerMoveEvent = createPointerEvent(60, 60, 1, 0, 1);

    act(() => {
      result.current.handlers.onPointerMove(pointerMoveEvent);
    });

    // Assert: dragPreview is active before cancel
    expect(result.current.dragPreview).toBeDefined();
    expect(result.current.dragPreview?.offsets.size).toBe(1);
    expect(onMoveSymbols).not.toHaveBeenCalled();

    // Act: Escape key to cancel drag
    // The hook maps Escape to 'tool.cancel' command, which calls cancelDrag()
    const escapeEvent = createKeyEvent('Escape');

    act(() => {
      result.current.handlers.onKeyDown(escapeEvent);
    });

    // Assert: dragPreview is fully cleared after cancel
    expect(result.current.dragPreview).toBeUndefined();

    // Assert: onMoveSymbols was NEVER called (cancel discards without mutation)
    expect(onMoveSymbols).not.toHaveBeenCalled();

    // Assert: clearSelection was called (tool.cancel clears selection too)
    expect(clearSelection).toHaveBeenCalled();
  });
});
