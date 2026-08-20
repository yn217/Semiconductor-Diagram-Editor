/**
 * Golden manifest (`tests/golden/manifest.json`) の検証 (GAP_CLOSURE §8.2)。
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import manifestJson from '../golden/manifest.json';
import { validateGoldenManifest, type GoldenManifest } from '../golden/manifestSchema';

const manifest = manifestJson as GoldenManifest;
const GOLDEN_DIR = path.resolve(process.cwd(), 'tests/golden');

describe('Golden manifest (GAP_CLOSURE §8.2)', () => {
  it('現在の manifest.json は構造的に妥当', () => {
    const issues = validateGoldenManifest(manifest, (rel) => existsSync(path.join(GOLDEN_DIR, rel)));
    expect(issues).toEqual([]);
  });

  it('approvedBy が空文字のまま status: approved にはできない', () => {
    const bad: GoldenManifest = {
      version: 1,
      entries: [
        {
          id: 'x',
          source: 'generated',
          specVersion: '1.0',
          svg: 'symbols/does-not-matter.svg',
          states: ['normal'],
          themes: ['light'],
          status: 'approved',
          approvedBy: '',
          approvedAt: '',
        },
      ],
    };
    const issues = validateGoldenManifest(bad);
    expect(issues.map((i) => i.message)).toEqual(
      expect.arrayContaining([expect.stringContaining('approvedBy が空文字'), expect.stringContaining('approvedAt が空文字')]),
    );
  });

  it('id の重複を検出する', () => {
    const dup: GoldenManifest = {
      version: 1,
      entries: [
        { id: 'a', source: 'g', specVersion: '1.0', svg: 's.svg', states: ['normal'], themes: ['light'], status: 'draft', approvedBy: '', approvedAt: '' },
        { id: 'a', source: 'g', specVersion: '1.0', svg: 's.svg', states: ['normal'], themes: ['light'], status: 'draft', approvedBy: '', approvedAt: '' },
      ],
    };
    const issues = validateGoldenManifest(dup);
    expect(issues.some((i) => i.message.includes('重複'))).toBe(true);
  });

  it('不明な status を検出する', () => {
    const bad: GoldenManifest = {
      version: 1,
      entries: [
        { id: 'a', source: 'g', specVersion: '1.0', svg: 's.svg', states: ['normal'], themes: ['light'], status: 'unknown' as never, approvedBy: '', approvedAt: '' },
      ],
    };
    const issues = validateGoldenManifest(bad);
    expect(issues.some((i) => i.message.includes('unknown'))).toBe(true);
  });

  it('存在しない svg 参照を検出する (svgExists を渡した場合)', () => {
    const bad: GoldenManifest = {
      version: 1,
      entries: [
        { id: 'a', source: 'g', specVersion: '1.0', svg: 'symbols/does-not-exist.svg', states: ['normal'], themes: ['light'], status: 'draft', approvedBy: '', approvedAt: '' },
      ],
    };
    const issues = validateGoldenManifest(bad, () => false);
    expect(issues.some((i) => i.message.includes('見つからない'))).toBe(true);
  });

  it('現在は必須6記号のうち承認済みが0件 (VQ-2 Golden承認待ち)', () => {
    const approved = manifest.entries.filter((e) => e.status === 'approved');
    expect(approved).toHaveLength(0);
  });
});
