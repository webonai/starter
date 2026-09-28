# WebOnAI Template Blueprint

## Part 1: Project Blueprint

### 1) What this project is
- A Next.js template renderer that loads a base config and merges a template override JSON.
- The supported authoring model is block-based composition through `layout.sections[]` with `type: "blocks"`.

### 2) Config loading flow
- Base config: `src/data/config.json`
- Template override: `public/templates/<templateKey>.json`
- Template key sources (priority):
  1. `?template=<key>` query param
  2. `localStorage['webonai_template']`
  3. `window.__WEBONAI_TEMPLATE_KEY`
  4. `NEXT_PUBLIC_SITE_TEMPLATE` or `NEXT_PUBLIC_SITE_CONFIG`
  5. `default`
- Merge behavior: deep object merge, arrays replaced by override arrays.

### 3) Rendering flow
- Main renderer: `src/app/page.tsx`
- Blocks renderer: `src/app/components/sections/Blocks.tsx`
- Template layouts are defined via `layout.sections[]`.
- Each section entry should be:
  - `type: "blocks"`
  - `enabled: true`
  - `data`: section payload with `container`, `innerWrapper`, and `blocks[]`.

### 4) Block primitives
Implemented in `src/app/components/sections/Blocks.tsx`:
- `heading`
- `paragraph`
- `image`
- `imageGrid`
- `buttonRow`
- `cards`
- `divider`
- `spacer`
- `group`
- `split`
- `heroOverlay`
- `navBar`
- `headerBar`
- `formRow`
- `linkList`
- `socialIcons`
- `statsRow`
- `faqList`
- `postGrid`

### 5) Editing/visual editor integration
- Editable attributes are attached with `editable()` from `src/lib/editable.ts`.
- In iframe edit mode, elements expose `data-path` and `data-type`.
- Dashboard can push full config updates via postMessage (`WEBONAI_CONFIG_UPDATE`).

---

## Part 2: Config Template Generation (For Agent Use)

### 1) Goal
Generate a **template override config** at `public/templates/<templateKey>.json` that composes an entire page via block sections.

### 2) Non-negotiable rules
1. Use block sections only: `layout.sections[*].type` must be `"blocks"`.
2. Do not rely on legacy section ordering or legacy section data shape.
3. Keep override JSON focused: only include fields being changed from base config.
4. Use stable section IDs: `<templateKey>-<section-name>`.
5. Every image must include meaningful `alt`.
6. Keep mobile and desktop spacing intentional.

### 3) Generation workflow
1. Load `src/data/config.json` and keep it as the fallback source of truth.
2. Define the page structure as a list of block sections in `layout.sections`.
3. For each section, set:
   - `id`
   - `type: "blocks"`
   - `enabled: true`
   - `data.container` (optional class/id)
   - `data.innerWrapper` (layout width/spacing)
   - `data.blocks` (actual content primitives)
4. Add only necessary `meta` and `theme` overrides for branding/style.
5. Validate JSON, render with `?template=<templateKey>`, and fix spacing/contrast/anchor issues.

### 4) Output contract (minimum)
```json
{
  "meta": {
    "siteName": "Template Name",
    "description": "Template description"
  },
  "theme": {
    "mode": "light"
  },
  "layout": {
    "sections": [
      {
        "id": "template-nav",
        "type": "blocks",
        "enabled": true,
        "data": {
          "container": { "enabled": true, "className": "py-0 sm:py-0 lg:py-0" },
          "innerWrapper": { "enabled": true, "className": "container mx-auto px-6 lg:px-8" },
          "blocks": []
        }
      }
    ]
  }
}
```

### 5) Recommended section pattern
1. Navigation (`headerBar` or `navBar`)
2. Hero (`heroOverlay` or `split` + `heading` + `paragraph` + `buttonRow`)
3. Core value sections (`cards`, `split`, `imageGrid`, `statsRow`)
4. FAQ / trust (`faqList`, testimonials via `cards`)
5. CTA (`buttonRow` or `formRow`)
6. Footer (`split` + `linkList` + `socialIcons`)

### 6) Quality checklist
1. JSON parses with no trailing commas.
2. `layout.sections` entries are all valid block sections.
3. All links and IDs resolve.
4. Hero/header spacing is correct on mobile and desktop.
5. Text contrast is readable in all major sections.
6. No placeholder or malformed text artifacts.
