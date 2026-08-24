# GUI Design System Specification

## Objective
Prevent GUI drift and repeated subjective correction by making the visual system explicit and testable.

## Source of truth
Implementation source of truth:

```text
design-tokens
+ approved Storybook component states
+ Golden screenshots
```

Figma/Penpot/Figma Make/Stitch may be used for exploration and design input, but generated HTML/CSS is not automatically production truth.

## Required design tokens
At minimum:
- spacing scale;
- font family;
- font sizes;
- line heights;
- border widths;
- border radii;
- control heights;
- toolbar button sizes;
- panel widths;
- Ribbon height;
- colors;
- hover/selected/disabled/focus states;
- z-index/layer conventions.

Avoid arbitrary one-off values unless documented.

## UI components
Create Storybook stories before composing full screens for:
- toolbar button;
- Ribbon group;
- split/menu button;
- tabs;
- tree item;
- hierarchy breadcrumb;
- inspector section;
- property row;
- text/numeric input;
- select;
- toggle;
- color control;
- dialog;
- tooltip;
- status item;
- Problems row;
- panel header;
- resize splitter.

## Component states
As applicable:
- Default
- Hover
- Active/Pressed
- Selected
- Focus
- Disabled
- Error
- Read-only

## Golden screenshot governance
Golden is a controlled specification. AI/developers may not silently update baselines.

Baseline update requires:
1. reason recorded;
2. before/after review;
3. confirmation no unrelated components changed;
4. human approval.

## Full-screen reference states
At minimum:
- Home/Ribbon default
- Insert view
- selected symbol
- selected module
- hierarchy entered
- hierarchy focus/filter state
- Inspector editing
- connection mode
- drag preview
- Problems visible
- AI preview
- dialog examples

## Layout rules
Use constrained layouts for shell UI. Ribbon/status dimensions defined by tokens; panel min/max widths defined; center canvas consumes remainder; resizing side panels must not move document coordinates.

## AI-generated UI policy
Before production use:
- decompose into approved components;
- replace arbitrary styles with design tokens;
- remove unnecessary dependencies;
- add Storybook states;
- add visual tests;
- confirm keyboard/focus behavior.

## No visual-only acceptance
Looking acceptable is insufficient. Must also pass design token checks, interaction tests, focus checks, unintended layout-shift checks, and Golden comparison.
