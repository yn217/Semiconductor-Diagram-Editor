/** SSS テキストのトークナイザ。 */

export type TokenType =
  | 'ident'
  | 'string'
  | 'number'
  | 'punct'
  | 'eof';

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  /** ソース文字列中の開始・終了オフセット。値の原文を切り出すのに使う。 */
  start: number;
  end: number;
}

const PUNCT = new Set(['{', '}', ':', ';', ',', '[', ']', '#', '@', '=', '~', '(', ')']);

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const n = text.length;

  while (i < n) {
    const c = text[i]!;

    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    // コメント /* ... */
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    // 文字列 "..."
    if (c === '"' || c === "'") {
      const quote = c;
      const start = i;
      const startLine = line;
      let j = i + 1;
      let value = '';
      while (j < n && text[j] !== quote) {
        if (text[j] === '\n') line++;
        value += text[j];
        j++;
      }
      const end = Math.min(j + 1, n);
      tokens.push({ type: 'string', value, line: startLine, start, end });
      i = j + 1;
      continue;
    }
    // 数値 (単位付き可: pt / px / %)
    if (/[0-9]/.test(c) || (c === '-' && /[0-9]/.test(text[i + 1] ?? ''))) {
      let j = i;
      if (text[j] === '-') j++;
      while (j < n && /[0-9.]/.test(text[j]!)) j++;
      while (j < n && /[a-zA-Z%]/.test(text[j]!)) j++; // 単位 (pt/px/%)
      tokens.push({ type: 'number', value: text.slice(i, j), line, start: i, end: j });
      i = j;
      continue;
    }
    // 識別子 (プロパティ名・キーワード・値のキーワード)
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_-]/.test(text[j]!)) j++;
      tokens.push({ type: 'ident', value: text.slice(i, j), line, start: i, end: j });
      i = j;
      continue;
    }
    if (PUNCT.has(c)) {
      tokens.push({ type: 'punct', value: c, line, start: i, end: i + 1 });
      i++;
      continue;
    }
    // 未知文字は読み飛ばす (Best Effort: 1文字捨てて先へ進む)
    i++;
  }

  tokens.push({ type: 'eof', value: '', line, start: n, end: n });
  return tokens;
}
