import { describe, expect, it } from 'vitest';
import { parseTolerant } from '../../src/core/schema/tolerantParse';

describe('parseTolerant — 正常系', () => {
  it('妥当な JSON はそのまま通り、修復も報告しない', () => {
    const r = parseTolerant('{"a":1,"b":[1,2]}');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toEqual({ a: 1, b: [1, 2] });
    expect(r.repairs).toHaveLength(0);
  });

  it('文字列内の // や /* を壊さない', () => {
    const r = parseTolerant('{"url":"https://example.com/a","glob":"/*.js"}');
    expect(r.ok && r.value).toEqual({ url: 'https://example.com/a', glob: '/*.js' });
  });

  it('エスケープされた引用符を正しく扱う', () => {
    const r = parseTolerant('{"s":"a\\"b//c"}');
    expect(r.ok && (r.value as { s: string }).s).toBe('a"b//c');
  });
});

describe('parseTolerant — 修復 (仕様書 §8)', () => {
  it('行コメントを除去する', () => {
    const r = parseTolerant('{\n  // メモ\n  "a": 1\n}');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toEqual({ a: 1 });
    expect(r.repairs.map((x) => x.kind)).toContain('comment');
  });

  it('ブロックコメントを除去する', () => {
    const r = parseTolerant('{ /* 説明 */ "a": 1 }');
    expect(r.ok && r.value).toEqual({ a: 1 });
  });

  it('末尾カンマを除去する', () => {
    const r = parseTolerant('{"a":1,"b":[1,2,],}');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toEqual({ a: 1, b: [1, 2] });
    expect(r.repairs.map((x) => x.kind)).toContain('trailing-comma');
  });

  it('閉じられていない括弧を補完する', () => {
    const r = parseTolerant('{"a":1,"b":{"c":2}');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toEqual({ a: 1, b: { c: 2 } });
    expect(r.repairs.map((x) => x.kind)).toContain('unclosed');
  });

  it('書きかけの末尾から救出する', () => {
    const r = parseTolerant('{"symbols":[{"id":"a"},{"id":"b"');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((r.value as { symbols: unknown[] }).symbols.length).toBeGreaterThanOrEqual(2);
  });

  it('修復は必ず報告される (黙って直さない)', () => {
    const r = parseTolerant('{"a":1,}');
    expect(r.ok && r.repairs.length).toBeGreaterThan(0);
  });
});

describe('parseTolerant — 失敗系', () => {
  it('どうにもならない入力は ok:false を返す', () => {
    const r = parseTolerant('これは JSON ではない');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBeTruthy();
  });

  it('空文字列は失敗する', () => {
    expect(parseTolerant('').ok).toBe(false);
  });
});
