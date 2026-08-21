/**
 * シンボル一覧 (`#/catalog`)。
 *
 * 仕様パッケージの `icons/catalog.html` が同梱されていなかったため、自前で用意する。
 * 単なる一覧ではなく、仕様書 §6 の要件を目視で照合できることを狙う:
 *
 *   - 節番号を添えて、どの要件に対応する図かを示す
 *   - props を変えた複数バリエーションを並べ、パラメトリックであることを示す
 *   - ポートアンカーを重ねて、配線が成立する位置に来ているかを見せる
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { allDefs } from '../core/symbols/registry';
import type { SymbolProps } from '../core/symbols/types';
import { SymbolPreview } from './SymbolPreview';
import type { SymbolDefinition, SymbolPrimitive } from '../core/symbolLibrary/types';
import { parseSymbolDefinition, parseSymbolLibrary, serializeSymbolLibrary, SYMBOL_LIBRARY_STORAGE_KEY } from '../core/symbolLibrary/storage';

interface Variation {
  label: string;
  props: SymbolProps;
}

/** 仕様書が「切り替わること」を要求している箇所を中心に、見せる値を選ぶ。 */
const VARIATIONS: Record<string, Variation[]> = {
  'logic/and': [
    { label: '2入力', props: {} },
    { label: '4入力', props: { inputCount: 4 } },
  ],
  'logic/or': [
    { label: '2入力', props: {} },
    { label: '3入力', props: { inputCount: 3 } },
  ],
  'logic/cmp': [
    { label: 'eq', props: { operation: 'eq' } },
    { label: 'ne', props: { operation: 'ne' } },
    { label: 'lt', props: { operation: 'lt' } },
    { label: 'gt', props: { operation: 'gt' } },
    { label: 'le', props: { operation: 'le' } },
    { label: 'ge', props: { operation: 'ge' } },
  ],
  'logic/cloud': [
    { label: '2→1 (既定)', props: {} },
    { label: '4→1', props: { inputCount: 4, outputCount: 1 } },
    { label: '8→4', props: { inputCount: 8, outputCount: 4 } },
    {
      label: 'collapsed',
      props: { presentation: 'collapsed', hiddenSymbols: ['a', 'b', 'c'], hiddenNets: ['n1', 'n2'] },
    },
    { label: 'expanded', props: { presentation: 'expanded' } },
  ],
  'mux/selector': [
    { label: '2入力 (既定 32×128)', props: {} },
    { label: '4入力', props: { inputCount: 4 } },
    { label: '8入力', props: { inputCount: 8 } },
  ],
  'ff/dff': [
    { label: '1bit', props: {} },
    { label: '32bit', props: { width: 32 } },
  ],
  'ff/dff-qn': [
    { label: '1bit', props: {} },
    { label: '8bit', props: { width: 8 } },
  ],
  'memory/sram1p': [{ label: '1024×32', props: { depth: 1024, width: 32 } }],
  'memory/sram2p': [{ label: '512×64', props: { depth: 512, width: 64 } }],
  'cdc/synchronizer': [
    { label: '2FF', props: { stages: 2, sourceClockDomain: 'clk_a', destinationClockDomain: 'clk_b' } },
    { label: '3FF', props: { stages: 3, sourceClockDomain: 'clk_a', destinationClockDomain: 'clk_b' } },
    { label: '4FF', props: { stages: 4 } },
  ],
  'cdc/async-fifo': [
    { label: 'collapsed', props: { presentation: 'collapsed' } },
    { label: 'architecture', props: { presentation: 'architecture', writeClockDomain: 'clk_w', readClockDomain: 'clk_r' } },
    { label: 'detailed', props: { presentation: 'detailed' } },
  ],
  'clock/icg': [
    { label: 'compact', props: { displayMode: 'compact', testEnable: true } },
    { label: 'standard (既定)', props: { displayMode: 'standard', testEnable: true } },
    { label: 'detailed', props: { displayMode: 'detailed', testEnable: true } },
    { label: 'standard, TESTENなし', props: { displayMode: 'standard', testEnable: false } },
  ],
  'legend/default': [
    {
      label: 'Connection Class',
      props: {
        entries: [
          { label: 'Clock', color: '#2166bb' },
          { label: 'Reset', color: '#c0392b' },
          { label: 'Data', color: '#1f2937' },
        ],
      },
    },
  ],
  'module/$placeholder': [
    { label: '循環参照', props: { instanceName: 'u_self', reason: '循環参照' } },
    { label: 'Module 未定義', props: { instanceName: 'u_x', reason: 'Module 未定義' } },
  ],
};

/** 節ごとの見出し。仕様書との対応を示す。 */
const SECTIONS: { ref: string; title: string }[] = [
  { ref: '§6.1', title: '論理ゲート' },
  { ref: '§6.2', title: 'MUX' },
  { ref: '§6.3', title: 'Comparator' },
  { ref: '§6.4', title: 'フリップフロップ' },
  { ref: '§6.5', title: 'メモリ' },
  { ref: '§6.6', title: 'ICG' },
  { ref: '§6.7', title: 'CDC' },
  { ref: '§6.8', title: 'エッジ検出' },
  { ref: '§6.9', title: 'Logic Cloud' },
  { ref: '§4.4', title: 'IO' },
  { ref: '§5.1', title: 'Module' },
  { ref: '§5.3', title: 'Region / Legend' },
  { ref: '§7.4', title: 'Junction' },
  { ref: '§8', title: 'Placeholder' },
  { ref: '—', title: 'その他' },
];

const ZOOMS = [1, 1.5, 2, 3];

export function CatalogPage() {
  const [showAnchors, setShowAnchors] = useState(true);
  const [filter, setFilter] = useState('');
  const [zoom, setZoom] = useState(1);
  const [customSymbols, setCustomSymbols] = useState<SymbolDefinition[]>([]);
  const libraryFileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const load = () => { try { const library = localStorage.getItem(SYMBOL_LIBRARY_STORAGE_KEY); if (library) return setCustomSymbols(parseSymbolLibrary(library)); const raw = localStorage.getItem('semiconductor-symbol-editor-definition'); setCustomSymbols(raw ? [parseSymbolDefinition(raw)] : []); } catch { setCustomSymbols([]); } };
    load();
    window.addEventListener('storage', load);
    window.addEventListener('symbol-definition-saved', load);
    return () => { window.removeEventListener('storage', load); window.removeEventListener('symbol-definition-saved', load); };
  }, []);
  const exportLibrary = () => { const text = serializeSymbolLibrary(customSymbols); const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); link.download = 'symbol-library.json'; link.click(); URL.revokeObjectURL(link.href); };
  const importLibrary = async (file: File) => { try { const definitions = parseSymbolLibrary(await file.text()); localStorage.setItem(SYMBOL_LIBRARY_STORAGE_KEY, serializeSymbolLibrary(definitions)); setCustomSymbols(definitions); window.dispatchEvent(new CustomEvent('symbol-definition-saved')); } catch { /* invalid library remains unchanged */ } };
  const filteredCustomSymbols = customSymbols.filter((symbol) => `${symbol.id} ${symbol.name} ${symbol.category} ${(symbol.tags ?? []).join(' ')} ${symbol.description ?? ''}`.toLowerCase().includes(filter.trim().toLowerCase()));

  const grouped = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const defs = allDefs()
      // 既定エイリアスは実体と重複するので一覧からは省く
      .filter((d) => d.variant !== 'default')
      .filter(
        (d) =>
          q === '' ||
          `${d.type}/${d.variant} ${d.title}`.toLowerCase().includes(q),
      );

    return SECTIONS.map((s) => ({
      ...s,
      defs: defs.filter((d) => (d.specRef ?? '—') === s.ref),
    })).filter((s) => s.defs.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const total = allDefs().filter((d) => d.variant !== 'default').length;

  return (
    <div className="catalog">
      <div className="catalog__toolbar">
        <label className="catalog__check">
          <input
            type="checkbox"
            checked={showAnchors}
            onChange={(e) => setShowAnchors(e.target.checked)}
          />
          ポートアンカーを表示
        </label>
        <input
          className="catalog__search"
          type="search"
          placeholder="シンボルを検索"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <label className="catalog__check">
          拡大
          <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
            {ZOOMS.map((z) => (
              <option key={z} value={z}>
                {z}×
              </option>
            ))}
          </select>
        </label>
        <span className="catalog__total">{total} シンボル</span>
        <button type="button" onClick={exportLibrary} disabled={customSymbols.length === 0}>Library Export</button>
        <button type="button" onClick={() => libraryFileRef.current?.click()}>Library Import</button>
        <input ref={libraryFileRef} hidden type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importLibrary(file); event.currentTarget.value = ''; }} />
      </div>

      {grouped.map((section) => (
        <section key={section.ref} className="catalog__section">
          <h2 className="catalog__heading">
            {section.title}
            <span className="catalog__ref">{section.ref}</span>
          </h2>

          <div
            className="catalog__grid"
            // 拡大時はカード幅も広げないと SVG が max-width で頭打ちになる
            style={{ '--card-min': `${280 * zoom}px` } as CSSProperties}
          >
            {section.defs.map((def) => {
              const key = `${def.type}/${def.variant}`;
              const variations = VARIATIONS[key] ?? [{ label: '', props: {} }];
              return (
                <article key={key} className="card">
                  <header className="card__header">
                    <span className="card__title">{def.title}</span>
                    <code className="card__key">{key}</code>
                  </header>
                  <div className="card__body">
                    {variations.map((v) => (
                      <figure key={v.label} className="card__figure">
                        <SymbolPreview
                          type={def.type}
                          variant={def.variant}
                          props={v.props}
                          showAnchors={showAnchors}
                          scale={zoom}
                        />
                        {v.label && <figcaption>{v.label}</figcaption>}
                      </figure>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
      {filteredCustomSymbols.length > 0 && (
        <section className="catalog__section">
          <h2 className="catalog__heading">User Library<span className="catalog__ref">Custom</span></h2>
          <div className="catalog__grid" style={{ '--card-min': `${280 * zoom}px` } as CSSProperties}>
            {filteredCustomSymbols.map((customSymbol) => <article className="card" key={customSymbol.id}><header className="card__header"><span className="card__title">{customSymbol.name}</span><code className="card__key">{customSymbol.id}</code></header><div className="card__body"><CustomSymbolPreview definition={customSymbol} /><p>{customSymbol.description ?? 'ユーザー作成Symbol'}</p><p>Revision {customSymbol.revision} · {customSymbol.ports.length} ports · {customSymbol.primitives.length} primitives</p><a href="#/symbol-editor">Symbol Editorで編集</a></div></article>)}
          </div>
        </section>
      )}
    </div>
  );
}

function CustomSymbolPreview({ definition }: { definition: SymbolDefinition }) {
  const width = Math.max(definition.defaultSize.width, 1);
  const height = Math.max(definition.defaultSize.height, 1);
  return <svg className="catalog__custom-preview" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${definition.name} preview`}>
    <rect x="0" y="0" width={width} height={height} fill="white" stroke="#cbd5e1" />
    {definition.primitives.map((primitive) => <CustomPrimitive key={primitive.id} primitive={primitive} />)}
    {definition.ports.map((port) => <circle key={port.id} cx={port.position.x} cy={port.position.y} r={Math.max(width, height) / 35} fill="#2563eb" />)}
  </svg>;
}

function CustomPrimitive({ primitive }: { primitive: SymbolPrimitive }) {
  const stroke = '#1f2937';
  if (primitive.type === 'rect' || primitive.type === 'rounded-rect') return <rect x={primitive.x} y={primitive.y} width={primitive.width ?? 0} height={primitive.height ?? 0} rx={primitive.radius ?? 0} fill="#e0f2fe" stroke={stroke} />;
  if (primitive.type === 'ellipse') return <ellipse cx={primitive.x + (primitive.width ?? 0) / 2} cy={primitive.y + (primitive.height ?? 0) / 2} rx={(primitive.width ?? 0) / 2} ry={(primitive.height ?? 0) / 2} fill="#e0f2fe" stroke={stroke} />;
  if (primitive.type === 'line') return <line x1={primitive.x} y1={primitive.y} x2={primitive.x2 ?? primitive.x} y2={primitive.y2 ?? primitive.y} stroke={stroke} />;
  if (primitive.type === 'text') return <text x={primitive.x} y={primitive.y} fontSize={primitive.fontSize ?? 12} fill={stroke}>{primitive.text}</text>;
  if ('points' in primitive) return <polyline points={primitive.points.map((point) => `${point.x},${point.y}`).join(' ')} fill={primitive.type === 'polygon' ? '#e0f2fe' : 'none'} stroke={stroke} />;
  return null;
}
