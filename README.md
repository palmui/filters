# Palm UI Filters

Typed filter expressions for DataFilters, with nested AND/OR groups, parsing, serialization, predicate compilation and native condition/facet editors. The headless model performs no I/O.

## Setup

Source-package documentation for 0.1.0; registry availability is not assumed. Obtain compatible source-built archives of filters alone for the model; core, tokens, styles, forms, select, popover, modal and the compatible date-picker engine for the DOM/calendar adapters; the [gallery bootstrap](https://github.com/palmui/palmui.github.io/blob/main/scripts/bootstrap.mjs) records the pinned dependency set and packaging order. Install the matching archives in the consumer application. For styled DOM controls, import:

```ts
import '@palmui/tokens/palm.css';
import '@palmui/styles/index.css';
import '@palmui/filters/styles.css';
```

## Usage

```ts
import { compileFilter, serializeFilter, type FilterExpression, type FilterField } from '@palmui/filters';

const fields: FilterField[] = [{ id: 'name', label: 'Name', type: 'text' }];
const filter: FilterExpression = {
  combinator: 'and',
  rules: [{ kind: 'rule', id: 'r1', field: 'name', operator: 'contains', value: 'Ada' }],
};
const matches = compileFilter<{ name: string }>(filter, fields, row => row.name);
matches({ name: 'Ada Lovelace' }); // true
serializeFilter(filter); // JSON expression
```

## Model API overview

`parseFilter` returns null for invalid or ambiguous expressions. `compileFilter` captures a validated expression snapshot and fails closed for invalid/cyclic inputs; an empty valid root matches every row. Default input budgets: 16 nesting levels, 4096 nodes, 1 Mi UTF-16 code units for serialized input; options can adjust these within implementation ceilings. Gregorian date keys are validated independently of local time-zone gaps. Local `Date` helpers remain available for renderer date pickers.

Server-side query authorization and validation are still required.

Shared labels, typed filter descriptions and operator transitions are exposed at the root. The optional `@palmui/filters/calendar` subpath wraps the existing inline date/range widget, preserves partial range selection, and has no Vue dependency. Install a compatible `@shelamkoff/date-picker` package and import its `style.css` together with `@palmui/filters/styles.css`. Use the retained, patched 0.1.0 engine archive under `vendor/` for extended navigation; the basic upstream release supports inline range selection but not all extended jump navigation. The model accepts Gregorian dates independently of local time; the calendar displays dates representable by the browser's local civil time.

`createFilterEditorState` and `reduceFilterEditor` provide an independent transaction reducer for condition/facet modes, editing steps, groups, instant choice, staged apply, clear/remove, and external controlled-model replacement. A transition returns immutable-by-contract state and optional `publish`/`selectedView` effects. The renderer owns focus, overlay anchoring, and asynchronous transport cleanup. Rule-value and operator actions require the current editor revision, preventing delayed value callbacks from changing a replaced editor.

## Native DataFilters

`import { mountDataFilters } from '@palmui/filters/dom'` provides the full native editor over the shared transaction reducer. Install the optional DOM peers (core, tokens, styles, forms, select, popover, modal and the compatible date-picker) and import their styles. The root entry remains headless and can be installed without those peers. The renderer supports condition/facet layouts, staged apply, existing nested groups and new first-level groups, saved views, local and remote choices, shared numeric/currency editors and inline calendar ranges, anchored desktop surfaces and responsive modal sheets. Custom editors receive a revision-scoped AbortSignal and may return cleanup. Text and labels are never interpreted as HTML. `update(partialOptions)`, `setValue()`, `close()`, `focus()`, `getSnapshot()`, `subscribe()`, `destroy()` expose lifecycle. An initial or external expression must validate against the schema, including the model's depth and node limits. In controlled mode adopt proposals synchronously via `setValue()`; rejection reconciles to the authoritative value. Both onChange and onApply receive proposals. Changing schema, mode or disabling closes obsolete drafts. The host must be connected and caller-owned children are preserved. No Vue scoped slots or framework rendering dependencies are included.

Native currency fields use the shared locale-specific currency symbol, detached form controls and canonical value binding. The renderer does not submit filter draft values through enclosing forms.

Native `renderFieldIcon(field, document, size)` receives a requested icon size of 15 CSS px in condition chips and 16 CSS px in field lists and editor headers. Existing two-argument callbacks remain compatible.

## Component guides

[data filters](https://github.com/palmui/palmui.github.io/blob/main/docs/components/data-filters.md). [Vue adapter](https://github.com/palmui/vue/tree/main/packages/filters). The gallery uses pinned dependencies; its examples are not a complete reference for every source revision.

MIT — [license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md).
