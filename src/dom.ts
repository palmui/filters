import { createCleanupScope, createStore, listenOutsideInteraction, type CleanupScope, type Cleanup, type ReadableStore } from '@palmui/core';
import { mountDialog, type DialogBinding } from '@palmui/modal';
import { mountDropdownMenu, observeAnchoredPosition, showNativePopover, hideNativePopover, type Positioner } from '@palmui/popover';
import { mountSelect } from '@palmui/select';
import { createNumberController, mountNumberInput, mountCurrencyInput, createCurrencyFormat } from '@palmui/forms';
import { mountFilterCalendar, type FilterCalendarSelection } from './calendar.js';
import { emptyFilter, filterOperators, parseFilter, serializeFilter } from './model.js';
import { createFilterPresentation, filterLocale, filterOperatorHasValue, filterRuleCount } from './presentation.js';
import { defaultFilterLabels, defaultFilterOperatorLabels } from './labels.js';
import { createFilterEditorState, reduceFilterEditor, filterEditorValid, filterEditorChanged, filterEditorInstantChoice, equalFilterExpressions, type FilterEditorAction, type FilterEditorConfig, type FilterEditorState, type FilterEditorMode } from './editor.js';
import type { DataFiltersLabels, FilterField, FilterExpression, FilterOperator, FilterValue, FilterView, FilterRule, FilterOption } from './types.js';

export interface NativeFilterValueContext {
  readonly field: FilterField;
  readonly operator: FilterOperator;
  readonly document: Document;
  readonly signal: AbortSignal;
  getValue(): FilterValue;
  setValue(value: FilterValue): void;
}
export interface NativeDataFiltersOptions {
  fields: readonly FilterField[];
  value?: FilterExpression | undefined;
  controlled?: boolean | undefined;
  variant?: 'conditions' | 'fields' | undefined;
  applyMode?: 'instant' | 'apply' | undefined;
  size?: 'sm' | 'md' | 'lg' | undefined;
  radius?: 'sm' | 'md' | 'full' | undefined;
  tone?: string | undefined;
  allowOr?: boolean | undefined;
  allowGroups?: boolean | undefined;
  responsive?: boolean | undefined;
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
  resultCount?: number | null | undefined;
  maxChips?: number | undefined;
  locale?: string | undefined;
  views?: readonly FilterView[] | undefined;
  labels?: Partial<DataFiltersLabels> | undefined;
  operatorLabels?: Partial<Record<FilterOperator,string>> | undefined;
  /** Return fresh detached decorative icon content from this document, at the requested CSS-pixel size. */
  renderFieldIcon?: ((field:FilterField,document:Document,size:number)=>Node|null|undefined) | undefined;
  /** Custom editor owns only its supplied host, and must release external resources on abort/cleanup. */
  renderValue?: ((host:HTMLElement,context:NativeFilterValueContext)=>void|Cleanup) | undefined;
  onChange?: ((value:FilterExpression)=>void) | undefined;
  onApply?: ((value:FilterExpression)=>void) | undefined;
  onSelectView?: ((view:FilterView|null)=>void) | undefined;
}
export interface NativeDataFiltersBinding extends ReadableStore<FilterEditorState> {
  setValue(value:FilterExpression):void;
  update(options:Partial<NativeDataFiltersOptions>):void;
  close():void;
  focus(options?:FocusOptions):void;
  destroy():void;
}
interface Surface {
  root:HTMLElement;
  content:HTMLElement;
  heading:HTMLHeadingElement;
  header:HTMLElement;
  body:HTMLElement;
  footer:HTMLElement;
  scope:CleanupScope;
  stepScope:CleanupScope;
  mobile:boolean;
  dialog?:DialogBinding|undefined;
  position?:Positioner|undefined;
  anchor?:HTMLElement|undefined;
  rendered?:FilterEditorState|undefined;
  validate?:(()=>void)|undefined;
  updateQuery?:(()=>void)|undefined;
  commit?:HTMLButtonElement|undefined;
  apply?:HTMLButtonElement|undefined;
  invalid?:HTMLElement|undefined;
  numericValid?:(()=>boolean)|undefined;
}
const mounted=new WeakSet<HTMLElement>();
let sequence=0;
// Outline paths from Tabler Icons v3.51.0 (MIT); see THIRD_PARTY_NOTICES.md.
const icons={
  "plus": [
    "M12 5l0 14",
    "M5 12l14 0"
  ],
  "x": [
    "M18 6l-12 12",
    "M6 6l12 12"
  ],
  "check": [
    "M5 12l5 5l10 -10"
  ],
  "down": [
    "M6 9l6 6l6 -6"
  ],
  "left": [
    "M15 6l-6 6l6 6"
  ],
  "right": [
    "M9 6l6 6l-6 6"
  ],
  "filter": [
    "M4 4h16v2.172a2 2 0 0 1 -.586 1.414l-4.414 4.414v7l-6 2v-8.5l-4.48 -4.928a2 2 0 0 1 -.52 -1.345v-2.227"
  ],
  "spinner": [
    "M12 3a9 9 0 1 0 9 9"
  ]
} as const;
type Glyph=keyof typeof icons;
const prefix='palm-ui-data-filters__';
function validateModel(value:FilterExpression,fields:readonly FilterField[]):FilterExpression {
  let parsed:FilterExpression|null=null;
  try { parsed=parseFilter(serializeFilter(value),fields); } catch { /* cyclic or invalid */ }
  if(!parsed)throw new TypeError('Invalid filter expression or schema');
  return parsed;
}
function indexFields(fields:readonly FilterField[]){
  const map=new Map<string,FilterField>();
  for(const field of fields){if(!field.id||map.has(field.id))throw new TypeError('Duplicate or empty filter field ID');map.set(field.id,field);}
  return map;
}
function numberValue(value:unknown):number|null{return typeof value==='number'&&Number.isFinite(value)?value:null;}
function choiceValue(value:FilterValue):string|number|(string|number)[]|null{
  if(typeof value==='string'||typeof value==='number')return value;
  if(Array.isArray(value))return [...value];
  return null;
}
function sameValue(a:FilterValue,b:FilterValue){return a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((item,i)=>Object.is(item,b[i]));}

/** A DOM adapter over the same editor reducer as Vue. No HTML from field values or labels is evaluated. */
export function mountDataFilters(host:HTMLElement,initial:NativeDataFiltersOptions):NativeDataFiltersBinding {
  const doc=host.ownerDocument,view=doc.defaultView;
  if(!view||!host.isConnected||mounted.has(host))throw new Error('DataFilters requires a connected, unbound host');
  const scope=createCleanupScope();
  let options={...initial},fields=indexFields(options.fields),model=validateModel(options.value??emptyFilter(),options.fields);
  let state=createFilterEditorState(model),disposed=false,rendering=false,renderAgain=false;
  let publicationRevision=0;
  const store=createStore<FilterEditorState>(state);
  let labels={...defaultFilterLabels,...options.labels},operators={...defaultFilterOperatorLabels,...options.operatorLabels};
  let locale=filterLocale(options.locale),presentation=createFilterPresentation({fields,locale,labels,operatorLabels:operators});
  const config=():FilterEditorConfig=>({fields,variant:options.variant,applyMode:options.applyMode,allowOr:options.allowOr,allowGroups:options.allowGroups,disabled:options.disabled,customValue:!!options.renderValue});
  const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',value?:string)=>{const node=doc.createElement(tag);node.className=cls;if(value!==undefined)node.textContent=value;return node;};
  const size=()=>options.size??'sm',facets=()=>options.variant==='fields';
  const allowedFields=()=>[...fields.values()].filter(field=>filterOperators(field).length>0);
  const tone=()=>options.tone&&/^[a-z][a-z0-9-]*$/.test(options.tone)?options.tone:'accent';
  function glyph(name:Glyph,pixels=16){
    const node=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    node.setAttribute('viewBox','0 0 24 24');node.setAttribute('width',String(pixels));node.setAttribute('height',String(pixels));node.setAttribute('fill','none');node.setAttribute('stroke','currentColor');node.setAttribute('stroke-width','2');node.setAttribute('stroke-linecap','round');node.setAttribute('stroke-linejoin','round');node.setAttribute('aria-hidden','true');node.setAttribute('focusable','false');
    for(const d of icons[name]){
      const path=doc.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);node.append(path);
    }
    return node;
  }
  function fieldIcon(field:FilterField|undefined,pixels=16){
    const icon=field&&options.renderFieldIcon?.(field,doc,pixels);
    if(icon&&icon.ownerDocument===doc&&!icon.isConnected&&[1,3,11].includes(icon.nodeType))return icon;
    return undefined;
  }
  function plainButton(cls:string,label:string,callback:()=>void){
    const node=el('button',cls);node.type='button';node.setAttribute('aria-label',label);
    node.onclick=event=>{if(!disposed&&!node.disabled&&!event.defaultPrevented)callback();};return node;
  }
  function button(label:string,variant='secondary',cls='',mark?:Glyph,callback?:()=>void,iconOnly=false){
    const node=plainButton('palm-ui-button palm-ui-button--'+variant+(size()==='md'?'':' palm-ui-button--'+size())+(iconOnly?' palm-ui-button--icon':'')+(cls?' '+cls:''),label,()=>callback?.());
    const content=el('span','palm-ui-button__content');
    if(mark){if(iconOnly){const wrapper=el('span','palm-ui-button__icon');wrapper.setAttribute('aria-hidden','true');wrapper.append(glyph(mark));content.append(wrapper);}else content.append(glyph(mark,mark==='plus'||mark==='down'?14:16));}
    if(!iconOnly)content.append(doc.createTextNode(label));node.append(content);return node;
  }
  const tree=host.getRootNode() as Document|ShadowRoot;let id:string;
  do{id='palm-ui-native-filters-'+ ++sequence;}while(tree.getElementById?.(id)||tree.getElementById?.(id+'-panel')||doc.getElementById(id+'-detached'));
  const root=el('div','palm-ui-data-filters palm-ui-data-filters--native');
  const toolbar=el('div',prefix+'toolbar'),conditions=el('div',prefix+'conditions'),active=el('div',prefix+'active'),activeHeading=el('div',prefix+'active-heading'),tags=el('div',prefix+'tags');
  const count=el('span',prefix+'count');count.setAttribute('role','status');
  root.append(toolbar,active);
  const media=view.matchMedia('(max-width: 600px)');
  let surface:Surface|undefined,opener:HTMLElement|undefined,openerKey:string|undefined,trigger:HTMLButtonElement|undefined;
  let lastToolbarModel:FilterExpression|undefined,toolbarDirty=true;
  let previousStatus:string|undefined,previousLoading:boolean|undefined;
  const partials:{revision:number;values:(string|number|null)[]}={revision:-1,values:[]};
  const incompleteNumbers:(string|undefined)[]=[];
  const activeElement=()=> (root.getRootNode() as Document|ShadowRoot).activeElement;
  function recoverFocus(){
    const active=doc.activeElement;
    if(active&&active!==doc.body&&active!==doc.documentElement)return;
    const candidate=opener?.isConnected&&!opener.matches(':disabled')?opener:[...root.querySelectorAll<HTMLButtonElement>('[data-filter-anchor]')].find(node=>node.dataset.filterAnchor===openerKey&&!node.disabled)??trigger;
    if(candidate?.isConnected&&!candidate.matches(':disabled'))candidate.focus({preventScroll:true});
  }
  function anchorButton(node:HTMLButtonElement,key:string){node.dataset.filterAnchor=key;return node;}
  function openAt(node:HTMLElement,mode:FilterEditorMode,chipId?:string){
    if(options.disabled)return;
    if(state.open&&opener===node){dispatch({type:'close'},true);return;}
    opener=node;openerKey=node.dataset.filterAnchor;
    dispatch({type:'open',mode,chipId});
  }
  function toolbarAction(node:HTMLElement,action:FilterEditorAction){
    if(!state.open){opener=node;openerKey=node.dataset.filterAnchor;}
    dispatch(action,true);
  }
  function renderChips(container:HTMLElement){
    const nodes=state.applied.rules,limit=Math.floor(options.maxChips??0),visible=limit>0?nodes.slice(0,limit):nodes;
    visible.forEach((node,index)=>{
      if(index&&(!facets()||state.applied.combinator==='or')){
        const label=labels[state.applied.combinator];
        if(!facets()&&options.allowOr!==false){
          const toggle=anchorButton(plainButton(prefix+'combinator',labels.group+' '+label,()=>toolbarAction(toggle,{type:'combinator',combinator:state.applied.combinator==='and'?'or':'and'})),'join-'+index);
          toggle.textContent=label;toggle.disabled=!!options.disabled;container.append(toggle);
        }else container.append(el('span',prefix+'combinator',label));
      }
      const frame=el('div',prefix+'chip-anchor'),chip=el('div',prefix+'chip');
      const description=presentation.describe(node);
      const edit=anchorButton(plainButton(prefix+'chip-edit',labels.edit+' '+description,()=>openAt(edit,node.kind==='group'?'panel':facets()?'facet':'quick',node.id)),'chip-'+node.id);
      edit.title=description;edit.disabled=!!options.disabled;edit.setAttribute('aria-expanded','false');
      if(node.kind==='rule'){
        const parts=presentation.ruleParts(node);
        if(!facets()){
          const icon=fieldIcon(fields.get(node.field),15);if(icon)edit.append(icon);
          edit.append(el('span',prefix+'muted',parts.field),doc.createTextNode(parts.operator?' '+parts.operator+' ':' '),el('span',prefix+'chip-value',parts.values.join(node.operator==='between'?' – ':', ')));
        }else if(node.operator!=='between'&&parts.values.length>1)edit.append(doc.createTextNode([parts.field,parts.operator,parts.values[0]].filter(Boolean).join(' ')+' '),el('span',prefix+'badge','+'+(parts.values.length-1)));
        else edit.textContent=description;
      }else edit.textContent=description;
      const remove=anchorButton(plainButton(prefix+'remove',labels.remove+' '+description,()=>toolbarAction(remove,{type:'remove',id:node.id})),'remove-'+node.id);
      remove.disabled=!!options.disabled;remove.append(glyph('x',14));chip.append(edit,remove);frame.append(chip);container.append(frame);
    });
    if(nodes.length>visible.length){
      const more=anchorButton(button('+'+(nodes.length-visible.length),'secondary','',undefined,()=>openAt(more,'panel')),'more');
      more.setAttribute('aria-label',labels.filters+' +'+(nodes.length-visible.length));more.disabled=!!options.disabled;container.append(more);
    }
  }
  function renderToolbar(){
    root.className='palm-ui-data-filters palm-ui-data-filters--native palm-ui-tone--'+tone();
    root.dataset.variant=options.variant??'conditions';root.dataset.size=size();root.dataset.radius=options.radius??'sm';
    if(toolbarDirty||lastToolbarModel!==state.applied){
      const previousFocus=activeElement(),focusKey=previousFocus instanceof view!.HTMLElement&&toolbar.contains(previousFocus)||previousFocus instanceof view!.HTMLElement&&active.contains(previousFocus)?(previousFocus as HTMLElement).dataset.filterAnchor:undefined;
      toolbarDirty=false;lastToolbarModel=state.applied;
      toolbar.replaceChildren();conditions.replaceChildren();activeHeading.replaceChildren();tags.replaceChildren();
      const total=filterRuleCount(state.applied);
      if(options.views?.length){
        const selected=options.views.find(item=>equalFilterExpressions(item.filter,state.applied));
        const views=anchorButton(button(selected?.label??labels.all,'ghost',prefix+'views',undefined,()=>openAt(views,'views')),'views');
        views.querySelector('.palm-ui-button__content')?.append(glyph('down',14));views.disabled=!!options.disabled;toolbar.append(views);
      }
      const reset=anchorButton(button(labels.clear,'ghost',prefix+'reset',undefined,()=>toolbarAction(reset,{type:'clear'})),'reset');
      reset.disabled=!!options.disabled;
      if(facets()){
        trigger=anchorButton(button(labels.filters,'outline',prefix+'trigger','filter',()=>openAt(trigger!,'facet'),true),'trigger');
        trigger.classList.remove('palm-ui-button--icon');
        const content=trigger.querySelector('.palm-ui-button__content')!;
        content.replaceChildren(glyph('filter',18));if(total){const badge=el('span',prefix+'badge',String(total));badge.setAttribute('aria-hidden','true');content.append(badge);}
        trigger.disabled=!!options.disabled||(!allowedFields().length&&!total);
        toolbar.append(trigger);
        active.hidden=!total;
        activeHeading.append(el('span','',labels.active),reset);renderChips(tags);active.replaceChildren(activeHeading,tags);
      }else{
        trigger=anchorButton(button(labels.add,'outline',prefix+'add','plus',()=>openAt(trigger!,'quick')),'trigger');
        trigger.disabled=!!options.disabled||!allowedFields().length;
        renderChips(conditions);conditions.append(trigger);if(total)conditions.append(reset);
        toolbar.append(conditions);active.hidden=true;
      }
      toolbar.append(count);
      if(state.open&&(!opener?.isConnected))opener=[...root.querySelectorAll<HTMLElement>('[data-filter-anchor]')].find(node=>node.dataset.filterAnchor===openerKey)??trigger;
      if(focusKey&&!state.open){const next=[...root.querySelectorAll<HTMLButtonElement>('[data-filter-anchor]')].find(node=>node.dataset.filterAnchor===focusKey);if(next&&!next.disabled)next.focus({preventScroll:true});}
    }
    const loading=!!options.loading,status=loading?labels.loading:options.resultCount!=null?labels.results(options.resultCount):'';
    count.hidden=options.resultCount==null&&!loading;
    if(status!==previousStatus||loading!==previousLoading){
      previousStatus=status;previousLoading=loading;count.replaceChildren();
      if(loading){const mark=glyph('spinner',16);mark.classList.add(prefix+'native-spinner');count.append(mark);}
      count.append(doc.createTextNode(status));
    }
    for(const node of root.querySelectorAll<HTMLButtonElement>('[data-filter-anchor]')){
      if(!node.matches('.'+prefix+'chip-edit,.'+prefix+'trigger,.'+prefix+'add,.'+prefix+'views'))continue;
      const expanded=state.open&&node===opener;
      node.setAttribute('aria-expanded',String(expanded));
      if(expanded)node.setAttribute('aria-controls',id+'-panel');else node.removeAttribute('aria-controls');
    }
  }
  function focusStep(record:Surface){
    if(surface!==record||!state.open||disposed)return;
    (record.body.querySelector<HTMLElement>('[data-filter-step]')??record.heading).focus({preventScroll:true});
  }
  function releaseSurface(){
    const previous=surface;surface=undefined;
    if(!previous)return;
    previous.scope.dispose();
  }
  function makeSurface(mobile:boolean):Surface{
    const panel:HTMLElement=el(mobile?'dialog':'section',mobile?'palm-ui-dialog palm-ui-data-filters__sheet':prefix+'popup');
    panel.id=id+'-panel';panel.setAttribute('aria-labelledby',id+'-title');
    if(!mobile){panel.setAttribute('popover','manual');panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','false');panel.hidden=true;panel.style.visibility='hidden';}
    const content=el('div',mobile?'palm-ui-dialog__panel':prefix+'surface');content.tabIndex=-1;
    const header=el('header',mobile?'palm-ui-dialog__header':prefix+'surface-header');
    const heading=el('h2',prefix+'heading'+(mobile?' palm-ui-dialog__title':''));heading.id=id+'-title';heading.tabIndex=-1;heading.dataset.filterHeading='';
    const body=el('div',prefix+'editor-body'+(mobile?' palm-ui-dialog__body':''));
    const footer=el('footer',mobile?'palm-ui-dialog__footer':prefix+'surface-footer');
    header.append(heading);content.append(header,body,footer);panel.append(content);root.append(panel);
    const owner=createCleanupScope();
    const record:Surface={root:panel,content,heading,header,body,footer,scope:owner,stepScope:createCleanupScope(),mobile};
    owner.add(()=>panel.remove());owner.add(()=>{if(!mobile)hideNativePopover(panel);});
    owner.add(()=>record.position?.destroy());owner.add(()=>record.dialog?.destroy());owner.add(()=>record.stepScope.dispose());
    function escape(event:KeyboardEvent){
      if(event.key!=='Escape'||event.defaultPrevented||event.isComposing)return;
      if(event.target instanceof view!.Element&&event.target.closest('.sdp-calendar__jump'))return;
      // Child popup keyboard handlers run before this surface.
      event.preventDefault();event.stopPropagation();dispatch({type:'close'},true);
    }
    function submit(event:KeyboardEvent){
      if(event.key!=='Enter'||event.defaultPrevented||event.isComposing||!(event.target instanceof view!.HTMLInputElement))return;
      const input=event.target;
      if(input.matches('input[type="search"],input[type="checkbox"],input[type="radio"],[role="combobox"]'))return;
      event.preventDefault();
      if(state.step==='rule'&&record.commit&&!record.commit.disabled)dispatch({type:'commitRule'},true);
    }
    panel.addEventListener('keydown',escape);body.addEventListener('keydown',submit);
    owner.add(()=>{panel.removeEventListener('keydown',escape);body.removeEventListener('keydown',submit);});
    return record;
  }
  function place(record:Surface){
    if(record.mobile||surface!==record)return;
    const anchor=opener?.closest<HTMLElement>('.'+prefix+'chip-anchor')??opener??trigger;
    if(!anchor?.isConnected){queueMicrotask(()=>{if(surface===record)dispatch({type:'close'});});return;}
    if(record.anchor===anchor&&record.position){record.position.update();return;}
    record.position?.destroy();record.position=undefined;record.anchor=anchor;
    const positioned=observeAnchoredPosition({anchor,panel:record.root,content:record.content,tokenPrefix:'nav-menu',fitAvailableHeight:true,logicalAlignment:true,
      onPosition(position){
        if(surface!==record)return;
        record.root.style.left=position.left+'px';record.root.style.top=position.top+'px';record.root.style.width=position.width+'px';record.root.style.maxHeight=position.maxHeight+'px';
        record.root.style.setProperty('--palm-anchored-content-max-height',position.contentMaxHeight+'px');record.root.dataset.placement=position.placement;record.root.style.visibility='visible';
      },
      onDismiss(){queueMicrotask(()=>{if(surface===record&&state.open)dispatch({type:'close'});});},
    });
    if(surface===record)record.position=positioned;else positioned.destroy();
  }
  function groupRows(group:FilterExpression,groupId?:string):HTMLElement{
    const section=el('div',prefix+'group'),header=el('div',prefix+'group-header');
    if(groupId){section.dataset.nested='';header.append(el('span','',labels.group));}
    if(group.rules.length>1&&options.allowOr!==false||group.combinator==='or'){
      const join=el('div',prefix+'join');join.setAttribute('role','group');join.setAttribute('aria-label',labels.group);
      for(const combinator of ['and','or'] as const){
        const control=button(labels[combinator],group.combinator===combinator?'secondary':'ghost','',undefined,()=>dispatch({type:'combinator',groupId,combinator}));
        control.setAttribute('aria-pressed',String(group.combinator===combinator));control.disabled=combinator==='or'&&options.allowOr===false;join.append(control);
      }
      header.append(join);
    }
    if(groupId)header.append(button(labels.remove+' '+labels.group,'ghost',prefix+'group-remove','x',()=>dispatch({type:'remove',id:groupId}),true));
    section.append(header);
    if(!group.rules.length)section.append(el('p',prefix+'muted',labels.empty));
    else{
      const list=el('ul',prefix+'rows');
      for(const node of group.rules){
        const li=el('li');
        if(node.kind==='group')li.append(groupRows(node,node.id));
        else{
          const row=el('div',prefix+'row'),description=presentation.describe(node);
          const edit=plainButton(prefix+'row-edit',labels.edit+' '+description,()=>dispatch({type:'edit',ruleId:node.id}));edit.textContent=description;
          row.append(edit,button(labels.remove+' '+description,'ghost','','x',()=>dispatch({type:'remove',id:node.id}),true));li.append(row);
        }
        list.append(li);
      }
      section.append(list);
    }
    const actions=el('div',prefix+'actions');
    const add=button(labels.add,'outline','','plus',()=>dispatch({type:'startField',groupId}));add.disabled=!allowedFields().length;actions.append(add);
    if(!groupId&&options.allowGroups!==false){const addGroup=button(labels.addGroup,'ghost','',undefined,()=>dispatch({type:'startField',newGroup:true}));addGroup.disabled=add.disabled;actions.append(addGroup);}
    section.append(actions);return section;
  }
  function searchInput(label:string,value:string,onInput:(value:string)=>void){
    const input=el('input','palm-ui-input'+(size()==='md'?'':' palm-ui-field-size--'+size()));input.type='search';input.autocomplete='off';input.placeholder=label;input.setAttribute('aria-label',label);input.setAttribute('form',id+'-detached');input.value=value;
    input.oninput=()=>onInput(input.value);return input;
  }
  function renderFields(record:Surface){
    const list=el('ul',prefix+'field-list'),empty=el('p',prefix+'muted',labels.noFields);
    const update=()=>{
      const term=state.query.trim().toLocaleLowerCase(locale);
      const items=allowedFields().filter(field=>(field.label+' '+field.id).toLocaleLowerCase(locale).includes(term));
      list.replaceChildren(...items.map(field=>{
        const item=el('li'),choose=plainButton('',field.label,()=>dispatch({type:'chooseField',fieldId:field.id}));
        const icon=fieldIcon(field);if(icon)choose.append(icon);
        choose.append(el('span','',field.label),glyph('right',15));item.append(choose);return item;
      }));empty.hidden=!!items.length;
    };
    if(state.mode!=='facet'||allowedFields().length>6)record.body.append(searchInput(labels.searchFields,state.query,query=>dispatch({type:'query',query})));
    record.body.append(list,empty);record.updateQuery=update;update();
  }
  function renderViews(record:Surface){
    const list=el('div',prefix+'field-list');
    for(const selected of [null,...(options.views??[])]){
      const node=plainButton('',selected?.label??labels.all,()=>{
        if(surface===record&&record.body.contains(node))dispatch({type:'selectView',view:selected},true);
      });
      node.textContent=selected?.label??labels.all;
      if(equalFilterExpressions(selected?.filter??emptyFilter(),state.applied))node.append(glyph('check'));
      list.append(node);
    }
    record.body.append(list);
  }
  function updateRuleValue(revision:number,value:FilterValue,immediateChoice=false){
    if(disposed||state.revision!==revision||!state.editing||sameValue(state.editing.value,value)&&!immediateChoice)return;
    dispatch({type:'value',revision,value,immediateChoice},true);
  }
  function localChoices(record:Surface,field:Extract<FilterField,{type:'boolean'|'select'|'multi-select'}>,revision:number,container:HTMLElement){
    const multiple=field.type==='multi-select';
    const choices:readonly FilterOption[]=field.type==='boolean'?[{label:labels.yes,value:'true'},{label:labels.no,value:'false'}]:field.options;
    const list=el('fieldset',prefix+'options');list.toggleAttribute('data-multiple',multiple);
    const legend=el('legend',prefix+'visually-hidden',field.label);list.append(legend);
    const empty=el('p',prefix+'muted');let query='';
    const selected=(option:FilterOption)=>{const value=state.editing?.value;return multiple?Array.isArray(value)&&value.includes(option.value):value===(field.type==='boolean'?option.value==='true':option.value);};
    const controls:{input:HTMLInputElement;option:FilterOption;mark:SVGElement|null;row:HTMLLabelElement}[]=[];
    const sync=()=>{
      for(const {input,option,mark} of controls){input.checked=selected(option);if(mark)mark.style.display=input.checked?'':'none';}
    };
    function rebuild(){
      list.replaceChildren(legend);controls.length=0;
      const match=query.trim().toLocaleLowerCase(locale),shown=choices.filter(option=>option.label.toLocaleLowerCase(locale).includes(match));
      for(const option of shown){
        const row=el('label'),input=el('input');input.type=multiple?'checkbox':'radio';input.setAttribute('form',id+'-detached');
        if(!multiple)input.name=id+'-'+revision;input.disabled=!!option.disabled;row.append(input);
        if(choices.some(item=>item.tone)){const dot=el('span',prefix+'option-dot');if(option.tone&&/^[a-z][a-z0-9-]*$/.test(option.tone)){dot.classList.add('palm-ui-tone--'+option.tone);dot.dataset.toned='';}dot.setAttribute('aria-hidden','true');row.append(dot);}
        row.append(el('span','',option.label));
        const mark=multiple?null:glyph('check');if(mark){mark.classList.add(prefix+'option-check');row.append(mark);}
        controls.push({input,option,mark,row});
        input.onchange=()=>{
          if(state.revision!==revision||input.disabled)return;
          const previous=state.editing?.value,values=Array.isArray(previous)?previous:[];
          const value=multiple?(input.checked?[...new Set([...values,option.value])]:values.filter(item=>item!==option.value)):field.type==='boolean'?option.value==='true':option.value;
          updateRuleValue(revision,value,true);if(surface===record&&state.revision===revision)sync();
        };
        input.onclick=()=>{if(!multiple&&selected(option)&&filterEditorInstantChoice(state,config()))updateRuleValue(revision,state.editing?.value??null,true);};
        list.append(row);
      }
      list.hidden=!shown.length;empty.hidden=!!shown.length;empty.textContent=choices.length?labels.noMatches:labels.noOptions;sync();
    }
    if(field.type!=='boolean'&&(field.searchable??choices.length>6))container.append(searchInput(labels.searchOptions,'',value=>{query=value;rebuild();}));
    container.append(list,empty);record.validate=sync;rebuild();
  }
  function numericEditor(record:Surface,field:FilterField,rule:FilterRule,revision:number,container:HTMLElement){
    const range=rule.operator==='between';
    container.toggleAttribute('data-range',range);
    if(partials.revision!==revision){partials.revision=revision;partials.values=Array.isArray(rule.value)?[...rule.value]:[rule.value as number|null];}
    const validity:(()=>boolean)[]=[];
    const setPart=(index:number,value:number|null)=>{
      if(disposed||state.revision!==revision)return;
      partials.values[index]=value;
      const [lower,upper]=partials.values;
      updateRuleValue(revision,range?typeof lower==='number'&&typeof upper==='number'?[lower,upper]:null:value);
    };
    const inputs:HTMLInputElement[]=[];
    const descriptions=new Map<HTMLInputElement,string>();
    const rangeError=el('p',prefix+'range-error',labels.invalidRange??labels.invalid);rangeError.id=id+'-range-error';rangeError.setAttribute('role','status');rangeError.hidden=true;
    function describeRange(){
      const [a,b]=partials.values,bad=range&&typeof a==='number'&&typeof b==='number'&&a>b;
      rangeError.hidden=!bad;
      for(const input of inputs){
        if(bad)input.setAttribute('aria-invalid','true');else input.removeAttribute('aria-invalid');
        const description=[descriptions.get(input),bad?rangeError.id:undefined].filter(Boolean).join(' ');
        if(description)input.setAttribute('aria-describedby',description);else input.removeAttribute('aria-describedby');
      }
    }
    const refresh=()=>{
      if(surface!==record||state.revision!==revision)return;
      describeRange();refreshValidation(record);
    };
    function track(index:number,source:ReadableStore<{draft:string;valid:boolean}>){
      validity.push(()=>source.getSnapshot().valid);
      record.stepScope.add(source.subscribe(refresh));
      // Read before Forms is disposed. Only an unchanged editor may resume a draft.
      record.stepScope.add(()=>{
        const {draft,valid}=source.getSnapshot();
        incompleteNumbers[index]=!disposed&&state.revision===revision&&!valid?draft:undefined;
      });
    }
    for(let i=0;i<(range?2:1);i++){
      const label=range?(i?labels.upper:labels.lower):labels.value,group=el('div',prefix+'numeric');
      if(range)group.append(el('span','',label));
      const input=el('input','palm-ui-input'+(size()==='md'?'':' palm-ui-field-size--'+size()));input.type='text';input.inputMode='decimal';input.placeholder='0';input.setAttribute('aria-label',label);input.setAttribute('form',id+'-detached');inputs.push(input);group.append(input);container.append(group);
      const draft=incompleteNumbers[i];
      if(field.type==='currency'){
        const format=createCurrencyFormat({currency:field.currency,locale});
        const wrapper=el('div','palm-ui-currency-input palm-ui-field-appearance--filled'+(size()==='md'?'':' palm-ui-field-size--'+size()));
        const control=el('div','palm-ui-input-group palm-ui-currency-input__control');control.dataset.currencyPosition=format.position;control.dataset.steppers='none';
        const symbol=el('span','palm-ui-currency-input__symbol',format.symbol);symbol.setAttribute('aria-hidden','true');
        input.className='palm-ui-input palm-ui-currency-input__text';input.dir='ltr';input.maxLength=128;input.spellcheck=false;input.autocapitalize='off';input.inputMode=format.precision?'decimal':'numeric';
        const currencyDescription=el('span','palm-ui-currency-input__sr-only',format.currency);currencyDescription.id=id+'-currency-'+i;descriptions.set(input,currencyDescription.id);
        const hidden=el('input');hidden.type='hidden';hidden.setAttribute('form',id+'-detached');
        control.append(symbol,input);wrapper.append(control,currencyDescription,hidden);group.append(wrapper);
        symbol.onclick=()=>input.focus({preventScroll:true});
        const binding=mountCurrencyInput({input,hidden,currency:field.currency,locale,value:numberValue(partials.values[i]),onChange:value=>setPart(i,value)});
        record.stepScope.add(binding.destroy);
        // Currency takes raw edits through the input. Restore while detached so
        // the application observes no extra input event on a presentation change.
        if(draft!==undefined){
          input.remove();
          input.value=draft;
          input.dispatchEvent(new view!.Event('input'));
          control.append(input);
        }
        track(i,binding);
      }else{
        const controller=createNumberController({value:numberValue(partials.values[i]),onChange:value=>setPart(i,value)});
        record.stepScope.add(controller.destroy);
        if(draft!==undefined)controller.edit(draft);
        const binding=mountNumberInput(input,controller);record.stepScope.add(binding.destroy);
        track(i,controller);
      }
    }
    if(range)container.append(rangeError);
    record.numericValid=()=>validity.every(check=>check());
    record.validate=describeRange;
    record.validate();
  }
  function renderRule(record:Surface,field:FilterField,rule:FilterRule,revision:number){
    const group=el('div',prefix+'rule-controls'),values=el('div',prefix+'values');
    record.body.append(group);
    if(filterOperatorHasValue(rule.operator)){
      group.append(values);
      if(options.renderValue){
        const controller=new AbortController();record.stepScope.add(()=>controller.abort());
        const cleanup=options.renderValue(values,{field,operator:rule.operator,document:doc,signal:controller.signal,getValue:()=>state.revision===revision?state.editing?.value??null:null,setValue:value=>{if(!controller.signal.aborted)updateRuleValue(revision,value);}});
        // The scope releases in reverse order. Retire the context before calling its cleanup.
        if(cleanup)record.stepScope.add(()=>{controller.abort();cleanup();});
      }else if(field.type==='boolean'||(field.type==='select'||field.type==='multi-select')&&!field.loadOptions&&!field.searchOptions){
        localChoices(record,field,revision,values);
      }else if(field.type==='select'||field.type==='multi-select'){
        const host=el('div');values.append(host);
        const binding=mountSelect(host,{label:labels.value,placeholder:labels.value,options:field.options,selectedOptions:field.options,load:field.loadOptions,searchAsync:field.searchOptions,searchable:field.searchable??true,multiple:field.type==='multi-select',clearable:false,toggleSelect:false,size:size(),modelValue:choiceValue(rule.value),labels:{search:labels.searchOptions,empty:labels.noMatches,loading:labels.loading,selectAll:labels.selectAll,clear:labels.clearSelection},onChange:value=>updateRuleValue(revision,value)});
        record.stepScope.add(binding.destroy);
      }else if(field.type==='text'){
        const input=el('input','palm-ui-input'+(size()==='md'?'':' palm-ui-field-size--'+size()));input.type='text';input.autocomplete='off';input.placeholder=labels.value;input.setAttribute('aria-label',labels.value);input.setAttribute('form',id+'-detached');input.value=typeof rule.value==='string'?rule.value:'';
        input.oninput=event=>{if(!(event as InputEvent).isComposing)updateRuleValue(revision,input.value);};input.addEventListener('compositionend',()=>updateRuleValue(revision,input.value));values.append(input);
      }else if(field.type==='date'){
        const calendar=el('div',prefix+'calendar');values.append(calendar);
        const range=rule.operator==='between';
        if(partials.revision!==revision){partials.revision=revision;partials.values=Array.isArray(rule.value)?[...rule.value]:[rule.value as string|null];}
        const part=(i:number)=>typeof partials.values[i]==='string'?partials.values[i] as string:null;
        const initial:FilterCalendarSelection=range?[part(0),part(1)]:part(0);
        const binding=mountFilterCalendar(calendar,{mode:range?'range':'single',value:initial,locale,size:size(),onChange:value=>{
          if(disposed||state.revision!==revision)return;
          if(range){const [a,b]=typeof value==='string'||value===null?[null,null]:value;partials.values=[a,b];updateRuleValue(revision,a&&b?[a,b]:null);}
          else updateRuleValue(revision,typeof value==='string'?value:null);
        }});
        record.stepScope.add(binding.destroy);
        calendar.addEventListener('keydown',event=>{
          if(event.key==='Escape'&&!event.defaultPrevented&&!event.isComposing&&event.target instanceof view!.Element&&!event.target.closest('.sdp-calendar__jump')){
            event.preventDefault();event.stopPropagation();dispatch({type:'close'},true);
          }
        },true);
      }else numericEditor(record,field,rule,revision,values);
    }
    const invalid=el('p',prefix+'muted',labels.invalid);invalid.setAttribute('role','status');invalid.hidden=true;group.append(invalid);record.invalid=invalid;
  }
  function refreshValidation(record:Surface){
    const valid=filterEditorValid(state,config())&&(record.numericValid?.()??true);
    if(record.commit)record.commit.disabled=!valid;
    if(record.apply)record.apply.disabled=!filterEditorChanged(state);
    if(record.invalid)record.invalid.hidden=valid||!state.editing||state.editing.value===null||state.editing.operator==='between'&&!options.renderValue;
  }
  function renderStep(record:Surface){
    record.stepScope.dispose();record.stepScope=createCleanupScope();
    record.validate=undefined;record.updateQuery=undefined;record.commit=undefined;record.apply=undefined;record.invalid=undefined;record.numericValid=undefined;
    record.header.replaceChildren(record.heading);record.heading.replaceChildren();record.body.replaceChildren();record.footer.replaceChildren();
    const field=state.editing?fields.get(state.editing.field):undefined;
    const title=state.mode==='views'?labels.views:state.step==='field'?(state.createGroup?labels.addGroup:labels.chooseField):state.step==='rule'&&field?field.label:state.step==='review'?labels.apply:labels.advanced;
    if(state.step==='rule'){const icon=fieldIcon(field);if(icon)record.heading.append(icon);}
    record.heading.append(el('span','',title));
    record.root.dataset.size=size();record.root.className=(record.mobile?'palm-ui-dialog palm-ui-data-filters__sheet':prefix+'popup')+' palm-ui-tone--'+tone();
    record.root.toggleAttribute('data-wide',state.mode==='panel'&&state.step==='group');
    const revision=state.revision;
    const hasOperator=state.step==='rule'&&!!field&&!!state.editing;
    record.root.toggleAttribute('data-has-operator',hasOperator);
    if(hasOperator&&field&&state.editing){
      const rule=state.editing,available=filterOperators(field);
      if(available.length>1){
        const operator=plainButton(prefix+'operator',labels.operator+': '+operators[rule.operator],()=>{});
        operator.replaceChildren(el('span','',operators[rule.operator]),glyph('down',14));record.header.append(operator);
        const menu=mountDropdownMenu(record.header,{groups:[{id:'operators',items:available.map(value=>({id:value,label:operators[value],checked:value===rule.operator}))}],align:'end',label:labels.operator,onSelect:item=>{
          const next=available.find(value=>value===item.id);if(next)dispatch({type:'operator',operator:next,revision});
        }});
        record.stepScope.add(menu.destroy);menu.bindTrigger(operator);
      }else record.header.append(el('span',prefix+'operator',operators[rule.operator]));
    }
    if(record.mobile||!hasOperator){const close=plainButton('palm-ui-dialog__close',labels.close,()=>dispatch({type:'close'},true));close.append(glyph('x',18));record.header.append(close);}
    if(state.mode==='views')renderViews(record);
    else if(state.step==='field')renderFields(record);
    else if(state.step==='rule'&&field&&state.editing)renderRule(record,field,state.editing,revision);
    else if(state.step==='review'){const review=el('p',prefix+'muted',labels.pendingChanges);review.tabIndex=-1;review.dataset.filterStep='';record.body.append(review);}
    else record.body.append(groupRows(state.draft));
    const showFooter=state.mode!=='views'&&!filterEditorInstantChoice(state,config());record.footer.hidden=!showFooter;
    if(showFooter){
      const step=state.step,mode=state.mode;
      if(step==='rule'&&!(mode==='quick'&&state.chipId)||step==='field'&&(mode==='panel'||mode==='quick'&&state.createGroup))
        record.footer.append(button(labels.back,'ghost','','left',()=>dispatch({type:'back'},true)));
      else if(step==='field'&&mode==='quick'&&options.allowGroups!==false)record.footer.append(button(labels.addGroup,'ghost','','plus',()=>dispatch({type:'startField',newGroup:true})));
      else if(step==='group'||step==='field'&&mode==='facet'){
        const clear=button(labels.clear,'ghost','',undefined,()=>dispatch({type:'clear'},true));clear.disabled=!state.draft.rules.length;record.footer.append(clear);
      }
      record.footer.append(el('span',prefix+'spacer'));
      if(step==='review'||mode==='panel'||step==='rule'&&mode!=='facet')record.footer.append(button(step==='group'&&options.applyMode!=='apply'?labels.close:labels.cancel,'secondary','',undefined,()=>dispatch({type:'close'},true)));
      if(step==='rule'&&state.editing){record.commit=button(mode!=='panel'&&options.applyMode==='apply'?labels.apply:labels.done,'primary','',undefined,()=>{if(!record.commit?.disabled)dispatch({type:'commitRule'},true);});record.footer.append(record.commit);}
      else if((step==='review'||step==='group')&&options.applyMode==='apply'){record.apply=button(labels.apply,'primary','',undefined,()=>dispatch({type:'apply'},true));record.footer.append(record.apply);}
    }
    refreshValidation(record);
  }
  function render(){
    if(disposed)return;
    if(rendering){renderAgain=true;return;}
    rendering=true;
    try{
      do{
        renderAgain=false;renderToolbar();
        if(!state.open){releaseSurface();continue;}
        const mobile=options.responsive!==false&&media.matches;
        let fresh=false;
        if(!surface||surface.mobile!==mobile){releaseSurface();surface=makeSurface(mobile);fresh=true;}
        const record=surface,previous=record.rendered,renderedState=state;
        const structural=!previous||previous.revision!==state.revision||previous.mode!==state.mode||previous.step!==state.step||state.step==='group'&&previous.draft!==state.draft;
        if(structural)renderStep(record);
        else{if(previous.query!==state.query)record.updateQuery?.();record.validate?.();refreshValidation(record);}
        record.rendered=renderedState;
        if(disposed)break;
        if(fresh){
          if(mobile){
            record.dialog=mountDialog(record.root as HTMLDialogElement,{panel:record.content,returnFocus:false,initialFocus:()=>record.heading,onEvent:event=>{
              if(surface!==record||disposed)return;
              if(event.type==='after-close')dispatch({type:'close'},true);
              if(event.type==='after-open')focusStep(record);
            }});
            record.dialog.controller.setOpen(true);
          }else{
            record.root.hidden=false;showNativePopover(record.root);place(record);focusStep(record);
          }
        }else{
          if(!mobile)place(record);
          if(structural)focusStep(record);
        }
      }while(renderAgain&&!disposed);
    }finally{rendering=false;}
  }
  function dispatch(action:FilterEditorAction,restore=false){
    if(disposed)return;
    const before=state,result=reduceFilterEditor(before,action,config());
    if(result.state===before)return;
    // The parser enforces the same schema and budgets at every publication boundary.
    let proposed=result.publish;
    if(proposed!==undefined){
      proposed=validateModel(proposed,options.fields);
      if(!options.controlled)model=proposed;
    }
    const publication=proposed===undefined?undefined:++publicationRevision;
    state=result.state;
    if(proposed!==undefined){state=Object.freeze({...state,applied:proposed,draft:equalFilterExpressions(result.state.draft,proposed)?proposed:result.state.draft});}
    render();
    if(disposed)return;
    try{
      store.setSnapshot(state);
      if(proposed!==undefined&&!disposed&&publication===publicationRevision){
        options.onChange?.(proposed);
        if(!disposed&&publication===publicationRevision)options.onApply?.(proposed);
      }
      if(result.selectedView!==undefined&&!disposed)options.onSelectView?.(result.selectedView);
    }finally{
      if(!disposed&&proposed!==undefined&&options.controlled&&!equalFilterExpressions(model,proposed)&&state.applied===proposed)dispatch({type:'externalModel',model},true);
      if(!disposed&&restore&&!state.open)recoverFocus();
    }
  }
  function setValue(value:FilterExpression){
    if(disposed)return;const next=validateModel(value,options.fields);model=next;dispatch({type:'externalModel',model:next},true);
  }
  function update(next:Partial<NativeDataFiltersOptions>){
    if(disposed)return;
    const previous=options,merged={...options,...next},nextFields=merged.fields===previous.fields?fields:indexFields(merged.fields);
    const nextModel=Object.hasOwn(next,'value')||merged.fields!==previous.fields?validateModel(Object.hasOwn(next,'value')?next.value??emptyFilter():model,merged.fields):model;
    const schemaChanged=nextFields!==fields,modeChanged=merged.variant!==previous.variant||merged.applyMode!==previous.applyMode||merged.responsive!==previous.responsive;
    const presentationChanged=schemaChanged||merged.labels!==previous.labels||merged.operatorLabels!==previous.operatorLabels||merged.locale!==previous.locale||merged.renderFieldIcon!==previous.renderFieldIcon||merged.size!==previous.size||merged.tone!==previous.tone||merged.renderValue!==previous.renderValue;
    const viewsChanged=merged.views!==previous.views;
    const viewsRemoved=viewsChanged&&state.mode==='views'&&!merged.views?.length;
    const toolbarChanged=presentationChanged||modeChanged||merged.maxChips!==previous.maxChips||viewsChanged||merged.disabled!==previous.disabled||merged.allowOr!==previous.allowOr;
    options=merged;fields=nextFields;model=nextModel;
    if(presentationChanged){locale=filterLocale(options.locale);labels={...defaultFilterLabels,...options.labels};operators={...defaultFilterOperatorLabels,...options.operatorLabels};presentation=createFilterPresentation({fields,locale,labels,operatorLabels:operators});}
    if(toolbarChanged)toolbarDirty=true;
    if(state.open&&(modeChanged||schemaChanged||options.disabled||merged.renderValue!==previous.renderValue||merged.allowGroups!==previous.allowGroups||merged.allowOr!==previous.allowOr||viewsRemoved))dispatch({type:'close'},true);
    if(Object.hasOwn(next,'value')||schemaChanged)dispatch({type:'externalModel',model},true);
    if(surface&&(presentationChanged||viewsChanged&&state.mode==='views'))surface.rendered=undefined;
    render();
  }
  try{
    mounted.add(host);scope.add(()=>mounted.delete(host));scope.add(store.destroy);host.append(root);scope.add(()=>root.remove());scope.add(releaseSurface);
    scope.add(listenOutsideInteraction([root],()=>{
      if(!rendering&&surface&&!surface.mobile&&state.open)dispatch({type:'close'});
    }));
    const resize=()=>{if(state.open)render();};media.addEventListener('change',resize);scope.add(()=>media.removeEventListener('change',resize));
    render();
  }catch(error){scope.dispose();throw error;}
  return {getSnapshot:store.getSnapshot,subscribe:store.subscribe,setValue,update,close:()=>dispatch({type:'close'},true),focus:options=>{if(!disposed)trigger?.focus(options);},destroy(){if(disposed)return;disposed=true;scope.dispose();}};
}
