/**
 * 新規v2プロジェクトの生成 (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §11.3)。
 *
 * 最小限の有効なv2プロジェクト構造を生成する:
 * - project.json
 * - circuit.json
 * - drawing-defaults.json
 * - diagram.css
 * - user-overrides.json
 * - layout.json
 */

import type { ProjectJson, CircuitJson, DrawingJson, UserOverridesJson } from '../model/types';

export interface GeneratedV2Project {
  'project.json': string;
  'circuit.json': string;
  'drawing-defaults.json': string;
  'diagram.css': string;
  'user-overrides.json': string;
  'layout.json': string;
}

/**
 * 識別子として有効かチェック。スキーマで要求される形式: ^[A-Za-z_$][A-Za-z0-9_$]*$
 */
export function isValidIdentifier(name: string): boolean {
  if (name.length === 0) return false;
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name);
}

/**
 * 新規v2プロジェクトの最小限ファイル一式を生成する。
 *
 * @param projectName プロジェクト表示名 (ファイル名や内部IDではなく、ユーザー向け表示)
 * @param topModuleName トップモジュール名 (識別子として有効である必要あり)
 * @throws Error topModuleName が不正な場合
 */
export function generateNewV2Project(projectName: string, topModuleName: string): GeneratedV2Project {
  if (!projectName || projectName.trim().length === 0) {
    throw new Error('プロジェクト名は空にできません');
  }
  if (!topModuleName || topModuleName.trim().length === 0) {
    throw new Error('トップモジュール名は空にできません');
  }
  if (!isValidIdentifier(topModuleName)) {
    throw new Error(
      `トップモジュール名 "${topModuleName}" は不正です。` +
        '英字、アンダースコア、ドルマークで始まり、その後に英数字、アンダースコア、ドルマークが続く形式にしてください。',
    );
  }

  const projectJson: ProjectJson = {
    format: 'semiconductor-diagram-project',
    version: '1.0',
    circuits: ['./circuit.json'],
    drawing: {
      defaults: './drawing-defaults.json',
      overrides: ['./user-overrides.json'],
    },
    stylesheets: ['./diagram.css'],
    layout: './layout.json',
  };

  const circuitJson: CircuitJson = {
    format: 'semiconductor-circuit',
    version: '1.0',
    topModule: topModuleName,
    moduleDefinitions: [
      {
        moduleName: topModuleName,
        ports: [],
        symbols: [],
        nets: [],
      },
    ],
  };

  const drawingJson: DrawingJson = {
    format: 'semiconductor-drawing-settings',
    version: '1.0',
    layoutConstraints: [],
  };

  const diagramCss = '/* プロジェクト固有のスタイルルール */\n';

  const userOverridesJson: UserOverridesJson = {
    format: 'semiconductor-user-overrides',
    version: '1.0',
  };

  const layoutJson = {
    version: '1.0',
    entities: [],
  };

  return {
    'project.json': JSON.stringify(projectJson, null, 2),
    'circuit.json': JSON.stringify(circuitJson, null, 2),
    'drawing-defaults.json': JSON.stringify(drawingJson, null, 2),
    'diagram.css': diagramCss,
    'user-overrides.json': JSON.stringify(userOverridesJson, null, 2),
    'layout.json': JSON.stringify(layoutJson, null, 2),
  };
}
