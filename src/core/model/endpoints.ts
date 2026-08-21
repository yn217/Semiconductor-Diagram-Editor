/**
 * 接続端点の表記 (仕様書 §4.5)。
 *
 * 正式表記は `instanceName.portName`。現在 Module 自身の Port は `$self.portName`。
 * bit/range 添字 `[7]` `[15:8]` を許可する。
 *
 * `u_a.u_b.port` のように階層を直接貫通する表記は禁止で、必ず Module Port を経由させる。
 * これは図の意味を Verilog の階層と一致させるための制約であり、ここで弾く。
 */

export const SELF = '$self';

export interface Endpoint {
  /** インスタンス名。現在 Module 自身なら `$self`。 */
  instance: string;
  port: string;
  /** 添字の生表記。`[15:8]` なら `15:8`。 */
  select?: string;
  /** 解析元の文字列。エラー表示と書き戻しに使う。 */
  raw: string;
}

export type EndpointError =
  | { code: 'empty'; message: string }
  | { code: 'hierarchy-piercing'; message: string; segments: string[] }
  | { code: 'missing-port'; message: string }
  | { code: 'bad-identifier'; message: string }
  | { code: 'bad-select'; message: string };

export type EndpointParse =
  | { ok: true; endpoint: Endpoint }
  | { ok: false; error: EndpointError };

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const PORT_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const SELECT = /^\s*(-?\d+|[A-Za-z_$][A-Za-z0-9_$]*)\s*(?::\s*(-?\d+|[A-Za-z_$][A-Za-z0-9_$]*)\s*)?$/;

export function parseEndpoint(raw: string): EndpointParse {
  const text = raw.trim();
  if (text === '') {
    return { ok: false, error: { code: 'empty', message: '端点が空文字列' } };
  }

  // 添字を先に切り離す。ポート名側にドットが無いことを確かめてから分割したいため。
  let select: string | undefined;
  let head = text;
  const open = text.indexOf('[');
  if (open >= 0) {
    if (!text.endsWith(']')) {
      return { ok: false, error: { code: 'bad-select', message: `添字が閉じていない: ${text}` } };
    }
    select = text.slice(open + 1, -1);
    head = text.slice(0, open);
    if (!SELECT.test(select)) {
      return {
        ok: false,
        error: { code: 'bad-select', message: `添字の形式が不正: [${select}]` },
      };
    }
    select = select.trim().replace(/\s*:\s*/, ':');
  }

  const segments = head.split('.');

  if (segments.length === 1) {
    return {
      ok: false,
      error: {
        code: 'missing-port',
        message: `ポート名がない: "${text}"。instanceName.portName の形式で書く`,
      },
    };
  }

  if (segments.length > 2) {
    return {
      ok: false,
      error: {
        code: 'hierarchy-piercing',
        message:
          `階層を貫通する端点は使えない: "${text}"。` +
          `中間 Module (${segments.slice(0, -1).join('.')}) の Port を経由して接続する`,
        segments,
      },
    };
  }

  const [instance, port] = segments as [string, string];

  if (instance !== SELF && !IDENT.test(instance)) {
    return {
      ok: false,
      error: { code: 'bad-identifier', message: `インスタンス名が不正: "${instance}"` },
    };
  }
  if (!PORT_IDENT.test(port)) {
    return { ok: false, error: { code: 'bad-identifier', message: `ポート名が不正: "${port}"` } };
  }

  const endpoint: Endpoint = { instance, port, raw: text };
  if (select !== undefined) endpoint.select = select;
  return { ok: true, endpoint };
}

export function formatEndpoint(e: Pick<Endpoint, 'instance' | 'port' | 'select'>): string {
  return `${e.instance}.${e.port}${e.select ? `[${e.select}]` : ''}`;
}

export function isSelf(e: Pick<Endpoint, 'instance'>): boolean {
  return e.instance === SELF;
}

/**
 * 端点文字列のインスタンス名だけを差し替える。
 * Instance rename 時に全 Net の接続文字列を一括更新するための土台 (Checklist 明記項目)。
 * 解析できない文字列は触らずに返す。
 */
export function renameInstanceInEndpoint(raw: string, from: string, to: string): string {
  const parsed = parseEndpoint(raw);
  if (!parsed.ok) return raw;
  if (parsed.endpoint.instance !== from) return raw;
  return formatEndpoint({ ...parsed.endpoint, instance: to });
}

/** 端点文字列のポート名だけを差し替える。対象インスタンスを限定する。 */
export function renamePortInEndpoint(
  raw: string,
  instance: string,
  from: string,
  to: string,
): string {
  const parsed = parseEndpoint(raw);
  if (!parsed.ok) return raw;
  const e = parsed.endpoint;
  if (e.instance !== instance || e.port !== from) return raw;
  return formatEndpoint({ ...e, port: to });
}

/** 添字表記からビット幅を求める。`15:8` → 8、`7` → 1。定数でなければ undefined。 */
export function selectWidth(select: string | undefined): number | undefined {
  if (select === undefined) return undefined;
  const m = SELECT.exec(select);
  if (!m) return undefined;
  const msb = Number(m[1]);
  if (!Number.isFinite(msb)) return undefined;
  if (m[2] === undefined) return 1;
  const lsb = Number(m[2]);
  if (!Number.isFinite(lsb)) return undefined;
  return Math.abs(msb - lsb) + 1;
}
