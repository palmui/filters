import { CalendarDatePicker, type CalendarDatePickerOptions, type CalendarSelectionValue } from '@shelamkoff/date-picker';
import { filterDateKey, localFilterDate } from './model.js';
import { filterLocale } from './presentation.js';

export type FilterCalendarMode='single'|'range';
export type FilterCalendarSelection=string|null|readonly [start:string|null,end:string|null];
export interface FilterCalendarOptions {
  mode?: FilterCalendarMode | undefined;
  value?: FilterCalendarSelection | undefined;
  locale?: string | undefined;
  disabled?: boolean | undefined;
  size?: 'sm'|'md'|'lg' | undefined;
  onChange?: ((value:FilterCalendarSelection)=>void) | undefined;
}
export interface FilterCalendarBinding {
  getValue(): FilterCalendarSelection;
  setValue(value:FilterCalendarSelection):void;
  update(options:Partial<FilterCalendarOptions>):void;
  focus():void;
  destroy():void;
}
const mounted=new WeakSet<HTMLElement>();
export function calendarWidgetValue(value:FilterCalendarSelection|undefined,mode:FilterCalendarMode):CalendarSelectionValue{
  if(mode==='single')return typeof value==='string'?localFilterDate(value):null;
  const parts=Array.isArray(value)?value:[],start=typeof parts[0]==='string'?localFilterDate(parts[0]):null,end=typeof parts[1]==='string'?localFilterDate(parts[1]):null;
  return {start,end:start?end:null};
}
export function filterCalendarSelection(value:CalendarSelectionValue,mode:FilterCalendarMode):FilterCalendarSelection{
  if(mode==='single')return value instanceof Date&&Number.isFinite(value.getTime())?filterDateKey(value):null;
  const range=value&&'start' in value?value:null;
  const date=(part:Date|null|undefined)=>part&&Number.isFinite(part.getTime())?filterDateKey(part):null;
  return Object.freeze([date(range?.start),date(range?.end)] as const);
}
const selectionKey=(value:FilterCalendarSelection)=>JSON.stringify(value);
export function mountFilterCalendar(host:HTMLElement,initial:FilterCalendarOptions={}):FilterCalendarBinding{
  if(!host.isConnected||!host.ownerDocument.defaultView||mounted.has(host))throw new Error('Filter calendar requires a connected, unbound host');
  const doc=host.ownerDocument,root=doc.createElement('div'),inline=doc.createElement('div'),layout=doc.createElement('div'),container=doc.createElement('div');
  inline.className='palm-ui-date-picker__inline';layout.className='palm-ui-date-picker__range-layout';container.className='palm-ui-date-picker__mount';
  layout.append(container);inline.append(layout);root.append(inline);
  let options={...initial},disposed=false,mode=options.mode??'single',widget:CalendarDatePicker;
  function rootClass(){root.className='palm-ui-filter-calendar palm-ui-date-picker palm-ui-field-appearance--filled'+(options.size?' palm-ui-field-size--'+options.size:'');}
  function settings(value:FilterCalendarSelection|undefined,settingsMode:FilterCalendarMode,config:FilterCalendarOptions):CalendarDatePickerOptions{
    const locale=filterLocale(config.locale),russian=/^ru(?:-|$)/i.test(locale);
    // The pinned gallery artifact supports month/year jumps; the upstream 0.1 API also supports inline ranges.
    const extra=russian?{pickerLabel:'Выбор даты',todayLabel:'Сегодня',clearLabel:'Очистить дату',previousMonthLabel:'Предыдущий месяц',nextMonthLabel:'Следующий месяц',monthLabel:'Месяц',yearLabel:'Год',previousYearLabel:'Предыдущий год',nextYearLabel:'Следующий год',previousYearsLabel:'Предыдущие годы',nextYearsLabel:'Следующие годы',backToCalendarLabel:'К календарю'}:{};
    const extended={monthYearNavigation:true,months:1 as const,...extra};
    return {...extended,mode:settingsMode,locale,inline:true,clearable:true,showToday:true,disabled:!!config.disabled,value:calendarWidgetValue(value,settingsMode),onChange(value){
      if(!disposed&&!options.disabled)options.onChange?.(filterCalendarSelection(value,mode));
    }};
  }
  try{
    rootClass();host.append(root);
    widget=new CalendarDatePicker(container,settings(initial.value,mode,options));mounted.add(host);
  }catch(error){root.remove();throw error;}
  function getValue(){return filterCalendarSelection(widget.value,mode);}
  let lastValue=getValue();
  function setValue(value:FilterCalendarSelection){
    if(disposed)return;
    const next=calendarWidgetValue(value,mode),normalized=filterCalendarSelection(next,mode);
    if(selectionKey(getValue())!==selectionKey(normalized))widget.setValue(next);
    lastValue=getValue();
  }
  return {
    getValue(){return disposed?lastValue:getValue();},setValue,
    update(next){
      if(disposed)return;
      const config={...options,...next},nextMode=config.mode??'single';
      const hasValue=Object.hasOwn(next,'value'),value=hasValue?next.value:nextMode===mode?getValue():null;
      if(nextMode!==mode){
        const replacement=new CalendarDatePicker(container,settings(value,nextMode,config));
        widget.destroy();widget=replacement;mode=nextMode;options=config;
      }else{
        const changed=config.locale!==options.locale||!!config.disabled!==!!options.disabled;
        if(changed)widget.update(settings(value,mode,config));
        else if(hasValue)setValue(value??null);
        options=config;
      }
      rootClass();lastValue=getValue();
    },
    focus(){if(!disposed)widget.focus();},
    destroy(){if(disposed)return;lastValue=getValue();disposed=true;try{widget.destroy();}finally{mounted.delete(host);root.remove();}},
  };
}
