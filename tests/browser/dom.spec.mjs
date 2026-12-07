import {test,expect} from '@playwright/test';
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
 await page.evaluate(()=>window.api.binding.update({controlled:true}));
 await page.getByRole('button',{name:'Clear',exact:true}).click();
 expect((await model(page)).rules.length).toBe(2);
 await expect(page.locator('.palm-ui-data-filters__chip-edit')).toHaveCount(2);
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
test('remote select aborts on editor replacement and stale results do not alter model',async({page})=>{
 await choose(page,'Remote');
 await popup(page).getByRole('combobox').first().click();await expect.poll(()=>page.evaluate(()=>window.api.requests.length)).toBe(1);
 await page.keyboard.press('Escape');
 await page.evaluate(()=>window.api.binding.close());
 expect(await page.evaluate(()=>window.api.requests[0].context.signal.aborted)).toBe(true);
 await page.evaluate(()=>window.api.requests[0].resolve({data:[{value:'late',label:'Late'}]}));
 expect((await model(page)).rules.length).toBe(1);
 await expect(page.locator('.palm-ui-data-filters__popup')).toHaveCount(0);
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
     window.api.contexts.push(ctx);
     const node=document.createElement('input');node.setAttribute('aria-label','Custom');node.oninput=()=>ctx.setValue(node.value);host.append(node);
     return ()=>window.api.releases++;
   }});
 });
 await choose(page,'Title');await popup(page).getByRole('textbox',{name:'Custom'}).fill('first');
 await popup(page).getByRole('button',{name:/Operator:/}).click();await page.getByRole('menuitemradio',{name:'Equals',exact:true}).click();
 expect(await page.evaluate(()=>window.api.contexts[0].signal.aborted)).toBe(true);
 await page.evaluate(()=>window.api.contexts[0].setValue('stale'));
 await popup(page).getByRole('textbox',{name:'Custom'}).fill('fresh');
 await popup(page).getByRole('button',{name:'Done',exact:true}).click();
 expect((await model(page)).rules[1].value).toBe('fresh');
 expect(await page.evaluate(()=>window.api.releases)).toBe(2);
 expect(await page.evaluate(()=>window.api.contexts.every(ctx=>ctx.signal.aborted))).toBe(true);
});
