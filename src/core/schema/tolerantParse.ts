/**
 * Tolerant JSON parser (仕様書 §8: 「JSON 構文エラー: 復旧 Parser と最後の正常 AST を利用」)。
 *
 * 素の `JSON.parse` が通ればそれを使う。通らなければ、編集中に出やすい壊れ方を
 * 順に修復して再試行する。修復した箇所は Issue として必ず報告し、黙って直さない。
 * すべて失敗した場合は、呼び出し側が last-valid AST へフォールバックできるよう
 * `ok: false` を返す。
 */

export interface ParseRepair {
  kind: 'comment' | 'trailing-comma' | 'unclosed' | 'single-quote' | 'trailing-garbage';
  message: string;
  /** 元テキスト上のおおよその位置。 */
  offset?: number;
}

export type ParseResult<T> =
  | { ok: true; value: T; repairs: ParseRepair[] }
  | { ok: false; error: string; offset?: number; repairs: ParseRepair[] };

export function parseTolerant<T = unknown>(text: string): ParseResult<T> {
  try {
    return { ok: true, value: JSON.parse(text) as T, repairs: [] };
  } catch {
    // 修復を試みる
  }

  const repairs: ParseRepair[] = [];
  let src = text;

  src = stripComments(src, repairs);
  src = stripTrailingCommas(src, repairs);

  const attempt = tryParse<T>(src);
  if (attempt.ok) return { ok: true, value: attempt.value, repairs };

  // 末尾が切れている (保存途中・コピペ途中) 場合に括弧を閉じる
  const closed = closeUnterminated(src, repairs);
  if (closed !== src) {
    const retry = tryParse<T>(closed);
    if (retry.ok) return { ok: true, value: retry.value, repairs };
    src = closed;
  }

  // 最後の手段: 先頭から最長の妥当な JSON 値を切り出す
  const salvaged = salvageLongestPrefix<T>(src);
  if (salvaged !== undefined) {
    repairs.push({
      kind: 'trailing-garbage',
      message: '末尾の解析不能部分を切り捨てて先頭の妥当な値だけを採用した',
    });
    return { ok: true, value: salvaged, repairs };
  }

  const err = tryParse<T>(src);
  return {
    ok: false,
    error: err.ok ? 'unknown parse failure' : err.error,
    offset: err.ok ? undefined : err.offset,
    repairs,
  };
}

function tryParse<T>(s: string): { ok: true; value: T } | { ok: false; error: string; offset?: number } {
  try {
    return { ok: true, value: JSON.parse(s) as T };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const m = /position (\d+)/.exec(msg);
    return { ok: false, error: msg, offset: m?.[1] ? Number(m[1]) : undefined };
  }
}

/**
 * 文字列リテラルの外にある `//` と `/* *\/` を除去する。
 * 文字列内の `//` (URL など) を壊さないよう、素朴なスキャナで走査する。
 */
function stripComments(src: string, repairs: ParseRepair[]): string {
  let out = '';
  let inString = false;
  let found = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;

    if (inString) {
      out += c;
      if (c === '\\') {
        // エスケープ列は次の1文字ごと素通し
        i += 1;
        if (i < src.length) out += src[i]!;
      } else if (c === '"') {
        inString = false;
      }
      continue;
    }

    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }

    if (c === '/' && src[i + 1] === '/') {
      const end = src.indexOf('\n', i);
      if (!found) {
        repairs.push({ kind: 'comment', message: '行コメントを除去した', offset: i });
        found = true;
      }
      if (end === -1) break;
      i = end - 1;
      continue;
    }

    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (!found) {
        repairs.push({ kind: 'comment', message: 'ブロックコメントを除去した', offset: i });
        found = true;
      }
      if (end === -1) break;
      i = end + 1;
      continue;
    }

    out += c;
  }

  return out;
}

/** `,` の後ろに `}` または `]` しか無い場合、その `,` を落とす。 */
function stripTrailingCommas(src: string, repairs: ParseRepair[]): string {
  let out = '';
  let inString = false;
  let found = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;

    if (inString) {
      out += c;
      if (c === '\\') {
        i += 1;
        if (i < src.length) out += src[i]!;
      } else if (c === '"') {
        inString = false;
      }
      continue;
    }

    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }

    if (c === ',') {
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j]!)) j++;
      if (src[j] === '}' || src[j] === ']') {
        if (!found) {
          repairs.push({ kind: 'trailing-comma', message: '余分な末尾カンマを除去した', offset: i });
          found = true;
        }
        continue;
      }
    }

    out += c;
  }

  return out;
}

/** 開いたままの `{` `[` と、閉じていない文字列を末尾で閉じる。 */
function closeUnterminated(src: string, repairs: ParseRepair[]): string {
  const stack: string[] = [];
  let inString = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (inString) {
      if (c === '\\') i += 1;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') stack.pop();
  }

  if (!inString && stack.length === 0) return src;

  let out = src.replace(/,\s*$/, '');
  if (inString) {
    out += '"';
    repairs.push({ kind: 'unclosed', message: '閉じられていない文字列を補完した' });
  }
  if (stack.length > 0) {
    for (let i = stack.length - 1; i >= 0; i--) out += stack[i] === '{' ? '}' : ']';
    repairs.push({
      kind: 'unclosed',
      message: `閉じられていない括弧を ${stack.length} 個補完した`,
    });
  }
  return out;
}

/**
 * 先頭から順に、閉じ括弧の位置ごとに切り出して parse を試す。
 * 途中で壊れたファイルからでも最大限のデータを救い出すための最後の手段。
 */
function salvageLongestPrefix<T>(src: string): T | undefined {
  const start = src.search(/[{[]/);
  if (start === -1) return undefined;

  const stack: string[] = [];
  let inString = false;
  let best: T | undefined;

  for (let i = start; i < src.length; i++) {
    const c = src[i]!;
    if (inString) {
      if (c === '\\') i += 1;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      continue;
    }
    if (c === '{' || c === '[') {
      stack.push(c);
      continue;
    }
    if (c !== '}' && c !== ']') continue;

    stack.pop();
    if (stack.length !== 0) continue;

    const candidate = tryParse<T>(src.slice(start, i + 1));
    if (candidate.ok) best = candidate.value;
  }

  return best;
}
