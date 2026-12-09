import test from 'node:test';
import assert from 'node:assert/strict';
import { createFilterPresentation, filterLocale, filterOperatorHasValue, changeFilterRuleOperator, filterRuleCount, filterFieldIds } from '../dist/index.js';

const fields = new Map([
  ['amount', { id: 'amount', label: 'Amount', type: 'currency', currency: 'USD' }],
  ['brokenCurrency', { id: 'brokenCurrency', label: 'Other amount', type: 'currency', currency: '$' }],
  ['active', { id: 'active', label: 'Active', type: 'boolean' }],
  ['date', { id: 'date', label: 'Date', type: 'date' }],
  ['tags', { id: 'tags', label: 'Tags', type: 'multi-select', options: [{ value: 1, label: 'Numeric' }, { value: '1', label: 'Text' }] }],
]);
const rule = (field, operator, value) => ({ kind: 'rule', id: field + '-' + operator, field, operator, value });
const presentation = () => createFilterPresentation({
  fields, locale: 'en-US',
  labels: { yes: 'Yes', no: 'No', and: 'AND', or: 'OR' },
  operatorLabels: { between: 'between', anyOf: 'any of', empty: 'empty' },
});

test('filter presentation localizes booleans, currencies and ranges without changing model values', () => {
  const p = presentation();
  const amount = rule('amount', 'between', Object.freeze([1234.5, 2000]));
  assert.deepEqual(p.ruleParts(amount), {
    field: 'Amount', operator: 'between', values: ['$1,234.50', '$2,000.00'],
  });
  assert.equal(p.describe(amount), 'Amount between $1,234.50 – $2,000.00');
  assert.equal(p.describe(rule('amount', 'eq', 15)), 'Amount: $15.00');
  assert.equal(p.describe(rule('active', 'eq', true)), 'Active: Yes');
  assert.equal(p.describe(rule('active', 'eq', false)), 'Active: No');
  assert.equal(p.describe(rule('brokenCurrency', 'eq', 1234.5)), 'Other amount: 1,234.5');
  assert.deepEqual(amount.value, [1234.5, 2000]);
});

test('filter presentation preserves typed option identity and unknown labels', () => {
  const p = presentation();
  assert.equal(p.describe(rule('tags', 'anyOf', [1, '1', 'missing'])), 'Tags any of Numeric, Text, missing');
  assert.deepEqual(p.ruleParts(rule('unknown', 'eq', 'text')), { field: 'unknown:', operator: '', values: ['text'] });
  assert.equal(p.describe(rule('unknown', 'eq', 1234)), 'unknown: 1,234');
  assert.equal(p.describe(rule('amount', 'empty', null)), 'Amount empty');
  assert.deepEqual(p.ruleParts(rule('amount', 'empty', null)).values, []);
  assert.equal(p.describe(rule('date', 'eq', '2026-02-30')), 'Date: 2026-02-30');
  assert.equal(p.describe(rule('date', 'eq', '0001-01-02')), 'Date: Jan 2, 1');
});

test('group descriptions keep explicit grouping and localized combinators', () => {
  const p = presentation();
  const a = rule('active', 'eq', true), b = rule('amount', 'empty', null), c = rule('tags', 'anyOf', [1, '1']);
  const group = { kind: 'group', id: 'outer', combinator: 'and', rules: [a, { kind: 'group', id: 'inner', combinator: 'or', rules: [b, c] }] };
  assert.equal(p.describe(group), '(Active: Yes and (Amount empty or Tags any of Numeric, Text))');
  assert.equal(filterRuleCount(group), 3);
  assert.deepEqual([...filterFieldIds(group)].sort(), ['active', 'amount', 'tags']);
});

test('locale and operator presentation follow their explicit compatibility contracts', () => {
  assert.equal(filterLocale(undefined), 'ru-RU');
  assert.equal(filterLocale('en-us'), 'en-US');
  assert.equal(filterLocale('not_a_locale'), 'ru-RU');
  assert.equal(filterOperatorHasValue('empty'), false);
  assert.equal(filterOperatorHasValue('notEmpty'), false);
  assert.equal(filterOperatorHasValue('between'), true);
  const field = fields.get('amount');
  const range = rule('amount', 'between', Object.freeze([1, 2]));
  assert.equal(changeFilterRuleOperator(range, field, 'between'), range);
  assert.deepEqual(changeFilterRuleOperator(range, field, 'gte'), { ...range, operator: 'gte', value: null });
  const empty = rule('amount', 'empty', null);
  assert.deepEqual(changeFilterRuleOperator(empty, field, 'neq'), { ...empty, operator: 'neq', value: null });
});
