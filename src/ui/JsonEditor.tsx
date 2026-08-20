/**
 * Monaco による JSON エディタ (仕様書 §12)。
 *
 * 同梱スキーマを登録して補完とインライン検証を効かせる。
 * 編集は debounce して circuit レイヤへ流し、Canvas が追随する。
 *
 * ここで単キーショートカットを奪われないことが重要 (Checklist 明記項目)。
 * Monaco は自前でキーを処理するので Canvas 側のハンドラへは届かないが、
 * `bindings.ts` の `isTextEntryTarget` も `.monaco-editor` を見て二重に守っている。
 *
 * 図形 ⇄ JSON の双方向ナビゲーション (ユーザー要望) をここに実装する:
 *   - 外部から `revealRange()` を呼ぶと、該当範囲を選択してスクロールする
 *   - カーソル位置が変わるたびに、その行を含む直近オブジェクトの
 *     id/instanceName/name/moduleName を推定して `onCursorEntity` へ渡す
 * どちらも「厳密な AST」ではなく `sourceLocate.ts` と同じ素朴なスキャンに
 * 基づく。失敗しても JSON 編集そのものは止めない。
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';

import { SCHEMAS, type SchemaName } from '../core/schema/validate';
import type { SourceRange } from '../core/io/sourceLocate';

// Monaco の worker は自前で供給する。CDN からは読ませない
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'json') return new jsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
    return new editorWorker();
  },
};

/** ドキュメント種別 → スキーマの対応。モデル URI で紐付ける。 */
const SCHEMA_URI: Record<SchemaName | 'diagram-css', string> = {
  circuit: 'inmemory://schema/circuit.json',
  drawing: 'inmemory://schema/drawing.json',
  project: 'inmemory://schema/project.json',
  'user-overrides': 'inmemory://schema/user-overrides.json',
  layout: 'inmemory://schema/layout.json',
  'workspace-state': 'inmemory://schema/workspace-state.json',
  constraints: 'inmemory://schema/constraints.json',
  'feature-map': 'inmemory://schema/feature-map.json',
  'symbol-catalog': 'inmemory://schema/symbol-catalog.json',
  'concept-diagram': 'inmemory://schema/concept-diagram.json',
  'diagram-css': 'inmemory://schema/diagram-css.css',
};

const MODEL_URI: Record<SchemaName | 'diagram-css', string> = {
  circuit: 'inmemory://model/circuit.json',
  drawing: 'inmemory://model/drawing-defaults.json',
  project: 'inmemory://model/project.json',
  'user-overrides': 'inmemory://model/user-overrides.json',
  layout: 'inmemory://model/layout.json',
  'workspace-state': 'inmemory://model/workspace-state.json',
  constraints: 'inmemory://model/constraints.json',
  'feature-map': 'inmemory://model/feature-map.json',
  'symbol-catalog': 'inmemory://model/symbol-catalog.json',
  'concept-diagram': 'inmemory://model/concept-diagram.json',
  'diagram-css': 'inmemory://model/diagram.css',
};

let schemasRegistered = false;

function registerSchemas(): void {
  if (schemasRegistered) return;
  schemasRegistered = true;

  monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: false,
    enableSchemaRequest: false,
    schemas: (Object.keys(SCHEMAS) as SchemaName[]).map((name) => ({
      uri: SCHEMA_URI[name],
      fileMatch: [MODEL_URI[name]],
      schema: SCHEMAS[name],
    })),
  });
}

/** カーソル行から遡って直近の `"key": "value"` を推定する。粗い近似でよい。 */
const ENTITY_KEYS = ['id', 'instanceName', 'name', 'moduleName'] as const;
export type EntityKey = (typeof ENTITY_KEYS)[number];

function findEnclosingEntity(
  model: monaco.editor.ITextModel,
  lineNumber: number,
): { key: EntityKey; value: string } | undefined {
  const maxLookback = 60;
  for (let li = lineNumber; li > Math.max(0, lineNumber - maxLookback); li--) {
    const text = model.getLineContent(li);
    for (const key of ENTITY_KEYS) {
      const m = new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`).exec(text);
      if (m) return { key, value: m[1]! };
    }
    // 直近の閉じ括弧に達したら、そこより上のオブジェクトは別要素とみなして打ち切る
    if (li !== lineNumber && /^\s*\}/.test(text)) break;
  }
  return undefined;
}

export interface JsonEditorProps {
  kind: SchemaName | 'diagram-css';
  value: string;
  onChange: (text: string) => void;
  /** 変更を伝えるまでの待ち時間。打鍵ごとに再解決しないため。 */
  debounceMs?: number;
  readOnly?: boolean;
  /** エディタの言語 (JSON スキーマ検証を skip する場合に指定)。 */
  language?: string;
  /** カーソルが指す要素が変わるたびに呼ぶ (JSON → 図形の逆方向連携)。 */
  onCursorEntity?: (entity: { key: EntityKey; value: string } | undefined) => void;
  /** CSS パースエラー (CSS エディタ用)。 */
  cssParseErrors?: { line: number; message: string }[];
}

export interface JsonEditorHandle {
  /** 指定範囲を選択してスクロールする。図形 → JSON ジャンプの着地点。 */
  revealRange: (range: SourceRange) => void;
}

export const JsonEditor = forwardRef<JsonEditorHandle, JsonEditorProps>(function JsonEditor(
  { kind, value, onChange, debounceMs = 500, readOnly, language, onCursorEntity, cssParseErrors },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | undefined>(undefined);
  const model = useRef<monaco.editor.ITextModel | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** 自分が流した変更が戻ってきたときに再設定しないための印。 */
  const local = useRef(false);

  useImperativeHandle(
    ref,
    () => ({
      revealRange: (range) => {
        const instance = editor.current;
        if (!instance) return;
        const monacoRange = new monaco.Range(
          range.startLine,
          range.startColumn,
          range.endLine,
          range.endColumn,
        );
        instance.revealRangeInCenter(monacoRange, monaco.editor.ScrollType.Smooth);
        instance.setSelection(monacoRange);
        instance.focus();
      },
    }),
    [],
  );

  useEffect(() => {
    if (!host.current) return;
    registerSchemas();

    const uri = monaco.Uri.parse(MODEL_URI[kind]);
    const m =
      monaco.editor.getModel(uri) ?? monaco.editor.createModel(value, language ?? 'json', uri);
    model.current = m;

    const instance = monaco.editor.create(host.current, {
      model: m,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 12,
      lineNumbers: 'on',
      scrollBeyondLastLine: false,
      tabSize: 2,
      readOnly: readOnly ?? false,
      renderWhitespace: 'none',
    });
    editor.current = instance;

    const sub = instance.onDidChangeModelContent(() => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        local.current = true;
        onChange(instance.getValue());
      }, debounceMs);
    });

    const cursorSub = onCursorEntity && language !== 'css'
      ? instance.onDidChangeCursorPosition((e) => {
          onCursorEntity(findEnclosingEntity(m, e.position.lineNumber));
        })
      : undefined;

    return () => {
      if (timer.current) clearTimeout(timer.current);
      sub.dispose();
      cursorSub?.dispose();
      instance.dispose();
    };
    // kind ごとにエディタを作り直す
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, language]);

  // 外から値が変わったとき (Canvas 編集・Undo) だけ差し替える
  useEffect(() => {
    const instance = editor.current;
    if (!instance) return;
    if (local.current) {
      local.current = false;
      return;
    }
    if (instance.getValue() === value) return;

    // カーソル位置を保って書き換える
    const position = instance.getPosition();
    instance.setValue(value);
    if (position) instance.setPosition(position);
  }, [value]);

  // CSS パースエラーをモナコマーカーとして表示
  useEffect(() => {
    const instance = editor.current;
    const m = model.current;
    if (!instance || !m || language !== 'css') return;

    if (!cssParseErrors || cssParseErrors.length === 0) {
      monaco.editor.setModelMarkers(m, 'css-parser', []);
      return;
    }

    const markers = cssParseErrors.map((error) => ({
      startLineNumber: error.line,
      startColumn: 1,
      endLineNumber: error.line,
      endColumn: 1000,
      message: error.message,
      severity: monaco.MarkerSeverity.Error,
    }));
    monaco.editor.setModelMarkers(m, 'css-parser', markers);
  }, [cssParseErrors, language]);

  return <div className="json-editor" ref={host} />;
});

/** どのファイルを編集するかを選ぶタブ付きのパネル。 */
export interface JsonEditorPanelHandle {
  /** 指定タブを開いて該当範囲へジャンプする。 */
  revealInTab: (kind: SchemaName, range: SourceRange) => void;
}

export interface JsonEditorPanelProps {
  documents: Array<{
    kind: SchemaName | 'diagram-css';
    label: string;
    text: string;
    readOnly?: boolean;
    language?: string;
  }>;
  onChange: (kind: SchemaName | 'diagram-css', text: string) => void;
  onCursorEntity?: (entity: { key: EntityKey; value: string } | undefined) => void;
  cssParseErrors?: { line: number; message: string }[];
  onApplyCss?: (text: string) => Promise<void>;
  /** Ribbonで選ばれたDocument種別。documentsの非同期追加後にも該当タブを開く。 */
  activeKind?: SchemaName | 'diagram-css';
}

export const JsonEditorPanel = forwardRef<JsonEditorPanelHandle, JsonEditorPanelProps>(
  function JsonEditorPanel({ documents, onChange, onCursorEntity, cssParseErrors, onApplyCss, activeKind }, ref) {
    const [active, setActive] = useState(0);
    const [cssApplying, setCssApplying] = useState(false);
    const current = documents[Math.min(active, documents.length - 1)];
    const editorRef = useRef<JsonEditorHandle>(null);
    const pending = useRef<SourceRange | undefined>(undefined);

    /**
     * pending の範囲を適用する。JSON パネルを今開いた直後は Suspense の
     * 遅延読み込みと Monaco 自体のマウントが終わっていないことがあるため、
     * editorRef が用意されるまで再試行する。
     *
     * requestAnimationFrame はタブが非アクティブだと発火が止まる
     * (ブラウザの省電力機構) ため、ここは setTimeout を使う。
     */
    const tryFlushPending = useCallback((attemptsLeft = 40) => {
      const range = pending.current;
      if (!range) return;
      if (editorRef.current) {
        pending.current = undefined;
        editorRef.current.revealRange(range);
        return;
      }
      if (attemptsLeft <= 0) {
        pending.current = undefined;
        return;
      }
      setTimeout(() => tryFlushPending(attemptsLeft - 1), 25);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        revealInTab: (kind, range) => {
          const idx = documents.findIndex((d) => d.kind === kind);
          if (idx === -1) return;
          pending.current = range;
          if (idx !== active) setActive(idx);
          else tryFlushPending();
        },
      }),
      [documents, active, tryFlushPending],
    );

    // タブが切り替わった (= エディタが作り直された) ときにも保留分を適用する
    useEffect(() => {
      tryFlushPending();
    }, [active, tryFlushPending]);

    useEffect(() => {
      if (!activeKind) return;
      const index = documents.findIndex((document) => document.kind === activeKind);
      if (index >= 0 && index !== active) setActive(index);
    }, [active, activeKind, documents]);

    const handleApplyCss = useCallback(async () => {
      if (!onApplyCss || !current || current.kind !== 'diagram-css') return;
      setCssApplying(true);
      try {
        await onApplyCss(current.text);
      } finally {
        setCssApplying(false);
      }
    }, [onApplyCss, current]);

    const isCssTab = current?.language === 'css';

    return (
      <section className="panel panel--editor">
        <div className="editor-tabs">
          {documents.map((d, i) => (
            <button
              key={d.kind}
              type="button"
              className={i === active ? 'is-active' : ''}
              onClick={() => setActive(i)}
            >
              {d.label}
            </button>
          ))}
        </div>

        {current && (
          <JsonEditor
            ref={editorRef}
            kind={current.kind}
            value={current.text}
            onChange={(text) => onChange(current.kind, text)}
            language={current.language}
            cssParseErrors={isCssTab ? cssParseErrors : undefined}
            {...(onCursorEntity && !isCssTab ? { onCursorEntity } : {})}
            {...(current.readOnly === undefined ? {} : { readOnly: current.readOnly })}
          />
        )}

        {isCssTab && onApplyCss && (
          <div className="editor-footer">
            <button
              type="button"
              onClick={handleApplyCss}
              disabled={cssApplying || (cssParseErrors && cssParseErrors.length > 0)}
              title={cssParseErrors && cssParseErrors.length > 0 ? 'Parse errors を修正してください' : 'CSS の変更をプロジェクトへ適用します'}
            >
              {cssApplying ? '適用中…' : '適用'}
            </button>
            {cssParseErrors && cssParseErrors.length > 0 && (
              <p className="editor-error-notice">{cssParseErrors.length} 個のエラーがあります</p>
            )}
          </div>
        )}
      </section>
    );
  },
);
