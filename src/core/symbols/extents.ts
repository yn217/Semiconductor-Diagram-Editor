/**
 * SvgNode ツリーから、明示された座標の範囲を取り出す。
 *
 * 用途は主に検証。「measure() が返した箱から figure がはみ出していないか」を
 * 機械的に確かめられる。内部で複数の部品を組む複合シンボル (ICG, Edge Detector,
 * Async FIFO) は座標をベタ書きするので、寸法を変えたときにずれやすい。
 *
 * 注意: 円弧の膨らみや文字の実寸は数えない。明示座標だけを見るので、
 * 実際の描画範囲を過小評価することはあっても過大評価はしない。
 * つまり「はみ出している」と言ったら本当にはみ出している。
 */

import type { SvgNode } from './types';

export interface Extents {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const EMPTY: Extents = {
  minX: Number.POSITIVE_INFINITY,
  minY: Number.POSITIVE_INFINITY,
  maxX: Number.NEGATIVE_INFINITY,
  maxY: Number.NEGATIVE_INFINITY,
};

export function extentsOf(node: SvgNode): Extents {
  const acc = { ...EMPTY };
  walk(node, { dx: 0, dy: 0, sx: 1, sy: 1 }, acc);
  return acc;
}

export function isEmpty(e: Extents): boolean {
  return !Number.isFinite(e.minX);
}

interface Transform {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
}

function walk(n: SvgNode, t: Transform, acc: Extents): void {
  const local = composeTransform(t, n.attrs?.['transform']);
  const a = n.attrs ?? {};

  switch (n.tag) {
    case 'rect': {
      const x = numOf(a['x']);
      const y = numOf(a['y']);
      add(acc, local, x, y);
      add(acc, local, x + numOf(a['width']), y + numOf(a['height']));
      break;
    }
    case 'circle': {
      const cx = numOf(a['cx']);
      const cy = numOf(a['cy']);
      const r = numOf(a['r']);
      add(acc, local, cx - r, cy - r);
      add(acc, local, cx + r, cy + r);
      break;
    }
    case 'line': {
      add(acc, local, numOf(a['x1']), numOf(a['y1']));
      add(acc, local, numOf(a['x2']), numOf(a['y2']));
      break;
    }
    case 'path': {
      for (const p of pathPoints(String(a['d'] ?? ''))) add(acc, local, p.x, p.y);
      break;
    }
    case 'polyline':
    case 'polygon': {
      for (const pair of String(a['points'] ?? '').split(/\s+/)) {
        const [x, y] = pair.split(',').map(Number);
        if (Number.isFinite(x) && Number.isFinite(y)) add(acc, local, x!, y!);
      }
      break;
    }
    // text は実寸が測れないため基準点だけ見る
    case 'text':
      add(acc, local, numOf(a['x']), numOf(a['y']));
      break;
  }

  for (const c of n.children ?? []) walk(c, local, acc);
}

function add(acc: Extents, t: Transform, x: number, y: number): void {
  const px = x * t.sx + t.dx;
  const py = y * t.sy + t.dy;
  acc.minX = Math.min(acc.minX, px);
  acc.minY = Math.min(acc.minY, py);
  acc.maxX = Math.max(acc.maxX, px);
  acc.maxY = Math.max(acc.maxY, py);
}

function numOf(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** `translate(a b)` と `scale(a b)` だけ解釈する。ライブラリ内で使うのはこの2つ。 */
function composeTransform(t: Transform, raw: unknown): Transform {
  if (typeof raw !== 'string' || raw === '') return t;
  let out = { ...t };

  for (const m of raw.matchAll(/(translate|scale)\(\s*([-\d.]+)(?:[\s,]+([-\d.]+))?\s*\)/g)) {
    const a = Number(m[2]);
    const b = m[3] === undefined ? a : Number(m[3]);
    if (m[1] === 'translate') {
      out = { ...out, dx: out.dx + a * out.sx, dy: out.dy + b * out.sy };
    } else {
      out = { ...out, sx: out.sx * a, sy: out.sy * b };
    }
  }
  return out;
}

/**
 * path の `d` から明示座標を拾う。
 * 相対コマンドは直前の点からの累積として追う。円弧の膨らみは数えない。
 */
export function pathPoints(d: string): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;

  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0;
  let cmd = '';

  const next = (): number => Number(tokens[i++] ?? 0);

  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (/^[A-Za-z]$/.test(tok)) {
      cmd = tok;
      i++;
    } else if (cmd === '') {
      i++;
      continue;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    switch (upper) {
      case 'M':
      case 'L':
      case 'T': {
        const x = next();
        const y = next();
        cx = rel ? cx + x : x;
        cy = rel ? cy + y : y;
        if (upper === 'M') {
          startX = cx;
          startY = cy;
          // 連続する座標対は L として扱われる
          cmd = rel ? 'l' : 'L';
        }
        out.push({ x: cx, y: cy });
        break;
      }
      case 'H': {
        const x = next();
        cx = rel ? cx + x : x;
        out.push({ x: cx, y: cy });
        break;
      }
      case 'V': {
        const y = next();
        cy = rel ? cy + y : y;
        out.push({ x: cx, y: cy });
        break;
      }
      case 'C': {
        next(); next(); next(); next();
        const x = next();
        const y = next();
        cx = rel ? cx + x : x;
        cy = rel ? cy + y : y;
        out.push({ x: cx, y: cy });
        break;
      }
      case 'S':
      case 'Q': {
        next(); next();
        const x = next();
        const y = next();
        cx = rel ? cx + x : x;
        cy = rel ? cy + y : y;
        out.push({ x: cx, y: cy });
        break;
      }
      case 'A': {
        next(); next(); next(); next(); next();
        const x = next();
        const y = next();
        cx = rel ? cx + x : x;
        cy = rel ? cy + y : y;
        out.push({ x: cx, y: cy });
        break;
      }
      case 'Z': {
        cx = startX;
        cy = startY;
        break;
      }
      default:
        i++;
        break;
    }
  }

  return out;
}
