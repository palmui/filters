import {test,expect} from './coverage-fixture.mjs';
test.beforeEach(async({page})=>{await page.goto('/tests/browser/fixture.html');await expect(page.locator('body')).toHaveAttribute('data-ready','true');});
const popup=page=>page.locator('.palm-ui-data-filters__popup');
const model=page=>page.evaluate(()=>window.api.binding.getSnapshot().applied);
async function choose(page,field){await page.getByRole('button',{name:'Add',exact:true}).click();await popup(page).getByRole('button',{name:field,exact:true}).click();}
test('native text editing retains focus and commits plain text, with external controlled rejection',async({page})=>{
 await choose(page,'Title');const input=popup(page).getByRole('textbox',{name:'Value'});
 await input.fill('<img src=x onerror=alert(1)>');await expect(input).toBeFocused();
 await popup(page).getByRole('button',{name:'Done',exact:true}).click();
 expect((await model(page)).rules[1].value).toBe('<img src=x onerror=alert(1)>');await expect(page.locator('#host img')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Add',exact:true})).toBeFocused();
 const accepted=await model(page);
 await page.evaluate(()=>{window.api.proposals=[];window.api.binding.update({controlled:true,onChange:next=>window.api.proposals.push(next)});});
 await page.getByRole('button',{name:'Clear',exact:true}).click();
 expect(await model(page)).toEqual(accepted);
 expect(await page.evaluate(()=>({changes:window.api.proposals,applies:window.api.events}))).toEqual({changes:[{combinator:'and',rules:[]}],applies:[accepted,{combinator:'and',rules:[]}]});
 await expect(page.locator('.palm-ui-data-filters__chip-edit')).toHaveCount(2);
 await page.evaluate(()=>window.api.binding.update({onChange:next=>{window.api.proposals.push(next);window.api.binding.setValue(next);}}));
 await page.getByRole('button',{name:'Clear',exact:true}).click();
 expect(await model(page)).toEqual({combinator:'and',rules:[]});
 await expect(page.locator('.palm-ui-data-filters__chip-edit')).toHaveCount(0);
 expect(await page.evaluate(()=>window.api.proposals)).toEqual([{combinator:'and',rules:[]},{combinator:'and',rules:[]}]);
});
test('apply transaction supports remove/cancel, nested groups and explicit clear',async({page})=>{
 await page.evaluate(()=>window.api.binding.update({applyMode:'apply'}));
 await page.getByRole('button',{name:'Clear',exact:true}).click();await expect(popup(page)).toBeVisible();
 expect((await model(page)).rules.length).toBe(1);
 await popup(page).getByRole('button',{name:'Cancel',exact:true}).click();expect((await model(page)).rules.length).toBe(1);
 await page.getByRole('button',{name:'Add',exact:true}).click();
 await popup(page).getByRole('button',{name:'Add group',exact:true}).click();
 await popup(page).getByRole('button',{name:'Amount',exact:true}).click();
 await popup(page).getByRole('spinbutton',{name:'Value'}).fill('5');
 await popup(page).getByRole('button',{name:'Apply',exact:true}).click();
 expect((await model(page)).rules[1].kind).toBe('group');
 await page.getByRole('button',{name:'Clear',exact:true}).click();await popup(page).getByRole('button',{name:'Apply',exact:true}).click();
 expect((await model(page)).rules).toEqual([]);
});
test('date range stays incomplete until second selection and operator changes replace the editor',async({page})=>{
 await choose(page,'Date');const days=popup(page).locator('.sdp-calendar__day:not([disabled]):not([aria-disabled="true"])');
 await expect(days.first()).toBeVisible();
 await days.nth(8).click();await expect(popup(page).getByRole('button',{name:'Done',exact:true})).toBeDisabled();
 await days.nth(12).click();await expect(popup(page).getByRole('button',{name:'Done',exact:true})).toBeEnabled();
 await popup(page).getByRole('button',{name:'Done',exact:true}).click();
 const value=(await model(page)).rules[1].value;expect(value).toHaveLength(2);expect(value[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);expect(value[0]<value[1]).toBe(true);
 await expect(page.locator('.palm-ui-filter-calendar')).toHaveCount(0);
 await choose(page,'Amount');await popup(page).getByRole('button',{name:/Operator:/}).click();
 await page.getByRole('menuitemradio',{name:'Between',exact:true}).click();
 await popup(page).getByRole('spinbutton',{name:'From'}).fill('10');await popup(page).getByRole('spinbutton',{name:'To'}).fill('2');
 await expect(popup(page).getByRole('button',{name:'Done',exact:true})).toBeDisabled();
 await popup(page).getByRole('spinbutton',{name:'To'}).fill('20');await expect(popup(page).getByRole('button',{name:'Done',exact:true})).toBeEnabled();
 await popup(page).getByRole('button',{name:'Done',exact:true}).click();expect((await model(page)).rules[2].value).toEqual([10,20]);
});

test('standalone FilterCalendar respects a capture-canceled single-date choice',async({page})=>{
  await page.evaluate(async()=>{
    const {mountFilterCalendar}=await import('/dist/calendar.js');
    const host=document.createElement('section');
    host.id='standalone-calendar';
    document.body.append(host);
    const changes=[];
    const calendar=mountFilterCalendar(host,{locale:'en-US',value:'2026-07-14',onChange:value=>changes.push(value)});
    const clicks=[];
    host.addEventListener('click',event=>event.preventDefault(),{once:true,capture:true});
    host.addEventListener('click',event=>clicks.push({trusted:event.isTrusted,canceled:event.defaultPrevented}));
    window.api.readCalendar=()=>({value:calendar.getValue(),changes,clicks});
  });
  const day=page.locator('#standalone-calendar .sdp-calendar__day:not(.is-outside)').filter({hasText:/^16$/});
  const read=()=>page.evaluate(()=>window.api.readCalendar());
  await day.click();
  expect(await read()).toEqual({
    value:'2026-07-14',changes:[],clicks:[{trusted:true,canceled:true}],
  });
  await day.click();
  expect(await read()).toEqual({
    value:'2026-07-16',changes:['2026-07-16'],
    clicks:[{trusted:true,canceled:true},{trusted:true,canceled:false}],
  });
});

for (const endpoint of ['start','end']) {
  test(`canceling the date range ${endpoint} keeps the Filters editor incomplete`,async({page})=>{
    await page.clock.setFixedTime(new Date('2026-07-14T12:00:00Z'));
    await page.evaluate(()=>{
      window.api.proposals=[];
      window.api.binding.update({onChange:value=>window.api.proposals.push(value)});
    });
    const initial=await model(page);
    await choose(page,'Date');
    const day=value=>popup(page).locator('.sdp-calendar__day:not(.is-outside)').filter({hasText:new RegExp(`^${value}$`)});
    const done=popup(page).getByRole('button',{name:'Done',exact:true});
    if(endpoint==='end') await day(14).click();
    const canceledDay=day(endpoint==='start'?14:16);
    await canceledDay.evaluate(button=>{
      const popup=button.closest('.palm-ui-data-filters__popup');
      popup.addEventListener('click',event=>event.preventDefault(),{once:true,capture:true});
      popup.addEventListener('click',event=>{
        window.api.canceledDayClick={trusted:event.isTrusted,canceled:event.defaultPrevented};
      },{once:true});
    });
    await canceledDay.click();
    expect(await page.evaluate(()=>window.api.canceledDayClick)).toEqual({trusted:true,canceled:true});
    if(endpoint==='start') await day(16).click();
    await expect(done).toBeDisabled();
    expect(await model(page)).toEqual(initial);
    const logs=()=>page.evaluate(()=>({changes:window.api.proposals,applies:window.api.events}));
    expect(await logs()).toEqual({changes:[],applies:[]});
    await canceledDay.click();
    await expect(done).toBeEnabled();
    await done.click();
    const applied=await model(page);
    expect(applied.rules[1]).toMatchObject({field:'date',operator:'between',value:['2026-07-14','2026-07-16']});
    expect(await logs()).toEqual({changes:[applied],applies:[applied]});
  });
}

test('remote select aborts on editor replacement and stale results do not alter model',async({page})=>{
 await choose(page,'Remote');
 await popup(page).getByRole('combobox').first().click();await expect.poll(()=>page.evaluate(()=>window.api.requests.length)).toBe(1);
 expect(await page.evaluate(()=>window.api.requests[0].context.signal.aborted)).toBe(false);
 await page.keyboard.press('Escape');
 await page.evaluate(()=>window.api.binding.close());
 expect(await page.evaluate(()=>window.api.requests[0].context.signal.aborted)).toBe(true);
 await expect(popup(page)).toHaveCount(0);
 await choose(page,'Remote');
 await popup(page).getByRole('combobox').first().click();
 await expect.poll(()=>page.evaluate(()=>window.api.requests.length)).toBe(2);
 expect(await page.evaluate(()=>window.api.requests[1].context.signal.aborted)).toBe(false);
 await page.evaluate(async()=>{window.api.requests[0].resolve({data:[{value:'late',label:'Late'}]});await new Promise(resolve=>setTimeout(resolve,0));});
 await expect(page.getByRole('option',{name:'Late',exact:true})).toHaveCount(0);
 expect((await model(page)).rules).toEqual((await page.evaluate(()=>window.api.initial)).rules);
 expect(await page.evaluate(()=>window.api.events)).toEqual([]);
 await page.evaluate(()=>window.api.requests[1].resolve({data:[{value:'current',label:'Current'}]}));
 await page.getByRole('option',{name:'Current',exact:true}).click();
 await popup(page).getByRole('button',{name:'Done',exact:true}).click();
 expect((await model(page)).rules[1]).toMatchObject({kind:'rule',field:'remote',operator:'eq',value:'current'});
 expect(await page.evaluate(()=>window.api.events)).toEqual([await model(page)]);
 await expect(popup(page)).toHaveCount(0);
});
test('facet mode and mobile sheet support selection and cancellation; teardown preserves host',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>window.api.binding.update({variant:'fields',responsive:true}));
 await page.getByRole('button',{name:'Filters',exact:true}).click();
 const dialog=page.locator('dialog.palm-ui-data-filters__sheet');await expect(dialog).toBeVisible();
 await dialog.getByRole('button',{name:'Status',exact:true}).click();
 await dialog.getByRole('radio',{name:'Draft'}).check();await dialog.getByRole('button',{name:'Done',exact:true}).click();
 expect((await model(page)).rules[0].value).toBe('draft');
 await page.getByRole('button',{name:'Filters',exact:true}).click();await expect(dialog).toBeVisible();await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
 await page.evaluate(()=>{window.api.binding.destroy();window.api.binding.destroy();});
 await expect(page.locator('#keep')).toHaveText('Keep');await expect(page.locator('.palm-ui-data-filters')).toHaveCount(0);
});

test('currency editor shares localized symbols and never joins an enclosing form',async({page})=>{
 await page.evaluate(()=>{
   const host=document.getElementById('host'),form=document.createElement('form');host.before(form);form.append(host);form.id='outer';
   const required=document.createElement('input');required.name='unrelated';required.required=true;form.append(required);
 });
 await choose(page,'Budget');
 const input=popup(page).getByRole('spinbutton',{name:'Value'});
 await expect(popup(page).locator('.palm-ui-currency-input__symbol')).toHaveText('$');
 expect(await input.evaluate(node=>node.form)).toBe(null);
 expect(await popup(page).locator('.palm-ui-currency-input input[type=hidden]').evaluate(node=>node.form)).toBe(null);
 await input.fill('42.50');await input.press('Enter');
 expect((await model(page)).rules[1].value).toBe(42.5);
 expect(await page.evaluate(()=>new FormData(document.getElementById('outer')).has('unrelated'))).toBe(true);
});
test('custom value editor owns an abortable lifecycle and ignores delayed writes after replacement',async({page})=>{
 await page.evaluate(()=>{
   window.api.contexts=[];window.api.releases=0;
   window.api.binding.update({renderValue(host,ctx){
     const index=window.api.contexts.length;
     window.api.contexts.push(ctx);
     const node=document.createElement('input');node.setAttribute('aria-label','Custom');node.oninput=()=>ctx.setValue(node.value);host.append(node);
     return ()=>{window.api.releases++;(window.api.releasedEditors??=[]).push(index);};
   }});
 });
 await choose(page,'Title');await popup(page).getByRole('textbox',{name:'Custom'}).fill('first');
 await popup(page).getByRole('button',{name:/Operator:/}).click();await page.getByRole('menuitemradio',{name:'Equals',exact:true}).click();
 expect(await page.evaluate(()=>({signals:window.api.contexts.map(ctx=>ctx.signal.aborted),released:window.api.releasedEditors}))).toEqual({signals:[true,false],released:[0]});
 await popup(page).getByRole('textbox',{name:'Custom'}).fill('fresh');
 expect(await page.evaluate(()=>window.api.contexts[1].getValue())).toBe('fresh');
 // Deliver the obsolete value after the new editor has a valid value. A
 // later user edit must not accidentally hide a stale callback defect.
 await page.evaluate(()=>window.api.contexts[0].setValue('stale'));
 expect(await page.evaluate(()=>window.api.contexts[1].getValue())).toBe('fresh');
 expect(await page.evaluate(()=>window.api.contexts[0].getValue())).toBe(null);
 await popup(page).getByRole('button',{name:'Done',exact:true}).click();
 expect((await model(page)).rules[1].value).toBe('fresh');
 const applied=await model(page);
 await page.evaluate(()=>{window.api.contexts[0].setValue('late');window.api.contexts[1].setValue('late');});
 expect(await model(page)).toEqual(applied);
 expect(await page.evaluate(()=>({count:window.api.releases,released:window.api.releasedEditors,signals:window.api.contexts.map(ctx=>ctx.signal.aborted),events:window.api.events}))).toEqual({count:2,released:[0,1],signals:[true,true],events:[applied]});
});

test('native filter icons match shared outlines and use context-specific field sizes',async({page})=>{
  await page.evaluate(()=>{
    window.api.iconSizes=[]
    window.api.binding.update({renderFieldIcon(field,doc,size){
      window.api.iconSizes.push([field.id,size])
      const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg')
      svg.setAttribute('width',String(size));svg.setAttribute('height',String(size));svg.setAttribute('aria-hidden','true')
      const path=doc.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M3 3h10v10H3z');svg.append(path);return svg
    }})
  })
  const chip=page.locator('.palm-ui-data-filters__chip-edit').first()
  await expect(chip.locator('svg')).toHaveAttribute('width','15')
  const remove=page.locator('.palm-ui-data-filters__remove svg').first()
  expect(await remove.locator('path').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')))).toEqual(["M18 6l-12 12","M6 6l12 12"])
  await page.getByRole('button',{name:'Add',exact:true}).click()
  const status=popup(page).getByRole('button',{name:'Status',exact:true})
  await expect(status.locator('svg').first()).toHaveAttribute('width','16')
  expect(await page.evaluate(()=>window.api.iconSizes.some(([,size])=>size===15)&&window.api.iconSizes.some(([,size])=>size===16))).toBe(true)
  await page.evaluate(()=>{window.api.binding.close();window.api.binding.update({variant:'fields'})})
  const trigger=page.getByRole('button',{name:'Filters',exact:true})
  expect(await trigger.locator('svg path').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')))).toEqual(["M4 4h16v2.172a2 2 0 0 1 -.586 1.414l-4.414 4.414v7l-6 2v-8.5l-4.48 -4.928a2 2 0 0 1 -.52 -1.345v-2.227"])
  await expect(chip.locator('svg')).toHaveCount(0)
})

for (const mode of ['open','closed']) {
 test('desktop filters keep their editor open for internal interactions in '+mode+' nested shadow roots',async({page})=>{
  const result=await page.evaluate(mode=>{
   const outer=document.createElement('div');document.body.prepend(outer);
   const inner=document.createElement('div');outer.attachShadow({mode:'closed'}).append(inner);
   const root=inner.attachShadow({mode}),style=document.createElement('style');style.textContent='button{min-height:24px}.palm-ui-data-filters__popup{position:fixed;inset:auto;margin:0}';
   const host=document.createElement('div'),sibling=document.createElement('button');root.append(style,host,sibling);sibling.textContent='Outside';
   const binding=window.api.mountDataFilters(host,{...window.api.options,responsive:false});
   const find=text=>[...host.querySelectorAll('button')].find(button=>button.textContent.trim()===text||button.getAttribute('aria-label')===text);
   const pointer=target=>target.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,composed:true}));
   const open=()=>Boolean(host.querySelector('.palm-ui-data-filters__popup'));
   try {
    find('Add').click();const opened=open();
    const title=find('Title');pointer(title);const inside=open();title.click();
    const input=host.querySelector('.palm-ui-data-filters__popup input');pointer(input);input.focus();const editorInside=open();
    input.value='shadow';input.dispatchEvent(new Event('input',{bubbles:true}));find('Done').click();
    const applied=binding.getSnapshot().applied.rules.some(rule=>rule.value==='shadow');
    find('Add').click();pointer(sibling);const siblingClosed=!open();
    find('Add').click();pointer(document.body);const documentClosed=!open();
    find('Add').click();sibling.focus();const focusClosed=!open();
    return {opened,inside,editorInside,applied,siblingClosed,documentClosed,focusClosed};
   } finally {binding.destroy();outer.remove();}
  },mode);
  expect(result).toEqual({opened:true,inside:true,editorInside:true,applied:true,siblingClosed:true,documentClosed:true,focusClosed:true});
 });
}
