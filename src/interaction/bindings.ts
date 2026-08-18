/**
 * 入力プロファイル (仕様書 §11)。
 *
 * キー割当は `drawing-defaults.json` の `inputProfile` から読む。
 * Verdi Schematic プロファイルはその一インスタンスに過ぎず、
 * ここにハードコードしない——プロファイルを差し替えれば操作系ごと変わる。
 *
 * 表記の揺れを吸収するため、割当側とイベント側を同じ正規形へ落として突き合わせる。
 *
 *   "Shift+z"  → "shift+z"
 *   "F"        → "shift+f"   (修飾子を伴わない大文字は Shift 付きとみなす)
 *   "Ctrl+F"   → "ctrl+f"    (他の修飾子があるときは大文字を Shift 扱いしない)
 *   "Escape"   → "escape"
 */

import type { InputProfileJson } from '../core/model/types';

/** アプリが解釈するコマンド名。プロファイルはこの文字列へ割り当てる。 */
export type CommandName =
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.fitAll'
  | 'view.fitSelection'
  | 'view.dynamicZoom'
  | 'view.scrollVertical'
  | 'view.scrollHorizontal'
  | 'view.pan'
  | 'tool.hand'
  | 'tool.zoomArea'
  | 'tool.cancel'
  | 'edit.undo'
  | 'edit.redo'
  | (string & {});

export interface InputProfile {
  name: string;
  /** 正規化済みキー → コマンド。 */
  keyboard: Map<string, CommandName>;
  /** 正規化済みマウス操作 → コマンド。 */
  mouse: Map<string, CommandName>;
}

const MODIFIER_ALIASES: Record<string, string> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  cmd: 'meta',
  command: 'meta',
  meta: 'meta',
  alt: 'alt',
  option: 'alt',
  shift: 'shift',
};

const ORDER = ['ctrl', 'alt', 'shift', 'meta'];

/** 割当文字列を正規形へ。 */
export function normalizeBinding(binding: string): string {
  const raw = binding.trim();
  if (raw === '') return '';

  // 区切り文字と同じ '+' がキーそのものになりうる ("+", "Ctrl++")。
  // 末尾が '+' なら、それはキーとして扱う。
  let key: string;
  let modifierText: string;
  if (raw.endsWith('+')) {
    key = '+';
    modifierText = raw.slice(0, -1);
  } else {
    const at = raw.lastIndexOf('+');
    key = at === -1 ? raw : raw.slice(at + 1);
    modifierText = at === -1 ? '' : raw.slice(0, at);
  }

  const mods = new Set<string>();
  for (const p of modifierText.split('+')) {
    const m = MODIFIER_ALIASES[p.trim().toLowerCase()];
    if (m) mods.add(m);
  }

  // 修飾子を伴わない単独の大文字は Shift 付きの意味 (例: "F")。
  // Ctrl などが付いている場合は素の英字とみなす (例: "Ctrl+F" は Ctrl+f)。
  const bare = mods.size === 0 || (mods.size === 1 && mods.has('shift'));
  if (key.length === 1 && key >= 'A' && key <= 'Z' && bare) mods.add('shift');

  return [...ORDER.filter((m) => mods.has(m)), key.toLowerCase()].join('+');
}

/** キーイベントを正規形へ。 */
export function normalizeKeyEvent(e: {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');
  if (e.metaKey) mods.push('meta');

  return [...ORDER.filter((m) => mods.includes(m)), e.key.toLowerCase()].join('+');
}

/** マウス操作を正規形へ。 */
export function normalizeMouseEvent(
  kind: 'wheel' | 'middleDrag' | 'leftDrag' | 'rightDrag',
  e: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean },
): string {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');
  if (e.metaKey) mods.push('meta');
  return [...ORDER.filter((m) => mods.includes(m)), kind.toLowerCase()].join('+');
}

export function buildProfile(json: InputProfileJson | undefined): InputProfile {
  const keyboard = new Map<string, CommandName>();
  const mouse = new Map<string, CommandName>();

  for (const [k, v] of Object.entries(json?.keyboard ?? {})) {
    if (typeof v === 'string') keyboard.set(normalizeBinding(k), v);
  }
  for (const [k, v] of Object.entries(json?.mouse ?? {})) {
    if (typeof v === 'string') mouse.set(normalizeBinding(k), v);
  }

  return { name: json?.name ?? 'default', keyboard, mouse };
}

/**
 * テキスト入力中か。
 *
 * 入力中は単キーショートカットを奪わない (受け入れ条件に明記)。
 * Monaco は contenteditable でも textarea でもない要素を使うことがあるので、
 * `role="textbox"` も見る。
 */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  // instanceof Element は使わない。Node 環境では未定義で、
  // iframe をまたぐと別 realm の Element になって偽陰性を起こす。
  const el = target as Partial<Element> | null;
  if (!el || typeof el !== 'object' || typeof el.tagName !== 'string') return false;

  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;

  if (typeof el.getAttribute === 'function') {
    if (el.getAttribute('contenteditable') === 'true') return true;
    if (el.getAttribute('role') === 'textbox') return true;
  }

  if (typeof el.closest === 'function') {
    return el.closest('[contenteditable="true"], .monaco-editor') !== null;
  }
  return false;
}

/** ctrl / alt / meta を伴う割当か。テキスト入力中でも通してよいのはこれだけ。 */
export function hasHardModifier(normalized: string): boolean {
  return (
    normalized.startsWith('ctrl+') ||
    normalized.startsWith('alt+') ||
    normalized.includes('+meta+') ||
    normalized.startsWith('meta+')
  );
}

/**
 * キーイベントに対応するコマンドを引く。
 *
 * テキスト入力中は、修飾子を伴わない割当を意図的に無視して `undefined` を返す。
 * これが「Text 入力中に単キー Shortcut を奪わない」の実体。
 */
export function resolveKeyCommand(
  profile: InputProfile,
  e: {
    key: string;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    metaKey: boolean;
    target?: EventTarget | null;
  },
): CommandName | undefined {
  const normalized = normalizeKeyEvent(e);
  const command = profile.keyboard.get(normalized);
  if (!command) return undefined;

  if (isTextEntryTarget(e.target ?? null) && !hasHardModifier(normalized)) return undefined;

  return command;
}

export function resolveMouseCommand(
  profile: InputProfile,
  kind: 'wheel' | 'middleDrag' | 'leftDrag' | 'rightDrag',
  e: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean },
): CommandName | undefined {
  return profile.mouse.get(normalizeMouseEvent(kind, e));
}
