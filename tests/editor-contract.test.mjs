import test from 'node:test';
import assert from 'node:assert/strict';
import { createFilterEditorState, reduceFilterEditor, filterEditorValid, filterEditorInstantChoice, filterEditorChanged, emptyFilter } from '../dist/index.js';

const status = { kind: 'rule', id: 'published', field: 'status', operator: 'eq', value: 'published' };
const initial = { combinator: 'and', rules: [status] };
const fields = new Map([
  ['status', { id: 'status', label: 'Status', type: 'select', options: [{ label: 'Published', value: 'published' }, { label: 'Draft', value: 'draft' }] }],
  ['amount', { id: 'amount', label: 'Amount', type: 'number' }],
  ['tags', { id: 'tags', label: 'Tags', type: 'multi-select', options: [{ label: 'One', value: 1 }, { label: 'Two', value: 2 }] }],
  ['remote', { id: 'remote', label: 'Remote', type: 'select', options: [], loadOptions: async () => ({ data: [] }) }],
  ['unavailable', { id: 'unavailable', label: 'Unavailable', type: 'number', operators: [] }],
]);
const config = { fields };
const run = (state, action, opts = config) => reduceFilterEditor(state, action, opts);
const act = (state, action, opts = config) => run(state, action, opts).state;
const value = (state, next, opts = config, immediateChoice = false) => run(state, { type: 'value', revision: state.revision, value: next, immediateChoice }, opts);
const open = (model, mode, opts = config, extra = {}) => act(createFilterEditorState(model), { type: 'open', mode, ...extra }, opts);

test('disabled and closed editors reject user actions but can reconcile authoritative state', () => {
  const closed = createFilterEditorState(initial);
  for (const action of [{ type: 'chooseField', fieldId: 'status' }, { type: 'startField' }, { type: 'edit', ruleId: 'published' }, { type: 'apply' }, { type: 'back' }]) {
    assert.equal(run(closed, action).state, closed, action.type);
  }
  assert.equal(act(closed, { type: 'open', mode: 'quick', chipId: 'missing' }), closed);
  const s = open(initial, 'panel');
  const disabled = { fields, disabled: true };
  for (const action of [{ type: 'clear' }, { type: 'open', mode: 'quick' }, { type: 'remove', id: 'published' }, { type: 'apply' }]) {
    assert.equal(run(s, action, disabled).state, s);
    assert.equal(run(s, action, disabled).publish, undefined);
  }
  const replacement = emptyFilter();
  const external = run(s, { type: 'externalModel', model: replacement }, disabled);
  assert.equal(external.state.applied, replacement);
  assert.equal(external.state.draft, replacement);
  assert.equal(external.state.open, false);
  assert.equal(external.publish, undefined);
  assert.equal(act(s, { type: 'close' }, disabled).open, false);
});

test('group targets and disallowed operators do not create an invalid editor', () => {
  const opts = { fields, allowGroups: false, allowOr: false };
  let s = open(initial, 'panel', opts);
  assert.equal(act(s, { type: 'startField', newGroup: true }, opts), s);
  assert.equal(act(s, { type: 'startField', groupId: 'published' }, opts), s);
  assert.equal(act(s, { type: 'startField', groupId: 'missing' }, opts), s);
  assert.equal(act(s, { type: 'combinator', combinator: 'or' }, opts), s);
  s = act(s, { type: 'startField' }, opts);
  assert.equal(act(s, { type: 'chooseField', fieldId: 'missing' }, opts), s);
  assert.equal(act(s, { type: 'chooseField', fieldId: 'unavailable' }, opts), s);
  s = act(s, { type: 'chooseField', fieldId: 'amount' }, opts);
  assert.equal(act(s, { type: 'operator', operator: 'contains', revision: s.revision }, opts), s);
  assert.equal(filterEditorValid(s, opts), false);
  assert.equal(act(s, { type: 'commitRule' }, opts), s);
});

test('back and reopened editors invalidate delayed operator and value callbacks', () => {
  let s = open(initial, 'quick');
  s = act(s, { type: 'query', query: 'amt' });
  assert.equal(s.query, 'amt');
  s = act(s, { type: 'chooseField', fieldId: 'amount' });
  const abandoned = s.revision;
  s = act(s, { type: 'back' });
  assert.equal(s.step, 'field');
  assert.equal(s.editing, null);
  s = act(s, { type: 'chooseField', fieldId: 'amount' });
  assert.notEqual(s.revision, abandoned);
  assert.equal(act(s, { type: 'operator', operator: 'between', revision: abandoned }), s);
  assert.equal(act(s, { type: 'value', value: 12, revision: abandoned }), s);
  s = act(s, { type: 'operator', operator: 'empty', revision: s.revision });
  assert.equal(filterEditorValid(s, config), true);
  assert.equal(value(s, 42).state, s);
  const result = run(s, { type: 'commitRule' });
  assert.equal(result.state.open, false);
  assert.equal(result.publish.rules[1].operator, 'empty');
  assert.equal(result.publish.rules[1].value, null);
  const editing = open(initial, 'quick', config, { chipId: 'published' });
  assert.equal(act(editing, { type: 'back' }).open, false);
});

test('multi-select edits copy caller values and wait for explicit rule confirmation', () => {
  const opts = { fields, applyMode: 'apply' };
  let s = open(initial, 'facet', opts);
  s = act(s, { type: 'chooseField', fieldId: 'tags' }, opts);
  assert.equal(s.editing.operator, 'anyOf');
  const selected = [1, 2];
  const r = value(s, selected, opts, true);
  assert.equal(r.publish, undefined);
  assert.ok(Object.isFrozen(r.state.editing.value));
  selected[0] = 999;
  assert.deepEqual(r.state.editing.value, [1, 2]);
  assert.equal(filterEditorValid(r.state, opts), true);
  const invalid = value(r.state, [], opts);
  assert.equal(filterEditorValid(invalid.state, opts), false);
  assert.equal(run(invalid.state, { type: 'commitRule' }, opts).publish, undefined);
  // A facet's explicit rule confirmation is the commit boundary.
  const committed = run(r.state, { type: 'commitRule' }, opts);
  assert.equal(committed.state.open, false);
  assert.deepEqual(committed.publish.rules[1].value, [1, 2]);
});

test('clearing a group-targeted field chooser retires the target before a rule exists', () => {
  const model = { combinator: 'and', rules: [{ kind: 'group', id: 'g', combinator: 'or', rules: [status] }] };
  const opts = { fields, applyMode: 'apply' };
  const panel = open(model, 'panel', opts);
  const chooser = act(panel, { type: 'startField', groupId: 'g' }, opts);
  assert.equal(chooser.editing, null);
  assert.equal(chooser.targetGroup, 'g');
  const cleared = run(chooser, { type: 'clear' }, opts);
  assert.equal(cleared.publish, undefined);
  assert.deepEqual(cleared.state.draft, emptyFilter());
  assert.equal(cleared.state.applied, model);
  assert.equal(cleared.state.step, 'group');
  assert.equal(cleared.state.targetGroup, null);
  assert.ok(cleared.state.revision > chooser.revision);
  assert.equal(act(cleared.state, { type: 'close' }, opts).draft, model);
  const rootChooser = act(cleared.state, { type: 'startField' }, opts);
  const rule = act(rootChooser, { type: 'chooseField', fieldId: 'amount' }, opts);
  const committed = run(value(rule, 5, opts).state, { type: 'commitRule' }, opts);
  assert.equal(committed.publish, undefined);
  const applied = run(committed.state, { type: 'apply' }, opts).publish;
  assert.equal(applied.rules.length, 1);
  assert.equal(applied.rules[0].kind, 'rule');
  assert.equal(applied.rules[0].field, 'amount');
  assert.equal(applied.rules[0].value, 5);
  const ordinary = act(panel, { type: 'startField' }, opts);
  assert.equal(act(ordinary, { type: 'clear' }, opts).step, 'field');
});

test('removing a target group invalidates a pending editor rather than resurrecting the group', () => {
  const model = { combinator: 'and', rules: [{ kind: 'group', id: 'g', combinator: 'or', rules: [status] }] };
  const opts = { fields, applyMode: 'apply' };
  let s = open(model, 'panel', opts);
  s = act(s, { type: 'startField', groupId: 'g' }, opts);
  s = act(s, { type: 'chooseField', fieldId: 'amount' }, opts);
  s = value(s, 5, opts).state;
  const revision = s.revision;
  const removed = run(s, { type: 'remove', id: 'g' }, opts);
  assert.equal(removed.publish, undefined);
  assert.deepEqual(removed.state.draft, emptyFilter());
  assert.equal(removed.state.editing, null);
  assert.equal(removed.state.targetGroup, null);
  assert.equal(removed.state.step, 'group');
  assert.notEqual(removed.state.revision, revision);
  assert.equal(act(removed.state, { type: 'commitRule' }, opts), removed.state);
  assert.equal(act(removed.state, { type: 'value', revision, value: 6 }, opts), removed.state);
  // A stale callback also must be rejected when another valid editor is active.
  let replacement = act(removed.state, {type:'startField'}, opts);
  replacement = act(replacement,{type:'chooseField',fieldId:'amount'},opts);
  replacement = value(replacement,9,opts).state;
  assert.equal(run(replacement,{type:'value',revision,value:6},opts).state,replacement);
  assert.equal(run(replacement,{type:'operator',revision,operator:'between'},opts).state,replacement);
  assert.equal(replacement.editing.value,9);
  const replacementCommit=run(replacement,{type:'commitRule'},opts);
  assert.equal(replacementCommit.publish,undefined);
  assert.deepEqual(replacementCommit.state.draft.rules.map(rule=>[rule.field,rule.value]),[['amount',9]]);
  const applied = run(removed.state, { type: 'apply' }, opts);
  assert.deepEqual(applied.publish, emptyFilter());
  assert.equal(applied.state.open, false);
});

test('saved views publish once and only from the views editor', () => {
  const view = { id: 'drafts', label: 'Drafts', filter: { combinator: 'and', rules: [{ ...status, value: 'draft' }] } };
  const closed = createFilterEditorState(initial);
  assert.equal(run(closed, { type: 'selectView', view }).state, closed);
  const views = open(initial, 'views');
  assert.equal(act(views, { type: 'startField' }), views);
  const selected = run(views, { type: 'selectView', view });
  assert.equal(selected.selectedView, view);
  assert.deepEqual(selected.publish, view.filter);
  assert.equal(selected.state.open, false);
  const repeated = run(open(view.filter, 'views'), { type: 'selectView', view });
  assert.equal(repeated.selectedView, view);
  assert.equal(repeated.publish, undefined);
  const cleared = run(open(view.filter, 'views'), { type: 'selectView', view: null });
  assert.equal(cleared.selectedView, null);
  assert.deepEqual(cleared.publish, emptyFilter());
});

test('custom and remote value editors never use local automatic choice commit', () => {
  const remote = { kind: 'rule', id: 'r', field: 'remote', operator: 'eq', value: 'initial' };
  for (const [model, id, opts] of [
    [{ combinator: 'and', rules: [remote] }, 'r', config],
    [initial, 'published', { fields, customValue: true }],
  ]) {
    const s = open(model, 'quick', opts, { chipId: id });
    assert.equal(filterEditorInstantChoice(s, opts), false);
    const r = value(s, 'draft', opts, true);
    assert.equal(r.publish, undefined);
    assert.equal(r.state.open, true);
    assert.equal(r.state.editing.value, 'draft');
    assert.equal(r.state.applied,model);
    const committed=run(r.state,{type:'commitRule'},opts);
    assert.equal(committed.state.open,false);
    assert.deepEqual(committed.publish,{combinator:'and',rules:[{...model.rules[0],value:'draft'}]});
  }
});

test('facet removal and clearing are reviewable and cancelable in explicit apply mode', () => {
  const opts = { fields, variant: 'fields', applyMode: 'apply' };
  const s = createFilterEditorState(initial);
  const removed = run(s, { type: 'remove', id: 'published' }, opts);
  assert.equal(removed.state.mode, 'facet');
  assert.equal(removed.state.step, 'review');
  assert.equal(removed.publish, undefined);
  assert.equal(filterEditorChanged(removed.state), true);
  assert.equal(act(removed.state, { type: 'close' }, opts).draft, initial);
  const cleared = run(open(initial, 'facet', opts), { type: 'clear' }, opts);
  assert.equal(cleared.state.step, 'review');
  assert.equal(cleared.publish, undefined);
  assert.deepEqual(run(cleared.state, { type: 'apply' }, opts).publish, emptyFilter());
});

test('external acknowledgement of a staged draft retains its editor; replacement invalidates the revision',()=>{
 const opts={fields,applyMode:'apply'};
 const original=Object.freeze({combinator:'and',rules:Object.freeze([Object.freeze({...status})])});
 let s=open(original,'panel',opts);
 s=act(s,{type:'startField'},opts);
 s=act(s,{type:'chooseField',fieldId:'amount'},opts);
 s=value(s,15,opts).state;
 const staged=run(s,{type:'commitRule'},opts);
 assert.equal(staged.publish,undefined);
 assert.equal(staged.state.applied,original);
 assert.equal(filterEditorChanged(staged.state),true);
 assert.equal(staged.state.draft.rules.length,2);
 const draftCopy=JSON.parse(JSON.stringify(staged.state.draft));
 let live=act(staged.state,{type:'edit',ruleId:staged.state.draft.rules[1].id},opts);
 const revision=live.revision;
 const ack=run(live,{type:'externalModel',model:draftCopy},opts);
 assert.equal(ack.publish,undefined);
 assert.equal(ack.state.open,true);
 assert.equal(ack.state.editing,live.editing);
 assert.equal(ack.state.revision,revision);
 assert.equal(ack.state.applied,draftCopy);
 assert.equal(filterEditorChanged(ack.state),false);
 const replacement={combinator:'and',rules:[]};
 const rejected=run(ack.state,{type:'externalModel',model:replacement},opts);
 assert.equal(rejected.publish,undefined);
 assert.equal(rejected.state.open,false);
 assert.equal(rejected.state.editing,null);
 live=act(rejected.state,{type:'open',mode:'quick'},opts);
 live=act(live,{type:'chooseField',fieldId:'amount'},opts);
 live=value(live,20,opts).state;
 assert.equal(act(live,{type:'value',revision,value:99},opts),live);
 const commit=run(live,{type:'commitRule'},opts);
 assert.equal(commit.state.open,false);
 assert.equal(commit.publish.rules[0].value,20);
 assert.deepEqual(original.rules,[status]);
});

test('closed and reopened editor state is immutable and discards abandoned drafts', () => {
  const closed = createFilterEditorState(initial);
  assert.deepEqual(closed, { applied: initial, draft: initial, open: false, mode: 'panel', step: 'group', editing: null, targetGroup: null, createGroup: false, chipId: null, query: '', revision: 0 });
  assert.ok(Object.isFrozen(closed));
  assert.equal(act(closed, { type: 'close' }), closed);
  const opts = { fields, applyMode: 'apply' };
  const panel = open(initial, 'panel', opts);
  const draft = run(panel, { type: 'remove', id: status.id }, opts);
  assert.equal(draft.publish, undefined);
  assert.deepEqual(draft.state.draft, { combinator: 'and', rules: [] });
  const reopened = run(draft.state, { type: 'open', mode: 'quick' }, opts);
  assert.equal(reopened.publish, undefined);
  assert.equal(reopened.state.draft, initial);
  assert.equal(reopened.state.applied, initial);
  assert.equal(reopened.state.step, 'field');
  assert.ok(Object.isFrozen(reopened.state));
  const queried = act(reopened.state, { type: 'query', query: 'st' }, opts);
  assert.equal(act(queried, { type: 'query', query: 'st' }, opts), queried);
  const backed = act(queried, { type: 'back' }, opts);
  assert.equal(backed.step, 'field');
  assert.equal(backed.query, '');
  const typed = act(backed, { type: 'query', query: 'status' }, opts);
  const canceled = act(typed, { type: 'close' }, opts);
  assert.equal(canceled.open, false);
  assert.equal(canceled.query, '');
  assert.equal(canceled.draft, initial);
  assert.equal(act(canceled, { type: 'close' }, opts), canceled);
  const chip = open(initial, 'quick', opts, { chipId: status.id });
  assert.equal(act(chip, { type: 'close' }, opts).chipId, null);
  assert.equal(act(chip, { type: 'query', query: 'irrelevant' }, opts), chip);
  assert.equal(act(chip, { type: 'externalModel', model: structuredClone(initial) }, opts), chip);
  assert.equal(chip.editing, status);
  assert.equal(queried.query, 'st');
});

test('automatic choice commits only an intentional local single-choice chip action', () => {
  const revised = { ...status, value: 'draft' };
  const chip = open(initial, 'quick', config, { chipId: status.id });
  const manual = value(chip, 'draft');
  assert.equal(manual.publish, undefined);
  assert.equal(manual.state.open, true);
  assert.deepEqual(manual.state.editing, revised);
  assert.equal(manual.state.applied, initial);
  assert.deepEqual(run(manual.state, { type: 'commitRule' }).publish, { combinator: 'and', rules: [revised] });
  const unequal = run(chip, { type: 'operator', operator: 'neq', revision: chip.revision });
  assert.equal(unequal.publish, undefined);
  assert.equal(unequal.state.open, true);
  assert.deepEqual(unequal.state.editing, { ...status, operator: 'neq' });
  const empty = run(chip, { type: 'operator', operator: 'empty', revision: chip.revision });
  assert.deepEqual(empty.publish, { combinator: 'and', rules: [{ ...status, operator: 'empty', value: null }] });
  assert.equal(empty.state.open, false);
  assert.equal(empty.state.chipId, null);
  for (const mode of ['quick', 'facet', 'panel']) {
    const s = mode === 'quick' ? act(open(initial, mode), { type: 'chooseField', fieldId: 'status' }) : open(initial, mode, config, { chipId: status.id });
    assert.equal(filterEditorInstantChoice(s, config), false);
    const change = value(s, 'draft', config, true);
    assert.equal(change.publish, undefined);
    assert.equal(change.state.open, true);
    assert.equal(change.state.applied, initial);
  }
  const typed = { kind: 'rule', id: 'numeric', field: 'amount', operator: 'eq', value: 5 };
  const numeric = open({ combinator: 'and', rules: [typed] }, 'quick', config, { chipId: typed.id });
  assert.equal(filterEditorInstantChoice(numeric, config), false);
  assert.equal(value(numeric, 6, config, true).publish, undefined);
  const search = { id: 'search', label: 'Search', type: 'select', options: [], searchOptions: () => assert.fail('editor must not call transport') };
  const remoteConfig = { fields: new Map([...fields, ['search', search]]) };
  const remote = { ...status, field: 'search' };
  const remoteModel = { combinator: 'and', rules: [remote] };
  const searching = open(remoteModel, 'quick', remoteConfig, { chipId: remote.id });
  assert.equal(filterEditorInstantChoice(searching, remoteConfig), false);
  const selected = value(searching, 'draft', remoteConfig, true);
  assert.equal(selected.publish, undefined);
  assert.equal(selected.state.applied, remoteModel);
  assert.equal(selected.state.open, true);
});

test('group creation and insertion honor current policies and preserve prior draft edits', () => {
  const group = { kind: 'group', id: 'group', combinator: 'and', rules: [status] };
  const model = { combinator: 'and', rules: [group] };
  const opts = { fields, applyMode: 'apply' };
  let s = open(model, 'quick', opts, { chipId: group.id });
  assert.equal(s.mode, 'panel');
  assert.equal(s.step, 'group');
  assert.equal(s.chipId, group.id);
  assert.equal(act(s, { type: 'startField', groupId: group.id, newGroup: true }, opts), s);
  const closed = createFilterEditorState(model);
  assert.equal(act(closed, { type: 'combinator', groupId: group.id, combinator: 'or' }, opts), closed);
  assert.equal(act(closed, { type: 'remove', id: 'absent' }, opts), closed);
  s = act(s, { type: 'startField', groupId: group.id }, opts);
  s = act(s, { type: 'chooseField', fieldId: 'amount' }, opts);
  s = value(s, 7, opts).state;
  const nested = { kind: 'rule', id: 'filter-1', field: 'amount', operator: 'eq', value: 7 };
  const inserted = run(s, { type: 'commitRule' }, opts);
  assert.equal(inserted.publish, undefined);
  assert.equal(inserted.state.applied, model);
  assert.deepEqual(inserted.state.draft, { combinator: 'and', rules: [{ ...group, rules: [status, nested] }] });
  const changeGroup = run(inserted.state, { type: 'combinator', groupId: group.id, combinator: 'or' }, opts);
  assert.equal(changeGroup.publish, undefined);
  assert.deepEqual(changeGroup.state.draft, { combinator: 'and', rules: [{ ...group, combinator: 'or', rules: [status, nested] }] });
  const changeRoot = run(changeGroup.state, { type: 'combinator', combinator: 'or' }, opts);
  const expected = { combinator: 'or', rules: [{ ...group, combinator: 'or', rules: [status, nested] }] };
  assert.deepEqual(changeRoot.state.draft, expected);
  assert.equal(changeRoot.publish, undefined);
  assert.equal(act(changeRoot.state, { type: 'combinator', combinator: 'or' }, opts), changeRoot.state);
  assert.deepEqual(run(changeRoot.state, { type: 'apply' }, opts).publish, expected);
  assert.deepEqual(model, { combinator: 'and', rules: [group] });
  let creating = act(inserted.state, { type: 'startField', newGroup: true }, opts);
  creating = act(creating, { type: 'chooseField', fieldId: 'amount' }, opts);
  creating = value(creating, 9, opts).state;
  const forbidden = run(creating, { type: 'commitRule' }, { ...opts, allowGroups: false });
  assert.equal(forbidden.state, creating);
  assert.equal(forbidden.publish, undefined);
  const created = run(creating, { type: 'commitRule' }, opts);
  assert.equal(created.publish, undefined);
  assert.deepEqual(created.state.draft.rules[1], { kind: 'group', id: 'filter-3', combinator: 'or', rules: [{ ...nested, id: 'filter-2', value: 9 }] });
  const switched = act(creating, { type: 'edit', ruleId: status.id }, opts);
  assert.equal(switched.targetGroup, null);
  assert.equal(switched.createGroup, false);
  assert.equal(switched.editing, status);
  const groupTarget = act(inserted.state, { type: 'startField', groupId: group.id }, opts);
  const edit = act(groupTarget, { type: 'edit', ruleId: status.id }, opts);
  assert.equal(edit.targetGroup, null);
  assert.equal(edit.createGroup, false);
});

test('facet selects appropriate preferred operators without overriding explicit supported fallbacks', () => {
  const choices = new Map([
    ['status', { ...fields.get('status'), operators: ['neq', 'eq'] }],
    ['tags', { ...fields.get('tags'), operators: ['noneOf', 'allOf', 'anyOf'] }],
    ['search', { ...fields.get('status'), id: 'search', operators: ['neq'] }],
    ['other', { ...fields.get('tags'), id: 'other', operators: ['noneOf'] }],
  ]);
  const opts = { fields: choices };
  for (const [fieldId, expected] of [['status', 'eq'], ['tags', 'allOf'], ['search', 'neq'], ['other', 'noneOf']]) {
    const facet = open({ combinator: 'and', rules: [] }, 'facet', opts);
    const selected = act(facet, { type: 'chooseField', fieldId }, opts);
    assert.deepEqual(selected.editing, { kind: 'rule', id: 'filter-1', field: fieldId, operator: expected, value: null });
    assert.equal(selected.step, 'rule');
    assert.equal(act(selected, { type: 'back' }, opts).step, 'field');
  }
  const existing = act(open(initial, 'facet', opts), { type: 'chooseField', fieldId: 'status' }, opts);
  assert.equal(existing.editing, status);
  const back = act(existing, { type: 'back' }, opts);
  assert.equal(back.step, 'field');
  assert.equal(back.editing, null);
  assert.equal(back.applied, initial);
});

test('remove and clear invalidate an existing rule editor but not an unrelated pending rule', () => {
  const amount = { kind: 'rule', id: 'amount-rule', field: 'amount', operator: 'eq', value: 5 };
  const model = { combinator: 'and', rules: [status, amount] };
  for (const mode of ['panel', 'facet']) {
    const opts = { fields, applyMode: 'apply' };
    const s = open(model, mode, opts, { chipId: status.id });
    const other = run(s, { type: 'remove', id: amount.id }, opts);
    assert.equal(other.publish, undefined);
    assert.equal(other.state.editing, status);
    assert.deepEqual(other.state.draft, { combinator: 'and', rules: [status] });
    const removed = run(s, { type: 'remove', id: status.id }, opts);
    assert.equal(removed.publish, undefined);
    assert.equal(removed.state.editing, null);
    assert.equal(removed.state.step, 'group');
    assert.deepEqual(removed.state.draft, { combinator: 'and', rules: [amount] });
    assert.equal(run(removed.state, { type: 'commitRule' }, opts).publish, undefined);
    const cleared = run(s, { type: 'clear' }, opts);
    assert.equal(cleared.publish, undefined);
    assert.equal(cleared.state.editing, null);
    assert.equal(cleared.state.step, mode === 'facet' ? 'review' : 'group');
    assert.deepEqual(cleared.state.draft, { combinator: 'and', rules: [] });
    assert.equal(cleared.state.applied, model);
    assert.equal(act(cleared.state, { type: 'close' }, opts).draft, model);
    assert.deepEqual(run(cleared.state, { type: 'apply' }, opts).publish, { combinator: 'and', rules: [] });
  }
  const view = { id: 'empty', label: 'Empty', filter: { combinator: 'and', rules: [] } };
  for (const mode of ['quick', 'facet', 'panel']) {
    const s = open(model, mode);
    assert.deepEqual(run(s, { type: 'selectView', view }), { state: s });
  }
});
