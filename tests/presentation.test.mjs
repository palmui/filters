import test from 'node:test';
import assert from 'node:assert/strict';
import {createFilterPresentation,filterRuleCount,filterFieldIds,changeFilterRuleOperator,filterLocale} from '../dist/index.js';
import {calendarWidgetValue,filterCalendarSelection} from '../dist/calendar.js';
test('presentation uses UTC for date keys, preserves typed option labels and counts nested rules',()=>{
 const fields=new Map([['date',{id:'date',label:'Date',type:'date'}],['status',{id:'status',label:'Status',type:'select',options:[{label:'Number',value:1},{label:'Text',value:'1'}]}]]);
 const date={kind:'rule',id:'a',field:'date',operator:'eq',value:'2011-12-30'},status={kind:'rule',id:'b',field:'status',operator:'eq',value:'1'};
 const root={combinator:'and',rules:[date,{kind:'group',id:'g',combinator:'or',rules:[status]}]};
 const p=createFilterPresentation({fields,locale:'en-US'});
 assert.equal(p.describe(date),'Date: Dec 30, 2011');assert.equal(p.describe(status),'Status: Text');
 assert.equal(filterRuleCount(root),2);assert.deepEqual([...filterFieldIds(root)].sort(),['date','status']);
 assert.equal(filterLocale('bad_locale'),'ru-RU');
});
test('date descriptions distinguish the Gregorian era boundary without changing filter keys',()=>{
 const fields=new Map([['date',{id:'date',label:'Date',type:'date'}]]);
 const rule=value=>Object.freeze({kind:'rule',id:'a',field:'date',operator:'eq',value});
 const yearZero=rule('0000-01-03'),yearOne=rule('0001-01-03'),modern=rule('2026-07-14');
 for(const locale of ['en-US','ru-RU','sv-SE','th-TH']){
   const presentation=createFilterPresentation({fields,locale});
   assert.notEqual(presentation.describe(yearZero),presentation.describe(yearOne),locale);
   assert.deepEqual(presentation.ruleParts(yearZero).values,['0000-01-03']);
   const displayLocale=locale==='th-TH'?'th-TH-u-ca-gregory':locale;
   assert.equal(presentation.ruleParts(modern).values[0],new Intl.DateTimeFormat(displayLocale,{dateStyle:'medium',timeZone:'UTC'}).format(new Date('2026-07-14T12:00:00Z')));
 }
 assert.equal(yearZero.value,'0000-01-03');
 assert.equal(yearOne.value,'0001-01-03');
});
test('operator transitions retain compatible values and reset ranges or valueless conditions',()=>{
 const field={id:'n',label:'N',type:'number'},rule={kind:'rule',id:'r',field:'n',operator:'gte',value:1};
 assert.equal(changeFilterRuleOperator(rule,field,'gt').value,1);
 assert.equal(changeFilterRuleOperator(rule,field,'between').value,null);
 assert.equal(changeFilterRuleOperator(rule,field,'empty').value,null);
 assert.equal(changeFilterRuleOperator(rule,field,'contains'),rule);
});
test('calendar conversions retain incomplete ranges without inventing an end date',()=>{
 const partial=calendarWidgetValue(['2026-07-12',null],'range');
 assert.deepEqual(filterCalendarSelection(partial,'range'),['2026-07-12',null]);
 const complete=calendarWidgetValue(['2026-07-12','2026-07-16'],'range');
 assert.deepEqual(filterCalendarSelection(complete,'range'),['2026-07-12','2026-07-16']);
 assert.deepEqual(filterCalendarSelection(calendarWidgetValue(null,'range'),'range'),[null,null]);
 assert.equal(filterCalendarSelection(calendarWidgetValue('2026-02-30','single'),'single'),null);
});
