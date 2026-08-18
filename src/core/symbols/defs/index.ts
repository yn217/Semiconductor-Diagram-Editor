/**
 * Symbol ライブラリの登録。アプリ起動時とテスト冒頭で一度だけ呼ぶ。
 */

import { clearRegistry, register } from '../registry';
import { LOGIC_GATE_DEFS } from './logicGates';
import { MUX_DEFS } from './mux';
import { ARITHMETIC_DEFS } from './arithmetic';
import { FF_DEFS } from './ff';
import { MEMORY_DEFS } from './memory';
import { CLOCK_DEFS } from './clock';
import { CDC_DEFS } from './cdc';
import { EDGE_DETECTOR_DEFS } from './edgeDetector';
import { LOGIC_CLOUD_DEFS } from './logicCloud';
import { STRUCTURAL_DEFS } from './structural';
import { registerSchemaAliases } from './schemaAliases';

let registered = false;

export function registerBuiltinSymbols(): void {
  if (registered) return;
  register(
    ...LOGIC_GATE_DEFS,
    ...MUX_DEFS,
    ...ARITHMETIC_DEFS,
    ...FF_DEFS,
    ...MEMORY_DEFS,
    ...CLOCK_DEFS,
    ...CDC_DEFS,
    ...EDGE_DETECTOR_DEFS,
    // Logic Cloud は type: 'logic' の既定を担うので、ゲート群より後に登録する
    ...LOGIC_CLOUD_DEFS,
    ...STRUCTURAL_DEFS,
  );
  registerSchemaAliases();
  registered = true;
}

/** テスト用。登録簿を初期状態へ戻す。 */
export function resetBuiltinSymbols(): void {
  clearRegistry();
  registered = false;
}
