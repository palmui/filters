import { filterOperators, validFilterDate } from './model.js';
import type { DataFiltersLabels, FilterExpression, FilterField, FilterNode, FilterOperator, FilterRule, FilterScalar } from './types.js';
import { defaultFilterLabels, defaultFilterOperatorLabels } from './labels.js';

export function filterLocale(locale: string | undefined): string {
  try { return Intl.getCanonicalLocales(locale ?? 'ru-RU')[0] ?? 'ru-RU'; }
  catch (error) { if (!(error instanceof RangeError)) throw error; return 'ru-RU'; }
}
export function filterRuleCount(expression: FilterExpression): number {
  let total=0; const pending=[expression], seen=new Set<FilterExpression>();
  while(pending.length){
    const group=pending.pop()!;
    if(seen.has(group))continue;
    seen.add(group);
    for(const node of group.rules){if(node.kind==='group')pending.push(node);else total++;}
  }
  return total;
}
export function filterFieldIds(expression: FilterExpression): ReadonlySet<string> {
  const result=new Set<string>(),pending=[expression],seen=new Set<FilterExpression>();
  while(pending.length){
    const group=pending.pop()!;
    if(seen.has(group))continue;seen.add(group);
    for(const node of group.rules){if(node.kind==='group')pending.push(node);else result.add(node.field);}
  }
  return result;
}
export function filterOperatorHasValue(operator: FilterOperator): boolean { return operator!=='empty'&&operator!=='notEmpty'; }
export function changeFilterRuleOperator(rule: FilterRule,field: FilterField,operator: FilterOperator): FilterRule {
  if(rule.operator===operator||!filterOperators(field).includes(operator))return rule;
  const keep=filterOperatorHasValue(rule.operator)&&filterOperatorHasValue(operator)&&rule.operator!=='between'&&operator!=='between';
  return {...rule,operator,value:keep?rule.value:null};
}
export interface FilterRuleParts { field: string; operator: string; values: string[] }
export interface FilterPresentationOptions {
  fields: ReadonlyMap<string,FilterField>;
  locale?: string | undefined;
  labels?: Partial<DataFiltersLabels> | undefined;
  operatorLabels?: Partial<Record<FilterOperator,string>> | undefined;
}
export function createFilterPresentation(options: FilterPresentationOptions) {
  const locale=filterLocale(options.locale);
  const labels={...defaultFilterLabels,...options.labels};
  const operators={...defaultFilterOperatorLabels,...options.operatorLabels};
  const numbers=new Intl.NumberFormat(locale);
  const dates=new Intl.DateTimeFormat(locale,{dateStyle:'medium',calendar:'gregory',timeZone:'UTC'});
  const currencies=new Map<string,Intl.NumberFormat>();
  function formatValue(field:FilterField|undefined,value:FilterScalar):string{
    if(typeof value==='boolean')return value?labels.yes:labels.no;
    if(field?.type==='date'&&typeof value==='string'&&validFilterDate(value)){
      const [year,month,day]=value.split('-').map(Number) as [number,number,number];
      // Medium localized dates can omit the era and display years 0 and 1 alike.
      if(year===0)return value;
      const date=new Date(0);date.setUTCFullYear(year,month-1,day);date.setUTCHours(12,0,0,0);
      return dates.format(date);
    }
    if(typeof value==='number'&&field?.type==='currency'&&/^[A-Za-z]{3}$/.test(field.currency)){
      let formatter=currencies.get(field.currency);
      if(!formatter){formatter=new Intl.NumberFormat(locale,{style:'currency',currency:field.currency});currencies.set(field.currency,formatter);}
      return formatter.format(value);
    }
    if(field?.type==='select'||field?.type==='multi-select')return field.options.find(item=>item.value===value)?.label??String(value);
    return typeof value==='number'?numbers.format(value):value;
  }
  function ruleParts(rule:FilterRule):FilterRuleParts{
    const field=options.fields.get(rule.field);
    const values:readonly FilterScalar[]=Array.isArray(rule.value)?rule.value:rule.value===null?[]:[rule.value as FilterScalar];
    const name=field?.label??rule.field;
    return {field:rule.operator==='eq'?name+':':name,operator:rule.operator==='eq'?'':operators[rule.operator],values:values.map(value=>formatValue(field,value))};
  }
  function describe(node:FilterNode):string{
    if(node.kind==='group')return '('+node.rules.map(describe).join(' '+labels[node.combinator].toLocaleLowerCase(locale)+' ')+')';
    const parts=ruleParts(node);
    return [parts.field,parts.operator,parts.values.join(node.operator==='between'?' – ':', ')].filter(Boolean).join(' ');
  }
  return {formatValue,ruleParts,describe};
}
