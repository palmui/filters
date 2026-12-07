import test from 'node:test';
import assert from 'node:assert/strict';
import {createFilterEditorState,reduceFilterEditor,filterEditorChanged,filterEditorValid,filterEditorInstantChoice,emptyFilter} from '../dist/index.js';
const fields=new Map([['status',{id:'status',label:'Status',type:'select',options:[{label:'Published',value:'published'},{label:'Draft',value:'draft'}]}],['amount',{id:'amount',label:'Amount',type:'number'}]]);
const config={fields};
const rule={kind:'rule',id:'published',field:'status',operator:'eq',value:'published'};
const initial={combinator:'and',rules:[rule]};
const run=(state,action,options=config)=>reduceFilterEditor(state,action,options);
const act=(state,action,options=config)=>run(state,action,options).state;
const select=(state,value,options=config,immediateChoice=false)=>run(state,{type:'value',value,revision:state.revision,immediateChoice},options);
test('explicit apply mode keeps removal, clear and combinator changes in a cancellable transaction',()=>{
 const opts={fields,applyMode:'apply'};
 let s=createFilterEditorState(initial),r=run(s,{type:'remove',id:'published'},opts);
 assert.equal(r.publish,undefined);assert.equal(r.state.open,true);assert.equal(r.state.applied,initial);assert.equal(r.state.draft.rules.length,0);assert.equal(filterEditorChanged(r.state),true);
 s=act(r.state,{type:'close'},opts);assert.equal(s.draft,initial);assert.equal(s.open,false);
 r=run(s,{type:'clear'},opts);r=run(r.state,{type:'apply'},opts);assert.deepEqual(r.publish,emptyFilter());assert.equal(r.state.open,false);
 s=createFilterEditorState(initial);r=run(s,{type:'combinator',combinator:'or'},opts);assert.equal(r.state.draft.combinator,'or');assert.equal(r.publish,undefined);
});
test('quick editor validates numeric values, resets incompatible operators and rejects stale revisions',()=>{
 let s=act(createFilterEditorState(),{type:'open',mode:'quick'});s=act(s,{type:'chooseField',fieldId:'amount'});
 const revision=s.revision;s=select(s,5).state;assert.ok(filterEditorValid(s,config));
 s=act(s,{type:'operator',operator:'between',revision});assert.equal(s.editing.value,null);
 assert.equal(run(s,{type:'value',value:42,revision}).state,s);assert.equal(run(s,{type:'commitRule'}).state,s);
 s=select(s,[2,7]).state;const result=run(s,{type:'commitRule'});
 assert.equal(result.state.open,false);assert.deepEqual(result.publish.rules[0].value,[2,7]);
});
test('local single-choice chip updates instantly only in instant mode',()=>{
 let s=act(createFilterEditorState(initial),{type:'open',mode:'quick',chipId:'published'});
 assert.equal(filterEditorInstantChoice(s,config),true);
 let result=select(s,'draft',config,true);
 assert.equal(result.publish.rules[0].value,'draft');assert.equal(result.state.open,false);
 const opts={fields,applyMode:'apply'};
 s=act(createFilterEditorState(initial),{type:'open',mode:'quick',chipId:'published'},opts);
 result=select(s,'draft',opts,true);assert.equal(result.publish,undefined);assert.equal(result.state.open,true);
 result=run(result.state,{type:'commitRule'},opts);assert.equal(result.publish.rules[0].value,'draft');assert.equal(result.state.open,false);
});
test('advanced groups retain draft until apply and remove empty groups structurally',()=>{
 const opts={fields,applyMode:'apply',allowOr:false};
 let s=act(createFilterEditorState(initial),{type:'open',mode:'panel'},opts);
 s=act(s,{type:'startField',newGroup:true},opts);s=act(s,{type:'chooseField',fieldId:'amount'},opts);
 s=select(s,5,opts).state;let result=run(s,{type:'commitRule'},opts);s=result.state;
 assert.equal(result.publish,undefined);assert.equal(s.draft.rules[1].kind,'group');assert.equal(s.draft.rules[1].combinator,'and');
 const id=s.draft.rules[1].rules[0].id;s=act(s,{type:'remove',id},opts);assert.equal(s.draft.rules.length,1);
 assert.equal(filterEditorChanged(s),false);
 const disabled={...opts,disabled:true};assert.equal(run(s,{type:'clear'},disabled).state,s);
});
test('field facet edits top-level conditions, redirects nested conditions and closes obsolete drafts',()=>{
 const nested={combinator:'and',rules:[{kind:'group',id:'g',combinator:'or',rules:[rule]}]};
 let s=act(createFilterEditorState(nested),{type:'open',mode:'facet'});s=act(s,{type:'chooseField',fieldId:'status'});
 assert.equal(s.mode,'panel');assert.equal(s.step,'group');
 s=act(s,{type:'externalModel',model:initial});assert.equal(s.open,false);assert.equal(s.applied,initial);
 s=act(s,{type:'open',mode:'facet'});s=act(s,{type:'chooseField',fieldId:'status'});assert.equal(s.editing.id,'published');
 const result=run(s,{type:'clear'});assert.deepEqual(result.publish,emptyFilter());assert.equal(result.state.open,false);
});
test('controlled rejection closes an optimistic editor without emitting a second publication',()=>{
 let s=act(createFilterEditorState(initial),{type:'open',mode:'panel'});
 let result=run(s,{type:'remove',id:'published'});assert.equal(result.state.open,true);assert.equal(result.publish.rules.length,0);
 result=run(result.state,{type:'externalModel',model:initial});assert.equal(result.publish,undefined);assert.equal(result.state.applied,initial);assert.equal(result.state.open,false);
});
