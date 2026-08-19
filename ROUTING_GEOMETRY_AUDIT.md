# Routing Geometry Computation Audit

## Executive Summary

The codebase exhibits significant fragmentation in geometry computation across 8+ independent code paths. No unified "Geometry Engine" serves as a single source of truth. This audit documents every location where geometry is computed, with file:line references.

**Key findings:**
- Port anchor coordinates lack normal vectors and minimumLead (target requirement)
- 6 of 12 symbol defs use standard pattern; 6 use custom ad-hoc logic
- Routing obstacles exist but unused and have no keep-out concept
- Drag preview applies transforms only, no geometry recomputation
- Element Map correctly reuses layout data (good pattern)
- Reroute-only capability does not exist

**Migration risk:** HIGH for port-anchor changes (load-bearing across routing/rendering/drag); MEDIUM for symbol-bounds; LOW for obstacle-list refactoring.

---

## 1. Port Anchor Coordinates

**Type Definition:** src/core/symbols/types.ts lines 35-51
Current PortAnchor: name, direction, side, at{x,y}, role, activeLevel, width, label, labelHidden
MISSING: exit-direction normal vector and minimumLead value (required by target architecture)

**Symbol Definition Files - Standard Pattern (uses distributeOnSide):**
- ff.ts lines 70-100: 5 variants
- memory.ts: 4 variants  
- logicGates.ts lines 69-90: 8 variants
- logicCloud.ts lines 71-88: 1 variant
- arithmetic.ts lines 46-56: 2 variants
- structural.ts lines 38-104: IO symbols

**Symbol Definition Files - Custom Pattern:**
- mux.ts lines 55-89: Custom inputAnchors (not using distributeOnSide)
- clock.ts lines 56-127: Custom computeMetrics called from measure/ports/render
- cdc.ts lines 63-78: Custom with explicit constants
- edgeDetector.ts lines 59-66: Fixed SIZE + percentage positioning
- structural.ts: Junction with custom 4-point placement

**Geometry Helpers:**
- src/core/symbols/geometry.ts lines 27-61: distributeOnSide and pointOnSide (no normal vectors)

**Layout Computation:**
- src/core/layout/layout.ts lines 454-518: collapsedNode delegates to instantiate()
- src/core/layout/layout.ts lines 747-824: placeModulePorts/portPoints (no normal vectors)

---

## 2. Symbol Bounds/Size

**Each symbol def implements measure(props, style): Size**

Using minimumBox helper:
- src/core/symbols/geometry.ts lines 67-78
- Used by: ff, memory, logicGates, logicCloud, arithmetic, structural-io

Custom calculation:
- mux.ts lines 41-48: Scales with inputCount
- clock.ts lines 104-107: Uses computeMetrics result
- cdc.ts lines 63-69: Explicit constant summation
- edgeDetector.ts line 17: Fixed SIZE constant

**Layout integration:**
- src/core/layout/layout.ts lines 300-378: layoutModule computes frame size from children
- src/core/layout/layout.ts lines 454-518: collapsedNode uses instantiate().size
- src/core/layout/layout.ts lines 200-254: refitModules recomputes module ports on resize
- src/core/symbols/registry.ts lines 90-117: instantiate applies SizeOverride scaling

---

## 3. Routing Obstacles / Keep-Out Geometry

**buildObstacleSet():** src/core/routing/orthogonal.ts lines 240-246
Uses raw child.rect as obstacles with NO buffer/margin. Obstacle set created but NOT actively used (unused _obstacles parameter at line 195).

VERDICT: No keep-out geometry separate from render bounds.

---

## 4. Drag-Preview Coordinates

**Implementation:** src/interaction/useCanvasInteraction.ts lines 632-636
Applies only offset (dx, dy) without recomputing ports.

**Consumption:** src/render/DiagramView.tsx lines 66-68
CSS transform applied at group level only.

VERDICT: Does NOT recompute port positions. For symbols with data-dependent ports, preview may show stale positions.

---

## 5. Element Map Bounds

**buildRenderScene():** src/packages/mcp-server/src/renderScene.ts lines 61-96
Uses node.rect directly (line 71) and placement.outer directly (line 81). NO independent recomputation.

VERDICT: CORRECT PATTERN. Derives from shared DiagramLayout. No duplication.

---

## 6. Hit Test Geometry

**Canvas hit test:** src/interaction/useCanvasInteraction.ts lines 385-394
Uses LayoutNode.rect directly. No separate hit geometry. No tolerance/margin.

**Handle hit test:** lines 396-414
Has tolerance of HANDLE_HIT_PX = 8.

**MCP render scene:** src/packages/mcp-server/src/renderScene.ts lines 136-150
Uses entity boundingBox. Has NET_HIT_RADIUS = 3, PORT_HIT_RADIUS = 4.

VERDICT: No formalized hit geometry separate from render bounds.

---

## 7. Resize Capability

**All symbols support resize via SizeOverride:** src/core/symbols/registry.ts lines 119-150
Port coordinates scaled proportionally. When symbol resized, port positions NOT recomputed if measure/ports depend on size.

**For Modules:** src/core/layout/layout.ts lines 200-254 (refitModules)
Line 253: placeModulePorts IS called on module frame resize.

**For Symbols:** Port recomputation NOT triggered on symbol resize.

VERDICT: No "fixed-size" symbols enforced. All scalable. But port recomputation is asymmetric.

---

## 8. ELK Invocation Points

**src/ui/useDiagramLayout.ts lines 111-148**

Triggers on:
- Change to loaded (document content changes)
- Change to key (options parameter changes)
- Change to base?.layout (base layout result changes)

Does NOT trigger on:
- Drag move
- Drag resize  
- Manual reroute

VERDICT: CORRECT. ELK runs only on document changes, not during transient UI operations.

---

## 9. Reroute-Only Capability

**rerouteAll() function:** src/core/layout/layout.ts lines 256-263
Called from finalize() (line 181). NOT exposed as public API. NOT reachable via UI.

**Ribbon button:** src/ui/Ribbon.tsx
Label: "再配線（現在は未実装）"
NO handler.

VERDICT: Reroute-only command DOES NOT EXIST.

---

## Symbol Definition Inventory (12 files)

Standard pattern (6 files):
- ff.ts: 5 variants
- memory.ts: 4 variants
- logicGates.ts: 8 variants
- logicCloud.ts: 1 variant
- arithmetic.ts: 2 variants
- structural.ts (IO): Fixed size

Custom ad-hoc pattern (4 files):
- mux.ts: Custom inputAnchors
- clock.ts: Custom computeMetrics shared by measure/ports/render
- cdc.ts: Explicit constants + percentage positioning
- edgeDetector.ts: Fixed SIZE + percentage positioning

Metadata only (2 files):
- index.ts: Registration
- schemaAliases.ts: Type mapping

---

## Migration Risk Assessment

**Safe for incremental migration (LOW RISK):**
1. 6 standard distributeOnSide symbols - can update per-type
2. Routing obstacle margins - router is sole consumer
3. Hit geometry formalization - isolated from layout

**Load-bearing (ATOMIC CHANGE REQUIRED - HIGH/VERY HIGH RISK):**
1. Symbol bounds computation - affects layout, render, resize, drag preview, element map
2. Port anchor coordinates - most coupled: layout, router, render, element map, drag preview, hit test
3. Module port placement - affects frame layout, constraints, render, element map
4. ELK integration - if expanding beyond position, must coordinate layout/render/element map

---

## Recommendations for Next Phase

1. Introduce ConnectionPin type
   - Add normal: unit vector perpendicular to side, pointing outward
   - Add minimumLead: pixels of forced straight lead before routing bends
   - Update distributeOnSide and custom placement functions

2. Formalize SymbolGeometry as first-class output
   - bounds, fixedSize, ports (now ConnectionPin[]), visualOutline
   - routingKeepout, selectionBounds, hitGeometry
   - Store in LayoutNode for uniform consumption

3. Activate obstacle checking
   - Use routingKeepout from SymbolGeometry
   - Implement margin parameter for clearance

4. Implement reroute-only command
   - Public entry: rerouteOnly(layout, model, settings)
   - Wire to Ribbon UI

5. Strengthen drag preview
   - Recompute SymbolGeometry for dynamic symbols
   - Apply offsets to both node.rect and node.ports
   - Validate port anchors move in lockstep

6. Standardize symbol defs
   - Migrate MUX, CDC, EdgeDetector to structured helpers
   - Deprecate percentage-based positioning
