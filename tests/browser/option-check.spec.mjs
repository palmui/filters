import {test,expect} from './coverage-fixture.mjs';

async function tabTo(page,control){
  for(let i=0;i<5;i++){
    await page.keyboard.press('Tab');
    if(await control.evaluate(node=>node.matches(':focus')))return;
  }
  await expect(control).toBeFocused();
}

// Use the painted background in the corner of the checkmark's own crop.
// The label's focus outline and the option text are outside this rectangle.
async function checkInk(mark){
  const png=await mark.screenshot({animations:'disabled',scale:'css'});
  return mark.evaluate(async(_,data)=>{
    const image=new Image();
    image.src='data:image/png;base64,'+data;
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=image.width;canvas.height=image.height;
    const context=canvas.getContext('2d');
    context.drawImage(image,0,0);
    const pixels=context.getImageData(0,0,image.width,image.height).data;
    function luminance(i){
      return [0.2126,0.7152,0.0722].reduce((sum,weight,channel)=>{
        const c=pixels[i+channel]/255;
        return sum+weight*(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
      },0);
    }
    const background=luminance(0);
    let count=0,max=1;
    for(let i=0;i<pixels.length;i+=4){
      const color=luminance(i);
      const ratio=(Math.max(color,background)+0.05)/(Math.min(color,background)+0.05);
      max=Math.max(max,ratio);
      if(ratio>=3)count++;
    }
    return {count,max};
  },png.toString('base64'));
}

for(const theme of ['midnight','paper']){
  for(const [palette,tone] of [
    ['ordinary','accent'],['light','accent'],['light','green'],['dark','accent'],['dark','green'],
  ]){
    const forced=palette!=='ordinary';
    test(`local filter radio paints a separate check in ${theme} (${palette}, ${tone})`,async({page,browserName})=>{
      test.skip(forced&&browserName!=='chromium','Forced-colors emulation requires Chromium');
      await page.emulateMedia({forcedColors:forced?'active':'none',colorScheme:palette==='dark'?'dark':'light',reducedMotion:'reduce'});
      await page.goto('/tests/browser/fixture.html');
      await expect(page.locator('body')).toHaveAttribute('data-ready','true');
      const initial=await page.evaluate(({theme,tone})=>{
        document.documentElement.dataset.palmTheme=theme;
        window.api.proposals=[];
        window.api.binding.update({applyMode:'apply',tone,onChange:value=>window.api.proposals.push(value)});
        return window.api.initial;
      },{theme,tone});
      expect(await page.evaluate(()=>matchMedia('(forced-colors: active)').matches)).toBe(forced);
      const chip=page.getByRole('button',{name:/^Edit Status/});
      const first=page.getByRole('radio',{name:'Published'});
      const second=page.getByRole('radio',{name:'Draft'});
      const apply=page.getByRole('button',{name:'Apply',exact:true});
      const row=radio=>page.locator('label').filter({has:radio});
      const marker=radio=>row(radio).locator('.palm-ui-data-filters__option-check');
      const assertSelection=async(selected,other)=>{
        await expect(selected).toBeChecked();
        await expect(other).not.toBeChecked();
        await expect(marker(other)).toBeHidden();
        const ink=await checkInk(marker(selected));
        expect.soft(ink.count,`check pixels reaching 3:1, maximum ${ink.max}`).toBeGreaterThanOrEqual(6);
      };
      await chip.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading',{name:'Status'})).toBeFocused();
      await tabTo(page,first);
      await assertSelection(first,second);
      await page.keyboard.press('ArrowRight');
      await expect(second).toBeFocused();
      await expect(row(second)).toHaveCSS('outline-style','solid');
      await assertSelection(second,first);
      await tabTo(page,apply);
      await expect(row(second)).toHaveCSS('outline-style','none');
      await assertSelection(second,first);
      const events=()=>page.evaluate(()=>({changes:window.api.proposals,applies:window.api.events}));
      expect(await events()).toEqual({changes:[],applies:[]});
      await page.keyboard.press('Enter');
      await expect(chip).toBeFocused();
      const applied={...initial,rules:[{...initial.rules[0],value:'draft'}]};
      expect(await events()).toEqual({changes:[applied],applies:[applied]});
      expect(await page.evaluate(()=>window.api.binding.getSnapshot().applied)).toEqual(applied);
    });
  }
}
