import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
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

test('numeric and date comparisons distinguish inclusive bounds, wrong types and missing values',()=>{
 const comparisons=[
  ['eq',5,[false,true,false]],['neq',5,[true,false,true]],
  ['gt',5,[false,false,true]],['gte',5,[false,true,true]],
  ['lt',5,[true,false,false]],['lte',5,[true,true,false]],
 ];
 for(const [operator,value,expected] of comparisons){
  const matches=compile(expression(rule('r','amount',operator,value)));
  assert.deepEqual([4,5,6].map(amount=>matches({amount})),expected,operator);
  for(const amount of ['5',null,undefined,'',NaN,Infinity,-Infinity,true,[],{}])assert.equal(matches({amount}),false,operator);
 }
 const range=compile(expression(rule('r','amount','between',[5,10])));
 assert.deepEqual([4.99,5,7,10,10.01].map(amount=>range({amount})),[false,true,true,true,false]);
 const dateRange=compile(expression(rule('r','date','between',['2024-02-28','2024-03-01'])));
 assert.deepEqual(['2024-02-27','2024-02-28','2024-02-29','2024-03-01','2024-03-02','2024-02-30'].map(date=>dateRange({date})),[false,true,true,true,false,false]);
 assert.equal(dateRange({date:new Date(2024,1,29,12)}),true);
 assert.equal(dateRange({date:new Date(NaN)}),false);
});
test('all date comparisons accept genuine Dates from a different realm',()=>{
 const local=new Date(2026,6,14,12),foreign=runInNewContext('new Date(2026, 6, 14, 12)');
 assert.equal(Date.prototype.getTime.call(foreign),local.getTime());
 const canonical=filterDateKey(local);
 assert.equal(filterDateKey(foreign),canonical);
 const invalid=[
  new Date(NaN),runInNewContext('new Date(NaN)'),local.getTime(),'2026-07-32',
  {[Symbol.toStringTag]:'Date',getTime:()=>local.getTime(),getFullYear:()=>2026,getMonth:()=>6,getDate:()=>14},
 ];
 for(const [operator,value] of [
  ['eq',canonical],['neq','2026-07-13'],['gt','2026-07-13'],['gte',canonical],
  ['lt','2026-07-15'],['lte',canonical],['between',['2026-07-13','2026-07-15']],
 ]){
  const matches=compile(expression(rule('r','date',operator,value)));
  assert.deepEqual([local,foreign,canonical].map(date=>matches({date})),[true,true,true],operator);
  assert.deepEqual(invalid.map(date=>matches({date})),invalid.map(()=>false),operator);
 }
});
test('text and multi-select operators are case-aware or type-strict as appropriate',()=>{
 const texts=['Alpha','alphabet','BETA ALPHA','beta','',null,42];
 for(const [operator,expected] of [
  ['eq',[true,false,false,false,false,false,false]],
  ['neq',[false,true,true,true,false,false,false]],
  ['contains',[true,true,true,false,false,false,false]],
  ['notContains',[false,false,false,true,false,false,false]],
  ['startsWith',[true,true,false,false,false,false,false]],
 ]){
  const matches=compile(expression(rule('r','title',operator,'ALPHA')));
  assert.deepEqual(texts.map(title=>matches({title})),expected,operator);
 }
 const candidates=[['a'],['b'],['a','b'],['b','a','c'],['c'],[],null,'a'];
 for(const [operator,expected] of [
  ['anyOf',[true,true,true,true,false,false,false,false]],
  ['allOf',[false,false,true,true,false,false,false,false]],
  ['noneOf',[false,false,false,false,true,false,false,false]],
 ]){
  const matches=compile(expression(rule('r','tags',operator,['a','b'])));
  assert.deepEqual(candidates.map(tags=>matches({tags})),expected,operator);
 }
 const typed=[{id:'choice',label:'Choice',type:'select',options:[{label:'Number',value:1},{label:'Text',value:'1'}]}];
 const exact=compileFilter(expression(rule('r','choice','eq',1)),typed,row=>row.choice);
 assert.deepEqual([1,'1',true,null].map(choice=>exact({choice})),[true,false,false,false]);
});
test('invalid expressions never invoke the value accessor and valid expressions do',()=>{
 const valid=expression(rule('r','active','eq',true));
 let calls=0;
 const read=(row,key)=>{calls++;return row[key]};
 const good=compileFilter(valid,fields,read);
 assert.equal(good({active:true}),true);assert.equal(good({active:false}),false);assert.equal(calls,2);
 for(const invalid of [
  expression(rule('r','active','eq','true')),
  expression(rule('r','amount','gt',NaN)),
  expression(rule(' ','title','contains','x')),
  {combinator:'invalid',rules:[]},
  expression({kind:'group',id:'r',combinator:'and',rules:[rule('r','active','eq',true)]}),
 ]){
  const predicate=compileFilter(invalid,fields,read);
  assert.equal(predicate({active:true,amount:10,title:'x'}),false);
 }
 assert.equal(calls,2);
});
test('node, depth and serialized-text budgets accept exact boundaries and reject one below',()=>{
 const model=expression({kind:'group',id:'g',combinator:'or',rules:[rule('r','title','contains','café 😀')]},rule('s','active','eq',true));
 const serialized=serializeFilter(model);
 const budget={maxDepth:1,maxNodes:3,maxTextLength:serialized.length};
 const parsed=parseFilter(serialized,fields,budget);
 assert.deepEqual(parsed,model);
 assert.ok(Object.isFrozen(parsed)&&Object.isFrozen(parsed.rules)&&Object.isFrozen(parsed.rules[0])&&Object.isFrozen(parsed.rules[0].rules));
 const match=compileFilter(model,fields,(row,id)=>row[id],budget);
 assert.equal(match({title:'café 😀',active:true}),true);
 for(const limits of [{...budget,maxDepth:0},{...budget,maxNodes:2}]){
  assert.equal(parseFilter(serialized,fields,limits),null);
  assert.equal(compileFilter(model,fields,(row,id)=>row[id],limits)({title:'café 😀',active:true}),false);
 }
 assert.equal(parseFilter(serialized,fields,{...budget,maxTextLength:serialized.length-1}),null);
});
test('compiled expression keeps group logic, fields and original values after caller mutation',()=>{
 const branch={kind:'group',id:'g',combinator:'or',rules:[rule('a','title','contains','ada'),rule('b','active','eq',true)]};
 const source=expression(branch,rule('c','amount','between',[5,10]));
 const predicate=compile(source);
 const rows=[{title:'Ada',active:false,amount:5},{title:'Other',active:true,amount:10},{title:'Other',active:false,amount:7},{title:'Ada',active:true,amount:11}];
 const expected=[true,true,false,false];
 assert.deepEqual(rows.map(predicate),expected);
 source.combinator='or';branch.combinator='and';branch.rules[0].value='changed';source.rules[1].value[0]=100;source.rules.pop();
 assert.deepEqual(rows.map(predicate),expected);
});

test('operator catalogs preserve defaults, order, supported choices and explicit empty overrides',()=>{
 const catalogs={text:['contains','eq','neq','notContains','startsWith','empty','notEmpty'],number:['eq','neq','gt','gte','lt','lte','between','empty','notEmpty'],currency:['eq','neq','gt','gte','lt','lte','between','empty','notEmpty'],date:['eq','neq','lt','gt','lte','gte','between','empty','notEmpty'],select:['eq','neq','empty','notEmpty'],'multi-select':['anyOf','allOf','noneOf','empty','notEmpty'],boolean:['eq','neq','empty','notEmpty']};
 for(const [type,operators] of Object.entries(catalogs)){
  const field={id:'field',label:'Field',type,options:[],currency:'USD'};
  assert.deepEqual(filterOperators(field),operators,type);
  assert.deepEqual(filterOperators({...field,operators:[]}),[],type);
  const requested=Object.freeze([operators.at(-1),'unsupported',operators[0],operators.at(-1)]);
  assert.deepEqual(filterOperators({...field,operators:requested}),[operators.at(-1),operators[0]],type);
  assert.ok(Object.isFrozen(filterOperators({...field,operators:requested})));
 }
 assert.deepEqual(emptyFilter(),{combinator:'and',rules:[]});
 for(const combinator of ['and','or']){
  const root={combinator,rules:[]};
  const predicate=compileFilter(root,fields,()=>assert.fail('empty filter must not access the row'));
  assert.equal(predicate({}),true);
  assert.deepEqual(parseFilter(serializeFilter(root),fields),root);
 }
});

test('local civil date helpers preserve midnight and four-digit years',()=>{
 for(const [key,parts] of [['0005-01-09',[5,0,9]],['2024-02-29',[2024,1,29]],['2026-03-07',[2026,2,7]]]){
  const local=localFilterDate(key);
  assert.ok(local instanceof Date,key);
  assert.deepEqual([local.getFullYear(),local.getMonth(),local.getDate()],parts,key);
  assert.deepEqual([local.getHours(),local.getMinutes(),local.getSeconds(),local.getMilliseconds()],[0,0,0,0],key);
  assert.equal(filterDateKey(local),key);
 }
 for(const key of ['2025-02-29','2024-01-00','2024-04-31','2024-3-07','2024-03-7'])assert.equal(localFilterDate(key),null,key);
});

test('validation accepts equal endpoints, rejects blank text and distinguishes local and remote option keys',()=>{
 for(const [id,type,value] of [['amount','number',0],['cost','currency',1.25],['date','date','2024-02-29']]){
  const field={id,label:id,type,currency:'USD'};
  const exact=rule('r',id,'between',[value,value]);
  assert.equal(isFilterRuleValid(exact,field),true);
  const predicate=compileFilter(expression(exact),[field],row=>row[id]);
  assert.equal(predicate({[id]:value}),true);
 }
 const title=fields[0];
 for(const value of ['', ' ', '\t\n'])assert.equal(isFilterRuleValid(rule('r','title','contains',value),title),false);
 assert.equal(isFilterRuleValid(rule('r','title','contains',' x '),title),true);
 const fail=()=>assert.fail('headless validation must not call option transports');
 for(const type of ['select','multi-select']){
  const local={id:'option',label:'Option',type,options:[{label:'Zero',value:0},{label:'One',value:1}]};
  const choice=value=>rule('r','option',type==='select'?'eq':'anyOf',type==='select'?value:[value]);
  assert.equal(isFilterRuleValid(choice(0),local),true);
  for(const key of ['0','remote',2]){
   assert.equal(isFilterRuleValid(choice(key),local),false);
   for(const transport of ['loadOptions','searchOptions']){
    const field={...local,[transport]:fail};
    const candidate=choice(key);
    assert.equal(isFilterRuleValid(candidate,field),true);
    const predicate=compileFilter(expression(candidate),[field],row=>row.option);
    assert.equal(predicate({option:type==='select'?key:[key]}),true);
   }
  }
  for(const invalid of ['',NaN,Infinity,true,null])assert.equal(isFilterRuleValid(choice(invalid),{...local,loadOptions:fail}),false);
 }
});

test('currency comparisons are numeric and empty operators treat missing, null and empty containers consistently',()=>{
 const field={id:'cost',label:'Cost',type:'currency',currency:'USD'};
 const values=[4,5,6,'5',false,null,undefined,NaN,Infinity];
 const cases=[['eq',5,[false,true,false,false,false,false,false,false,false]],['neq',5,[true,false,true,false,false,false,false,false,false]],['gte',5,[false,true,true,false,false,false,false,false,false]],['between',[4,5],[true,true,false,false,false,false,false,false,false]]];
 for(const [op,value,expected] of cases){
  const predicate=compileFilter(expression(rule('r','cost',op,value)),[field],row=>row.cost);
  assert.deepEqual(values.map(cost=>predicate({cost})),expected,op);
 }
 const inputs=[undefined,null,'',[],false,0,' ',[0],{}];
 const empty=[true,true,true,true,false,false,false,false,false];
 for(const [op,expected] of [['empty',empty],['notEmpty',empty.map(value=>!value)]]){
  const predicate=compileFilter(expression(rule('r','cost',op,null)),[field],row=>row.cost);
  assert.deepEqual(inputs.map(cost=>predicate({cost})),expected,op);
 }
});

test('editing nested rules preserves sibling identities, insertion order and requested group combinators',()=>{
 const a=Object.freeze(rule('filter-1','active','eq',true));
 const b=Object.freeze(rule('filter-3','title','contains','Ada'));
 const c=Object.freeze(rule('filter-4','amount','eq',5));
 const group=Object.freeze({kind:'group',id:'filter-2',combinator:'or',rules:Object.freeze([b,c])});
 const model=Object.freeze({combinator:'and',rules:Object.freeze([a,group])});
 assert.equal(nextFilterId({combinator:'and',rules:[]}), 'filter-1');
 assert.equal(nextFilterId(model),'filter-5');
 const revised=Object.freeze({...b,value:'Grace'});
 const edited=saveFilterRule(model,revised);
 assert.deepEqual(edited,{combinator:'and',rules:[a,{...group,rules:[revised,c]}]});
 assert.equal(edited.rules[0],a);
 assert.equal(edited.rules[1].rules[1],c);
 assert.equal(findFilterNode(edited,b.id),revised);
 assert.equal(findFilterNode(model,b.id),b);
 const d=Object.freeze(rule('filter-5','active','eq',false));
 const inserted=saveFilterRule(edited,d,group.id);
 assert.deepEqual(inserted,{combinator:'and',rules:[a,{...group,rules:[revised,c,d]}]});
 assert.equal(inserted.rules[0],a);
 assert.equal(saveFilterRule(edited,d,'unknown'),edited);
 assert.equal(saveFilterRule(edited,d,a.id),edited);
 const appended=saveFilterRule(edited,d);
 assert.deepEqual(appended,{combinator:'and',rules:[a,edited.rules[1],d]});
 assert.equal(appended.rules[1],edited.rules[1]);
 const grouped=saveFilterRule(edited,d,undefined,'or');
 assert.deepEqual(grouped,{combinator:'and',rules:[a,edited.rules[1],{kind:'group',id:'filter-6',combinator:'or',rules:[d]}]});
 const removed=updateFilterNode(grouped,b.id,()=>null);
 assert.deepEqual(removed,{combinator:'and',rules:[a,{...group,rules:[c]},grouped.rules[2]]});
 assert.equal(removed.rules[2],grouped.rules[2]);
 assert.deepEqual(model.rules,[a,group]);
 assert.deepEqual(group.rules,[b,c]);
});
