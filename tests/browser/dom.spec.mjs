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

for(const applyMode of ['instant','apply']){
  test(`a newer ${applyMode} commit supersedes a pending apply notification`,async({page})=>{
    await page.evaluate(applyMode=>{
      const {binding}=window.api;
      const record=(event,value)=>window.api.commits.push({
        event,fields:value.rules.map(rule=>rule.field),
        applied:binding.getSnapshot().applied.rules.map(rule=>rule.field),
      });
      window.api.commits=[];
      window.api.nestClear=false;
      binding.update({applyMode,onChange:value=>{
        record('change',value);
        if(!window.api.nestClear)return;
        window.api.nestClear=false;
        document.querySelector('#host button[aria-label="Clear"]').click();
        if(applyMode==='apply')document.querySelector('.palm-ui-data-filters__popup button[aria-label="Apply"]').click();
      },onApply:value=>record('apply',value)});
    },applyMode);
    const before=await model(page);
    const initial=before.rules.map(rule=>rule.field),edited=[...initial,'title'];
    const events=()=>page.evaluate(()=>window.api.commits);
    const pair=fields=>['change','apply'].map(event=>({event,fields,applied:fields}));
    const commit=async()=>{
      await choose(page,'Title');
      await popup(page).getByRole('textbox',{name:'Value'}).fill('alpha');
      await popup(page).getByRole('button',{name:applyMode==='apply'?'Apply':'Done',exact:true}).click();
    };
    await commit();
    expect(await events()).toEqual(pair(edited));
    await page.getByRole('button',{name:'Clear',exact:true}).click();
    if(applyMode==='apply')await popup(page).getByRole('button',{name:'Apply',exact:true}).click();
    expect(await events()).toEqual([...pair(edited),...pair([])]);
    await page.evaluate(value=>{
      window.api.binding.setValue(value);
      window.api.nestClear=true;
    },before);
    expect(await events()).toHaveLength(4);
    await commit();
    expect(await events()).toEqual([...pair(edited),...pair([]),pair(edited)[0],...pair([])]);
    expect((await model(page)).rules).toEqual([]);
    await expect(popup(page)).toHaveCount(0);
  });
}

for(const {applyMode,width,notification} of [
  {applyMode:'instant',width:920,notification:'change'},
  {applyMode:'apply',width:920,notification:'apply'},
  {applyMode:'instant',width:390,notification:'apply'},
  {applyMode:'apply',width:390,notification:'change'},
]){
  test(`a ${width<600?'sheet':'popup'} ${applyMode} commit preserves focus moved by on${notification}`,async({page})=>{
    await page.setViewportSize({width,height:780});
    await page.evaluate(({applyMode,notification})=>{
      const results=document.createElement('button');
      results.textContent='Results';
      document.body.append(results);
      window.api.focusCommits=[];
      const record=(event,value)=>{
        if(event===notification)results.focus();
        window.api.focusCommits.push({event,value,focused:document.activeElement===results});
      };
      window.api.binding.update({applyMode,responsive:true,onChange:value=>record('change',value),onApply:value=>record('apply',value)});
    },{applyMode,notification});
    await page.getByRole('button',{name:'Add',exact:true}).click();
    const editor=page.getByRole('dialog',{name:'Choose field'});
    await editor.getByRole('button',{name:'Title',exact:true}).click();
    const ruleEditor=page.getByRole('dialog',{name:'Title'});
    await expect(ruleEditor).toHaveClass(width<600?/__sheet\b/:/__popup\b/);
    await ruleEditor.getByRole('textbox',{name:'Value'}).fill('alpha');
    await ruleEditor.getByRole('button',{name:applyMode==='apply'?'Apply':'Done',exact:true}).click();
    const after=await model(page);
    expect(after.rules[1].value).toBe('alpha');
    expect(await page.evaluate(()=>window.api.focusCommits)).toEqual([
      {event:'change',value:after,focused:notification==='change'},
      {event:'apply',value:after,focused:true},
    ]);
    await expect(ruleEditor).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Results',exact:true})).toBeFocused();
  });
}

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

async function stagedRange(page,field){
  await page.evaluate(()=>{
    window.api.proposals=[];
    window.api.binding.update({applyMode:'apply',onChange:value=>window.api.proposals.push(value)});
  });
  await choose(page,field);
  await popup(page).getByRole('button',{name:/Operator:/}).click();
  await page.getByRole('menuitemradio',{name:'Between',exact:true}).click();
  return {
    lower:page.getByRole('spinbutton',{name:'From'}),
    upper:page.getByRole('spinbutton',{name:'To'}),
    apply:page.getByRole('button',{name:'Apply',exact:true}),
  };
}
const publications=page=>page.evaluate(()=>({changes:window.api.proposals,applies:window.api.events}));

for(const field of ['Amount','Budget']){
  for(const change of ['tone','locale']){
    test(`${field} keeps an incomplete range through a ${change} update`,async({page})=>{
      const {lower,upper,apply}=await stagedRange(page,field);
      await lower.fill('10');await upper.fill('20');
      await expect(apply).toBeEnabled();
      const edited=change==='tone'?lower:upper;
      await edited.fill('-');
      await expect(apply).toBeDisabled();
      const inputs=await page.evaluate(change=>{
        let count=0;
        const record=()=>count++;
        document.addEventListener('input',record,true);
        window.api.binding.update(change==='tone'?{tone:'green'}:{locale:'de-DE'});
        document.removeEventListener('input',record,true);
        return count;
      },change);
      expect(inputs).toBe(0);
      await expect(edited).toHaveValue('-');
      await expect(apply).toBeDisabled();
      await edited.press('Enter');
      expect(await publications(page)).toEqual({changes:[],applies:[]});
      await edited.fill(change==='tone'?'5':'25');
      await expect(apply).toBeEnabled();
      await apply.click();
      const applied=await model(page);
      expect(applied.rules[1]).toMatchObject({field:field.toLowerCase(),operator:'between',value:change==='tone'?[5,20]:[10,25]});
      expect(await publications(page)).toEqual({changes:[applied],applies:[applied]});
    });
  }
}

test('a valid partial currency range reformats and waits for the localized second endpoint',async({page})=>{
  const {lower,upper,apply}=await stagedRange(page,'Budget');
  await lower.fill('12.5');
  await expect(apply).toBeDisabled();
  await page.evaluate(()=>window.api.binding.update({locale:'de-DE'}));
  await expect(lower).toHaveValue('12,50');
  await expect(upper).toHaveValue('');
  await expect(apply).toBeDisabled();
  expect(await publications(page)).toEqual({changes:[],applies:[]});
  await upper.fill('20,25');
  await apply.click();
  const applied=await model(page);
  expect(applied.rules[1].value).toEqual([12.5,20.25]);
  expect(await publications(page)).toEqual({changes:[applied],applies:[applied]});
});

test('incomplete drafts are scoped to one numeric editor',async({page})=>{
  const {lower,upper,apply}=await stagedRange(page,'Amount');
  await upper.fill('20');await lower.fill('1e-');
  await page.evaluate(()=>window.api.binding.update({size:'md'}));
  await expect(lower).toHaveValue('1e-');
  await expect(apply).toBeDisabled();
  await popup(page).getByRole('button',{name:/Operator:/}).click();
  await page.getByRole('menuitemradio',{name:'Equals',exact:true}).click();
  const scalar=popup(page).getByRole('spinbutton',{name:'Value'});
  await expect(scalar).toHaveValue('');
  await scalar.fill('-');
  await page.evaluate(()=>window.api.binding.update({fields:[...window.api.fields]}));
  await expect(popup(page)).toHaveCount(0);
  await choose(page,'Amount');
  await expect(scalar).toHaveValue('');
  await expect(apply).toBeDisabled();
  expect(await publications(page)).toEqual({changes:[],applies:[]});
});

for(const locale of ['th-TH','th-TH-u-ca-gregory']){
  test(`date chips keep the editor's Gregorian year after switching to ${locale}`,async({page})=>{
    await page.clock.setFixedTime(new Date('2026-12-14T12:00:00Z'));
    await page.evaluate(()=>{
      window.api.proposals=[];
      window.api.binding.update({applyMode:'apply',onChange:value=>window.api.proposals.push(value)});
    });
    await choose(page,'Date');
    const apply=popup(page).getByRole('button',{name:'Apply',exact:true});
    await popup(page).getByRole('button',{name:'Saturday, December 12, 2026'}).click();
    await expect(apply).toBeDisabled();
    await popup(page).getByRole('button',{name:'Friday, December 18, 2026'}).click();
    await page.evaluate(locale=>window.api.binding.update({locale}),locale);
    const checkRange=async()=>{
      await expect(popup(page).getByRole('grid',{name:/ธันวาคม.*2026/})).toBeVisible();
      for(const day of [12,18]){
        const cell=popup(page).getByRole('gridcell',{selected:true}).filter({hasText:new RegExp('^'+day+'$')});
        await expect(cell.getByRole('button')).toHaveAccessibleName(new RegExp(day+'.*ธันวาคม.*2026'));
      }
    };
    await checkRange();
    expect(await publications(page)).toEqual({changes:[],applies:[]});
    await apply.click();
    const applied=await model(page);
    expect(applied.rules[1]).toMatchObject({field:'date',operator:'between',value:['2026-12-12','2026-12-18']});
    const chip=page.getByRole('button',{name:/^Edit Date/});
    const range=/12.*ธ.*2026.*18.*ธ.*2026/;
    await expect(chip).toHaveText(range);
    await expect(chip).toHaveAccessibleName(range);
    await chip.click();
    await checkRange();
    expect(await publications(page)).toEqual({changes:[applied],applies:[applied]});
  });
}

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

test('Clear retires the group target while its field chooser is open',async({page})=>{
  const initial=await page.evaluate(()=>{
    const {binding,initial}=window.api;
    const value={combinator:'and',rules:[{kind:'group',id:'g',combinator:'and',rules:initial.rules}]};
    binding.update({applyMode:'apply',value});
    return value;
  });
  await page.locator('.palm-ui-data-filters__chip-edit').click();
  await popup(page).locator('[data-nested]').getByRole('button',{name:'Add',exact:true}).click();
  await expect(popup(page).getByRole('heading',{name:'Choose field'})).toBeVisible();
  expect(await page.evaluate(()=>window.api.binding.getSnapshot().targetGroup)).toBe('g');
  await page.locator('button.palm-ui-data-filters__reset').click();
  await expect(popup(page).getByRole('heading',{name:'Advanced'})).toBeVisible();
  await expect(popup(page).locator('[data-nested]')).toHaveCount(0);
  expect(await model(page)).toEqual(initial);
  expect(await page.evaluate(()=>window.api.events)).toEqual([]);
  await popup(page).getByRole('button',{name:'Add',exact:true}).click();
  await popup(page).getByRole('button',{name:'Title',exact:true}).click();
  await popup(page).getByRole('textbox',{name:'Value'}).fill('new rule');
  await popup(page).getByRole('button',{name:'Done',exact:true}).click();
  await popup(page).getByRole('button',{name:'Apply',exact:true}).click();
  const applied=await model(page);
  expect(applied.rules).toHaveLength(1);
  expect(applied.rules[0]).toMatchObject({kind:'rule',field:'title',value:'new rule'});
  expect(await page.evaluate(()=>window.api.events)).toEqual([applied]);
});

for(const refresh of ['tone','responsive sheet']){
  test('custom editor teardown cannot overwrite input during a '+refresh+' refresh',async({page})=>{
    await page.setViewportSize({width:1100,height:800});
    await page.evaluate(()=>{
      const {binding}=window.api;
      window.api.editors=[];window.api.releases=[];
      binding.update({responsive:true,renderValue(host,ctx){
        const index=window.api.editors.push(ctx)-1;
        const input=document.createElement('input');
        input.setAttribute('aria-label','Custom');
        input.value=ctx.getValue()??'';
        input.oninput=()=>ctx.setValue(input.value);
        host.append(input);
        return ()=>{
          window.api.releases.push([index,ctx.signal.aborted]);
          if(index===0)ctx.setValue('obsolete');
        };
      }});
    });
    await choose(page,'Title');
    await popup(page).getByRole('textbox',{name:'Custom'}).fill('intended');
    const before=await page.evaluate(()=>window.api.binding.getSnapshot().revision);
    const surface=refresh==='tone'?popup(page):page.locator('dialog').and(page.getByRole('dialog',{name:'Title'}));
    if(refresh==='tone')await page.evaluate(()=>window.api.binding.update({tone:'neutral'}));
    else await page.setViewportSize({width:390,height:800});
    const editor=surface.getByRole('textbox',{name:'Custom'});
    await expect(editor).toHaveValue('intended');
    expect(await page.evaluate(()=>({
      revision:window.api.binding.getSnapshot().revision, releases:window.api.releases,
      current:window.api.editors[1].getValue(),
    }))).toEqual({revision:before,releases:[[0,true]],current:'intended'});
    await page.evaluate(()=>window.api.editors[0].setValue('delayed obsolete'));
    await expect(editor).toHaveValue('intended');
    await editor.fill('current');
    await surface.getByRole('button',{name:'Done',exact:true}).click();
    const applied=await model(page);
    expect(applied.rules[1].value).toBe('current');
    expect(await page.evaluate(()=>({releases:window.api.releases,applied:window.api.events}))).toEqual({
      releases:[[0,true],[1,true]],applied:[applied],
    });
  });
}

function savedView(id,label,value){
  return {id,label,filter:{combinator:'and',rules:[{kind:'rule',id:'title',field:'title',operator:'eq',value}]}};
}
async function configureView(page,view){
  await page.evaluate(view=>{
    window.api.selectedViews=[];window.api.proposals=[];
    window.api.binding.update({views:[view],onChange:next=>window.api.proposals.push(next),onSelectView:selected=>window.api.selectedViews.push(selected)});
  },view);
  await page.locator('.palm-ui-data-filters__views').click();
}
const viewEvents=page=>page.evaluate(()=>({views:window.api.selectedViews,changes:window.api.proposals,applies:window.api.events}));

test('ordinary saved-view activation emits the view and filter contracts exactly once',async({page})=>{
  const view=savedView('title-view','Titles in review','Review');
  await configureView(page,view);
  await popup(page).getByRole('button',{name:view.label,exact:true}).click();
  expect(await model(page)).toEqual(view.filter);
  expect(await viewEvents(page)).toEqual({views:[view],changes:[view.filter],applies:[view.filter]});
});

for(const replacement of ['different ID','same ID','during capture']){
  test('open saved views use current data after replacement with '+replacement,async({page})=>{
    const old=savedView('before','Old view','Old');
    const current=savedView(replacement==='different ID'?'after':'before','Current view','Current');
    await configureView(page,old);
    const retired=popup(page).getByRole('button',{name:old.label,exact:true});
    await expect(retired).toBeVisible();
    if(replacement==='during capture'){
      await retired.evaluate((button,current)=>{
        button.closest('.palm-ui-data-filters__popup').addEventListener('click',()=>{
          window.api.binding.update({views:[current]});
        },{once:true,capture:true});
      },current);
      await retired.click();
    }else await page.evaluate(current=>window.api.binding.update({views:[current]}),current);
    await expect(retired).toHaveCount(0);
    expect(await viewEvents(page)).toEqual({views:[],changes:[],applies:[]});
    await popup(page).getByRole('button',{name:current.label,exact:true}).click();
    expect(await model(page)).toEqual(current.filter);
    expect(await viewEvents(page)).toEqual({views:[current],changes:[current.filter],applies:[current.filter]});
  });
}
