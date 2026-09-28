# Template Engine Refactor Plan

---

## Current State (as of 2026-06-18)

This plan was written before the current flat-block architecture was fully in place. Here is what actually exists today and how it relates to the target model below.

### What exists today

**Two template mechanisms run in parallel:**

1. **Predefined variant configs** — `src/data/config-{variant}.json` (retro, minimalist, portfolio, SaaS-starter).
   - Applied once at project-creation time by `applyVariantConfig` in `webonai-dashboard/src/lib/github/api.ts`.
   - `applyVariantConfig` does `mergeConfig(base, variantConfig)` — deep merge, variant wins for changed keys.
   - As of 2026-06-18 (Phase 2.1), variants now store *only the keys that differ from base*. Shared infrastructure tokens (`spacing`, `borderWidth`, `opacity`, `breakpoints`, `zIndex`, `fontWeight`) are no longer duplicated. This is already the "instance overrides over defaults" pattern — just without a runtime resolver stage.
   - After apply, the user's repo holds the fully resolved flat config. The variant file is never read again.

2. **AI-generated scratch projects** — `generateTemplateOverrideConfigOrThrow` in `webonai-dashboard/src/lib/templateConfig/customizeTemplateConfig.ts`.
   - The AI produces a fresh flat config for each project (`layout.sections[]` of type `"blocks"`).
   - The result is deep-merged over the base config in `generateConfigFromScratchAction`.
   - These are per-project configs with no shared library references. They are not candidates for the ref-based system — they're intentionally unique.

**Current block rendering:**
- `Blocks.tsx` renders `layout.sections[i].data.blocks[]` directly.
- `container`/`innerWrapper` in section data are optional; sensible responsive defaults are hardcoded in `Blocks.tsx`.
- There is no resolver stage at runtime — the stored config IS the render config.

**`public/templates/*.json`** in the template-starter — these are demo page overrides (bakery.json, restaurant.json, etc.) served at `/<slug>` by `[slug]/page.tsx`. They are NOT the variant theme configs. Do not confuse the two.

### What Phase 2 accomplished (bridge toward this plan)

- **Phase 2.1**: Variant configs slimmed to diff-only. Savings: ~70 lines per variant, ~280 lines total. This directly implements the "instance overrides" layer of the target model, without needing a runtime resolver.
- **Phase 2.2**: System prompt updated to discourage unnecessary `container`/`innerWrapper` classNames in AI-generated configs. Component-level defaults in `Blocks.tsx` serve the same role as the plan's "component library defaults."
- **Phase 2.3**: `extractContentRegistry` already uses an allowlist (`DEFAULT_ALLOWED_STRING_KEYS`) that excludes `className`, `href`, `src`, `icon`. No changes needed.

### What's still missing before this full plan can be implemented

1. **Resolver stage** — `ConfigContext.tsx` would need a `resolveTemplateConfig()` call that expands `sectionRef` entries from the library. No resolver exists today.
2. **Source mapping metadata** — editor's `data-path` attributes point into the flat resolved config. With refs, paths need to distinguish library source vs. instance override. The visual editor (`collectEditablePaths`, `saveConfigToFirebase`) would need significant changes.
3. **Edit-scope toggle** — the UI for "edit this instance" vs. "edit shared variant" does not exist.
4. **Library variants** — `src/templates/library/sections/*.json` does not exist.

### Recommended migration path

| Stage | What | When |
|---|---|---|
| Done | Variant configs store diffs only (Phase 2.1) | 2026-06-18 |
| Done | AI prompt teaches container/innerWrapper defaults (Phase 2.2) | 2026-06-18 |
| Near-term | Add source metadata (`data-source`, `data-scope`) to resolved DOM nodes | After visual editor is stable |
| Near-term | Implement `resolveTemplateConfig()` for the variant pass-through case | After source metadata |
| Long-term | Full library registry + editor scope toggle | After resolver is proven on variants |
| Long-term | Migration script for existing flat configs | Before library is used for new templates |

The full refactor primarily benefits the **predefined variant system** (retro, minimalist, etc.), not AI-generated per-project configs. Prioritize accordingly.

---

## Goal
Refactor the current large, monolithic template JSON approach into a modular templating engine with reusable section/component variants, instance-level overrides, and visual-editor-safe source mapping.

This plan aims to:
- Reduce config sprawl and style drift.
- Improve reuse across templates.
- Keep the visual editor functional during/after migration.
- Maintain backward compatibility with existing templates.

## Current Pain Points
- `public/templates/*.json` files become very large and hard to safely edit.
- Repeated class strings and block definitions drift over time.
- Complex sections (hero variants, stacked cards, mega-menu) are difficult to maintain as raw JSON.
- Edit operations are brittle when paths and structures shift.

## Target Model (High Level)
Split template definition into 3 layers:
1. **Component Library**: Reusable section/component variants.
2. **Template Composition**: Which sections appear, in what order, with which variant refs.
3. **Instance Overrides**: Per-template/per-section changes without modifying shared variants.

At runtime:
- Resolver composes final render config from refs + overrides.
- Renderer still receives a normalized shape similar to current `layout.sections[].data`.

## Proposed Data Architecture

### 1) Component Library Registry
Suggested paths:
- `src/templates/library/sections/*.json`
- `src/templates/library/blocks/*.json`

Examples:
- `hero.default`, `hero.withProfileStack`, `menu.headerBasic`, `menu.mega`, `cards.featureGrid`, `footer.default`.

Each variant should include:
- `id`
- `type`
- `version`
- `defaults`
- `schemaRef` (optional)

### 2) Template Composition File
Suggested path:
- `public/templates/<template-key>.json`

Composition format should prefer refs:
- `sectionRef`: points to library variant
- `props`: high-level configurable values
- `overrides`: deep override patch for instance-specific edits

### 3) Normalized Render Config (Generated)
Internal shape fed to renderer:
- Keep equivalent to current `SiteConfig` where possible.
- Preserve `layout.sections[].data` so existing components keep working.

## Resolver Design
Add resolver stage in config pipeline (likely in `ConfigContext.tsx` flow):
1. Load base config + selected template composition.
2. Resolve each `sectionRef` from library.
3. Apply `props` transforms (optional typed mappers).
4. Apply `overrides` as deep merge (instance wins).
5. Emit normalized render config.

### Resolver Requirements
- Deterministic output.
- Version-aware refs (optional later).
- Validation with clear errors (missing ref, invalid type).
- Fallback behavior if ref missing (do not crash full page).

## Visual Editor Impact and Required Changes

## Why Current Editor May Break
The editor currently assumes direct paths into a single concrete JSON tree (`layout.sections.X.data...`).
If sections become ref-based, editing resolved output without source mapping can:
- Lose edits on refresh.
- Accidentally mutate generated shape instead of source.
- Prevent accurate round-trip updates.

## Required Editor Changes
1. **Source Mapping Metadata**
   - Every resolved node should carry metadata:
   - `__source.ref`
   - `__source.path`
   - `__source.scope` (`library` vs `instance`)

2. **Edit Scope Controls**
   - Per edit, user selects:
   - `Edit this instance`
   - `Edit shared variant`

3. **Patch Targeting**
   - Editor should emit patch against source node (ref file or template override), not resolved node.

4. **Conflict Guardrails**
   - Warn when editing shared variant used by many templates.

5. **Migration Mode**
   - Continue supporting legacy flat templates until migration completes.

## Architecture Changes Needed

### Frontend Runtime
- Add `resolveTemplateConfig()` utility in a new module, e.g.:
  - `src/templates/resolveTemplateConfig.ts`
- Integrate in `ConfigContext.tsx` before final `setConfig`.

### Schema & Validation
- Add JSON schemas for:
  - library variants
  - composition files
  - normalized output (optional)
- Add validation step in dev startup/build.

### Component Layer
- Keep current section components compatible with normalized config.
- Add minimal support for new variant-specific fields where needed.

### Tooling
- Add migration script:
  - Convert legacy full template JSON into composition + inlined local overrides.

## Pros and Cons

## Pros
- Better maintainability and reuse.
- Smaller per-template files.
- Easier to scale template catalog.
- Cleaner editor experience once source mapping is implemented.
- Lower chance of style/config drift.

## Cons
- More system complexity (resolver + schemas + editor mapping).
- Initial migration cost.
- Risk of unintended global changes when shared variants are edited.
- Requires versioning strategy over time.

## Backward Compatibility Strategy
- Keep legacy flat JSON supported during transition.
- Resolver should detect both formats:
  - legacy: pass through
  - ref-based: resolve + normalize
- Add feature flag for staged rollout:
  - `NEXT_PUBLIC_TEMPLATE_ENGINE_V2=1`

## Implementation Phases

### Phase 1: Foundation
- Create library folder structure.
- Define minimal composition format.
- Implement resolver with deep merge.
- Preserve existing render shape.

### Phase 2: Editor Safety
- Add source metadata injection in resolver.
- Update editor patch logic for source-targeted edits.
- Add edit-scope UI controls.

### Phase 3: Migration
- Migrate one template (CRDLE) as pilot.
- Validate round-trip editor edits.
- Migrate remaining templates.

### Phase 4: Hardening
- Add schema checks in CI.
- Add regression tests for resolver and editor patching.
- Deprecate legacy format only after parity.

## TODO Checklist
- [ ] Create `src/templates/library` structure and seed first variants.
- [ ] Define composition JSON contract (`sectionRef`, `props`, `overrides`).
- [ ] Implement `resolveTemplateConfig()`.
- [ ] Integrate resolver into `ConfigContext.tsx` load pipeline.
- [ ] Add source metadata on resolved nodes for editor.
- [ ] Update visual editor patch targeting to source paths.
- [ ] Add edit-scope toggle (instance vs shared variant).
- [ ] Add JSON schema validation and developer-friendly errors.
- [ ] Add migration script for legacy templates.
- [ ] Pilot migrate `crdle` template.
- [ ] Add tests for resolver output parity and editor round-trip.
- [ ] Add docs for template authors (how to create variants and compositions).

## Suggested Pilot Scope (CRDLE)
Start with these reusable variants:
- `menu.headerWithServicesDropdown`
- `hero.profileStack`
- `section.videoStory`
- `section.growingTeamsChecklist`
- `section.supportTeamGrid`

Keep CRDLE-specific look in instance overrides first; promote stable patterns into library variants once validated.

## Success Criteria
- Editing one section no longer requires modifying hundreds of lines.
- Visual editor can reliably edit either instance or shared source.
- New templates can be assembled by references with minimal duplication.
- Existing legacy templates still render correctly during rollout.
