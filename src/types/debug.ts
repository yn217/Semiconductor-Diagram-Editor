/**
 * Development-only debugging API for the CAD application.
 *
 * Exposes internal geometry, layout, and rendering state for inspection in the browser console.
 * This is a read-only interface; modifications through these methods have no effect.
 *
 * Ownership (Source of Truth per ARCHITECTURE_GATE.md §7):
 * - getLayout(): diagram.layout由来、GeometryEngineを通っていない
 * - getScene()/getSymbolGeometry()/getPortGeometry(): RenderScene由来、独自計算禁止
 * - getSelection()/getViewport()/getDragPreview(): UI state由来
 */

import type { LayoutNode, RenderScene, SymbolGeometry, Size } from '../core/layout/types';
import type { ConnectionPin } from '../core/symbols/types';
import type { Viewport } from '../interaction/viewport';
import type { RoutingCoverage } from '../core/routing/orthogonal';
import type { UserOverridesJson } from '../core/model/types';

/**
 * Debug API for inspecting diagram geometry, layout, and rendering state.
 *
 * All coordinate values are in document coordinate system (pan/zoom/viewBox/devicePixelRatio
 * not applied). Timestamps reflect the most recent layout recalculation or UI state change.
 *
 * @see ARCHITECTURE_GATE.md §7
 * @see R2_VERTICAL_SLICE_DESIGN.md §8
 */
export interface CADDebug {
  /**
   * Get the saved document layout (diagram.layout) as-is.
   *
   * This is the input to the GeometryEngine, before any coordinate transformation or
   * rendering optimizations. Owned by the layout engine; does not reflect any ongoing
   * drag preview, selection, or rendering state.
   *
   * Returns null if no diagram is currently loaded.
   *
   * Source of Truth: diagram.layout由来、GeometryEngineを通っていない
   */
  getLayout(): { flat: LayoutNode[]; size: Size } | null;

  /**
   * Get the actual RenderScene passed to the rendering pipeline.
   *
   * This is the GeometryEngine's output — the transformed, finalized geometry ready for
   * SVG rendering, routing, and hit testing. Must be implemented as a pure read of the same
   * RenderScene instance that the SVG renderer uses; never independently recomputed.
   *
   * Returns null if no diagram is currently loaded or if RenderScene generation fails.
   *
   * Source of Truth: RenderScene由来、独自計算禁止
   */
  getScene(): RenderScene | null;

  /**
   * Look up a single SymbolGeometry from the current RenderScene by id.
   *
   * Searches getScene().symbols for a matching geometry. Returns null if not found
   * or if no scene is available.
   *
   * Source of Truth: RenderScene由来、独自計算禁止
   *
   * @param id - The node id to look up
   */
  getSymbolGeometry(id: string): SymbolGeometry | null;

  /**
   * Look up a single ConnectionPin (port geometry) from the current RenderScene.
   *
   * Searches getScene().symbols for a matching SymbolGeometry, then returns the
   * port with the given name if found. Returns null if not found or if no scene
   * is available.
   *
   * Source of Truth: RenderScene由来、独自計算禁止
   *
   * @param symbolId - The symbol id to search in
   * @param portName - The port name to look up
   */
  getPortGeometry(symbolId: string, portName: string): ConnectionPin | null;

  /**
   * Get the list of currently selected node ids.
   *
   * Returns an empty array if no nodes are selected.
   */
  getSelection(): string[];

  /**
   * Get the current viewport (pan/zoom state).
   *
   * Reflects the user's current view settings (viewBox position and dimensions).
   */
  getViewport(): Viewport;

  /**
   * Get the current drag preview state, if a drag is in progress.
   *
   * Returns null if no drag is currently active. When a drag is active, returns a map of
   * node id → offset ({ dx, dy }) in model coordinates.
   *
   * The offset is applied as a CSS/SVG transform on the committed symbol geometry;
   * the base SymbolGeometry and port coordinates are not modified during drag.
   */
  getDragPreview(): { offsets: Record<string, { dx: number; dy: number }> } | null;

  /**
   * Get the Router v2 coverage tally from the most recent layout pass
   * (GAP_CLOSURE_IMPLEMENTATION_SPEC.md §7.5, RTE-3/VQ-4).
   *
   * `totalBranches` is every routed net branch across the whole diagram;
   * `v2Branches`/`v1Branches`/`mixedBranches` partition it by
   * routingModeFor()'s classification. v2RoutedBranches / v2EligibleBranches
   * (per spec) is `v2Branches / (v2Branches + mixedBranches)` — mixed
   * branches are v2-eligible on one end but didn't route as v2-v2.
   *
   * Source of Truth: src/core/routing/orthogonal.ts's module-level counters,
   * reset once per layoutDiagram()/layoutDiagramWithElk() call — not
   * independently recomputed here.
   */
  getRoutingCoverage(): RoutingCoverage;

  /**
   * Compute Router v2 application rate from a RoutingCoverage object.
   *
   * Returns the ratio of v2Branches / totalBranches as a decimal (0.0 to 1.0).
   * Returns 0 if totalBranches is 0 to avoid division by zero.
   *
   * @param coverage - The RoutingCoverage object from getRoutingCoverage()
   * @returns Application rate as a decimal (0.0 to 1.0)
   */
  getRoutingApplicationRate(coverage: RoutingCoverage): number;

  /**
   * Get the current `user-overrides.json` layer (position/size constraints,
   * added by drag/resize commits) exactly as held in the document store.
   *
   * This is the layer Undo/Redo snapshots and restores — added to help
   * diagnose cases where a Undo doesn't visually restore the exact pre-edit
   * layout (e.g. resize-then-undo not matching the original geometry): compare
   * this JSON before and after such a round-trip to see whether the
   * constraint data itself differs, as opposed to the layout engine producing
   * different pixels from identical constraint data.
   *
   * Source of Truth: documentStore.ts の layers.overrides をそのまま返す
   * (独自計算・再構築なし)。
   */
  getOverrides(): UserOverridesJson | null;
}

declare global {
  interface Window {
    /**
     * Development-only debug API.
     *
     * Only available in development mode. Undefined in production builds.
     * Never use this in application code; it is for console inspection only.
     */
    __CAD_DEBUG__?: CADDebug;
  }
}
