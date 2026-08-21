/**
 * Symbol のリサイズ可否を判定する唯一の場所 (仕様書 §5.1、Codexレビュー P0-4)。
 *
 * 標準回路記号 (MUX/DFF/ICG/...) は固定サイズ。Module (collapsed/expanded) だけが
 * 必要に応じてリサイズできる。$placeholder は type: 'module' を名乗るが実体は
 * 解決失敗時の代替表示であり、Canvas 側 (`isResizableNode` in
 * useCanvasInteraction.ts) も resize handle を出さないため、ここでも除外する。
 *
 * Canvas、Inspector、Ribbon (整列/均等配置/サイズ揃え)、MCP の resize_entity は
 * すべてこの関数を参照する — 経路ごとに別々の判定を持たない。
 */
export function isResizableSymbolType(type: string, variant?: string): boolean {
  return type === 'module' && variant !== '$placeholder';
}
