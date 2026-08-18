/**
 * SSS Parser。文法は指示書 §5.2 で許可されたものだけに絞ってある
 * (descendant combinator・nth-child 等は未対応で、出現したら該当 Rule だけを
 * エラーとしてスキップし後続を読み進める — best-effort、tolerantParse.ts と同じ思想)。
 *
 * Selector := keyword? ( '[' attr ('=' | '~=') string ']' )* ( '#' id )? ( ':' pseudo ( '(' arg ')' )? )?
 * Rule := Selector '{' Declaration* '}'
 * AtConstraint := '@constraint' id '{' Declaration* '}'
 * Declaration := ident ':' <値トークン列> ';'
 */

import { tokenize, type Token } from './lexer';
import {
  SELECTOR_KEYWORDS,
  type AtConstraint,
  type AttrSelector,
  type CompiledSelector,
  type Declaration,
  type PseudoSelector,
  type Rule,
  type SelectorKeyword,
  type Stylesheet,
  type StyleParseError,
} from './types';

const ATTR_NAMES = new Set(['type', 'variant', 'role', 'tag', 'module-name', 'instance-path']);
const PSEUDO_NAMES = new Set(['selected', 'hover', 'problem', 'detail-level']);

class Cursor {
  constructor(
    private readonly tokens: Token[],
    private pos = 0,
  ) {}
  peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)]!;
  }
  next(): Token {
    const t = this.peek();
    if (t.type !== 'eof') this.pos++;
    return t;
  }
  at(type: Token['type'], value?: string): boolean {
    const t = this.peek();
    return t.type === type && (value === undefined || t.value === value);
  }
  eof(): boolean {
    return this.peek().type === 'eof';
  }
}

export function parseStylesheet(text: string): Stylesheet {
  const tokens = tokenize(text);
  const cursor = new Cursor(tokens);
  const rules: Rule[] = [];
  const atConstraints: AtConstraint[] = [];
  const errors: StyleParseError[] = [];
  let order = 0;

  while (!cursor.eof()) {
    const startLine = cursor.peek().line;
    try {
      if (cursor.at('punct', '@')) {
        const c = parseAtConstraint(cursor, order++, text);
        if (c) atConstraints.push(c);
        continue;
      }
      const rule = parseRule(cursor, order++, text);
      if (rule) rules.push(rule);
    } catch (e) {
      errors.push({ message: e instanceof Error ? e.message : String(e), line: startLine });
      skipToBraceClose(cursor);
    }
  }

  return { rules, atConstraints, errors };
}

function skipToBraceClose(cursor: Cursor): void {
  // 壊れた Rule/At-rule を読み飛ばす。対応する '}' まで、あるいは EOF まで進む
  let depth = 0;
  let seenOpen = false;
  while (!cursor.eof()) {
    const t = cursor.next();
    if (t.type === 'punct' && t.value === '{') {
      depth++;
      seenOpen = true;
    }
    if (t.type === 'punct' && t.value === '}') {
      depth--;
      if (seenOpen && depth <= 0) return;
    }
  }
}

function parseAtConstraint(cursor: Cursor, order: number, text: string): AtConstraint | undefined {
  cursor.next(); // '@'
  if (!cursor.at('ident', 'constraint')) {
    throw new Error(`@constraint を期待したが "${cursor.peek().value}" だった`);
  }
  cursor.next();
  if (!cursor.at('ident')) throw new Error('@constraint の id が無い');
  const idTok = cursor.next();
  const line = idTok.line;
  if (!cursor.at('punct', '{')) throw new Error('@constraint の "{" が無い');
  cursor.next();
  const declarations = parseDeclarations(cursor, text);
  if (!cursor.at('punct', '}')) throw new Error('@constraint の "}" が無い');
  cursor.next();
  return { id: idTok.value, declarations, line, order };
}

function parseRule(cursor: Cursor, order: number, text: string): Rule | undefined {
  const line = cursor.peek().line;
  const selector = parseSelector(cursor);
  if (!cursor.at('punct', '{')) {
    throw new Error(`Selector の後に "{" を期待したが "${cursor.peek().value}" だった`);
  }
  cursor.next();
  const declarations = parseDeclarations(cursor, text);
  if (!cursor.at('punct', '}')) throw new Error('Rule の "}" が無い');
  cursor.next();
  return { selector, declarations, line, order };
}

function parseSelector(cursor: Cursor): CompiledSelector {
  const startLine = cursor.peek().line;
  const raw: string[] = [];
  let keyword: SelectorKeyword | undefined;
  const attrs: AttrSelector[] = [];
  let id: string | undefined;
  let pseudo: PseudoSelector | undefined;

  if (cursor.at('ident')) {
    const kw = cursor.peek().value;
    if ((SELECTOR_KEYWORDS as readonly string[]).includes(kw)) {
      keyword = kw as SelectorKeyword;
      raw.push(kw);
      cursor.next();
    } else {
      throw new Error(`不明な Selector キーワード "${kw}"`);
    }
  }

  for (;;) {
    if (cursor.at('punct', '[')) {
      cursor.next();
      if (!cursor.at('ident')) throw new Error('Attribute Selector の属性名が無い');
      const attrName = cursor.next().value;
      if (!ATTR_NAMES.has(attrName)) throw new Error(`許可されていない Attribute "${attrName}"`);
      let op: '=' | '~=' = '=';
      if (cursor.at('punct', '~')) {
        cursor.next();
        if (!cursor.at('punct', '=')) throw new Error('"~=" を期待した');
        cursor.next();
        op = '~=';
      } else if (cursor.at('punct', '=')) {
        cursor.next();
      } else {
        throw new Error('Attribute Selector には "=" または "~=" が必要');
      }
      if (!cursor.at('string')) throw new Error('Attribute の値は文字列で書く');
      const value = cursor.next().value;
      if (!cursor.at('punct', ']')) throw new Error('Attribute Selector の "]" が無い');
      cursor.next();
      attrs.push({ attr: attrName as AttrSelector['attr'], op, value });
      raw.push(`[${attrName}${op}"${value}"]`);
      continue;
    }
    if (cursor.at('punct', '#')) {
      cursor.next();
      if (!cursor.at('ident')) throw new Error('#Stable ID の値が無い');
      id = cursor.next().value;
      raw.push(`#${id}`);
      continue;
    }
    if (cursor.at('punct', ':')) {
      cursor.next();
      if (!cursor.at('ident')) throw new Error(':pseudo の名前が無い');
      const name = cursor.next().value;
      if (!PSEUDO_NAMES.has(name)) throw new Error(`許可されていない :${name}`);
      let arg: string | undefined;
      if (cursor.at('punct', '(')) {
        cursor.next();
        if (cursor.at('ident') || cursor.at('number')) arg = cursor.next().value;
        if (!cursor.at('punct', ')')) throw new Error(':pseudo の ")" が無い');
        cursor.next();
      }
      pseudo = { name: name as PseudoSelector['name'], arg };
      raw.push(arg !== undefined ? `:${name}(${arg})` : `:${name}`);
      continue;
    }
    break;
  }

  if (!keyword && attrs.length === 0 && id === undefined && pseudo === undefined) {
    throw new Error(`空の Selector (行 ${startLine})`);
  }

  return { keyword, attrs, id, pseudo, raw: raw.join('') };
}

function parseDeclarations(cursor: Cursor, text: string): Declaration[] {
  const out: Declaration[] = [];
  while (!cursor.at('punct', '}') && !cursor.eof()) {
    if (!cursor.at('ident')) {
      // 壊れた1文だけ読み飛ばして次のプロパティへ (Best Effort: Property 単位の隔離)
      skipDeclaration(cursor);
      continue;
    }
    const nameTok = cursor.next();
    if (!cursor.at('punct', ':')) {
      skipDeclaration(cursor);
      continue;
    }
    cursor.next();
    // 値は原文からそのまま切り出す (トークンを再結合すると "#ff0000" のような
    // 隣接記号の間隔が壊れるため)。文字列リテラルはクォートを外して評価する
    const valueStart = cursor.peek().start;
    let valueEnd = valueStart;
    let onlyString: string | undefined;
    let tokenCount = 0;
    while (!cursor.at('punct', ';') && !cursor.at('punct', '}') && !cursor.eof()) {
      const t = cursor.next();
      valueEnd = t.end;
      tokenCount++;
      if (t.type === 'string') onlyString = t.value;
    }
    if (cursor.at('punct', ';')) cursor.next();
    const value = tokenCount === 1 && onlyString !== undefined ? onlyString : text.slice(valueStart, valueEnd).trim();
    out.push({ property: nameTok.value, value, line: nameTok.line });
  }
  return out;
}

/** ":" が無い、値が壊れている等の1文だけを次の ";" か "}" まで読み飛ばす。 */
function skipDeclaration(cursor: Cursor): void {
  while (!cursor.at('punct', ';') && !cursor.at('punct', '}') && !cursor.eof()) cursor.next();
  if (cursor.at('punct', ';')) cursor.next();
}
