/**
 * CDC Check (仕様書 §9)。
 *
 * ルール:
 *   - Source FF と Synchronizer 初段の間の組合せ論理 → Warning
 *   - Synchronizer 段間の組合せ論理 → Error
 *   - 別 Synchronizer 後の関連信号再収束 → Warning / Potential
 *   - Logic Cloud は保守的に組合せ論理とみなす
 *   - Convergence depth 既定 2、最大推奨 4
 *   - Async FIFO は正規の多bit CDC として別ルール
 *
 * **これは Sign-off ではない。** 図から読み取れる範囲の検査であり、
 * 実際に存在する経路 (Detected) と、図の情報だけでは断定できない疑い
 * (Potential) を必ず区別する。UI 側でもその旨を明示する。
 *
 * Waiver は Path 限定かつ理由必須 (意味モデル構築時に強制済み)。
 */

import type { IssueCollector, Severity } from '../issues/issues';
import type { ModuleModel, SemanticModel, SymbolModel } from '../model/semantic';
import type { DrawingJson, WaiverJson } from '../model/types';
import { buildSignalGraph, classify, type SignalGraph } from './graph';

export type Confidence = 'detected' | 'potential';

export interface CdcFinding {
  code: string;
  severity: Severity;
  /** 図から実在が読み取れるか、疑いにとどまるか (仕様書 §9)。 */
  confidence: Confidence;
  message: string;
  /** 経路。Waiver の突き合わせに使う。 */
  path: string[];
  moduleName: string;
  entityId?: string;
  /** Waiver で抑止された場合、その理由。 */
  waivedBy?: { id: string; reason: string };
}

export interface CdcOptions {
  enabled: boolean;
  reconvergence: { enabled: boolean; maximumDepth: number };
  sourceToFirstStage: Severity;
  betweenSynchronizerStages: Severity;
}

/** 仕様書 §9: Convergence depth 既定 2、最大推奨 4。 */
const RECOMMENDED_MAX_DEPTH = 4;

export function resolveCdcOptions(drawing: DrawingJson | undefined): CdcOptions {
  const c = drawing?.checks?.cdc;
  const combo = c?.combinationalLogicBetweenFlipFlops;

  return {
    enabled: c?.enabled !== false,
    reconvergence: {
      enabled: c?.reconvergence?.enabled !== false,
      maximumDepth: clampDepth(c?.reconvergence?.maximumDepth ?? 2),
    },
    sourceToFirstStage: severityOf(combo?.sourceToFirstStage?.severity, 'warning'),
    betweenSynchronizerStages: severityOf(combo?.betweenSynchronizerStages?.severity, 'error'),
  };
}

function clampDepth(v: number): number {
  if (!Number.isFinite(v) || v < 1) return 2;
  return Math.min(Math.round(v), RECOMMENDED_MAX_DEPTH);
}

function severityOf(v: unknown, fallback: Severity): Severity {
  return v === 'error' || v === 'warning' || v === 'info' ? v : fallback;
}

export interface CdcResult {
  findings: CdcFinding[];
  /** 検査した Synchronizer の数。Status に出す。 */
  checked: number;
  /** Waiver で抑止した数。 */
  waived: number;
}

export function runCdcCheck(
  model: SemanticModel,
  drawing: DrawingJson | undefined,
  issues: IssueCollector,
): CdcResult {
  const options = resolveCdcOptions(drawing);
  if (!options.enabled) return { findings: [], checked: 0, waived: 0 };

  const findings: CdcFinding[] = [];
  let checked = 0;

  for (const module of model.modules.values()) {
    const graph = buildSignalGraph(module);

    for (const symbol of module.symbols) {
      if (!symbol.enabled) continue;
      const kind = classify(symbol);

      if (kind === 'synchronizer') {
        checked++;
        findings.push(...checkSynchronizer(graph, symbol, options));
      } else if (kind === 'async-fifo') {
        checked++;
        findings.push(...checkAsyncFifo(module, symbol));
      } else if (kind === 'gray-converter') {
        findings.push(...checkGrayConverter(graph, symbol));
      }
    }

    if (options.reconvergence.enabled) {
      findings.push(...checkReconvergence(graph, options));
    }
  }

  const { kept, waived } = applyWaivers(findings, model.waivers);
  for (const f of kept) report(f, issues);

  return { findings: kept, checked, waived };
}

// ---------------------------------------------------------------- Synchronizer

/**
 * Synchronizer の前段と段間を調べる。
 *
 * 前段: Source FF から初段までに組合せ論理があると、グリッチが同期化されて
 *       取り込まれうる → Warning。
 * 段間: 同期化の途中に論理を挟むと準安定が伝播する → Error。
 */
function checkSynchronizer(
  graph: SignalGraph,
  sync: SymbolModel,
  options: CdcOptions,
): CdcFinding[] {
  const out: CdcFinding[] = [];
  const dataInput = sync.ports.find((p) => p.direction === 'input' && p.role !== 'clock');
  if (!dataInput) return out;

  const startKey = `${sync.instanceName}.${dataInput.name}`;

  // --- Source FF → 初段 ---------------------------------------------------
  const upstream = tracePredecessors(graph, startKey);
  for (const trace of upstream) {
    if (trace.combinational.length === 0) continue;

    out.push({
      code: 'cdc-logic-before-synchronizer',
      severity: options.sourceToFirstStage,
      // 経路が図から読み取れているので detected
      confidence: 'detected',
      message:
        `Source (${trace.source}) と Synchronizer "${sync.instanceName}" 初段の間に組合せ論理がある ` +
        `(${trace.combinational.join(', ')})。グリッチが同期化されうる`,
      path: trace.path,
      moduleName: graph.module.name,
      entityId: sync.id,
    });
  }

  // --- 段間 ---------------------------------------------------------------
  // 同一 Synchronizer 内の段間は Symbol 内部なので、図の上では現れない。
  // 現れるのは「2FF Sync を2つ直列にし、その間に論理を挟んだ」形。
  const dataOutput = sync.ports.find((p) => p.direction === 'output');
  if (dataOutput) {
    const downstream = traceToNextSynchronizer(graph, `${sync.instanceName}.${dataOutput.name}`);
    for (const trace of downstream) {
      if (trace.combinational.length === 0) continue;
      out.push({
        code: 'cdc-logic-between-synchronizer-stages',
        severity: options.betweenSynchronizerStages,
        confidence: 'detected',
        message:
          `Synchronizer "${sync.instanceName}" と "${trace.target}" の段間に組合せ論理がある ` +
          `(${trace.combinational.join(', ')})。準安定が伝播しうる`,
        path: trace.path,
        moduleName: graph.module.name,
        entityId: sync.id,
      });
    }
  }

  return out;
}

interface Trace {
  source: string;
  target: string;
  path: string[];
  /** 経路上の組合せ論理インスタンス名。 */
  combinational: string[];
}

/**
 * 端子から上流へ、順序素子に当たるまで遡る。
 * 途中で通った組合せ論理を記録する。
 */
function tracePredecessors(graph: SignalGraph, start: string): Trace[] {
  const predecessors = invert(graph.successors);
  const traces: Trace[] = [];
  const seen = new Set<string>();

  const walk = (key: string, path: string[], combinational: string[]): void => {
    if (seen.has(key) || path.length > 40) return;
    seen.add(key);

    for (const prev of predecessors.get(key) ?? []) {
      const t = graph.terminals.get(prev);
      if (!t) continue;

      const nextPath = [...path, prev];

      // 順序素子に当たったらそこが源。そこまでの論理を報告する
      if (t.kind === 'sequential' || t.kind === 'synchronizer' || t.kind === 'memory') {
        traces.push({
          source: t.instance,
          target: start,
          path: [...nextPath].reverse(),
          combinational: [...combinational],
        });
        continue;
      }

      // Logic Cloud は中身が不明なので、保守的に組合せ論理として数える (§9)
      const isLogic = t.kind === 'combinational' || t.kind === 'opaque';
      const nextLogic =
        isLogic && !combinational.includes(t.instance)
          ? [...combinational, t.instance]
          : combinational;

      walk(prev, nextPath, nextLogic);
    }
  };

  walk(start, [start], []);
  return traces;
}

/** 端子から下流へ、次の Synchronizer に当たるまで進む。 */
function traceToNextSynchronizer(graph: SignalGraph, start: string): Trace[] {
  const traces: Trace[] = [];
  const seen = new Set<string>();

  const walk = (key: string, path: string[], combinational: string[]): void => {
    if (seen.has(key) || path.length > 40) return;
    seen.add(key);

    for (const next of graph.successors.get(key) ?? []) {
      const t = graph.terminals.get(next);
      if (!t) continue;
      const nextPath = [...path, next];

      if (t.kind === 'synchronizer') {
        traces.push({
          source: start,
          target: t.instance,
          path: nextPath,
          combinational: [...combinational],
        });
        continue;
      }
      // 別の順序素子に当たったら、そこで CDC 経路は終わり
      if (t.kind === 'sequential' || t.kind === 'memory') continue;

      const isLogic = t.kind === 'combinational' || t.kind === 'opaque';
      const nextLogic =
        isLogic && !combinational.includes(t.instance)
          ? [...combinational, t.instance]
          : combinational;

      walk(next, nextPath, nextLogic);
    }
  };

  walk(start, [start], []);
  return traces;
}

// ---------------------------------------------------------------- 再収束

/**
 * 別々の Synchronizer を通った信号が再び合流する箇所を探す (仕様書 §9)。
 *
 * 個々の同期化は正しくても、合流先では位相がずれた値の組み合わせが見えるため
 * 一時的に不正な状態が現れうる。図の情報だけでは「実害があるか」は判断できないので
 * **Potential** として報告する。
 */
function checkReconvergence(graph: SignalGraph, options: CdcOptions): CdcFinding[] {
  const depth = options.reconvergence.maximumDepth;

  // 各 Synchronizer 出力から depth 段までに届く端子を集める
  const reach = new Map<string, Set<string>>();

  for (const t of graph.terminals.values()) {
    if (t.kind !== 'synchronizer' || !t.symbol) continue;
    const port = t.symbol.portsByName.get(t.port);
    if (port?.direction !== 'output') continue;

    reach.set(t.instance, reachableWithin(graph, t.key, depth));
  }

  const findings: CdcFinding[] = [];
  const syncs = [...reach.keys()];
  const reported = new Set<string>();

  for (let i = 0; i < syncs.length; i++) {
    for (let j = i + 1; j < syncs.length; j++) {
      const a = syncs[i]!;
      const b = syncs[j]!;
      const shared = [...reach.get(a)!].filter((k) => reach.get(b)!.has(k));
      if (shared.length === 0) continue;

      // 合流点のうち、最初の1つを代表として報告する
      const at = shared.sort()[0]!;
      const key = `${a}|${b}|${at}`;
      if (reported.has(key)) continue;
      reported.add(key);

      findings.push({
        code: 'cdc-reconvergence',
        severity: 'warning',
        // 実害の有無は図からは断定できない
        confidence: 'potential',
        message:
          `Synchronizer "${a}" と "${b}" を通った信号が ${at} で再収束している ` +
          `(depth ${depth} 以内)。位相差により一時的に不正な組み合わせが現れうる`,
        path: [a, b, at],
        moduleName: graph.module.name,
      });
    }
  }

  return findings;
}

function reachableWithin(graph: SignalGraph, start: string, depth: number): Set<string> {
  const out = new Set<string>();
  let frontier = [start];

  for (let d = 0; d < depth * 2 && frontier.length > 0; d++) {
    const next: string[] = [];
    for (const key of frontier) {
      for (const s of graph.successors.get(key) ?? []) {
        if (out.has(s)) continue;
        const t = graph.terminals.get(s);
        // 順序素子で止める。そこから先は別のクロックサイクル
        if (t && (t.kind === 'sequential' || t.kind === 'synchronizer')) {
          out.add(s);
          continue;
        }
        out.add(s);
        next.push(s);
      }
    }
    frontier = next;
  }

  return out;
}

// ---------------------------------------------------------------- Async FIFO / Gray

/**
 * Async FIFO は正規の多bit CDC 手段 (仕様書 §9)。
 * 単体では問題にせず、Clock Domain 指定が欠けている場合だけ知らせる。
 */
function checkAsyncFifo(module: ModuleModel, symbol: SymbolModel): CdcFinding[] {
  const props = symbol.properties;
  const w = typeof props['writeClockDomain'] === 'string' ? props['writeClockDomain'] : '';
  const r = typeof props['readClockDomain'] === 'string' ? props['readClockDomain'] : '';

  if (w && r && w !== r) return [];

  return [
    {
      code: 'cdc-async-fifo-domains-unclear',
      severity: 'info',
      confidence: 'potential',
      message:
        `Async FIFO "${symbol.instanceName}" の読み書きクロックドメインが図から判別できない ` +
        `(writeClockDomain / readClockDomain を指定すると検査できる)`,
      path: [symbol.instanceName],
      moduleName: module.name,
      entityId: symbol.id,
    },
  ];
}

/**
 * Gray 変換は多bit CDC を安全にする手段だが、変換後に組合せ論理を挟むと
 * 「1度に1bitしか変わらない」性質が壊れる。
 */
function checkGrayConverter(graph: SignalGraph, symbol: SymbolModel): CdcFinding[] {
  if (symbol.variant !== 'binary-gray') return [];

  const output = symbol.ports.find((p) => p.direction === 'output');
  if (!output) return [];

  const traces = traceToNextSynchronizer(graph, `${symbol.instanceName}.${output.name}`);
  const out: CdcFinding[] = [];

  for (const t of traces) {
    if (t.combinational.length === 0) continue;
    out.push({
      code: 'cdc-logic-after-gray-encode',
      severity: 'warning',
      confidence: 'detected',
      message:
        `Gray 符号化 "${symbol.instanceName}" の後、同期化までの間に組合せ論理がある ` +
        `(${t.combinational.join(', ')})。1度に1bitだけ変わる性質が崩れる`,
      path: t.path,
      moduleName: graph.module.name,
      entityId: symbol.id,
    });
  }

  return out;
}

// ---------------------------------------------------------------- Waiver

/**
 * Waiver を適用する (仕様書 §9)。
 *
 * Path 限定なので、Waiver が指す経路と検出経路が対応するときだけ抑止する。
 * 「この種類のエラーを全部消す」はできない。
 */
function applyWaivers(
  findings: readonly CdcFinding[],
  waivers: readonly WaiverJson[],
): { kept: CdcFinding[]; waived: number } {
  const kept: CdcFinding[] = [];
  let waived = 0;

  for (const f of findings) {
    const match = waivers.find((w) => matchesPath(w, f));
    if (match) {
      waived++;
      continue;
    }
    kept.push(f);
  }

  return { kept, waived };
}

function matchesPath(waiver: WaiverJson, finding: CdcFinding): boolean {
  // code 指定があれば一致すること。無ければ全 code が対象
  if (waiver.code !== undefined && waiver.code !== finding.code) return false;

  const path = finding.path.map(bare);

  if (waiver.path && waiver.path.length > 0) {
    // Waiver の path が検出経路に順序どおり含まれること
    return containsInOrder(path, waiver.path.map(bare));
  }

  if (typeof waiver.from === 'string' && typeof waiver.to === 'string') {
    const from = path.indexOf(bare(waiver.from));
    const to = path.indexOf(bare(waiver.to));
    return from !== -1 && to !== -1 && from <= to;
  }

  return false;
}

/** `u_ff.Q` → `u_ff`。Waiver はインスタンス単位でも書ける。 */
function bare(s: string): string {
  const dot = s.indexOf('.');
  return dot === -1 ? s : s.slice(0, dot);
}

function containsInOrder(haystack: readonly string[], needle: readonly string[]): boolean {
  let i = 0;
  for (const h of haystack) {
    if (h === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return i === needle.length;
}

// ---------------------------------------------------------------- 報告

function report(f: CdcFinding, issues: IssueCollector): void {
  const prefix = f.confidence === 'potential' ? '[Potential] ' : '[Detected] ';
  const detail: Record<string, unknown> = { path: f.path, confidence: f.confidence };

  issues.add({
    severity: f.severity,
    scope: 'net',
    code: f.code,
    message: `${prefix}${f.message}`,
    // CDC の指摘は描画には影響しない
    action: 'none',
    ...(f.entityId ? { entityId: f.entityId } : {}),
    moduleName: f.moduleName,
    detail,
  });
}

function invert(map: ReadonlyMap<string, string[]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [from, tos] of map) {
    for (const to of tos) {
      const list = out.get(to) ?? [];
      list.push(from);
      out.set(to, list);
    }
  }
  return out;
}
