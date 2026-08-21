/**
 * Best-effort rendering の中核 (仕様書 §8)。
 *
 * すべてのステージ (parse → merge → model → layout → route → render → check) が
 * この収集器を通す。ステージは例外で停止せず、Issue を積んで処理を続行する。
 * 例外隔離の粒度は Document > Module > Symbol > Net > Endpoint > Junction > Constraint。
 */

export type Severity = 'error' | 'warning' | 'info';

/** 例外を隔離する単位。粗い順に並べてある。 */
export type IssueScope =
  | 'document'
  | 'module'
  | 'symbol'
  | 'net'
  | 'endpoint'
  | 'junction'
  | 'constraint';

/**
 * その問題に対して実際に何をしたか。仕様書 §8 は Status への明記を要求する。
 * `none` は描画に影響しなかったもの (情報提示のみ)。
 */
export type IssueAction = 'skip' | 'fallback' | 'force-render' | 'placeholder' | 'none';

export interface Issue {
  severity: Severity;
  scope: IssueScope;
  /** 機械可読なコード。UI のグルーピングとテストの断定に使う。 */
  code: string;
  message: string;
  action: IssueAction;
  /** 該当エンティティ。Problems パネルからのジャンプ先になる。 */
  entityId?: string;
  /** 所属 Module Definition 名。 */
  moduleName?: string;
  /** JSON エディタでハイライトするための JSON Pointer。 */
  pointer?: string;
  /** 追加情報 (端点文字列、重なった相手の id など)。 */
  detail?: Record<string, unknown>;
}

/** 「N 件中 M 件を描画した」を Status バーへ出すための集計 (仕様書 §8)。 */
export interface StageCount {
  attempted: number;
  succeeded: number;
}

export class IssueCollector {
  private readonly items: Issue[] = [];
  private readonly counts = new Map<string, StageCount>();

  add(issue: Issue): void {
    this.items.push(issue);
  }

  error(i: Omit<Issue, 'severity'>): void {
    this.add({ ...i, severity: 'error' });
  }

  warn(i: Omit<Issue, 'severity'>): void {
    this.add({ ...i, severity: 'warning' });
  }

  info(i: Omit<Issue, 'severity'>): void {
    this.add({ ...i, severity: 'info' });
  }

  /**
   * 1 エンティティ分の処理を隔離して実行する。
   *
   * 想定内の失敗は `fn` が自ら Issue を積んで `undefined` を返す。
   * 想定外の例外はここで捕まえ、そのエンティティだけを落として全体は継続する。
   */
  isolate<T>(
    key: string,
    context: Pick<Issue, 'scope' | 'entityId' | 'moduleName' | 'pointer'>,
    fn: () => T | undefined,
  ): T | undefined {
    this.bump(key, 'attempted');
    try {
      const result = fn();
      if (result !== undefined) this.bump(key, 'succeeded');
      return result;
    } catch (e) {
      this.error({
        ...context,
        code: 'internal-error',
        message: e instanceof Error ? e.message : String(e),
        action: 'skip',
        detail: { stack: e instanceof Error ? e.stack : undefined },
      });
      return undefined;
    }
  }

  private bump(key: string, field: keyof StageCount): void {
    const c = this.counts.get(key) ?? { attempted: 0, succeeded: 0 };
    c[field] += 1;
    this.counts.set(key, c);
  }

  /** `isolate` を使わないステージが手動で件数を報告するための入口。 */
  count(key: string, attempted: number, succeeded: number): void {
    const c = this.counts.get(key) ?? { attempted: 0, succeeded: 0 };
    c.attempted += attempted;
    c.succeeded += succeeded;
    this.counts.set(key, c);
  }

  all(): readonly Issue[] {
    return this.items;
  }

  bySeverity(s: Severity): Issue[] {
    return this.items.filter((i) => i.severity === s);
  }

  has(code: string): boolean {
    return this.items.some((i) => i.code === code);
  }

  countsOf(key: string): StageCount {
    return this.counts.get(key) ?? { attempted: 0, succeeded: 0 };
  }

  allCounts(): ReadonlyMap<string, StageCount> {
    return this.counts;
  }

  /** Status バー向けの要約。例: `Rendered 84/87 symbols`。 */
  summary(): string[] {
    return [...this.counts.entries()]
      .filter(([, c]) => c.attempted > 0)
      .map(([key, c]) => `${key} ${c.succeeded}/${c.attempted}`);
  }

  /** 別ステージ (Worker 越しなど) の結果を取り込む。 */
  merge(other: IssueCollector): void {
    for (const i of other.all()) this.add(i);
    for (const [k, c] of other.allCounts()) this.count(k, c.attempted, c.succeeded);
  }
}
