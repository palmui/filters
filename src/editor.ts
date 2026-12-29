import { emptyFilter, filterOperators, isFilterRuleValid, serializeFilter } from './model.js';
import { findFilterNode, nextFilterId, saveFilterRule, updateFilterNode } from './edit-expression.js';
import { changeFilterRuleOperator, filterFieldIds, filterOperatorHasValue } from './presentation.js';
import type { FilterCombinator, FilterExpression, FilterField, FilterOperator, FilterRule, FilterValue, FilterView } from './types.js';

export type FilterEditorMode='quick'|'panel'|'facet'|'views';
export type FilterEditorStep='group'|'field'|'rule'|'review';
export interface FilterEditorConfig {
  readonly fields: ReadonlyMap<string,FilterField>;
  readonly variant?: 'conditions'|'fields'|undefined;
  readonly applyMode?: 'instant'|'apply'|undefined;
  readonly allowOr?: boolean|undefined;
  readonly allowGroups?: boolean|undefined;
  readonly disabled?: boolean|undefined;
  readonly customValue?: boolean|undefined;
}
export interface FilterEditorState {
  readonly applied: FilterExpression;
  readonly draft: FilterExpression;
  readonly open: boolean;
  readonly mode: FilterEditorMode;
  readonly step: FilterEditorStep;
  readonly editing: FilterRule|null;
  readonly targetGroup: string|null;
  readonly createGroup: boolean;
  readonly chipId: string|null;
  readonly query: string;
  /** Changes whenever the value editor is entered, replaced or dismissed. */
  readonly revision: number;
}
export type FilterEditorAction =
  | {type:'externalModel';model:FilterExpression}
  | {type:'open';mode:FilterEditorMode;chipId?:string|undefined;review?:boolean|undefined}
  | {type:'close'}
  | {type:'startField';groupId?:string|undefined;newGroup?:boolean|undefined}
  | {type:'chooseField';fieldId:string}
  | {type:'edit';ruleId:string}
  | {type:'query';query:string}
  | {type:'operator';operator:FilterOperator;revision:number}
  | {type:'value';value:FilterValue;revision:number;immediateChoice?:boolean|undefined}
  | {type:'commitRule'}
  | {type:'back'}
  | {type:'combinator';groupId?:string|undefined;combinator:FilterCombinator}
  | {type:'remove';id:string}
  | {type:'clear'}
  | {type:'apply'}
  | {type:'selectView';view:FilterView|null};

export interface FilterEditorTransition {
  readonly state: FilterEditorState;
  /** Proposed application value. A controlled owner may replace it via externalModel. */
  readonly publish?: FilterExpression|undefined;
  readonly selectedView?: FilterView|null|undefined;
}
export const equalFilterExpressions=(left:FilterExpression,right:FilterExpression)=>left===right||serializeFilter(left)===serializeFilter(right);
const freeze=(state:FilterEditorState):FilterEditorState=>Object.freeze(state);
const patch=(state:FilterEditorState,next:Partial<FilterEditorState>)=>freeze({...state,...next});
export function createFilterEditorState(applied:FilterExpression=emptyFilter()):FilterEditorState{
  return freeze({applied,draft:applied,open:false,mode:'panel',step:'group',editing:null,targetGroup:null,createGroup:false,chipId:null,query:'',revision:0});
}
export function filterEditorChanged(state:FilterEditorState):boolean{return !equalFilterExpressions(state.applied,state.draft);}
export function filterEditorValid(state:FilterEditorState,config:FilterEditorConfig):boolean{
  return state.open&&state.step==='rule'&&!!state.editing&&isFilterRuleValid(state.editing,config.fields.get(state.editing.field));
}
export function filterEditorInstantChoice(state:FilterEditorState,config:FilterEditorConfig):boolean{
  const field=state.editing?config.fields.get(state.editing.field):undefined;
  return state.open&&state.mode==='quick'&&!!state.chipId&&config.applyMode!=='apply'&&!config.customValue&&field?.type==='select'&&!field.loadOptions&&!field.searchOptions;
}
function close(state:FilterEditorState):FilterEditorState{
  return !state.open&&state.draft===state.applied?state:patch(state,{open:false,draft:state.applied,editing:null,targetGroup:null,createGroup:false,chipId:null,query:'',step:'group',revision:state.revision+1});
}
function begin(state:FilterEditorState,mode:FilterEditorMode,review=false):FilterEditorState{
  return patch(state,{open:true,draft:state.applied,mode,step:review?'review':mode==='quick'||mode==='facet'?'field':'group',editing:null,targetGroup:null,createGroup:false,chipId:null,query:'',revision:state.revision+1});
}
function openRule(state:FilterEditorState,rule:FilterRule,existing:boolean):FilterEditorState{
  return patch(state,{step:'rule',editing:rule,...(existing?{targetGroup:null,createGroup:false}:{}),revision:state.revision+1});
}
function updateDraft(state:FilterEditorState,draft:FilterExpression,config:FilterEditorConfig):FilterEditorTransition{
  if(equalFilterExpressions(state.draft,draft))return {state};
  if(config.applyMode==='apply')return {state:patch(state,{draft})};
  return publish(state,draft,false);
}
function publish(state:FilterEditorState,draft:FilterExpression,dismiss:boolean):FilterEditorTransition{
  const changed=!equalFilterExpressions(state.applied,draft);
  const applied=changed?draft:state.applied;
  const next=patch(state,{applied,draft:applied});
  return {state:dismiss?close(next):next,...(changed?{publish:applied}:{})};
}
function commit(state:FilterEditorState,config:FilterEditorConfig):FilterEditorTransition{
  if(!filterEditorValid(state,config))return {state};
  const rule=state.editing!;
  if(state.createGroup&&config.allowGroups===false)return {state};
  if(state.targetGroup&&findFilterNode(state.draft,state.targetGroup)?.kind!=='group')return {state};
  const group=state.createGroup?(config.allowOr===false?'and':'or'):undefined;
  const draft=saveFilterRule(state.draft,rule,state.targetGroup??undefined,group);
  if(state.mode!=='panel')return publish(state,draft,true);
  const transition=updateDraft(state,draft,config);
  return {...transition,state:patch(transition.state,{step:'group',editing:null,targetGroup:null,createGroup:false,revision:state.revision+1})};
}
/** A renderer-independent transaction reducer. The caller owns DOM focus, popover layout and controlled-model reconciliation. */
export function reduceFilterEditor(state:FilterEditorState,action:FilterEditorAction,config:FilterEditorConfig):FilterEditorTransition{
  const unchanged={state};
  if(action.type==='externalModel'){
    if(equalFilterExpressions(state.applied,action.model))return unchanged;
    const retain=state.open&&equalFilterExpressions(state.draft,action.model);
    const next=patch(state,{applied:action.model,draft:action.model});
    return {state:retain?next:close(next)};
  }
  if(action.type==='close')return {state:close(state)};
  if(config.disabled)return unchanged;
  switch(action.type){
    case 'open': {
      let next=begin(state,action.mode,action.review);
      if(action.chipId!==undefined){
        const node=findFilterNode(next.draft,action.chipId);
        if(!node)return unchanged;
        next=patch(next,{chipId:node.id});
        if(node.kind==='rule')next=openRule(next,node,true);
        else next=patch(next,{mode:'panel',step:'group'});
      }
      return {state:next};
    }
    case 'startField': {
      if(!state.open||state.mode==='views'||action.newGroup&&config.allowGroups===false)return unchanged;
      if(action.groupId!==undefined&&findFilterNode(state.draft,action.groupId)?.kind!=='group')return unchanged;
      if(action.newGroup&&action.groupId!==undefined)return unchanged;
      return {state:patch(state,{step:'field',editing:null,targetGroup:action.groupId??null,createGroup:!!action.newGroup,query:'',revision:state.revision+1})};
    }
    case 'chooseField': {
      if(!state.open||state.step!=='field')return unchanged;
      const field=config.fields.get(action.fieldId);
      if(!field)return unchanged;
      const operators=filterOperators(field);
      const operator=state.mode==='facet'&&field.type==='select'&&operators.includes('eq')?'eq'
        :state.mode==='facet'&&field.type==='multi-select'?operators.find(value=>value==='anyOf'||value==='allOf')??operators[0]:operators[0];
      if(!operator)return unchanged;
      if(state.mode==='facet'){
        const existing=state.draft.rules.find((node):node is FilterRule=>node.kind==='rule'&&node.field===field.id);
        if(existing)return {state:openRule(state,existing,true)};
        if(filterFieldIds(state.draft).has(field.id))return {state:patch(state,{mode:'panel',step:'group',editing:null,targetGroup:null,createGroup:false,revision:state.revision+1})};
      }
      return {state:openRule(state,{kind:'rule',id:nextFilterId(state.draft),field:field.id,operator,value:null},false)};
    }
    case 'edit': {
      if(!state.open)return unchanged;
      const rule=findFilterNode(state.draft,action.ruleId);
      return rule?.kind==='rule'?{state:openRule(state,rule,true)}:unchanged;
    }
    case 'query':
      return state.open&&state.step==='field'&&state.query!==action.query?{state:patch(state,{query:action.query})}:unchanged;
    case 'operator': {
      if(!state.open||state.step!=='rule'||!state.editing||action.revision!==state.revision)return unchanged;
      const field=config.fields.get(state.editing.field);
      if(!field)return unchanged;
      const rule=changeFilterRuleOperator(state.editing,field,action.operator);
      if(rule===state.editing)return unchanged;
      const next=patch(state,{editing:rule,revision:state.revision+1});
      return filterEditorInstantChoice(next,config)&&!filterOperatorHasValue(rule.operator)?commit(next,config):{state:next};
    }
    case 'value': {
      if(!state.open||state.step!=='rule'||!state.editing||action.revision!==state.revision||!filterOperatorHasValue(state.editing.operator))return unchanged;
      const value=Array.isArray(action.value)?Object.freeze([...action.value]):action.value;
      const next=patch(state,{editing:{...state.editing,value}});
      return action.immediateChoice&&filterEditorInstantChoice(next,config)?commit(next,config):{state:next};
    }
    case 'commitRule':return commit(state,config);
    case 'back': {
      if(!state.open)return unchanged;
      const existing=state.editing&&findFilterNode(state.draft,state.editing.id);
      if(state.mode==='quick'&&existing)return {state:close(state)};
      if(state.mode==='quick'&&state.step==='field')return {state:patch(state,{targetGroup:null,createGroup:false,editing:null,query:'',revision:state.revision+1})};
      return {state:patch(state,{step:state.mode==='facet'||state.step==='rule'&&!existing?'field':'group',editing:null,revision:state.revision+1})};
    }
    case 'combinator': {
      if(action.combinator==='or'&&config.allowOr===false)return unchanged;
      if(action.groupId!==undefined&&!state.open)return unchanged;
      let next=state;
      if(!next.open&&config.applyMode==='apply')next=begin(next,'panel');
      const draft=action.groupId===undefined?{...(next.open?next.draft:next.applied),combinator:action.combinator}
        :updateFilterNode(next.draft,action.groupId,node=>node.kind==='group'?{...node,combinator:action.combinator}:node);
      return next.open?updateDraft(next,draft,config):publish(next,draft,false);
    }
    case 'remove': {
      const current=state.open?state.draft:state.applied;
      if(!findFilterNode(current,action.id))return unchanged;
      const next=!state.open&&config.applyMode==='apply'?begin(state,config.variant==='fields'?'facet':'panel',config.variant==='fields'):state;
      const draft=updateFilterNode(next.open?next.draft:next.applied,action.id,()=>null);
      const result=next.open?updateDraft(next,draft,config):publish(next,draft,false);
      // A removed rule/group must not leave an editor that can recreate it accidentally.
      const edited=result.state.editing,group=result.state.targetGroup;
      if((edited&&findFilterNode(current,edited.id)&&!findFilterNode(draft,edited.id))||(group&&!findFilterNode(draft,group))){
        return {...result,state:patch(result.state,{editing:null,targetGroup:null,createGroup:false,step:'group',revision:result.state.revision+1})};
      }
      return result;
    }
    case 'clear': {
      const next=!state.open&&config.applyMode==='apply'?begin(state,config.variant==='fields'?'facet':'panel',config.variant==='fields'):state;
      const draft=emptyFilter();
      if(!next.open)return publish(next,draft,false);
      const result=updateDraft(next,draft,config);
      if(next.mode==='facet'&&config.applyMode!=='apply')return {...result,state:close(result.state)};
      if(next.mode==='facet')return {...result,state:patch(result.state,{step:'review',editing:null,targetGroup:null,createGroup:false,revision:next.revision+1})};
      if(next.editing||next.targetGroup!==null)return {...result,state:patch(result.state,{step:'group',editing:null,targetGroup:null,createGroup:false,revision:next.revision+1})};
      return result;
    }
    case 'apply':
      return state.open?publish(state,state.draft,true):unchanged;
    case 'selectView':
      return state.open&&state.mode==='views'?{...publish(state,action.view?.filter??emptyFilter(),true),selectedView:action.view}:unchanged;
  }
}
