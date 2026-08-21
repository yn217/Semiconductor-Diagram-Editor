/**
 * Semantic Model (仕様書 §4)。
 *
 * 解決済み JSON を、描画・配置・検査が共通で使う形へ組み替える。ここでやること:
 *
 *   - Module Definition と Module Instance の分離を保ったまま索引を張る
 *   - Net の端点を実体 (Symbol の Port / 自 Module の Port) へ解決する
 *   - 階層の循環参照を検出する
 *   - 不正な要素を「その要素だけ」落とし、残りを通す (§8)
 *
 * Symbol の Port 一覧は Symbol ライブラリ (M2) が持つため、ここでは
 * `SymbolPortProvider` として外から差し込む。Module Instance だけは
 * 参照先 Definition の Port を使うので、プロバイダ無しでも解決できる。
 */

import type { IssueCollector } from '../issues/issues';
import { parseEndpoint, SELF, type Endpoint } from './endpoints';
import { validateBusComposition } from './busComposition';
import type {
  BusCompositionJson,
  CircuitJson,
  ClockDomainJson,
  Direction,
  ModuleDefinitionJson,
  NetJson,
  PortJson,
  PortRole,
  Side,
  SymbolJson,
  SymbolPresentationJson,
  SymbolType,
  WaiverJson,
} from './types';

// ---------------------------------------------------------------- モデル型

export interface PortModel {
  name: string;
  displayName?: string;
  direction: Direction;
  width: number | string;
  role?: PortRole;
  side?: Side;
  order?: number;
  activeLevel?: 'high' | 'low';
  source: 'declared' | 'symbol-library' | 'module-definition';
}

export interface SymbolModel {
  id: string;
  type: SymbolType;
  variant?: string;
  instanceName: string;
  /** type === 'module' のとき、参照先 Definition 名。 */
  moduleName?: string;
  properties: Record<string, unknown>;
  ports: PortModel[];
  portsByName: ReadonlyMap<string, PortModel>;
  presentation: SymbolPresentationJson;
  /** false のとき描画も検査も対象外にするが、データとしては残す (§3.1)。 */
  enabled: boolean;
  /**
   * Port 一覧を確定できなかった場合に立つ。Symbol ライブラリが未知の
   * type/variant を報告したケースで、端点の妥当性検査は保留になる。
   */
  portsUnknown: boolean;
  /** Placeholder として描く理由 (循環参照・未定義 Module など)。 */
  placeholder?: PlaceholderReason;
}

export type PlaceholderReason =
  | { kind: 'cyclic-hierarchy'; cycle: string[] }
  | { kind: 'missing-module'; moduleName: string }
  | { kind: 'unknown-symbol'; type: string; variant?: string };

/** 端点が実体へ解決された結果。 */
export type EndpointTarget =
  | { kind: 'self-port'; port: PortModel }
  | { kind: 'symbol-port'; symbol: SymbolModel; port: PortModel }
  /** Symbol はあるが Port 一覧が未確定なため、名前だけ保持している状態。 */
  | { kind: 'unvalidated'; symbol: SymbolModel; portName: string };

export interface ResolvedEndpoint {
  endpoint: Endpoint;
  target: EndpointTarget;
}

export interface DroppedEndpoint {
  raw: string;
  code: string;
  message: string;
}

export interface NetModel {
  name: string;
  width?: number | string;
  role?: PortRole;
  endpoints: ResolvedEndpoint[];
  /** 解決できず除外した端点。残りの端点だけで描画を続ける (§8)。 */
  dropped: DroppedEndpoint[];
  waypoints?: { x: number; y: number }[];
  routeStyle?: NetJson['routeStyle'];
  junctions: NonNullable<NetJson['junctions']>;
  enabled: boolean;
  arrow?: NetJson['arrow'];
  arrowSize?: number;
  throughput?: string;
  visualStrokeWidth?: number;
  visualStroke?: string;
  throughputOffset?: { x: number; y: number };
}

export interface ModuleModel {
  name: string;
  displayName?: string;
  ports: PortModel[];
  portsByName: ReadonlyMap<string, PortModel>;
  symbols: SymbolModel[];
  symbolsByInstanceName: ReadonlyMap<string, SymbolModel>;
  nets: NetModel[];
  busCompositions: BusCompositionJson[];
  /** この Definition が循環に関与しているか。 */
  inCycle: boolean;
}

export interface ClockDomainModel {
  id: string;
  clock: Endpoint | undefined;
  clockRaw: string;
  displayName?: string;
  color?: string;
}

export interface SemanticModel {
  topModule: string;
  modules: ReadonlyMap<string, ModuleModel>;
  clockDomains: ReadonlyMap<string, ClockDomainModel>;
  waivers: readonly WaiverJson[];
  /** 検出した循環。各要素は moduleName の並び。 */
  cycles: readonly string[][];
}

/**
 * Symbol の Port 一覧を供給する。M2 の Symbol ライブラリが実装する。
 * `undefined` を返した場合は「この Symbol は知らない」の意味で、
 * 端点の妥当性検査は保留になる (誤ったエラーを出さないため)。
 */
export interface SymbolPortProvider {
  portsOf(symbol: SymbolJson): PortModel[] | undefined;
}

export interface BuildOptions {
  portProvider?: SymbolPortProvider;
}

// ---------------------------------------------------------------- 構築

export function buildSemanticModel(
  circuit: CircuitJson,
  issues: IssueCollector,
  options: BuildOptions = {},
): SemanticModel {
  const defs = indexDefinitions(circuit.moduleDefinitions ?? [], issues);
  const cycles = findCycles(defs, issues);
  const cyclicEdges = cycleEdgeSet(cycles);

  const modules = new Map<string, ModuleModel>();
  for (const [name, def] of defs) {
    const built = issues.isolate(
      'modules',
      { scope: 'module', entityId: name, moduleName: name },
      () => buildModule(def, defs, cyclicEdges, issues, options),
    );
    if (built) modules.set(name, built);
  }

  const topModule = circuit.topModule ?? '';
  if (topModule === '') {
    issues.error({
      scope: 'document',
      code: 'missing-top-module',
      message: 'topModule が指定されていない',
      action: 'skip',
      pointer: '/topModule',
    });
  } else if (!modules.has(topModule)) {
    issues.error({
      scope: 'document',
      code: 'unknown-top-module',
      message: `topModule "${topModule}" に対応する Module Definition がない`,
      action: 'skip',
      pointer: '/topModule',
    });
  }

  return {
    topModule,
    modules,
    clockDomains: buildClockDomains(circuit.clockDomains ?? [], issues),
    waivers: buildWaivers(circuit.waivers ?? [], issues),
    cycles,
  };
}

function indexDefinitions(
  list: readonly ModuleDefinitionJson[],
  issues: IssueCollector,
): Map<string, ModuleDefinitionJson> {
  const out = new Map<string, ModuleDefinitionJson>();
  for (const def of list) {
    if (typeof def?.moduleName !== 'string' || def.moduleName === '') {
      issues.error({
        scope: 'module',
        code: 'module-missing-name',
        message: 'moduleName が無い Module Definition を無視した',
        action: 'skip',
      });
      continue;
    }
    if (out.has(def.moduleName)) {
      issues.warn({
        scope: 'module',
        code: 'duplicate-module-definition',
        message: `Module Definition "${def.moduleName}" が重複している。後の定義を採用した`,
        action: 'fallback',
        entityId: def.moduleName,
      });
    }
    out.set(def.moduleName, def);
  }
  return out;
}

// ---------------------------------------------------------------- 循環検出

/**
 * Module 階層の循環を検出する (仕様書 §4.1「循環参照は禁止する」)。
 * 検出しても構築は止めず、循環をなす Instance だけを Placeholder にする (§8)。
 */
function findCycles(
  defs: ReadonlyMap<string, ModuleDefinitionJson>,
  issues: IssueCollector,
): string[][] {
  const cycles: string[][] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  const visit = (name: string): void => {
    const s = state.get(name);
    if (s === 'done') return;
    if (s === 'visiting') {
      const at = stack.indexOf(name);
      const cycle = stack.slice(at >= 0 ? at : 0);
      cycle.push(name);
      cycles.push(cycle);
      issues.error({
        scope: 'module',
        code: 'cyclic-hierarchy',
        message: `Module 階層が循環している: ${cycle.join(' → ')}`,
        action: 'placeholder',
        entityId: name,
        detail: { cycle },
      });
      return;
    }

    state.set(name, 'visiting');
    stack.push(name);
    for (const child of childModuleNames(defs.get(name))) {
      if (defs.has(child)) visit(child);
    }
    stack.pop();
    state.set(name, 'done');
  };

  for (const name of defs.keys()) visit(name);
  return cycles;
}

function childModuleNames(def: ModuleDefinitionJson | undefined): string[] {
  if (!def) return [];
  return (def.symbols ?? [])
    .filter((s) => s?.type === 'module')
    .map((s) => referencedModuleName(s))
    .filter((n): n is string => typeof n === 'string' && n !== '');
}

function referencedModuleName(s: SymbolJson): string | undefined {
  return s.moduleDefinition ?? s.moduleName;
}

/** 「親 → 子」のうち循環を閉じる辺を集める。ここだけ Placeholder にする。 */
function cycleEdgeSet(cycles: readonly string[][]): Set<string> {
  const out = new Set<string>();
  for (const cycle of cycles) {
    for (let i = 0; i + 1 < cycle.length; i++) out.add(`${cycle[i]}>${cycle[i + 1]}`);
  }
  return out;
}

// ---------------------------------------------------------------- Module

function buildModule(
  def: ModuleDefinitionJson,
  defs: ReadonlyMap<string, ModuleDefinitionJson>,
  cyclicEdges: ReadonlySet<string>,
  issues: IssueCollector,
  options: BuildOptions,
): ModuleModel {
  const name = def.moduleName;
  const ports = buildPorts(def.ports ?? [], 'declared', issues, { scope: 'module', moduleName: name, entityId: name });
  const portsByName = byName(ports);

  const symbols: SymbolModel[] = [];
  const symbolsByInstanceName = new Map<string, SymbolModel>();

  for (const raw of def.symbols ?? []) {
    const built = issues.isolate(
      'symbols',
      { scope: 'symbol', entityId: raw?.id, moduleName: name },
      () => buildSymbol(raw, name, defs, cyclicEdges, issues, options),
    );
    if (!built) continue;

    const existing = symbolsByInstanceName.get(built.instanceName);
    if (existing) {
      issues.error({
        scope: 'symbol',
        code: 'duplicate-instance-name',
        message: `Module "${name}" 内で instanceName "${built.instanceName}" が重複している (${existing.id} と ${built.id})`,
        action: 'skip',
        entityId: built.id,
        moduleName: name,
      });
      continue;
    }
    symbols.push(built);
    symbolsByInstanceName.set(built.instanceName, built);
  }

  const nets: NetModel[] = [];
  const seenNetNames = new Set<string>();
  for (const raw of def.nets ?? []) {
    const built = issues.isolate(
      'nets',
      { scope: 'net', entityId: raw?.name, moduleName: name },
      () => buildNet(raw, name, portsByName, symbolsByInstanceName, seenNetNames, issues),
    );
    if (built) nets.push(built);
  }

  const inCycle = [...cyclicEdges].some((e) => e.startsWith(`${name}>`) || e.endsWith(`>${name}`));

  for (const composition of def.busCompositions ?? []) {
    for (const diagnostic of validateBusComposition(composition)) {
      issues.warn({
        scope: 'module',
        code: `bus-composition-${diagnostic.code}`,
        message: diagnostic.message,
        action: 'none',
        entityId: composition.id,
        moduleName: name,
      });
    }
  }

  return {
    name,
    displayName: def.displayName,
    ports,
    portsByName,
    symbols,
    symbolsByInstanceName,
    nets,
    busCompositions: (def.busCompositions ?? []).filter((composition) => composition?.id),
    inCycle,
  };
}

// ---------------------------------------------------------------- Symbol

/** Port 解決前の Symbol。type ごとの分岐で共有する。 */
type SymbolBase = Omit<SymbolModel, 'ports' | 'portsByName' | 'portsUnknown' | 'moduleName' | 'placeholder'>;

function buildSymbol(
  raw: SymbolJson,
  moduleName: string,
  defs: ReadonlyMap<string, ModuleDefinitionJson>,
  cyclicEdges: ReadonlySet<string>,
  issues: IssueCollector,
  options: BuildOptions,
): SymbolModel | undefined {
  if (raw?.$delete === true) return undefined;

  if (typeof raw?.id !== 'string' || raw.id === '') {
    issues.error({
      scope: 'symbol',
      code: 'symbol-missing-id',
      message: `Module "${moduleName}" に id の無い Symbol がある`,
      action: 'skip',
      moduleName,
    });
    return undefined;
  }
  if (typeof raw.instanceName !== 'string' || raw.instanceName === '') {
    issues.error({
      scope: 'symbol',
      code: 'symbol-missing-instance-name',
      message: `Symbol "${raw.id}" に instanceName が無い`,
      action: 'skip',
      entityId: raw.id,
      moduleName,
    });
    return undefined;
  }

  const base: SymbolBase = {
    id: raw.id,
    type: raw.type,
    variant: raw.variant,
    instanceName: raw.instanceName,
    properties: raw.properties ?? {},
    presentation: raw.presentation ?? {},
    enabled: raw.enabled !== false,
  };

  if (raw.type === 'module') {
    return buildModuleInstance(raw, base, moduleName, defs, cyclicEdges, issues);
  }

  // Module 以外は、明示 Port があればそれを、無ければ Symbol ライブラリを使う。
  const declared = raw.ports;
  if (declared && declared.length > 0) {
    const ports = buildPorts(declared, 'declared', issues, {
      scope: 'symbol',
      entityId: raw.id,
      moduleName,
    });
    return { ...base, ports, portsByName: byName(ports), portsUnknown: false };
  }

  const fromLibrary = options.portProvider?.portsOf(raw);
  if (fromLibrary) {
    return { ...base, ports: fromLibrary, portsByName: byName(fromLibrary), portsUnknown: false };
  }

  // ライブラリが未知と答えた。誤った「ポートが無い」エラーを出さないため保留する。
  issues.info({
    scope: 'symbol',
    code: 'symbol-ports-unknown',
    message: `Symbol "${raw.instanceName}" (type=${raw.type}${raw.variant ? `, variant=${raw.variant}` : ''}) の Port 一覧を確定できない。端点の検査を保留した`,
    action: 'none',
    entityId: raw.id,
    moduleName,
  });
  return { ...base, ports: [], portsByName: new Map(), portsUnknown: true };
}

function buildModuleInstance(
  raw: SymbolJson,
  base: SymbolBase,
  parentModule: string,
  defs: ReadonlyMap<string, ModuleDefinitionJson>,
  cyclicEdges: ReadonlySet<string>,
  issues: IssueCollector,
): SymbolModel {
  const target = referencedModuleName(raw);

  if (!target) {
    issues.error({
      scope: 'symbol',
      code: 'module-instance-no-target',
      message: `Module Instance "${raw.instanceName}" が moduleDefinition / moduleName を持たない`,
      action: 'placeholder',
      entityId: raw.id,
      moduleName: parentModule,
    });
    return {
      ...base,
      ports: [],
      portsByName: new Map(),
      portsUnknown: true,
      placeholder: { kind: 'missing-module', moduleName: '(未指定)' },
    };
  }

  const def = defs.get(target);
  if (!def) {
    issues.error({
      scope: 'symbol',
      code: 'missing-module-definition',
      message: `Module Instance "${raw.instanceName}" の参照先 "${target}" が定義されていない`,
      action: 'placeholder',
      entityId: raw.id,
      moduleName: parentModule,
    });
    return {
      ...base,
      moduleName: target,
      ports: [],
      portsByName: new Map(),
      portsUnknown: true,
      placeholder: { kind: 'missing-module', moduleName: target },
    };
  }

  // Module Instance の Port は参照先 Definition の Port がそのまま外向きの顔になる。
  const ports = buildPorts(def.ports ?? [], 'module-definition', issues, {
    scope: 'symbol',
    entityId: raw.id,
    moduleName: parentModule,
  });

  const symbol: SymbolModel = {
    ...base,
    moduleName: target,
    ports,
    portsByName: byName(ports),
    portsUnknown: false,
  };

  // 循環を閉じる辺だけを Placeholder にする。循環に関わらない他の Instance は普通に描く。
  if (cyclicEdges.has(`${parentModule}>${target}`)) {
    symbol.placeholder = { kind: 'cyclic-hierarchy', cycle: [parentModule, target] };
  }

  return symbol;
}

// ---------------------------------------------------------------- Port

function buildPorts(
  list: readonly PortJson[],
  source: PortModel['source'],
  issues: IssueCollector,
  ctx: { scope: 'module' | 'symbol'; entityId?: string; moduleName?: string },
): PortModel[] {
  const out: PortModel[] = [];
  const seen = new Set<string>();

  for (const p of list) {
    if (p?.$delete === true) continue;
    if (typeof p?.name !== 'string' || p.name === '') {
      issues.error({
        ...ctx,
        code: 'port-missing-name',
        message: 'name の無い Port を無視した',
        action: 'skip',
      });
      continue;
    }
    if (seen.has(p.name)) {
      issues.error({
        ...ctx,
        code: 'duplicate-port-name',
        message: `Port "${p.name}" が重複している。最初の定義を採用した`,
        action: 'skip',
      });
      continue;
    }
    if (p.direction !== 'input' && p.direction !== 'output' && p.direction !== 'inout') {
      issues.error({
        ...ctx,
        code: 'port-bad-direction',
        message: `Port "${p.name}" の direction が不正: ${String(p.direction)}`,
        action: 'skip',
      });
      continue;
    }

    seen.add(p.name);
    const model: PortModel = {
      name: p.name,
      direction: p.direction,
      width: widthOf(p),
      source,
    };
    if (p.displayName !== undefined) model.displayName = p.displayName;
    if (p.role !== undefined) model.role = p.role;
    if (p.side !== undefined) model.side = p.side;
    if (p.order !== undefined) model.order = p.order;
    if (p.activeLevel !== undefined) model.activeLevel = p.activeLevel;
    out.push(model);
  }

  out.sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));
  return out;
}

/** `width` と `range.msb/lsb` の2通りの表記を吸収する (仕様書 §4.4)。 */
function widthOf(p: PortJson): number | string {
  if (p.width !== undefined) return p.width;
  if (p.range) {
    const msb = Number(p.range.msb);
    const lsb = Number(p.range.lsb);
    if (Number.isFinite(msb) && Number.isFinite(lsb)) return Math.abs(msb - lsb) + 1;
    return `${String(p.range.msb)}:${String(p.range.lsb)}`;
  }
  return 1;
}

function byName(ports: readonly PortModel[]): Map<string, PortModel> {
  return new Map(ports.map((p) => [p.name, p]));
}

// ---------------------------------------------------------------- Net

function buildNet(
  raw: NetJson,
  moduleName: string,
  selfPorts: ReadonlyMap<string, PortModel>,
  symbols: ReadonlyMap<string, SymbolModel>,
  seenNames: Set<string>,
  issues: IssueCollector,
): NetModel | undefined {
  if (raw?.$delete === true) return undefined;

  if (typeof raw?.name !== 'string' || raw.name === '') {
    issues.error({
      scope: 'net',
      code: 'net-missing-name',
      message: `Module "${moduleName}" に name の無い Net がある`,
      action: 'skip',
      moduleName,
    });
    return undefined;
  }
  if (seenNames.has(raw.name)) {
    issues.warn({
      scope: 'net',
      code: 'duplicate-net-name',
      message: `Net "${raw.name}" が重複している`,
      action: 'force-render',
      entityId: raw.name,
      moduleName,
    });
  }
  seenNames.add(raw.name);

  const endpoints: ResolvedEndpoint[] = [];
  const dropped: DroppedEndpoint[] = [];

  for (const rawEndpoint of raw.endpoints ?? []) {
    const resolved = resolveEndpoint(rawEndpoint, selfPorts, symbols);
    if (resolved.ok) {
      endpoints.push(resolved.value);
    } else {
      dropped.push(resolved.error);
      // 仕様書 §8: 不正 Endpoint は端点だけ除外し、残りを描画する
      issues.error({
        scope: 'endpoint',
        code: resolved.error.code,
        message: `Net "${raw.name}": ${resolved.error.message}`,
        action: 'skip',
        entityId: raw.name,
        moduleName,
        detail: { endpoint: resolved.error.raw },
      });
    }
  }

  if (endpoints.length < 2) {
    issues.warn({
      scope: 'net',
      code: 'net-underconnected',
      message: `Net "${raw.name}" の有効な端点が ${endpoints.length} 個しかない。線としては描かない`,
      action: endpoints.length === 0 ? 'skip' : 'force-render',
      entityId: raw.name,
      moduleName,
    });
  }

  const net: NetModel = {
    name: raw.name,
    endpoints,
    dropped,
    junctions: (raw.junctions ?? []).filter((j) => j?.$delete !== true),
    enabled: raw.enabled !== false,
  };
  if (raw.width !== undefined) net.width = raw.width;
  if (raw.role !== undefined) net.role = raw.role;
  if (raw.waypoints !== undefined) net.waypoints = raw.waypoints;
  if (raw.routeStyle !== undefined) net.routeStyle = raw.routeStyle;
  if (raw.arrow !== undefined) net.arrow = raw.arrow;
  if (raw.arrowSize !== undefined) net.arrowSize = raw.arrowSize;
  if (raw.throughput !== undefined) net.throughput = raw.throughput;
  if (raw.visualStrokeWidth !== undefined) net.visualStrokeWidth = raw.visualStrokeWidth;
  if (raw.visualStroke !== undefined) net.visualStroke = raw.visualStroke;
  if (raw.throughputOffset !== undefined) net.throughputOffset = raw.throughputOffset;
  return net;
}

function resolveEndpoint(
  raw: string,
  selfPorts: ReadonlyMap<string, PortModel>,
  symbols: ReadonlyMap<string, SymbolModel>,
): { ok: true; value: ResolvedEndpoint } | { ok: false; error: DroppedEndpoint } {
  const parsed = parseEndpoint(raw);
  if (!parsed.ok) {
    return {
      ok: false,
      error: { raw, code: `endpoint-${parsed.error.code}`, message: parsed.error.message },
    };
  }

  const e = parsed.endpoint;

  if (e.instance === SELF) {
    const port = selfPorts.get(e.port);
    if (!port) {
      return {
        ok: false,
        error: {
          raw,
          code: 'endpoint-unknown-self-port',
          message: `現在 Module に Port "${e.port}" が無い ("${raw}")`,
        },
      };
    }
    return { ok: true, value: { endpoint: e, target: { kind: 'self-port', port } } };
  }

  const symbol = symbols.get(e.instance);
  if (!symbol) {
    return {
      ok: false,
      error: {
        raw,
        code: 'endpoint-unknown-instance',
        message: `インスタンス "${e.instance}" が見つからない ("${raw}")`,
      },
    };
  }

  if (symbol.portsUnknown) {
    return {
      ok: true,
      value: { endpoint: e, target: { kind: 'unvalidated', symbol, portName: e.port } },
    };
  }

  const port = symbol.portsByName.get(e.port);
  if (!port) {
    return {
      ok: false,
      error: {
        raw,
        code: 'endpoint-unknown-port',
        message: `"${e.instance}" に Port "${e.port}" が無い (候補: ${[...symbol.portsByName.keys()].join(', ') || 'なし'})`,
      },
    };
  }

  return { ok: true, value: { endpoint: e, target: { kind: 'symbol-port', symbol, port } } };
}

// ---------------------------------------------------------------- Clock Domain / Waiver

function buildClockDomains(
  list: readonly ClockDomainJson[],
  issues: IssueCollector,
): Map<string, ClockDomainModel> {
  const out = new Map<string, ClockDomainModel>();
  for (const d of list) {
    if (d?.$delete === true) continue;
    if (typeof d?.id !== 'string' || d.id === '') {
      issues.error({
        scope: 'document',
        code: 'clock-domain-missing-id',
        message: 'id の無い Clock Domain を無視した',
        action: 'skip',
      });
      continue;
    }
    const parsed = typeof d.clock === 'string' ? parseEndpoint(d.clock) : undefined;
    if (!parsed?.ok) {
      issues.warn({
        scope: 'document',
        code: 'clock-domain-bad-clock',
        message: `Clock Domain "${d.id}" の clock を解析できない: ${String(d.clock)}`,
        action: 'force-render',
        entityId: d.id,
      });
    }
    const model: ClockDomainModel = {
      id: d.id,
      clock: parsed?.ok ? parsed.endpoint : undefined,
      clockRaw: String(d.clock ?? ''),
    };
    if (d.displayName !== undefined) model.displayName = d.displayName;
    if (d.color !== undefined) model.color = d.color;
    out.set(d.id, model);
  }
  return out;
}

/** 仕様書 §9: Waiver は Path 限定かつ理由必須。理由の無いものは採用しない。 */
function buildWaivers(list: readonly WaiverJson[], issues: IssueCollector): WaiverJson[] {
  const out: WaiverJson[] = [];
  for (const w of list) {
    if (w?.$delete === true) continue;
    if (typeof w?.id !== 'string' || w.id === '') {
      issues.error({
        scope: 'document',
        code: 'waiver-missing-id',
        message: 'id の無い Waiver を無視した',
        action: 'skip',
      });
      continue;
    }
    if (typeof w.reason !== 'string' || w.reason.trim() === '') {
      issues.error({
        scope: 'document',
        code: 'waiver-missing-reason',
        message: `Waiver "${w.id}" に reason が無い。理由の無い Waiver は適用しない`,
        action: 'skip',
        entityId: w.id,
      });
      continue;
    }
    const hasPath = (w.path && w.path.length > 0) || (w.from !== undefined && w.to !== undefined);
    if (!hasPath) {
      issues.error({
        scope: 'document',
        code: 'waiver-not-path-scoped',
        message: `Waiver "${w.id}" が Path 限定になっていない (path または from/to が必要)`,
        action: 'skip',
        entityId: w.id,
      });
      continue;
    }
    out.push(w);
  }
  return out;
}
