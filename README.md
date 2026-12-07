# Palm UI Filters

Framework-independent typed expression model for DataFilters. Supports text, number, currency, date, boolean, single and multi-select fields, nested AND/OR groups, parsing, serialization, compilation and structural-sharing editing. Renderer metadata is generic and does not import Vue or Select. Asynchronous option contracts are structural; the model does not perform I/O.

`parseFilter` returns null for invalid or ambiguous expressions. `compileFilter` captures a validated expression snapshot and fails closed for invalid/cyclic inputs; an empty valid root matches every row. Default input budgets: 16 nesting levels, 4096 nodes, 1 Mi UTF-16 code units for serialized input; options can adjust these within implementation ceilings. Gregorian date keys are validated independently of local time-zone gaps. Local `Date` helpers remain available for renderer date pickers.

Import @palmui/tokens/palm.css and @palmui/styles/index.css before @palmui/filters/styles.css. Server-side query authorization and validation are still required. DOM and Vue rendering adapters are a separate layer.
