/**
 * Golden manifest (`tests/golden/manifest.json`) の検証。
 *
 * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §8.2:
 *   「`approvedBy` を空文字のままapprovedにできないvalidatorを用意する」
 *   「生成AIが出した候補をGoldenへ直接登録せず、人がSVGとブラウザー表示を
 *    確認してapprovedへ変更する」
 *
 * ここは純粋な検証ロジックだけを持つ (fs アクセスは呼び出し側の責務)。
 * アプリの実行時コードではなくテスト/CI 用の道具なので `tests/` 配下に置く。
 */

export type GoldenStatus = 'draft' | 'review-needed' | 'approved';

export interface GoldenManifestEntry {
  id: string;
  source: string;
  specVersion: string;
  svg: string;
  states: string[];
  themes: string[];
  status: GoldenStatus;
  approvedBy: string;
  approvedAt: string;
}

export interface GoldenManifest {
  version: number;
  entries: GoldenManifestEntry[];
}

export interface ManifestIssue {
  entryId: string;
  message: string;
}

const VALID_STATUS = new Set<GoldenStatus>(['draft', 'review-needed', 'approved']);

/**
 * manifest の構造的な妥当性を検証する。
 *
 * - id の重複禁止
 * - status が既定の3値のいずれか
 * - status: 'approved' のときだけ approvedBy / approvedAt が空でないことを要求する
 *   (逆に言えば、approved でなければ空のままでよい — 未承認を「承認済み」と
 *   偽装させないための片方向チェック)
 * - states / themes は1つ以上
 *
 * ファイル存在チェックは含まない (呼び出し側が `svgExists` を渡した場合だけ行う)。
 */
export function validateGoldenManifest(
  manifest: GoldenManifest,
  svgExists?: (relativePath: string) => boolean,
): ManifestIssue[] {
  const issues: ManifestIssue[] = [];
  const seenIds = new Set<string>();

  for (const entry of manifest.entries) {
    if (seenIds.has(entry.id)) {
      issues.push({ entryId: entry.id, message: `id "${entry.id}" が重複している` });
    }
    seenIds.add(entry.id);

    if (!VALID_STATUS.has(entry.status)) {
      issues.push({ entryId: entry.id, message: `status "${entry.status}" は draft/review-needed/approved のいずれでもない` });
    }

    if (entry.status === 'approved') {
      if (!entry.approvedBy.trim()) {
        issues.push({ entryId: entry.id, message: 'status: approved なのに approvedBy が空文字' });
      }
      if (!entry.approvedAt.trim()) {
        issues.push({ entryId: entry.id, message: 'status: approved なのに approvedAt が空文字' });
      }
    }

    if (entry.states.length === 0) {
      issues.push({ entryId: entry.id, message: 'states が空 (最低1つ必要)' });
    }
    if (entry.themes.length === 0) {
      issues.push({ entryId: entry.id, message: 'themes が空 (最低1つ必要)' });
    }

    if (svgExists && !svgExists(entry.svg)) {
      issues.push({ entryId: entry.id, message: `svg "${entry.svg}" が見つからない` });
    }
  }

  return issues;
}
