/**
 * 図形と JSON テキストの対応付け (双方向ナビゲーション)。
 *
 * Monaco の Range を厳密に返すには位置情報付き AST が要るが、そこまでは
 * 踏み込まない。実用上必要なのは「id/instanceName を持つオブジェクトの
 * 開始位置」を JSON テキストから引けることなので、`"id": "ff-001"` のような
 * キー行を素朴にスキャンして対応する `{ ... }` の範囲を求める。
 *
 * 失敗しても操作全体を止めない (仕様書 §8 と同じ方針): 見つからなければ
 * `undefined` を返し、呼び出し側は「厳密な範囲は不明」として扱う。
 */

export interface SourceRange {
  /** 1-indexed。Monaco の Range にそのまま渡せる。 */
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
}

export interface SourceLocateOptions {
  /** 検索するキー。`id` (Symbol/Constraint/Waiver) または `instanceName` など。 */
  key: 'id' | 'instanceName' | 'moduleName' | 'name';
  value: string;
}

/**
 * `"key": "value"` を含む行を探し、その行が属するオブジェクトの
 * 開き `{` から閉じ `}` までの範囲を返す。
 *
 * 同じ value が複数箇所にあれば全て返す (Net 名の重複や、同名 Instance が
 * 複数 Module に存在する場合に対応するため)。
 */
export function locateAllInSource(text: string, options: SourceLocateOptions): SourceRange[] {
  const lines = text.split('\n');
  const pattern = new RegExp(
    `"${escapeRegex(options.key)}"\\s*:\\s*"${escapeRegex(options.value)}"`,
    'g',
  );

  const out: SourceRange[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    // eslint-disable-next-line no-cond-assign
    while ((m = pattern.exec(line))) {
      const range = expandToEnclosingObject(lines, i, m.index);
      if (range) out.push(range);
      if (m.index === pattern.lastIndex) pattern.lastIndex++; // 空マッチ対策
    }
  }
  return out;
}

/** 最初の1件だけ返す薄いラッパ。単一候補で十分な場面用。 */
export function locateInSource(text: string, options: SourceLocateOptions): SourceRange | undefined {
  return locateAllInSource(text, options)[0];
}

/**
 * `lineIndex` (0-indexed) の行を含む、直近の `{` から対応する `}` までを探す。
 * ネストしたオブジェクトも対応する括弧をカウントして正しく対にする。
 */
function expandToEnclosingObject(
  lines: string[],
  lineIndex: number,
  fromColumn?: number,
): SourceRange | undefined {
  // 後方へ: この行以前で最初に見つかる未対応の '{' を探す。
  // 同じ行に複数マッチがありうるので、指定された列より右側は見ない
  let depth = 0;
  let startLine = -1;
  let startCol = -1;

  for (let li = lineIndex; li >= 0; li--) {
    const line = lines[li]!;
    const from = li === lineIndex && fromColumn !== undefined ? fromColumn : line.length - 1;
    for (let ci = from; ci >= 0; ci--) {
      const ch = line[ci];
      if (ch === '}') depth++;
      else if (ch === '{') {
        if (depth === 0) {
          startLine = li;
          startCol = ci;
          break;
        }
        depth--;
      }
    }
    if (startLine !== -1) break;
  }

  if (startLine === -1) return undefined;

  // 前方へ: 見つけた '{' に対応する '}' を探す
  depth = 0;
  let endLine = -1;
  let endCol = -1;

  outer: for (let li = startLine; li < lines.length; li++) {
    const line = lines[li]!;
    const from = li === startLine ? startCol : 0;
    for (let ci = from; ci < line.length; ci++) {
      const ch = line[ci];
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          endLine = li;
          endCol = ci;
          break outer;
        }
      }
    }
  }

  if (endLine === -1) return undefined;

  return {
    startLine: startLine + 1,
    startColumn: startCol + 1,
    endLine: endLine + 1,
    endColumn: endCol + 2,
  };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
