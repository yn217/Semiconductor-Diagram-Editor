# AI Development Rules

## Purpose
These rules apply to Codex, Claude, sub-agents, and any other AI used to implement or review the project.

## Scope discipline
Every task must declare:
- objective;
- allowed files/packages;
- forbidden files/packages;
- acceptance tests;
- non-goals.

AI must not expand scope silently.

## Mandatory workflow
1. Read relevant architecture/spec sections.
2. Identify affected invariants.
3. Add or update failing tests first where practical.
4. Implement the smallest change.
5. Run scoped tests.
6. Run dependency/format/type checks.
7. Run required E2E/visual tests.
8. Report exactly what changed and what was not changed.

## Forbidden behavior
AI must not:
- rewrite architecture because another pattern is easier;
- add a new UI framework without explicit approval;
- add routing/layout libraries without explicit approval;
- update Golden images to make failing tests pass;
- disable failing tests;
- weaken assertions without justification;
- broaden an edit to unrelated refactors;
- introduce document mutation from renderer;
- introduce renderer/UI imports into Core;
- make normal Move/Resize invoke auto-layout;
- fix visual overlap only by arbitrary offsets when a geometry rule is responsible;
- declare acceptance based only on screenshots.

## One task, one responsibility
Good examples:
- implement `MoveSymbolCommand`;
- add incremental reroute for affected nets;
- implement `WIRE_SYMBOL_OVERLAP` DRC;
- implement Inspector PropertyRow.

Bad examples:
- improve the CAD UI;
- fix layout;
- refactor rendering and add routing;
- clean up everything related to hierarchy.

## Test integrity
AI must not claim completion unless specified tests were actually run.
Reports must distinguish passed, failed, skipped, and not run.

## Review agent separation
Where multiple agents are used:
- implementation agent modifies code;
- review agent checks spec compliance and tests;
- visual review agent checks appearance/Goldens;
- architecture review checks dependency boundaries.

Reviewer must not assume implementer's summary is correct.

## Change budget
If implementation unexpectedly requires touching many packages, report an architecture mismatch rather than silently expanding scope.

## Regression-first policy
Every bug fix must add a regression test reproducing the bug before or with the fix, unless technically impossible.

## Merge gate
No AI-authored change merges when:
- acceptance test missing;
- new warning introduced;
- architecture boundary violated;
- unrelated visual diff exists;
- Golden changed without approval;
- performance regression exceeds budget;
- rejected-command invariants fail.
