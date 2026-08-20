/**
 * Markdown内のローカルリンク切れをCIで検出する (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §16.3)。
 *
 * `[text](path)` 形式のうち、http(s):// でも `#`アンカーのみでもないものを
 * ローカルファイル参照とみなし、実在するかを確認する。
 * `SPEC_IMPLEMENTATION_GAP_REVIEW.md` が `docs/10_ACCEPTANCE_TESTS.md` という
 * 存在しないファイルを参照していた実例 (§9) を再発させないための検査。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const EXCLUDED_DIRS = new Set(['node_modules', '.git', 'dist', 'test-results', 'playwright-report']);

function findMarkdownFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      out.push(...findMarkdownFiles(abs));
      continue;
    }
    if (entry.name.endsWith('.md')) out.push(abs);
  }
  return out;
}

const LINK_RE = /\[[^\]]*\]\(([^)]+)\)/g;

/** リンク先が「ローカルファイル参照」かどうか。外部URL・純アンカー・mailtoは除外する。 */
function isLocalFileLink(target: string): boolean {
  if (target === '') return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return false; // http(s):, mailto:, etc.
  if (target.startsWith('#')) return false; // 同一ファイル内アンカー
  return true;
}

interface BrokenLink {
  file: string;
  target: string;
}

function findBrokenLinks(): BrokenLink[] {
  const broken: BrokenLink[] = [];
  for (const file of findMarkdownFiles(ROOT)) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(LINK_RE)) {
      const raw = m[1]!.trim();
      if (!isLocalFileLink(raw)) continue;
      // `path#anchor` の #anchor 部分を切り離す。クエリ文字列は使われていない前提。
      const withoutAnchor = raw.split('#')[0]!;
      if (withoutAnchor === '') continue; // 元々 `foo.md#anchor` ではなく `#anchor` だったケース
      const resolved = path.resolve(path.dirname(file), decodeURIComponent(withoutAnchor));
      if (!existsSync(resolved)) {
        broken.push({ file: path.relative(ROOT, file), target: raw });
      }
    }
  }
  return broken;
}

describe('Markdown ローカルリンク (GAP_CLOSURE §16.3)', () => {
  it('リポジトリ内の .md が参照するローカルファイルは実在する', () => {
    const broken = findBrokenLinks();
    expect(
      broken,
      broken.map((b) => `${b.file} -> ${b.target}`).join('\n'),
    ).toEqual([]);
  });

  it('findMarkdownFiles が少なくともルートの主要文書を見つける (テスト自体の健全性確認)', () => {
    const files = findMarkdownFiles(ROOT).map((f) => path.relative(ROOT, f));
    expect(files).toContain('README.md');
    expect(statSync(path.join(ROOT, 'README.md')).isFile()).toBe(true);
  });
});
