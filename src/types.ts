export type FilterCombinator = 'and' | 'or'
export type FilterOperator = 'eq' | 'neq' | 'contains' | 'notContains' | 'startsWith' | 'gt' | 'gte' | 'lt' | 'lte' | 'between' | 'anyOf' | 'allOf' | 'noneOf' | 'empty' | 'notEmpty'
export type FilterScalar = string | number | boolean
export type FilterValue = FilterScalar | readonly (string | number)[] | null
export interface FilterRule { kind: 'rule'; id: string; field: string; operator: FilterOperator; value: FilterValue }
export interface FilterExpression { combinator: FilterCombinator; rules: readonly FilterNode[] }
export interface FilterGroup extends FilterExpression { kind: 'group'; id: string }
export type FilterNode = FilterRule | FilterGroup

interface FilterFieldBase<Icon> { id: string; label: string; icon?: Icon | undefined; operators?: readonly FilterOperator[] | undefined }
export type FilterOption<Tone = string> = { label: string; value: string | number; disabled?: boolean | undefined; tone?: Tone | undefined }
export type FilterField<Icon = unknown, Tone = string> = FilterFieldBase<Icon> & (
  | { type: 'text' | 'number' | 'date' }
  | { type: 'boolean' }
  | { type: 'currency'; currency: string }
  | { type: 'select' | 'multi-select'; options: readonly FilterOption<Tone>[]; loadOptions?: FilterOptionsLoader<FilterOption<Tone>> | undefined; searchOptions?: FilterOptionsSearch<FilterOption<Tone>> | undefined; searchable?: boolean | undefined }
)

export interface FilterView { id: string; label: string; filter: FilterExpression }

/** Structural asynchronous option contracts. The filter model does not own transport or rendering. */
export interface FilterLoadContext { signal: AbortSignal }
export interface FilterOptionsPage<T> { data: T[] | null; next?: FilterOptionsLoader<T> | null | undefined }
export type FilterOptionsLoader<T> = (context?: FilterLoadContext) => Promise<FilterOptionsPage<T>>
export type FilterOptionsSearch<T> = (query: string, context?: FilterLoadContext) => Promise<FilterOptionsPage<T>>
export interface FilterLimits { maxDepth?: number | undefined; maxNodes?: number | undefined; maxTextLength?: number | undefined }

export interface DataFiltersLabels {
  filters: string; active: string; add: string; addGroup: string; chooseField: string; searchFields: string; noFields: string;
  clear: string; cancel: string; apply: string; done: string; back: string; close: string; field: string; operator: string;
  value: string; lower: string; upper: string; and: string; or: string; group: string; edit: string; remove: string;
  empty: string; invalid: string; yes: string; no: string; loading: string; views: string; all: string; results: (count: number) => string;
  invalidRange?: string | undefined;
  searchOptions: string; noOptions: string; noMatches: string; selectAll: string; clearSelection: string;
  advanced: string; anySelected: string; allSelected: string; pendingChanges: string;
}
