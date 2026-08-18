/**
 * 図形 ⇄ JSON の対応付けユーティリティの検証。
 */

import { describe, expect, it } from 'vitest';
import { locateAllInSource, locateInSource } from '../../src/core/io/sourceLocate';

const SAMPLE = `{
  "moduleDefinitions": [
    {
      "moduleName": "top",
      "symbols": [
        { "id": "ff-001", "type": "ff", "instanceName": "u_ff0" },
        {
          "id": "mux-001",
          "type": "mux",
          "instanceName": "u_mux0"
        }
      ],
      "nets": [
        { "name": "clk", "endpoints": ["$self.clk", "u_ff0.CLK"] }
      ]
    }
  ]
}`;

describe('locateInSource', () => {
  it('1行のオブジェクトの範囲を返す', () => {
    const r = locateInSource(SAMPLE, { key: 'id', value: 'ff-001' })!;
    expect(r).toBeDefined();
    const lines = SAMPLE.split('\n');
    const extracted = lines
      .slice(r.startLine - 1, r.endLine)
      .join('\n')
      .slice(r.startColumn - 1);
    expect(extracted.startsWith('{')).toBe(true);
    expect(extracted).toContain('ff-001');
  });

  it('複数行に渡るオブジェクトの範囲を返す', () => {
    const r = locateInSource(SAMPLE, { key: 'id', value: 'mux-001' })!;
    expect(r.startLine).toBeLessThan(r.endLine);
    const lines = SAMPLE.split('\n');
    const block = lines.slice(r.startLine - 1, r.endLine).join('\n');
    expect(block).toContain('mux-001');
    expect(block).toContain('u_mux0');
    expect(block.trim().startsWith('{')).toBe(true);
    expect(block.trim().endsWith('}')).toBe(true);
  });

  it('name キーでも検索できる', () => {
    const r = locateInSource(SAMPLE, { key: 'name', value: 'clk' })!;
    expect(r).toBeDefined();
  });

  it('moduleName キーでも検索できる', () => {
    const r = locateInSource(SAMPLE, { key: 'moduleName', value: 'top' })!;
    expect(r).toBeDefined();
    const lines = SAMPLE.split('\n');
    const block = lines.slice(r.startLine - 1, r.endLine).join('\n');
    // moduleName を含むオブジェクト全体 (moduleDefinitions[0]) が取れている
    expect(block).toContain('symbols');
  });

  it('見つからなければ undefined', () => {
    expect(locateInSource(SAMPLE, { key: 'id', value: 'nope' })).toBeUndefined();
  });

  it('特殊文字を含む値でも安全に検索する', () => {
    const text = `{ "id": "a.b[0]" }`;
    expect(() => locateInSource(text, { key: 'id', value: 'a.b[0]' })).not.toThrow();
  });
});

describe('locateAllInSource', () => {
  it('同名が複数あれば全件返す', () => {
    const text = `{
  "a": [{ "instanceName": "u_x" }, { "instanceName": "u_x" }]
}`;
    const results = locateAllInSource(text, { key: 'instanceName', value: 'u_x' });
    expect(results).toHaveLength(2);
  });
});
