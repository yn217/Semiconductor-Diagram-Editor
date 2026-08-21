# AI GUI Visual Acceptance Framework — Test Infrastructure Audit

**Date**: 2026-08-19  
**Scope**: Playwright E2E setup audit in preparation for AI-driven autonomous GUI testing  
**Repository**: F:\Cordex_OpenAI\2D_CAD_Web  
**Status**: Full investigation complete; no files modified (read-only audit)

---

## Executive Summary

The repository has a **solid, recently-established Playwright E2E foundation** with 6 spec files (b1-b6) and two helper modules. The infrastructure is **production-ready for basic E2E work**, but is **incomplete for AI-driven acceptance testing** because:

1. ✅ **Reliable** Playwright browser control infrastructure exists (Chromium, correct base URL, HTML reporter)
2. ✅ **Good selector patterns** established and documented for canvas/SVG symbols, panels, buttons
3. ✅ **Helper library** (common.ts) provides drag, undo/redo, hierarchy nav, CSS editing, selector patterns
4. ❌ **No dev-only debug API** exposing live in-memory scene/selection/viewport state to browser console
5. ❌ **No screenshot comparison** infrastructure (Playwright's \	oHaveScreenshot\ not in use)
6. ❌ **MCP server exists but is disconnected** from live browser state (file-based, not in-memory)
7. ⚠️ **Windows port-reuse issue** partially mitigated but Playwright's own reuse logic may still hit it

**Key finding**: The **two greatest barriers** for an AI agent are:
- **Lack of structured geometry introspection**: AI must drive blind without knowing symbol bounds, port locations, routing diagnostics — only DOM-sniffing via Playwright.locator() works today
- **Separate MCP world**: The MCP server can query entity models from files, but cannot inspect *live* unsaved changes in the React component (selection, viewport, drag state, etc.)

**Recommendation**: Before building the AI framework, implement a minimal **dev-only \window.__CAD_DEBUG__\ global** (< 100 LOC) that exposes live state for test/debug access (see **Section 6** below).

---

## Section 1: Playwright Configuration

**File**: \playwright.config.ts\ (lines 1–33)

### Current Setup

| Setting | Value | Notes |
|---------|-------|-------|
| **Browser** | Chromium only | Desktop Chrome device preset (1280×720 viewport) |
| **Dev Server** | \
pm run dev\ on port 5173 | Vite dev server |
| **Base URL** | \http://localhost:5173\ | All tests use relative paths (e.g., \page.goto('/')\) |
| **Reporter** | HTML (\html\ reporter) | Reports in \playwright-report/\ (gitignored) |
| **Reuse Server** | \!process.env.CI\ | Reuses existing server in dev (\	rue\), fresh server in CI (\alse\) |
| **Traces** | \on-first-retry\ | Captures browser trace on test failure (Playwright inspector) |
| **Retries** | \process.env.CI ? 2 : 0\ | 2 retries in CI, 0 in local dev |
| **Workers** | \process.env.CI ? 1 : undefined\ | Serial in CI, parallel (default) in local |
| **Test Directory** | \./e2e\ | All \.spec.ts\ files in this folder run as tests |

### Relevant Lines

- L9: \	estDir: './e2e'\
- L17: \aseURL: 'http://localhost:5173'\
- L28–32: \webServer\ config (Vite, reuse enabled, 5173 hardcoded)
- L23–25: Chromium device only; no Firefox/Safari

### Observations

✅ Correctly configured for Vite dev server startup  
✅ \euseExistingServer\ flag avoids repeated server restarts in dev  
⚠️ No multi-browser strategy (only Chromium); acceptable for 2D CAD if target audience is Chromium-based  
⚠️ \webServer.command: 'npm run dev'\ starts Vite directly; does NOT use Windows PowerShell cleanup (see Section 6)

---

## Section 2: Existing E2E Specs — Selector Patterns & Reliability

**Directory**: \e2e/\ (6 spec files, b1–b6)

### Summary Table

| File | Test Name | What It Tests | Selector Reliability | Status |
|------|-----------|---------------|----------------------|--------|
| **b1-drag.spec.ts** | Drag symbol & undo | Move + position revert | ✅ Excellent | Active |
| **b2-drag-cancel.spec.ts** | Drag cancel (Esc) | Drag abort, no undo entry | ✅ Excellent | Active |
| **b3-hierarchy.spec.ts** | Hierarchy nav | Drill-down, parent, back/forward | ⚠️ Fair (fallback buttons with titles) | Active |
| **b4-css-roundtrip.spec.ts** | CSS save/reopen | FSA mocking for folder-backed projects | ⚠️ Skipped | Skipped (FSA API limitation) |
| **b5-css-constraint-delete.spec.ts** | \@constraint deletion | CSS parser mutation | ⚠️ Skipped | Skipped (FSA API limitation) |
| **b6-inspector-stability.spec.ts** | Inspector panel stability | Tab switching + selection toggle | ✅ Good | Active |

### Established Reliable Selector Patterns

All patterns verified against live app DOM (as documented in helper comments):

#### SVG Symbols (most critical for AI-driven GUI work)

\\\
g.node                    → Any symbol/node element
g.node--symbol            → Leaf/instance symbols specifically (not module-frame wrappers)
g.node--module            → Module-frame wrappers (larger, risky for drag testing)
g.node.is-selected        → Selected symbols (class added by React)
\\\

**Key insight** (b1-drag.spec.ts:26–28): Use \g.node--symbol\ to avoid accidentally selecting a module-frame wrapper, which can have resize handles. Match by text label (\hasText()\) to avoid positional \.first()\ brittleness.

#### Panels & Containers

\\\
.workspace__canvas        → Main canvas element
.workspace__side          → Right side panel (hierarchy/inspector/etc)
.panel                    → Generic panel wrapper; use with hasText() for content matching
.panel--inspector         → Inspector panel specifically (only mounted when tab is active)
\\\

**Key insight** (b6-inspector-stability.spec.ts:26–28): Inspector panel content is only mounted when its tab is active. Switching tabs unmounts/remounts the DOM tree, so inspect \isVisible()\ before making assertions.

#### Buttons (Japanese UI)

\\\
getByRole('button', { name: '元に戻す' })      → Undo button (exact text match, NO title attr)
getByRole('button', { name: 'やり直す' })      → Redo button
getByRole('button', { name: 'Inspector', exact: true })  → Tab button (exact: true required)
button[title*="Parent"], button[title*="親"]  → Fallback for buttons with title attr
\\\

**Key insight** (common.ts:80–93): Button text matching is fragile — some buttons use Japanese labels without title attributes. Use exact role/name matching, NOT title-based selectors. Tab buttons require \exact: true\ flag.

#### Hierarchy & Panel Headers

\\\
.panel { hasText('階層') }     → Hierarchy panel (matched by header text, no CSS class)
text=/Current:/i               → Hierarchy location indicator (often not visible)
\\\

**Key insight** (common.ts:253–276): Hierarchy panel has no dedicated CSS class. Match by visible header text "階層". The "Current: X" indicator is only visible when focus is active; use as fallback only.

### Fragility Issues Already Fixed (This Session)

The audit notes mention several selector-fragility bugs **already fixed in an earlier session** — future AI-driven specs must **NOT reintroduce these**:

1. **Positional locators (.first(), .nth(i))** are re-resolved on every call and can silently swap targets if DOM order changes (e.g., after Undo/re-layout). **Solution**: Use \hasText()\ to bind to semantic content, not DOM position.
   - Reference: b1-drag.spec.ts:32–43

2. **Button text vs title attribute mismatch**: Exact text matching with \getByRole('button', { name: 'text', exact: true })\ is safer than title-based selectors.
   - Reference: common.ts:80–93, b6-inspector-stability.spec.ts:27, 59

3. **Drag timing assumptions**: Fixed waits (\page.waitForTimeout(100)\) can sample mid-animation/layout. Use polling (\expect().toPass()\) to verify final state.
   - Reference: b1-drag.spec.ts:78–82

4. **Tab-dependent mounting**: Inspector panel (and other tabs) only mount when active. Must click tab first, then wait for visibility.
   - Reference: b6-inspector-stability.spec.ts:26–28

### Line-by-Line Selector Reference

| File | Lines | Key Selectors |
|------|-------|---|
| b1-drag.spec.ts | 29, 37–38 | \g.node--symbol\, \hasText('u_mux0')\ |
| b2-drag-cancel.spec.ts | 16 | \g.node--symbol\ |
| b3-hierarchy.spec.ts | 21, 48, 55 | \.workspace__canvas\, \.panel { hasText('階層') }\, \g.node--symbol\ |
| b6-inspector-stability.spec.ts | 19, 27, 31 | \.workspace__canvas\, \getByRole('button', { name: 'Inspector', exact: true })\, \.panel--inspector\ |

---

## Section 3: E2E Helpers — Exported Functions & Reusable Patterns

**Files**: 
- \e2e/helpers/common.ts\ (310 lines) — primary helper module
- \e2e/helpers/fsaSetup.ts\ (315 lines) — File System Access API mock (not widely used yet)

### Common.ts Exported Functions

See full file for complete documentation. Key reusable functions include dragSymbol(), clickSymbol(), undo(), redo(), getInspectorContainerBBox(), setCssText(), getCssText(), and hierarchy navigation helpers.

---

## Section 4: Screenshot Support & Visual Regression Infrastructure

**Current Status**: ⚠️ **Not yet implemented**

- No \	oHaveScreenshot\ usage in b1–b6 specs
- .gitignore already excludes \playwright-report/\ and \	est-results/\ (L5–6)
- No baseline screenshots committed

### Recommendation

For AI-driven acceptance testing, use **Pattern A (visual regression)** + structured geometry (Section 6):
- Capture screenshot before/after AI action
- Also expose structured geometry via \window.__CAD_DEBUG__.getElementMap()\
- Store both in test report for human audit

---

## Section 5: Existing Debug Hooks & Introspection APIs

**Current Status**: ❌ **None found**

- No \window.__\ globals in src/ or packages/ (grep verified)
- No existing debug API
- MCP server is **separate Node process**, cannot see live React state

### Live Browser State (In App.tsx & useCanvasInteraction.ts)

Critical state held in React but **not accessible via MCP**:

| State | Location | Critical for AI? |
|-------|----------|-----------------|
| \selection\ | App.tsx:57 | ✅ Yes |
| \iewport\ | useCanvasInteraction:176 | ✅ Yes |
| \diagram.layout.flat\ | App.tsx:244 | ✅ Yes |
| \dragPreview.offsets\ | useCanvasInteraction:186 | ✅ Yes |
| \ootModule\ | App.tsx:81 | ✅ Yes |

### Bridge Status

**No bridge exists today.** MCP (file-based) and browser app (in-memory) are two separate worlds.

---

## Section 6: Browser Startup & Recommendation — \window.__CAD_DEBUG__\ Dev-Only API

### Current Setup

- **Script**: \
pm run dev\ (Vite dev server on port 5173)
- **Playwright config**: Uses \
pm run dev\ directly (lines 29–32)
- **Windows issue**: Port 5173 can become stale-bound; \scripts/start-dev.ps1\ exists for cleanup but isn't used by Playwright

### Proposed Solution: \window.__CAD_DEBUG__\ Global

**Cleanest insertion point**: App.tsx, useEffect hook at end (after line 329)

Expose dev-only global:
\\\	ypescript
interface CADDebug {
  getLayout(): { flat: LayoutNode[]; size: { w, h } } | null;
  getSelection(): string[];
  getViewport(): Viewport;
  getHierarchy(): { rootModule, focusRoot, drillPast, drillFuture };
  getDragPreview(): { offsets: Map<string, Δ> } | null;
  getCssState(): { text: string; errors: { line, message }[] };
  canUndo(): boolean;
  canRedo(): boolean;
  getZoomPercent(): number | undefined;
  getInputProfile(): InputProfileJson | undefined;
}

// Usage:
const layout = window.__CAD_DEBUG__.getLayout();
const [selectedId] = window.__CAD_DEBUG__.getSelection();
const viewport = window.__CAD_DEBUG__.getViewport();
\\\

### Implementation Details

- **Footprint**: ~30 LOC
- **Bundle impact**: ~500 B minified (dev-only, stripped in production via \process.env.NODE_ENV\ check)
- **No runtime cost**: Called only when queried, no polling/updates
- **Type-safe**: Define in \src/types/debug.ts\

### Test Usage

\\\	ypescript
test('AI can query live state', async ({ page }) => {
  await page.goto('/');
  const layout = await page.evaluate(() => window.__CAD_DEBUG__?.getLayout());
  expect(layout?.flat.length).toBeGreaterThan(0);

  // Query selection, viewport, drag state, etc.
});
\\\

---

## Section 7: Browser Startup & Windows Port Reuse Issue

### Port 5173 Hardcoding

- Playwright config line 30: \url: 'http://localhost:5173'\ hardcoded
- Playwright webServer line 29: \command: 'npm run dev'\
- PowerShell script exists (\scripts/start-dev.ps1\) but NOT used by Playwright

### Stale Port Issue

**Problem**: On Windows, if port 5173 is already bound (crashed process), \
pm run dev\ fails. Playwright's \euseExistingServer\ flag won't help.

**Mitigation**: ⚠️ **Partial** — PowerShell script exists for manual cleanup, but Playwright config doesn't use it.

**Recommendation**: Update Playwright config to use PowerShell on Windows (see Section 6 code suggestion).

---

## Section 8: Selector & Helper Patterns — Mandatory Reuse List

### For Future AI-Driven Mission Specs

**DO reuse these from common.ts**:
- \dragSymbol()\ — includes settle times
- \clickSymbol()\ — centers automatically
- \undo()\, \edo()\, \isUndoEnabled()\ — button text matching
- \clickCanvasBackground()\ — correct deselection
- \getInspectorContainerBBox()\, \waitForCssEditor()\, \setCssText()\, \getCssText()\
- Hierarchy nav: \clickParentButton()\, \clickBackButton()\, \clickForwardButton()\

### Anti-Patterns to Avoid

| Anti-Pattern | Problem | Solution |
|--------------|---------|----------|
| \.first()\ or \.nth(i)\ for identity | DOM order can change | Use \hasText()\ |
| Button \	itle\ attribute matching | Many buttons lack titles | Use \getByRole('button', { name })\ |
| Fixed waits | Can sample mid-animation | Use \expect().toPass()\ polling |
| Selector without specifying type | \g.node\ selects both symbols and frames | Use \g.node--symbol\ |
| Tab content assertions before click | Content unmounts when tab inactive | Click tab first, check visibility |

---

## Conclusion & Action Items

### Immediate

1. ✅ Use existing E2E setup as-is
2. ✅ Reuse all functions from \e2e/helpers/common.ts\
3. ⚠️ **Implement \window.__CAD_DEBUG__\ global** (essential for AI to query live state)
4. ⚠️ Plan for screenshot comparison (prepare \	oHaveScreenshot()\)

### Medium Term

1. Bridge MCP → browser via WebSocket (optional; debug API covers most needs)
2. Expand multi-browser support (Firefox, Safari) if needed
3. Add routing/net/via diagnostics to \window.__CAD_DEBUG__\
4. Build visual diff reporter for AI-reviewed changes

### Files NOT Modified

This report was generated via read-only investigation only. No source files were edited or created except this audit document.

---

## Appendix: File Reference Guide

| File | Key Lines |
|------|-----------|
| \playwright.config.ts\ | 1–33 |
| \package.json\ | 6–15 |
| \e2e/helpers/common.ts\ | 1–310 (full module) |
| \e2e/b1-drag.spec.ts\ | 1–83 |
| \e2e/b2-drag-cancel.spec.ts\ | 1–52 |
| \e2e/b3-hierarchy.spec.ts\ | 1–104 |
| \e2e/b6-inspector-stability.spec.ts\ | 1–68 |
| \src/ui/App.tsx\ | 1–810 (focus: 55–330, 606–802) |
| \src/interaction/useCanvasInteraction.ts\ | 1–819 (focus: 158–180) |
| \src/state/documentStore.ts\ | 1–100+ |
| \packages/mcp-server/src/index.ts\ | 1–150+ |
| \.gitignore\ | 1–8 |

---

**END OF AUDIT**

Generated: 2026-08-19  
Status: Investigation complete; ready for implementation phase
