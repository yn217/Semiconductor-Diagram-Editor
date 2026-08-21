import { useEffect, useMemo, useState } from "react";
import type {
  SymbolDefinition,
  SymbolPortDefinition,
  SymbolPrimitive,
} from "../core/symbolLibrary/types";
import {
  createSymbolEditor,
  editSymbol,
  redoSymbol,
  undoSymbol,
  type SymbolEditorState,
} from "../core/symbolLibrary/editorState";
import { validateSymbolDefinition } from "../core/symbolLibrary/validate";
import {
  parseSymbolDefinition,
  serializeSymbolDefinition,
  symbolFileName,
  parseSymbolLibrary,
  serializeSymbolLibrary,
  SYMBOL_LIBRARY_STORAGE_KEY,
  upsertSymbolLibrary,
} from "../core/symbolLibrary/storage";
import {
  portsCompatible,
  testPlacement,
} from "../core/symbolLibrary/testPlacement";
import {
  addVariant,
  duplicateVariant,
  removeVariant,
} from "../core/symbolLibrary/variantCommands";
import {
  clearPrimitiveImageFill,
  setPrimitiveImageFill,
} from "../core/symbolLibrary/appearance";
import {
  duplicatePrimitive,
  movePrimitiveZ,
} from "../core/symbolLibrary/editCommands";
const KEY = "semiconductor-symbol-editor-definition";
const INITIAL: SymbolDefinition = {
  format: "semiconductor-symbol",
  version: "1.0",
  id: "user.custom-symbol",
  revision: 1,
  name: "Custom Symbol",
  category: "user",
  defaultSize: { width: 160, height: 100 },
  primitives: [
    {
      id: "body",
      type: "rounded-rect",
      x: 20,
      y: 20,
      width: 120,
      height: 60,
      radius: 8,
    },
    {
      id: "title",
      type: "text",
      x: 80,
      y: 52,
      text: "CUSTOM",
      fontSize: 14,
      horizontalAlign: "center",
    },
  ],
  ports: [
    {
      id: "in",
      name: "IN",
      direction: "input",
      position: { x: 20, y: 50 },
      orientation: "left",
    },
    {
      id: "out",
      name: "OUT",
      direction: "output",
      position: { x: 140, y: 50 },
      orientation: "right",
    },
  ],
};
function load(): SymbolDefinition {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseSymbolDefinition(raw) : INITIAL;
  } catch {
    return INITIAL;
  }
}
export function SymbolFileLoader() {
  return (
    <label className="symbol-editor__file-loader">
      Load Symbol JSON
      <input
        type="file"
        accept="application/json,.json"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file)
            window.dispatchEvent(
              new CustomEvent("symbol-editor-load", { detail: file }),
            );
          event.currentTarget.value = "";
        }}
      />
    </label>
  );
}
export function SymbolEditorPage() {
  const [state, setState] = useState<SymbolEditorState>(() =>
    createSymbolEditor(load()),
  );
  const [selectedId, setSelectedId] = useState("body");
  const [tool, setTool] = useState<"select" | "port">("select");
  const [snap, setSnap] = useState(true);
  const [testOpen, setTestOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [variantId, setVariantId] = useState("base");
  const [placementSource, setPlacementSource] = useState<string>();
  const [placementConnections, setPlacementConnections] = useState<string[]>(
    [],
  );
  useEffect(() => {
    const handler = async (event: Event) => {
      const file = (event as CustomEvent<File>).detail;
      if (!file) return;
      try {
        const definition = parseSymbolDefinition(await file.text());
        setState(createSymbolEditor(definition));
        setSelectedId("");
        setNotice(`${file.name}を読み込みました`);
      } catch (error) {
        setNotice(
          error instanceof Error
            ? error.message
            : "Symbol JSONを読み込めません",
        );
      }
    };
    window.addEventListener("symbol-editor-load", handler);
    return () => window.removeEventListener("symbol-editor-load", handler);
  }, []);
  const variants = state.definition.variants ?? [];
  const activeVariant =
    variantId === "base"
      ? undefined
      : variants.find((variant) => variant.id === variantId);
  const activePrimitives =
    activeVariant?.primitives ?? state.definition.primitives;
  const selected = useMemo(
    () => activePrimitives.find((p) => p.id === selectedId),
    [activePrimitives, selectedId],
  );
  const port = state.definition.ports.find((p) => p.id === selectedId);
  type UpdateScope = "variant" | "base";
  /** Variants override visual primitives only; metadata and ports stay on the base definition. */
  const update = (
    mutate: (d: SymbolDefinition) => SymbolDefinition,
    scope: UpdateScope = "variant",
  ) =>
    setState((s) =>
      editSymbol(s, (definition) => {
        if (scope === "base" || variantId === "base") return mutate(definition);
        const variant = (definition.variants ?? []).find(
          (item) => item.id === variantId,
        );
        if (!variant) return definition;
        const virtual = mutate({
          ...definition,
          primitives: variant.primitives ?? definition.primitives,
        });
        return {
          ...definition,
          variants: (definition.variants ?? []).map((item) =>
            item.id === variantId
              ? { ...item, primitives: virtual.primitives }
              : item,
          ),
        };
      }),
    );
  const grid = (n: number) => (snap ? Math.round(n / 10) * 10 : n);
  const addVisualVariant = () => {
    const id = `variant_${Date.now()}`;
    update((d) =>
      addVariant(d, {
        id,
        name: "New Variant",
        primitives: structuredClone(d.primitives),
      }),
      "base",
    );
    setVariantId(id);
    setNotice("Variantを追加しました");
  };
  const duplicateVisualVariant = () => {
    const source = variantId === "base" ? undefined : variantId;
    if (!source) return setNotice("複製元Variantを選択してください");
    const id = `variant_${Date.now()}`;
    update((d) => duplicateVariant(d, source, id, "Copy"), "base");
    setVariantId(id);
    setNotice("Variantを複製しました");
  };
  const deleteVisualVariant = () => {
    if (variantId === "base") return;
    update((d) => removeVariant(d, variantId), "base");
    setVariantId("base");
    setNotice("Variantを削除しました");
  };
  const setImageFill = (file: File) => {
    if (!selected) return;
    const reader = new FileReader();
    reader.onload = () => {
      update((d) =>
        setPrimitiveImageFill(d, selectedId, {
          type: "image",
          source: String(reader.result),
          mode: "fit",
          opacity: 1,
          clipToShape: true,
        }),
      );
      setNotice("画像塗りつぶしを設定しました");
    };
    reader.readAsDataURL(file);
  };
  const duplicateSelected = () => {
    if (!selected) return;
    const copyId = `${selected.id}_copy_${Date.now()}`;
    update((d) => duplicatePrimitive(d, selected.id, copyId));
    setSelectedId(copyId);
  };
  const moveSelectedZ = (direction: "front" | "back") => {
    if (!selected) return;
    update((d) => movePrimitiveZ(d, selected.id, direction));
  };
  const add = (p: SymbolPrimitive) => {
    update((d) => ({ ...d, primitives: [...d.primitives, p] }));
    setSelectedId(p.id);
  };
  const addPort = (x: number, y: number) => {
    const p: SymbolPortDefinition = {
      id: `port_${Date.now()}`,
      name: "PORT",
      direction: "input",
      position: { x: grid(x), y: grid(y) },
      orientation: "left",
    };
    update((d) => ({ ...d, ports: [...d.ports, p] }), "base");
    setSelectedId(p.id);
    setTool("select");
  };
  const addPrimitive = (type: SymbolPrimitive["type"]) => {
    const id = `${type}_${Date.now()}`;
    if (type === "text")
      return add({ id, type, x: 80, y: 50, text: "TEXT", fontSize: 12 });
    if (type === "line")
      return add({ id, type, x: 25, y: 25, x2: 120, y2: 70 });
    if (type === "ellipse")
      return add({ id, type, x: 45, y: 30, width: 70, height: 40 });
    if (type === "polyline" || type === "polygon" || type === "path")
      return add({
        id,
        type,
        points: [
          { x: 25, y: 25 },
          { x: 80, y: 70 },
          { x: 125, y: 25 },
        ],
        ...(type === "path" ? { d: "M25 25 Q80 70 125 25" } : {}),
      } as SymbolPrimitive);
    if (type === "group")
      return add({
        id,
        type,
        children: activePrimitives.slice(0, 2).map((p) => p.id),
      });
    return add({
      id,
      type,
      x: 30,
      y: 30,
      width: 70,
      height: 40,
      radius: type === "rounded-rect" ? 8 : undefined,
    });
  };
  const setGeometry = (key: "x" | "y" | "width" | "height", value: number) => {
    if (!selected || !("x" in selected)) return;
    update((d) => ({
      ...d,
      primitives: d.primitives.map((p) =>
        p.id === selectedId ? ({ ...p, [key]: value } as SymbolPrimitive) : p,
      ),
    }));
  };
  const numberValue = (key: string) =>
    Number(
      (selected as unknown as Record<string, unknown> | undefined)?.[key] ?? 0,
    );
  const remove = () => {
    if (selected)
      update((d) => ({
        ...d,
        primitives: d.primitives.filter((p) => p.id !== selectedId),
      }));
    if (port)
      update((d) => ({
        ...d,
        ports: d.ports.filter((p) => p.id !== selectedId),
      }));
    setSelectedId("");
  };
  const save = () => {
    const errors = validateSymbolDefinition(state.definition).filter(
      (i) => i.severity === "error",
    );
    if (errors.length) return setNotice(errors[0]!.message);
    const text = serializeSymbolDefinition(state.definition);
    localStorage.setItem(KEY, text);
    let library: SymbolDefinition[] = [];
    try {
      const raw = localStorage.getItem(SYMBOL_LIBRARY_STORAGE_KEY);
      if (raw) library = parseSymbolLibrary(raw);
    } catch {
      /* recreate a valid library from the current definition */
    }
    localStorage.setItem(
      SYMBOL_LIBRARY_STORAGE_KEY,
      serializeSymbolLibrary(upsertSymbolLibrary(library, state.definition)),
    );
    window.dispatchEvent(new CustomEvent("symbol-definition-saved"));
    if (typeof URL.createObjectURL === "function") {
      const objectUrl = URL.createObjectURL(
        new Blob([text], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = symbolFileName(state.definition);
      a.click();
      URL.revokeObjectURL?.(objectUrl);
    }
    setNotice("保存しました");
  };
  const checks = testPlacement(state.definition);
  const handlePlacementPort = (portId: string) => {
    if (!placementSource) return setPlacementSource(portId);
    if (placementSource === portId) return setPlacementSource(undefined);
    const source = state.definition.ports.find(
      (port) => port.id === placementSource,
    );
    const destination = state.definition.ports.find(
      (port) => port.id === portId,
    );
    if (!source || !destination) return;
    const result = portsCompatible(source, destination);
    if (result.compatible) {
      setPlacementConnections((items) => [
        ...items,
        `${placementSource}:${portId}`,
      ]);
      setNotice(`Test Placement: ${result.message}`);
    } else setNotice(`Test Placement: ${result.message}`);
    setPlacementSource(undefined);
  };
  return (
    <main className="symbol-editor">
      <header className="symbol-editor__header">
        <h1>
          Symbol Editor : {state.definition.name}
          {variantId !== "base" ? ` / ${activeVariant?.name ?? variantId}` : ""}
        </h1>
        <div>
          <SymbolFileLoader />
          <button onClick={() => setState(undoSymbol)}>↶ Undo</button>
          <button onClick={() => setState(redoSymbol)}>↷ Redo</button>
          <button onClick={save}>Save Symbol</button>
          <button onClick={duplicateSelected} disabled={!selected}>
            Duplicate
          </button>
          <button onClick={() => moveSelectedZ('front')} disabled={!selected}>
            Bring Front
          </button>
          <button onClick={() => moveSelectedZ('back')} disabled={!selected}>
            Send Back
          </button>
          <button
            onClick={() => {
              setPlacementSource(undefined);
              setPlacementConnections([]);
              setTestOpen(true);
            }}
          >
            Test Placement
          </button>
        </div>
      </header>
      <div className="symbol-editor__body">
        <aside className="symbol-editor__parts">
          <h2>Parts</h2>
          <button onClick={() => setTool("select")}>↖ Select</button>
          <button onClick={() => setTool("port")}>● Port</button>
          <h3>Variants</h3>
          <select
            value={variantId}
            onChange={(e) => {
              setVariantId(e.target.value);
              setSelectedId("");
            }}
          >
            <option value="base">Base</option>
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.name}
              </option>
            ))}
          </select>
          <button onClick={addVisualVariant}>＋ Add Variant</button>
          <button
            onClick={duplicateVisualVariant}
            disabled={variantId === "base"}
          >
            Duplicate Variant
          </button>
          <button onClick={deleteVisualVariant} disabled={variantId === "base"}>
            Delete Variant
          </button>
          {(
            [
              "rect",
              "rounded-rect",
              "ellipse",
              "line",
              "polyline",
              "polygon",
              "path",
              "text",
              "group",
            ] as const
          ).map((type) => (
            <button key={type} onClick={() => addPrimitive(type)}>
              □ {type}
            </button>
          ))}
          <label>
            <input
              type="checkbox"
              checked={snap}
              onChange={(e) => setSnap(e.target.checked)}
            />{" "}
            Grid/Snap
          </label>
        </aside>
        <section className="symbol-editor__canvas">
          <svg
            viewBox="0 0 160 100"
            onClick={(e) => {
              if (tool === "port") {
                const r = e.currentTarget.getBoundingClientRect();
                addPort(
                  ((e.clientX - r.left) / r.width) * 160,
                  ((e.clientY - r.top) / r.height) * 100,
                );
              } else setSelectedId("");
            }}
          >
            <rect width="100%" height="100%" fill="white" stroke="#94a3b8" />
            {activePrimitives.map((p) => (
              <Primitive
                key={p.id}
                primitive={p}
                selected={p.id === selectedId}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedId(p.id);
                }}
              />
            ))}
            {state.definition.ports.map((p) => (
              <circle
                key={p.id}
                cx={p.position.x}
                cy={p.position.y}
                r="4"
                fill={p.id === selectedId ? "#dc2626" : "#2563eb"}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedId(p.id);
                }}
              />
            ))}
          </svg>
        </section>
        <aside className="symbol-editor__properties">
          <h2>Properties</h2>
          <label>
            Symbol ID
            <input
              value={state.definition.id}
              onChange={(e) => update((d) => ({ ...d, id: e.target.value }), "base")}
            />
          </label>
          <label>
            Name
            <input
              value={state.definition.name}
              onChange={(e) => update((d) => ({ ...d, name: e.target.value }), "base")}
            />
          </label>
          <label>
            Category
            <input
              value={state.definition.category}
              onChange={(e) =>
                update((d) => ({ ...d, category: e.target.value }), "base")
              }
            />
          </label>
          <label>
            Tags
            <input
              value={(state.definition.tags ?? []).join(", ")}
              onChange={(e) =>
                update((d) => ({
                  ...d,
                  tags: e.target.value
                    .split(",")
                    .map((tag) => tag.trim())
                    .filter(Boolean),
                }), "base")
              }
            />
          </label>
          <label>
            Description
            <textarea
              value={state.definition.description ?? ""}
              onChange={(e) =>
                update((d) => ({ ...d, description: e.target.value }), "base")
              }
            />
          </label>
          {selected && (
            <>
              <h3>Geometry</h3>
              {(["x", "y", "width", "height"] as const).map((key) => (
                <label key={key}>
                  {key}
                  <input
                    type="number"
                    value={numberValue(key)}
                    onChange={(e) => setGeometry(key, Number(e.target.value))}
                  />
                </label>
              ))}
              <h3>Appearance</h3>
              <label>
                Image Fill
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) setImageFill(file);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
              <button
                onClick={() => {
                  update((d) => clearPrimitiveImageFill(d, selectedId));
                  setNotice("画像塗りつぶしを解除しました");
                }}
              >
                Clear Image Fill
              </button>
              <button onClick={remove}>Delete</button>
            </>
          )}
          {port && (
            <>
              <h3>Port</h3>
              <label>
                Name
                <input
                  value={port.name}
                  onChange={(e) =>
                    update((d) => ({
                      ...d,
                      ports: d.ports.map((p) =>
                        p.id === selectedId
                          ? { ...p, name: e.target.value }
                          : p,
                      ),
                    }), "base")
                  }
                />
              </label>
              <label>
                Direction
                <select
                  value={port.direction}
                  onChange={(e) =>
                    update((d) => ({
                      ...d,
                      ports: d.ports.map((p) =>
                        p.id === selectedId
                          ? {
                              ...p,
                              direction: e.target
                                .value as SymbolPortDefinition["direction"],
                            }
                          : p,
                      ),
                    }), "base")
                  }
                >
                  <option value="input">Input</option>
                  <option value="output">Output</option>
                  <option value="inout">Inout</option>
                </select>
              </label>
              <label>
                Orientation
                <select
                  value={port.orientation}
                  onChange={(e) =>
                    update((d) => ({
                      ...d,
                      ports: d.ports.map((p) =>
                        p.id === selectedId
                          ? {
                              ...p,
                              orientation: e.target
                                .value as SymbolPortDefinition["orientation"],
                            }
                          : p,
                      ),
                    }), "base")
                  }
                >
                  <option>left</option>
                  <option>right</option>
                  <option>top</option>
                  <option>bottom</option>
                </select>
              </label>
              <button onClick={remove}>Delete Port</button>
            </>
          )}
          {notice}
        </aside>
      </div>
      {testOpen && (
        <div className="symbol-editor__test">
          <h2>Test Placement</h2>
          <p>
            {checks.filter((p) => p.compatible).length}/{checks.length} ports OK
          </p>
          <svg className="symbol-editor__test-canvas" viewBox="0 0 160 100">
            <rect width="160" height="100" fill="white" stroke="#94a3b8" />
            {placementConnections.map((connection) => {
              const [from, to] = connection.split(":");
              const a = state.definition.ports.find(
                (port) => port.id === from,
              )?.position;
              const b = state.definition.ports.find(
                (port) => port.id === to,
              )?.position;
              return a && b ? (
                <line
                  key={connection}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="#16a34a"
                  strokeWidth="2"
                />
              ) : null;
            })}
            {state.definition.ports.map((p) => (
              <circle
                key={p.id}
                cx={p.position.x}
                cy={p.position.y}
                r="6"
                fill={p.id === placementSource ? "#f59e0b" : "#2563eb"}
                onClick={() => handlePlacementPort(p.id)}
              />
            ))}
          </svg>
          <p>
            {placementSource
              ? "接続先Portを選択してください"
              : "Portを選択してから接続先Portを選択してください"}
          </p>
          {checks.map((p) => (
            <div key={p.portId}>
              {p.compatible ? "✓" : "✕"} {p.message}
            </div>
          ))}
          <button onClick={() => setTestOpen(false)}>Close</button>
        </div>
      )}
    </main>
  );
}
function Primitive({
  primitive,
  selected,
  onClick,
}: {
  primitive: SymbolPrimitive;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  const props = {
    stroke: selected ? "#2563eb" : "#1f2937",
    strokeWidth: selected ? 2 : 1.5,
    fill:
      primitive.type === "text" ||
      primitive.type === "line" ||
      primitive.type === "polyline" ||
      primitive.type === "path"
        ? "none"
        : "#e0f2fe",
    onClick,
  };
  const image = primitive.imageFill;
  const imageProps = image
    ? {
        href: image.source,
        opacity: image.opacity ?? 1,
        preserveAspectRatio:
          image.mode === "fill"
            ? "xMidYMid slice"
            : image.mode === "stretch"
              ? "none"
              : "xMidYMid meet",
      }
    : undefined;
  if (primitive.type === "rect" || primitive.type === "rounded-rect")
    return (
      <>
        {
          <rect
            {...props}
            x={primitive.x}
            y={primitive.y}
            width={primitive.width}
            height={primitive.height}
            rx={primitive.radius ?? 0}
          />
        }
        {image && (
          <image
            {...imageProps}
            x={primitive.x}
            y={primitive.y}
            width={primitive.width}
            height={primitive.height}
            clipPath={primitive.type === "rounded-rect" ? undefined : undefined}
            onClick={onClick}
          />
        )}
      </>
    );
  if (primitive.type === "ellipse")
    return (
      <>
        {
          <ellipse
            {...props}
            cx={primitive.x + (primitive.width ?? 0) / 2}
            cy={primitive.y + (primitive.height ?? 0) / 2}
            rx={(primitive.width ?? 0) / 2}
            ry={(primitive.height ?? 0) / 2}
          />
        }
        {image && (
          <image
            {...imageProps}
            x={primitive.x}
            y={primitive.y}
            width={primitive.width}
            height={primitive.height}
            onClick={onClick}
          />
        )}
      </>
    );
  if (primitive.type === "line")
    return (
      <line
        {...props}
        x1={primitive.x}
        y1={primitive.y}
        x2={primitive.x2}
        y2={primitive.y2}
      />
    );
  if (primitive.type === "text")
    return (
      <text
        {...props}
        x={primitive.x}
        y={primitive.y}
        fontSize={primitive.fontSize ?? 12}
      >
        {primitive.text}
      </text>
    );
  if ("points" in primitive)
    return (
      <polyline
        {...props}
        points={primitive.points.map((p) => `${p.x},${p.y}`).join(" ")}
      />
    );
  return null;
}
