import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyFilter,parseFilter,serializeFilter,compileFilter,filterOperators,isFilterRuleValid,validFilterDate,localFilterDate,filterDateKey,saveFilterRule,findFilterNode,updateFilterNode,nextFilterId} from '../dist/index.js';
const fields=[{id:'title',label:'Title',type:'text'},{id:'amount',label:'Amount',type:'number'},{id:'date',label:'Date',type:'date'},{id:'tags',label:'Tags',type:'multi-select',options:[{label:'A',value:'a'},{label:'B',value:'b'}]},{id:'active',label:'Active',type:'boolean'}];
const rule=(id,field,operator,value)=>({kind:'rule',id,field,operator,value});
const expression=(...rules)=>({combinator:'and',rules});
const compile=filter=>compileFilter(filter,fields,(row,id)=>row[id]);
test('typed nested expressions round-trip, combine conditions and preserve strict numeric semantics',()=>{
 const filter=expression(rule('r1','amount','between',[5,10]),{kind:'group',id:'g1',combinator:'or',rules:[rule('r2','title','contains','ABC'),rule('r3','active','eq',true)]},rule('r4','tags','allOf',['a','b']));
 const saved=parseFilter(serializeFilter(filter),fields);assert.deepEqual(saved,filter);
 const predicate=compile(saved);
 assert.equal(predicate({amount:7,title:'abc',active:false,tags:['b','a','c']}),true);
 assert.equal(predicate({amount:'7',title:'abc',tags:['a','b']}),false);
 assert.equal(predicate({amount:7,title:'abc',tags:['a']}),false);
 assert.equal(predicate({amount:7,title:'no',active:true,tags:['a','b']}),true);
});
test('date validation is Gregorian, inclusive and independent of local time gaps',()=>{
 for(const value of ['2024-02-29','0000-02-29','2011-12-30'])assert.equal(validFilterDate(value),true);
 for(const value of ['2023-02-29','2024-13-01','2024-00-01','24-02-29'])assert.equal(validFilterDate(value),false);
 assert.equal(filterDateKey(localFilterDate('2026-07-15')),'2026-07-15');
 const predicate=compile(expression(rule('r','date','between',['2024-02-28','2024-03-01'])));
 assert.equal(predicate({date:'2024-02-29'}),true);assert.equal(predicate({date:'2024-02-30'}),false);assert.equal(predicate({date:'2024-03-02'}),false);
});
test('parser and compiler fail closed for bad IDs, operators, ranges, cycles and resource budgets',()=>{
 const invalid=[expression(rule('x','amount','between',[10,1])),expression(rule('x','amount','gt','2')),expression(rule('x','unknown','eq',1)),expression(rule('x','active','eq',true),rule('x','active','eq',false)),expression({kind:'group',id:'g',combinator:'or',rules:[]})];
 for(const filter of invalid){assert.equal(parseFilter(JSON.stringify(filter),fields),null);assert.equal(compile(filter)({active:true,amount:5}),false);}
 const cyclic={kind:'group',id:'cycle',combinator:'and',rules:[]};cyclic.rules.push(cyclic);assert.equal(compile(expression(cyclic))({}),false);
 const valid=expression(rule('r','active','eq',true));
 assert.equal(parseFilter(JSON.stringify(valid),fields,{maxNodes:0}),null);
 assert.equal(parseFilter(JSON.stringify(valid),fields,{maxTextLength:2}),null);
 assert.equal(parseFilter(JSON.stringify(valid),[...fields,fields[0]]),null);
 assert.equal(compile(emptyFilter())({}),true);
});
test('compiled predicates snapshot rule values and preserve empty and multiselect operators',()=>{
 const filter=expression(rule('r','amount','between',[1,3])),predicate=compile(filter);
 filter.rules[0].value[0]=10;assert.equal(predicate({amount:2}),true);
 assert.equal(compile(expression(rule('r','tags','noneOf',['a'])))({tags:['b']}),true);
 assert.equal(compile(expression(rule('r','tags','empty',null)))({tags:[]}),true);
 assert.equal(compile(expression(rule('r','active','notEmpty',null)))({active:false}),true);
});
test('editor preserves unchanged identity, prunes empty groups and avoids group ID collisions',()=>{
 const first=saveFilterRule(emptyFilter(),rule('filter-1','active','eq',true),undefined,'or');
 assert.equal(first.rules[0].id,'filter-2');assert.equal(nextFilterId(first),'filter-3');
 const group=first.rules[0];assert.equal(findFilterNode(first,'filter-1'),group.rules[0]);
 assert.equal(updateFilterNode(first,'missing',()=>null),first);
 assert.equal(saveFilterRule(first,rule('filter-2','active','eq',false)),first);
 assert.deepEqual(updateFilterNode(first,'filter-1',()=>null),emptyFilter());
 assert.equal(isFilterRuleValid(rule('r','active','contains','x'),fields[4]),false);
 assert.ok(Object.isFrozen(filterOperators(fields[0])));
});

test('sparse filter groups and values are invalid rather than matching every row',()=>{
 const fields=[{id:'tags',label:'Tags',type:'multi-select',options:[{value:'a',label:'A'}]}];
 const sparse=new Array(2);sparse[1]={kind:'rule',id:'r',field:'tags',operator:'anyOf',value:['a']};
 assert.equal(compileFilter({combinator:'and',rules:sparse},fields,row=>row.tags)({tags:['a']}),false);
 const oversized=new Array(100001);
 assert.equal(compileFilter({combinator:'and',rules:oversized},fields,row=>row.tags)({tags:['a']}),false);
 const value=new Array(2);value[1]='a';
 const rule={kind:'rule',id:'r',field:'tags',operator:'anyOf',value};
 assert.equal(isFilterRuleValid(rule,fields[0]),false);
 assert.equal(compileFilter({combinator:'and',rules:[rule]},fields,row=>row.tags)({tags:['a']}),false);
});
