import { describe, expect, it } from 'vitest';
import { validate } from '../../src/core/schema/validate';

describe('validate', () => {
  it('妥当な circuit を通す', () => {
    const r = validate('circuit', {
      format: 'semiconductor-circuit',
      version: '1.0',
      topModule: 'top',
      moduleDefinitions: [{ moduleName: 'top', ports: [], symbols: [], nets: [] }],
    });
    expect(r.valid).toBe(true);
  });

  it('必須プロパティ欠落を日本語で報告する', () => {
    const r = validate('circuit', { format: 'semiconductor-circuit', version: '1.0' });
    expect(r.valid).toBe(false);
    expect(r.errors.some((e) => e.message.includes('topModule'))).toBe(true);
  });

  it('端点パターン違反を検出する', () => {
    const r = validate('circuit', {
      format: 'semiconductor-circuit',
      version: '1.0',
      topModule: 'top',
      moduleDefinitions: [
        {
          moduleName: 'top',
          ports: [],
          symbols: [],
          // 階層貫通表記はスキーマの pattern でも弾かれる
          nets: [{ name: 'n', endpoints: ['u_a.u_b.port', 'u_c.X'] }],
        },
      ],
    });
    expect(r.valid).toBe(false);
    expect(r.errors.some((e) => e.keyword === 'pattern')).toBe(true);
  });

  it('$schema キーは additionalProperties 違反にしない', () => {
    // パッケージ同梱 examples が実際に持っている形
    const r = validate('user-overrides', {
      $schema: '../schemas/user-overrides.schema.json',
      format: 'semiconductor-user-overrides',
      version: '1.0',
      drawing: {},
    });
    expect(r.valid).toBe(true);
  });

  it('$schema 以外の未知キーは従来どおり報告する', () => {
    const r = validate('user-overrides', {
      format: 'semiconductor-user-overrides',
      version: '1.0',
      bogus: 1,
    });
    expect(r.valid).toBe(false);
  });
});
