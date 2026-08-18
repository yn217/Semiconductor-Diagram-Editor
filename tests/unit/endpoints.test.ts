import { describe, expect, it } from 'vitest';
import {
  formatEndpoint,
  parseEndpoint,
  renameInstanceInEndpoint,
  renamePortInEndpoint,
  selectWidth,
} from '../../src/core/model/endpoints';

describe('parseEndpoint (仕様書 §4.5)', () => {
  it('instanceName.portName を解析する', () => {
    const r = parseEndpoint('u_ff0.Q');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.endpoint).toMatchObject({ instance: 'u_ff0', port: 'Q' });
    expect(r.endpoint.select).toBeUndefined();
  });

  it('$self.portName を解析する', () => {
    const r = parseEndpoint('$self.DATA_IN');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.endpoint.instance).toBe('$self');
  });

  it('bit / range 添字を許可する', () => {
    const bit = parseEndpoint('u_a.D[7]');
    expect(bit.ok && bit.endpoint.select).toBe('7');
    const range = parseEndpoint('u_a.D[15:8]');
    expect(range.ok && range.endpoint.select).toBe('15:8');
    const spaced = parseEndpoint('u_a.D[15 : 8]');
    expect(spaced.ok && spaced.endpoint.select).toBe('15:8');
  });

  it('階層を貫通する表記を拒否する', () => {
    const r = parseEndpoint('u_a.u_b.port');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe('hierarchy-piercing');
    // 中間 Module を経由せよ、と伝えられているか
    expect(r.error.message).toContain('u_a');
  });

  it('ポート名の無い表記を拒否する', () => {
    const r = parseEndpoint('u_ff0');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('missing-port');
  });

  it('不正な識別子を拒否する', () => {
    expect(parseEndpoint('0bad.X').ok).toBe(false);
    expect(parseEndpoint('.X').ok).toBe(false);
    expect(parseEndpoint('').ok).toBe(false);
  });

  it('閉じていない添字を拒否する', () => {
    const r = parseEndpoint('u_a.D[7');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('bad-select');
  });

  it('前後の空白を許容する', () => {
    const r = parseEndpoint('  u_a.D  ');
    expect(r.ok && r.endpoint.instance).toBe('u_a');
  });
});

describe('formatEndpoint', () => {
  it('解析と整形が往復する', () => {
    for (const s of ['u_ff0.Q', '$self.clk_a', 'u_a.D[7]', 'u_a.D[15:8]']) {
      const r = parseEndpoint(s);
      expect(r.ok).toBe(true);
      if (r.ok) expect(formatEndpoint(r.endpoint)).toBe(s);
    }
  });
});

describe('rename (Checklist: Instance/Port rename で接続文字列を一括更新)', () => {
  it('対象インスタンスだけ差し替える', () => {
    expect(renameInstanceInEndpoint('u_ff0.Q', 'u_ff0', 'u_ff1')).toBe('u_ff1.Q');
    expect(renameInstanceInEndpoint('u_mux0.Y', 'u_ff0', 'u_ff1')).toBe('u_mux0.Y');
  });

  it('添字を保ったまま差し替える', () => {
    expect(renameInstanceInEndpoint('u_ff0.Q[15:8]', 'u_ff0', 'u_ff1')).toBe('u_ff1.Q[15:8]');
  });

  it('解析できない文字列は触らない', () => {
    expect(renameInstanceInEndpoint('u_a.u_b.port', 'u_a', 'u_x')).toBe('u_a.u_b.port');
  });

  it('ポート名はインスタンスを限定して差し替える', () => {
    expect(renamePortInEndpoint('u_ff0.Q', 'u_ff0', 'Q', 'QOUT')).toBe('u_ff0.QOUT');
    expect(renamePortInEndpoint('u_ff1.Q', 'u_ff0', 'Q', 'QOUT')).toBe('u_ff1.Q');
  });
});

describe('selectWidth', () => {
  it('添字からビット幅を求める', () => {
    expect(selectWidth(undefined)).toBeUndefined();
    expect(selectWidth('7')).toBe(1);
    expect(selectWidth('15:8')).toBe(8);
    expect(selectWidth('0:0')).toBe(1);
  });

  it('パラメータ式は数えない', () => {
    expect(selectWidth('WIDTH:0')).toBeUndefined();
  });
});
