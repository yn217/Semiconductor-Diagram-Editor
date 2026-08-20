/**
 * 読み込み結果から配置を導出する。
 *
 * 配置は再生成可能なキャッシュなので (仕様書 §3.2)、状態として抱えず
 * 解決済みドキュメントからの派生値として計算する。
 *
 * 2段構えにしてある:
 *   1. 素朴な層別配置を同期で作り、まず図を出す
 *   2. ELK.js を Worker で走らせ、終わったら質の高い配置へ差し替える
 *
 * ELK が失敗しても 1 の結果が残るので、図が消えることはない (§8 best-effort)。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { IssueCollector } from '../core/issues/issues';
import { layoutDiagram, layoutDiagramWithElk, rerouteOnly, type LayoutOptions } from '../core/layout/layout';
import { resolveLayoutSettings, type LayoutSettings } from '../core/layout/settings';
import type { DiagramLayout } from '../core/layout/types';
import { createElkClient, type ElkClient } from '../core/layout/elkClient';
import { runCdcCheck, type CdcResult } from '../core/checks/cdc';
import type { LoadedProject } from '../core/document/load';
import { lintDiagramLayout, type LintDiagnostic } from '../core/quality/schematicLint';

/** run* コールバックを除いた内部表現。base/refined の state はこの形で持つ。 */
interface CoreDiagramResult {
  layout: DiagramLayout | undefined;
  settings: LayoutSettings;
  /** 読み込みと配置の Issue を合流させたもの。Problems / Status はこれを見る。 */
  issues: IssueCollector;
  /** ELK による配置が反映済みか。 */
  refined: boolean;
  /**
   * 今の内容では図を作れず、直前の正常な図を出しているか (§8)。
   * true のときは図と Problems の内容が一致しないので、UI で明示する。
   */
  stale: boolean;
  /** CDC 検査の結果 (仕様書 §9)。 */
  cdc: CdcResult;
  qualityDiagnostics: LintDiagnostic[];
}

export interface DiagramResult extends CoreDiagramResult {
  /**
   * R6/R8: 明示的な "Auto Layout" ユーザー操作からのみ呼ぶこと。ELK を強制的に
   * 再実行する (drag からは絶対に呼ばない — docs/10_ACCEPTANCE_TESTS.md §H)。
   */
  runAutoLayout: () => void;
  /**
   * R6/R8: 明示的な "Reroute" ユーザー操作からのみ呼ぶこと。Symbol position /
   * Module bounds は一切変更せず、配線経路だけを引き直す
   * (docs/10_ACCEPTANCE_TESTS.md §F)。
   */
  runReroute: () => void;
  /**
   * GAP_CLOSURE_IMPLEMENTATION_SPEC.md §12 (PR-10) の限定実装: reroute 1回ぶんの
   * Undo。document store の Undo履歴 (drag/resize/JSON編集などが共有するコア機構、
   * src/state/history.ts) には触れない — reroute はそもそも document を変更しない
   * ("layout-only") ため、そちらへ統合するには Router を再実行させずに
   * DiagramLayout スナップショットを復元できる仕組みへコア機構自体を拡張する
   * 必要があり、全編集経路のUndo/Redoに対するリスクが大きいと判断し見送った。
   * 代わりに、このhook内だけで完結する「直前のrerouteを1回だけ戻す」機能を
   * 追加する — reroute→Undoの基本ケースを実際に動くようにする最小限の一歩。
   * 複数回のreroute履歴やRedoはスコープ外 (未実装)。
   */
  rerouteUndo: {
    /** 戻せる reroute があるか。無ければ Undo ボタン側は通常の document Undo を使う。 */
    available: boolean;
    /** いつ reroute が行われたか (document history の対応する時刻と比較するため)。 */
    at: number | undefined;
    /** 直前の reroute を取り消し、その場で再配線せずスナップショットをそのまま戻す。 */
    undo: () => void;
  };
}

export function useDiagramLayout(
  loaded: LoadedProject | undefined,
  options: LayoutOptions = {},
  /**
   * R6: 直前の編集が drag/resize commit (positional-only) だったことを示す
   * one-shot フラグ。true のときはこの effect が消費して false へ戻し、ELK を
   * 呼ばずに base (決定論的な naive レイアウト、position constraint は含む)
   * をそのまま採用する。ARCHITECTURE_GATE.md の「ELK は explicit Auto Layout
   * action でのみ実行する。drag では呼ばない」を満たすための実装。
   *
   * @see R6_INTERACTION_SEPARATION_DESIGN.md
   */
  positionalEditRef?: { current: boolean },
): DiagramResult | undefined {
  const key = JSON.stringify(options);

  /**
   * 直近の正常な描画 (仕様書 §8 preserveLastValidRender)。
   * 新しい解決が全面的に失敗しても、直前の図を出し続けるために持つ。
   */
  const lastValidLayout = useRef<DiagramLayout | undefined>(undefined);

  const base = useMemo(() => {
    if (!loaded) return undefined;

    const issues = new IssueCollector();
    issues.merge(loaded.issues);

    const settings = resolveLayoutSettings(loaded.resolved.drawing);
    // R6: positional-only edit (drag/resize) のときは refitModules() の
    // 子要素再パッキングをスキップする。これが真因で、ELK を止めただけでは
    // 無関係な symbol が動く問題は直らなかった
    // (R6_INTERACTION_SEPARATION_DESIGN.md §2.2、Sonnet レビューで発見)。
    // ref は effect 側でのみリセットする (このメモ内では読むだけ)。
    const layout = layoutDiagram(loaded.model, loaded.resolved.drawing, issues, options, {
      skipModuleRefit: positionalEditRef?.current ?? false,
      preserveChildPositions: positionalEditRef?.current ?? false,
    });

    // CDC 検査は配置に依存しない。図が作れなくても走らせる (仕様書 §9)
    const cdc = runCdcCheck(loaded.model, loaded.resolved.drawing, issues);

    if (layout) {
      lastValidLayout.current = layout;
      return { layout, settings, issues, refined: false, stale: false, cdc, qualityDiagnostics: lintDiagramLayout(layout, { grid: settings.routingGrid, minSymbolSpacing: 16 }) } satisfies CoreDiagramResult;
    }

    // 図を出せなかった。設定が許すなら直前の図を残す
    const preserve = loaded.resolved.drawing.renderPolicy?.preserveLastValidRender !== false;
    if (preserve && lastValidLayout.current) {
      issues.warn({
        scope: 'document',
        code: 'preserved-last-valid-render',
        message: '今回の内容では図を作れなかったため、直前の正常な図を表示している',
        action: 'fallback',
      });
      return {
        layout: lastValidLayout.current,
        settings,
        issues,
        refined: false,
        stale: true,
        cdc,
        qualityDiagnostics: lintDiagramLayout(lastValidLayout.current, { grid: settings.routingGrid, minSymbolSpacing: 16 }),
      } satisfies CoreDiagramResult;
    }

    return {
      layout: undefined,
      settings,
      issues,
      refined: false,
      stale: false,
      cdc,
      qualityDiagnostics: [],
    } satisfies CoreDiagramResult;
    // options は内容比較したいので key 経由で依存させる
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, key]);

  const [refined, setRefined] = useState<CoreDiagramResult | undefined>(undefined);
  const elkRef = useRef<ElkClient | undefined>(undefined);
  const generation = useRef(0);
  const rerouteSnapshot = useRef<{ before: CoreDiagramResult; at: number } | undefined>(undefined);

  useEffect(() => {
    return () => {
      elkRef.current?.dispose();
      elkRef.current = undefined;
    };
  }, []);

  // rerouteUndo は「直前の reroute だけを、間に他の編集を挟まず戻す」場合にだけ
  // 意味を持つ。`loaded` (document store 側の編集) が変わったら無効化する —
  // そうしないと、無関係な新しい編集の後に古い reroute-before スナップショットで
  // 上書きしてしまう。
  useEffect(() => {
    rerouteSnapshot.current = undefined;
  }, [loaded]);

  useEffect(() => {
    if (!loaded || !base?.layout) {
      setRefined(undefined);
      return;
    }

    // R6: drag/resize commit の直後は ELK を呼ばない。base (この commit の
    // position constraint を含む、決定論的な naive レイアウト) をそのまま
    // 採用する。無関係な symbol の位置は base の性質上、動かない
    // (buildTree() は layoutConstraints を見ないため、トポロジーが同じなら
    // 同じ座標を返す — R6_INTERACTION_SEPARATION_DESIGN.md §2 参照)。
    if (positionalEditRef?.current) {
      positionalEditRef.current = false;
      setRefined(undefined);
      return;
    }

    // 走っている途中で入力が変わったら、古い結果は捨てる
    const mine = ++generation.current;
    let cancelled = false;

    void (async () => {
      try {
        elkRef.current ??= await createElkClient();
        const issues = new IssueCollector();
        issues.merge(loaded.issues);
        const cdc = runCdcCheck(loaded.model, loaded.resolved.drawing, issues);

        const layout = await layoutDiagramWithElk(
          loaded.model,
          loaded.resolved.drawing,
          issues,
          elkRef.current,
          options,
        );

        if (cancelled || mine !== generation.current || !layout) return;
        lastValidLayout.current = layout;
        setRefined({ layout, settings: base.settings, issues, refined: true, stale: false, cdc, qualityDiagnostics: lintDiagramLayout(layout, { grid: base.settings.routingGrid, minSymbolSpacing: 16 }) });
      } catch {
        // 素朴な配置のまま使う。ここで図を消さないのが要点
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, key, base?.layout]);

  /**
   * R6/R8 (docs/10_ACCEPTANCE_TESTS.md §H): 明示的な Auto Layout 操作。
   * drag/resize からは絶対に呼ばれない (positionalEditRef を経由しない、
   * 独立した非同期処理)。ELK を強制的に再実行し、成功すれば結果を採用する。
   */
  const runAutoLayout = useCallback(() => {
    if (!loaded || !base?.layout) return;
    const mine = ++generation.current;
    void (async () => {
      try {
        elkRef.current ??= await createElkClient();
        const issues = new IssueCollector();
        issues.merge(loaded.issues);
        const cdc = runCdcCheck(loaded.model, loaded.resolved.drawing, issues);
        const layout = await layoutDiagramWithElk(
          loaded.model,
          loaded.resolved.drawing,
          issues,
          elkRef.current,
          options,
        );
        if (mine !== generation.current || !layout) return;
        lastValidLayout.current = layout;
        setRefined({ layout, settings: base.settings, issues, refined: true, stale: false, cdc, qualityDiagnostics: lintDiagramLayout(layout, { grid: base.settings.routingGrid, minSymbolSpacing: 16 }) });
      } catch {
        // 失敗しても現状の表示を維持する (§8 best-effort)
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, key, base]);

  /**
   * R6/R8 (docs/10_ACCEPTANCE_TESTS.md §F): 明示的な Reroute 操作。
   * 現在表示中のツリー (refined ?? base) に対して配線だけを引き直す。
   * rerouteOnly() は rect を一切変更しないため、Symbol position / Module
   * bounds は完全に不変であることが保証される。
   */
  const runReroute = useCallback(() => {
    const current = refined ?? base;
    if (!loaded || !current?.layout) return;
    const issues = new IssueCollector();
    issues.merge(loaded.issues);
    const cdc = runCdcCheck(loaded.model, loaded.resolved.drawing, issues);
    const layout = rerouteOnly(
      current.layout,
      loaded.model,
      current.settings,
      loaded.resolved.drawing,
      issues,
    );
    // Undo用に「引き直す前」のCoreDiagramResultをまるごと保存する
    // (layout/issues/cdcすべて — Undoは新たに何も計算せず、そのまま戻す)。
    rerouteSnapshot.current = { before: current, at: Date.now() };
    lastValidLayout.current = layout;
    setRefined({ ...current, layout, issues, cdc, qualityDiagnostics: lintDiagramLayout(layout, { grid: current.settings.routingGrid, minSymbolSpacing: 16 }) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, base, refined]);

  const undoReroute = useCallback(() => {
    const snapshot = rerouteSnapshot.current;
    if (!snapshot) return;
    rerouteSnapshot.current = undefined;
    lastValidLayout.current = snapshot.before.layout ?? lastValidLayout.current;
    setRefined(snapshot.before);
  }, []);

  const result = refined ?? base;
  if (!result) return undefined;
  return {
    ...result,
    runAutoLayout,
    runReroute,
    rerouteUndo: {
      available: rerouteSnapshot.current !== undefined,
      at: rerouteSnapshot.current?.at,
      undo: undoReroute,
    },
  };
}
