import type { FilterExpression, FilterField, FilterNode, FilterOperator, FilterRule, FilterLimits } from './types.js'

export const emptyFilter = (): FilterExpression => ({ combinator: 'and', rules: [] })
const operators: Record<FilterField['type'], readonly FilterOperator[]> = {
  text: ['contains', 'eq', 'neq', 'notContains', 'startsWith', 'empty', 'notEmpty'],
  number: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'],
  currency: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'],
  date: ['eq', 'neq', 'lt', 'gt', 'lte', 'gte', 'between', 'empty', 'notEmpty'],
  select: ['eq', 'neq', 'empty', 'notEmpty'],
  'multi-select': ['anyOf', 'allOf', 'noneOf', 'empty', 'notEmpty'],
  boolean: ['eq', 'neq', 'empty', 'notEmpty'],
}

export function filterOperators(field: FilterField): readonly FilterOperator[] {
  const supported = operators[field.type]
  return Object.freeze(field.operators ? [...new Set(field.operators)].filter(operator => supported?.includes(operator)) : [...(supported ?? [])])
}

/** Validate a Gregorian date key independently of local DST and civil-time gaps. */
export function validFilterDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number) as [number, number, number]
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function localFilterDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number) as [number, number, number]
  const date = new Date(0)
  date.setFullYear(year, month - 1, day)
  date.setHours(0, 0, 0, 0)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null
}

export function filterDateKey(value: Date): string {
  return `${String(value.getFullYear()).padStart(4, '0')}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

export function isFilterRuleValid(rule: FilterRule, field?: FilterField): boolean {
  if (!field || field.id !== rule.field || !filterOperators(field).includes(rule.operator)) return false
  const { value, operator } = rule
  if (operator === 'empty' || operator === 'notEmpty') return value === null
  const number = (item: unknown): item is number => typeof item === 'number' && Number.isFinite(item)
  const date = (item: unknown): item is string => typeof item === 'string' && validFilterDate(item)
  if (operator === 'between') {
    if (!Array.isArray(value) || value.length !== 2) return false
    const [start, end] = value
    return field.type === 'date' ? date(start) && date(end) && start <= end : number(start) && number(end) && start <= end
  }
  switch (field.type) {
    case 'boolean': return typeof value === 'boolean'
    case 'currency':
    case 'number': return number(value)
    case 'date': return date(value)
    case 'select': return validOption(value, field)
    case 'multi-select': {
      if (!Array.isArray(value) || !value.length) return false
      for (let index = 0; index < value.length; index++) {
        if (!Object.hasOwn(value, index) || !validOption(value[index], field)) return false
      }
      return true
    }
    case 'text': return typeof value === 'string' && value.trim().length > 0
  }
}

function validOption(value: unknown, field: Extract<FilterField, { type: 'select' | 'multi-select' }>): boolean {
  const valid = typeof value === 'string' ? value.length > 0 : typeof value === 'number' && Number.isFinite(value)
  return valid && (field.loadOptions !== undefined || field.searchOptions !== undefined || field.options.some(option => option.value === value))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const bounded = (value: number | undefined, fallback: number, ceiling: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(ceiling, Math.max(0, Math.floor(value))) : fallback
function limits(options: FilterLimits) {
  return { maxDepth: bounded(options.maxDepth, 16, 128), maxNodes: bounded(options.maxNodes, 4096, 100000), maxTextLength: bounded(options.maxTextLength, 1048576, 16777216) }
}
function fieldIndex(fields: readonly FilterField[]): Map<string, FilterField> | null {
  const result = new Map<string, FilterField>()
  for (const field of fields) {
    if (result.has(field.id)) return null
    result.set(field.id, field)
  }
  return result
}
function readExpression(value: unknown, fields: ReadonlyMap<string, FilterField>, options: FilterLimits): FilterExpression {
  const { maxDepth, maxNodes } = limits(options)
  const ids = new Set<string>()
  let count = 0
  function read(group: unknown, depth: number): FilterExpression {
    if (!isRecord(group) || (group.combinator !== 'and' && group.combinator !== 'or') || !Array.isArray(group.rules) || depth > maxDepth) throw new Error('Invalid filter group')
    // Reject oversized and sparse arrays before allocation; Array.map silently skips holes.
    const source = group.rules
    if (source.length > maxNodes - count) throw new Error('Invalid filter node budget')
    const rules = Array.from({length: source.length}, (_, index): FilterNode => {
      if (!Object.hasOwn(source, index)) throw new Error('Sparse filter group')
      const node: unknown = source[index]
      if (++count > maxNodes || !isRecord(node) || typeof node.id !== 'string' || !node.id.trim() || ids.has(node.id)) throw new Error('Invalid filter ID or node budget')
      const id = node.id
      ids.add(id)
      if (node.kind === 'group') {
        const nested = read(node, depth + 1)
        if (!nested.rules.length) throw new Error('Empty filter group')
        return Object.freeze({ kind: 'group', id, ...nested })
      }
      if (node.kind !== 'rule' || typeof node.field !== 'string') throw new Error('Invalid filter rule')
      const rawValue = node.value
      const rule: FilterRule = { kind: 'rule', id, field: node.field, operator: node.operator as FilterOperator,
        value: rawValue as FilterRule['value'] }
      if (!isFilterRuleValid(rule, fields.get(rule.field))) throw new Error('Invalid filter value')
      return Object.freeze({...rule,value:Array.isArray(rawValue) ? Object.freeze([...rawValue]) as FilterRule['value'] : rule.value})
    })
    return Object.freeze({ combinator: group.combinator, rules: Object.freeze(rules) })
  }
  return read(value, 0)
}
export function parseFilter(text: string, fields: readonly FilterField[], options: FilterLimits = {}): FilterExpression | null {
  if (typeof text !== 'string' || text.length > limits(options).maxTextLength) return null
  const index = fieldIndex(fields)
  if (!index) return null
  try { return readExpression(JSON.parse(text), index, options) } catch { return null }
}
export function serializeFilter(filter: FilterExpression): string { return JSON.stringify(filter) }

/** Invalid, cyclic or ambiguous expressions fail closed. Valid predicates capture an immutable expression. */
export function compileFilter<T>(filter: FilterExpression, fields: readonly FilterField[], getValue: (row: T, fieldId: string) => unknown, options: FilterLimits = {}): (row: T) => boolean {
  const index = fieldIndex(fields)
  if (!index) return () => false
  let snapshot: FilterExpression
  try { snapshot = readExpression(filter, index, options) } catch { return () => false }
  function compile(group: FilterExpression): (row: T) => boolean {
    const predicates = group.rules.map(node => {
      if (node.kind === 'group') return compile(node)
      const field = index!.get(node.field)!
      const type = field.type
      return (row: T) => matchesRule(node, type, getValue(row, node.field))
    })
    return row => !predicates.length || (group.combinator === 'and' ? predicates.every(match => match(row)) : predicates.some(match => match(row)))
  }
  return compile(snapshot)
}

function matchesRule(rule: FilterRule, type: FilterField['type'], actual: unknown): boolean {
  const empty = actual == null || actual === '' || (Array.isArray(actual) && actual.length === 0)
  if (rule.operator === 'empty') return empty
  if (rule.operator === 'notEmpty') return !empty
  if (empty) return false
  const { operator } = rule
  let expected: unknown = rule.value
  if (type === 'text') {
    if (typeof actual !== 'string') return false
    const text = actual.toLowerCase(), search = String(expected).toLowerCase()
    if (operator === 'contains') return text.includes(search)
    if (operator === 'notContains') return !text.includes(search)
    if (operator === 'startsWith') return text.startsWith(search)
    actual = text
    expected = search
  }
  if (type === 'multi-select') {
    if (!Array.isArray(actual) || !Array.isArray(expected)) return false
    const values = new Set(actual)
    if (operator === 'allOf') return expected.every(item => values.has(item))
    if (operator === 'noneOf') return expected.every(item => !values.has(item))
    return expected.some(item => values.has(item))
  }
  if (type === 'date') {
    if (typeof actual === 'object' && actual !== null) {
      try {
        const time = Date.prototype.getTime.call(actual)
        if (!Number.isFinite(time)) return false
        actual = filterDateKey(new Date(time))
      } catch {
        return false
      }
    }
    if (typeof actual !== 'string' || !validFilterDate(actual)) return false
  }
  if ((type === 'number' || type === 'currency') && (typeof actual !== 'number' || !Number.isFinite(actual))) return false
  if (type === 'boolean' && typeof actual !== 'boolean') return false
  if (type === 'select' && typeof actual !== 'string' && (typeof actual !== 'number' || !Number.isFinite(actual))) return false
  if (operator === 'eq') return actual === expected
  if (operator === 'neq') return actual !== expected
  const numeric = (item: unknown) => typeof item === 'string' ? Number(item.replaceAll('-', '')) : Number(item)
  const item = numeric(actual)
  if (operator === 'between' && Array.isArray(expected)) return item >= numeric(expected[0]) && item <= numeric(expected[1])
  const limit = numeric(expected)
  if (operator === 'gt') return item > limit
  if (operator === 'gte') return item >= limit
  if (operator === 'lt') return item < limit
  return item <= limit
}
