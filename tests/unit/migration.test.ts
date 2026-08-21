/**
 * v1 → v2 migration (指示B §13) の Golden 同値性テスト。
 * `examples/drawing-defaults.json` (実サンプル、layoutConstraints 2件含む) を
 * migrateDrawingToV2() で diagram.css + layout.json へ変換し、
 * それを SSS エンジンで再コンパイルした結果が元の DrawingJson と意味的に一致することを確認する。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateDrawingToV2 } from '../../src/core/document/migrate';
import { parseStylesheet } from '../../src/core/style/parser';
import { compileToDrawingJson, compileConstraints } from '../../src/core/style/compile';
import type { CascadeIssue } from '../../src/core/style/cascade';
import type { DrawingJson } from '../../src/core/model/types';

const REPO_ROOT = path.resolve(__dirname, '../..');

async function loadOriginal(): Promise<DrawingJson> {
  const text = await readFile(path.join(REPO_ROOT, 'examples/drawing-defaults.json'), 'utf-8');
  return JSON.parse(text) as DrawingJson;
}

describe('v1 → v2 Migration (Golden 同値性)', () => {
  it('type レベルの Style 値が diagram.css を経由しても一致する', async () => {
    const original = await loadOriginal();
    const { diagramCss, report } = migrateDrawingToV2(original);

    expect(report.warnings).toEqual([]);
    expect(report.stylePropertiesMoved).toBeGreaterThan(0);

    const sheet = parseStylesheet(diagramCss);
    expect(sheet.errors).toEqual([]);

    const issues: CascadeIssue[] = [];
    const recompiled = compileToDrawingJson([{ file: 'diagram.css', order: 0, sheet }], issues);

    // module
    expect((recompiled.module as any).contentPadding.top).toEqual({ mode: 'fixed', value: 48 });
    expect((recompiled.module as any).contentPadding.left).toEqual({ mode: 'fixed', value: 64 });
    expect((recompiled.module as any).labels.showModuleName).toBe(true);
    expect((recompiled.module as any).labels.showInstanceName).toBe(true);

    // modulePorts
    expect((recompiled.modulePorts as any).presentation).toBe('inset-tab');
    expect((recompiled.modulePorts as any).attachment.gap).toBe(0);
    expect((recompiled.modulePorts as any).labels.position).toBe('inside');
    expect((recompiled.modulePorts as any).labels.show).toBe(true);

    // symbols
    expect((recompiled.symbols as any).logicStandard).toBe('ieee-distinctive');
    expect((recompiled.symbols as any).mux).toEqual({ width: 32, height: 128 });

    // junctions
    expect((recompiled.junctions as any).shape).toBe('circle');
    expect((recompiled.junctions as any).diameter).toBe(6);

    // signalVisibility (4 role 全て)
    expect(recompiled.signalVisibility).toEqual({ data: 'full', clock: 'full', reset: 'hidden', enable: 'full' });
  });

  it('layoutConstraints (複数 Entity 対象の align/distribute) が @constraint として保持される', async () => {
    const original = await loadOriginal();
    const { diagramCss, report } = migrateDrawingToV2(original);
    expect(report.constraintsConverted).toBe(2);
    expect(report.layoutOverridesMoved).toBe(0); // このサンプルには単一Entityの position/size 個別値は無い

    const sheet = parseStylesheet(diagramCss);
    const circuitSymbols = [{ id: 'ff-001', type: 'ff' }, { id: 'mux-001', type: 'mux' }];
    const constraints = compileConstraints([{ file: 'diagram.css', order: 0, sheet }], circuitSymbols, []);

    expect(constraints).toHaveLength(2);
    const align = constraints.find((c) => c.id === 'ff_align')!;
    expect(align.type).toBe('align');
    expect(align['alignment']).toBe('vertical-center');
    expect(align.strength).toBe('required');
    expect(new Set(align.entities)).toEqual(new Set(['ff-001', 'mux-001']));

    const distribute = constraints.find((c) => c.id === 'ff_spacing')!;
    expect(distribute.type).toBe('distribute');
    expect(distribute.strength).toBe('strong');
  });

  it('単一 Entity の position/size 個別値は layout.json 側へ移動する', () => {
    const drawing: DrawingJson = {
      format: 'semiconductor-drawing-settings',
      version: '1.0',
      layoutConstraints: [
        { id: 'move-ff-001', type: 'position', entities: ['ff-001'], at: { x: 620, y: 250 } } as any,
        { id: 'resize-ff-001', type: 'size', entities: ['ff-001'], size: { mode: 'absolute', width: 76, height: 86 } } as any,
        { id: 'multi-align', type: 'align', entities: ['a', 'b'], alignment: 'left' } as any,
      ],
    };
    const { layout, report } = migrateDrawingToV2(drawing);
    expect(report.layoutOverridesMoved).toBe(2);
    expect(report.constraintsConverted).toBe(1);
    expect(layout.symbols?.['ff-001']?.position).toEqual({ x: 620, y: 250 });
    expect(layout.symbols?.['ff-001']?.size).toEqual({ width: 76, height: 86 });
  });
});
