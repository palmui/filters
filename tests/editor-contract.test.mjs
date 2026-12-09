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
