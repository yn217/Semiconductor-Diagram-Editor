/**
 * Instance / Port の rename (Checklist:「Instance/Port rename で接続文字列を一括更新」)。
 *
 * 名前を変えたら、その名前を参照している **すべての Net 端点**、Clock Domain の
 * clock 参照、Waiver の path を同時に書き換える。ここを取りこぼすと、
 * 保存した JSON の接続が壊れる。
 *
 * 対象は circuit レイヤ。描画設定側の `symbolOverrides` は id をキーにしていて
 * instanceName に依存しないため、影響を受けない。
 */

import { renameInstanceInEndpoint, renamePortInEndpoint } from '../model/endpoints';
import type { CircuitJson, ModuleDefinitionJson } from '../model/types';

export interface RenameResult {
  circuit: CircuitJson;
  /** 書き換えた箇所の数。UI へ「N 箇所を更新した」と出せる。 */
  updated: number;
  /** 実行できなかった理由。空なら成功。 */
  problems: string[];
}

const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Module 内の Instance 名を変える。
 * 同じ Module 内の Net 端点をすべて追随させる。
 */
export function renameInstance(
  circuit: CircuitJson,
  moduleName: string,
  from: string,
  to: string,
): RenameResult {
  const problems = validateName(to);
  const next = clone(circuit);
  const module = findModule(next, moduleName);

  if (!module) {
    problems.push(`Module "${moduleName}" が見つからない`);
    return { circuit, updated: 0, problems };
  }
  if (module.symbols.some((s) => s.instanceName === to)) {
    problems.push(`Module "${moduleName}" に instanceName "${to}" が既にある`);
  }
  if (!module.symbols.some((s) => s.instanceName === from)) {
    problems.push(`Instance "${from}" が見つからない`);
  }
  if (problems.length > 0) return { circuit, updated: 0, problems };

  let updated = 0;

  for (const s of module.symbols) {
    if (s.instanceName === from) {
      s.instanceName = to;
      updated++;
    }
  }

  for (const net of module.nets) {
    net.endpoints = (net.endpoints ?? []).map((e) => {
      const renamed = renameInstanceInEndpoint(e, from, to);
      if (renamed !== e) updated++;
      return renamed;
    });
  }

  updated += renameInReferences(next, from, to, undefined);

  return { circuit: next, updated, problems: [] };
}

/**
 * Port 名を変える。
 *
 * Module Definition の Port を変えた場合、その Module を使っている
 * **すべての親** の端点も書き換える必要がある。ここが取りこぼしやすい箇所。
 */
export function renamePort(
  circuit: CircuitJson,
  moduleName: string,
  from: string,
  to: string,
): RenameResult {
  const problems = validateName(to);
  const next = clone(circuit);
  const module = findModule(next, moduleName);

  if (!module) {
    problems.push(`Module "${moduleName}" が見つからない`);
    return { circuit, updated: 0, problems };
  }
  if (module.ports.some((p) => p.name === to)) {
    problems.push(`Module "${moduleName}" に Port "${to}" が既にある`);
  }
  if (!module.ports.some((p) => p.name === from)) {
    problems.push(`Port "${from}" が見つからない`);
  }
  if (problems.length > 0) return { circuit, updated: 0, problems };

  let updated = 0;

  for (const p of module.ports) {
    if (p.name === from) {
      p.name = to;
      updated++;
    }
  }

  // 自分の中では $self.<port> として参照されている
  for (const net of module.nets) {
    net.endpoints = (net.endpoints ?? []).map((e) => {
      const renamed = renamePortInEndpoint(e, '$self', from, to);
      if (renamed !== e) updated++;
      return renamed;
    });
  }

  // 親の側では <instanceName>.<port> として参照されている。
  // この Module を使っている全 Instance を探して書き換える
  for (const parent of next.moduleDefinitions ?? []) {
    const instances = (parent.symbols ?? [])
      .filter((s) => s.type === 'module' && (s.moduleDefinition ?? s.moduleName) === moduleName)
      .map((s) => s.instanceName);
    if (instances.length === 0) continue;

    for (const net of parent.nets ?? []) {
      net.endpoints = (net.endpoints ?? []).map((e) => {
        let out = e;
        for (const inst of instances) out = renamePortInEndpoint(out, inst, from, to);
        if (out !== e) updated++;
        return out;
      });
    }
  }

  updated += renameInReferences(next, undefined, undefined, { moduleName, from, to });

  return { circuit: next, updated, problems: [] };
}

/**
 * Module Definition 名を変える。参照している Instance の
 * `moduleDefinition` / `moduleName` も追随させる。
 */
export function renameModule(circuit: CircuitJson, from: string, to: string): RenameResult {
  const problems = validateName(to);
  const next = clone(circuit);

  if (!findModule(next, from)) problems.push(`Module "${from}" が見つからない`);
  if (findModule(next, to)) problems.push(`Module "${to}" が既にある`);
  if (problems.length > 0) return { circuit, updated: 0, problems };

  let updated = 0;

  for (const m of next.moduleDefinitions ?? []) {
    if (m.moduleName === from) {
      m.moduleName = to;
      updated++;
    }
    for (const s of m.symbols ?? []) {
      if (s.moduleDefinition === from) {
        s.moduleDefinition = to;
        updated++;
      }
      if (s.moduleName === from) {
        s.moduleName = to;
        updated++;
      }
    }
  }

  if (next.topModule === from) {
    next.topModule = to;
    updated++;
  }

  return { circuit: next, updated, problems: [] };
}

/**
 * Clock Domain と Waiver に埋まっている端点参照も追随させる。
 * ここを忘れると CDC 検査が静かに壊れる。
 */
function renameInReferences(
  circuit: CircuitJson,
  fromInstance: string | undefined,
  toInstance: string | undefined,
  port: { moduleName: string; from: string; to: string } | undefined,
): number {
  let updated = 0;

  const fix = (raw: string): string => {
    let out = raw;
    if (fromInstance && toInstance) out = renameInstanceInEndpoint(out, fromInstance, toInstance);
    if (port) out = renamePortInEndpoint(out, '$self', port.from, port.to);
    return out;
  };

  for (const d of circuit.clockDomains ?? []) {
    if (typeof d.clock !== 'string') continue;
    const next = fix(d.clock);
    if (next !== d.clock) {
      d.clock = next;
      updated++;
    }
  }

  for (const w of circuit.waivers ?? []) {
    if (Array.isArray(w.path)) {
      w.path = w.path.map((p) => {
        if (typeof p !== 'string') return p;
        const next = fix(p);
        if (next !== p) updated++;
        return next;
      });
    }
    for (const key of ['from', 'to'] as const) {
      const v = w[key];
      if (typeof v !== 'string') continue;
      const next = fix(v);
      if (next !== v) {
        w[key] = next;
        updated++;
      }
    }
  }

  return updated;
}

function validateName(name: string): string[] {
  if (!IDENT.test(name)) {
    return [`"${name}" は識別子として使えない (先頭は英字か _ $、以降は英数字と _ $)`];
  }
  return [];
}

function findModule(circuit: CircuitJson, name: string): ModuleDefinitionJson | undefined {
  return (circuit.moduleDefinitions ?? []).find((m) => m.moduleName === name);
}

function clone<T>(v: T): T {
  return structuredClone(v);
}
