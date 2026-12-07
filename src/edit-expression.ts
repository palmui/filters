import type { FilterCombinator, FilterExpression, FilterNode, FilterRule } from './types.js'

export function findFilterNode(group: FilterExpression, id: string): FilterNode | undefined {
  for (const node of group.rules) {
    if (node.id === id) return node
    if (node.kind === 'group') {
      const match = findFilterNode(node, id)
      if (match) return match
    }
  }
}

export function nextFilterId(group: FilterExpression, reserved?: string): string {
  const ids = new Set<string>()
  function collect(expression: FilterExpression) {
    for (const node of expression.rules) {
      ids.add(node.id)
      if (node.kind === 'group') collect(node)
    }
  }
  collect(group)
  let index = 1
  while (`filter-${index}` === reserved || ids.has(`filter-${index}`)) index++
  return `filter-${index}`
}

export function updateFilterNode(group: FilterExpression, id: string, update: (node: FilterNode) => FilterNode | null): FilterExpression {
  const rules = group.rules.flatMap<FilterNode>(node => {
    if (node.id === id) {
      const next = update(node)
      return next ? [next] : []
    }
    if (node.kind === 'rule') return [node]
    const next = updateFilterNode(node, id, update)
    if (next === node) return [node]
    return next.rules.length ? [{ ...node, rules: next.rules }] : []
  })
  return rules.length === group.rules.length && rules.every((node, index) => node === group.rules[index]) ? group : { ...group, rules }
}

export function saveFilterRule(group: FilterExpression, rule: FilterRule, targetGroup?: string, newGroup?: FilterCombinator): FilterExpression {
  const existing = findFilterNode(group, rule.id)
  if (existing) return existing.kind === 'rule' ? updateFilterNode(group, rule.id, () => rule) : group
  if (targetGroup) {
    return updateFilterNode(group, targetGroup, node => node.kind === 'group' ? { ...node, rules: [...node.rules, rule] } : node)
  }
  const node: FilterNode = newGroup
    ? { kind: 'group', id: nextFilterId(group, rule.id), combinator: newGroup, rules: [rule] }
    : rule
  return { ...group, rules: [...group.rules, node] }
}
