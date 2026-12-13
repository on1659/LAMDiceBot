import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(existsSync('node_modules/playwright')?'playwright':'../../viewer/node_modules/playwright');
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
try{
 for(const [width,height] of [[375,812],[1100,780],[812,375]]){
  const page=await browser.newPage({viewport:{width,height},offline:true,reducedMotion:width===375?'reduce':'no-preference'});
  const errors=[];
  page.on('console',m=>{if(m.type()==='error') console.error(m.text())});
  page.on('request',r=>{if(r.url().startsWith('http'))errors.push(r.url())});
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(new URL('../Closet.html',import.meta.url).href);
  await page.locator('#status[hidden]').waitFor({state:'attached',timeout:30000});
  const canvas=page.locator('#stage canvas');
  const pressed=async id=>page.locator(id).getAttribute('aria-pressed');
  assert.equal(await pressed('#stand'),String(width===375));
  await page.click('#stand');
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth && document.body.scrollHeight<=innerHeight));
  assert.equal(await page.locator('#animals button').count(),10);
  assert.equal(await page.locator('#armadillo,#pillbug').count(),0);
  assert.equal(await page.locator('#styles button').count(),6);
  assert(await page.locator('aside button').evaluateAll(buttons=>buttons.every(b=>
    b.scrollWidth<=b.clientWidth+1 && b.clientHeight>=42 && b.clientWidth>=42)));
  for(const button of await page.locator('#animals button').all()){
    const id=await button.getAttribute('id');
    await button.click();
    // At full speed the tail moves behind the stationary body.
    if(id==='pufferfish')await page.click('[data-angle="90"]');
    await page.click('#base');
    const base=await canvas.screenshot();
    await page.click('#gentleman');
    assert.equal(await pressed('#hat'),'true');
    assert.equal(await pressed('#bow'),'true');
    const hat=await canvas.screenshot();
    assert(!base.equals(hat));
    await page.click('#alt');
    const skin=await canvas.screenshot();
    assert(!base.equals(skin),id+' no recolor');
    await page.click('#hat');
    await page.click('#bow');
    assert.equal(await pressed('#alt'),'true');
    const mixed=await canvas.screenshot();
    assert(!mixed.equals(hat));
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+id+width+'.png'});
    const variants=[base,hat,skin];
    for(const style of (await page.locator('#styles button').all()).slice(3)){
      await style.click();
      assert.equal(await style.getAttribute('aria-pressed'),'true');
      assert.equal(await pressed('#hat'),'false');
      assert.equal(await pressed('#bow'),'false');
      const original=await canvas.screenshot();
      assert(variants.every(v=>!original.equals(v)),id+' duplicate style '+await style.innerText());
      variants.push(original);
    }
    await page.click('#hat');
    const swapped=await canvas.screenshot();
    assert(!swapped.equals(variants.at(-1)));
    await page.click('#hat');
    assert((await canvas.screenshot()).equals(variants.at(-1)));
    await page.click('#run');
    assert.equal(await pressed('#run'),'true');
    const sprint=await canvas.screenshot();
    await page.waitForTimeout(145);
    assert(!sprint.equals(await canvas.screenshot()),id+' missing race motion');
    await page.click('#stand');
    assert((await canvas.screenshot()).equals(variants.at(-1)),id+' rest pose');
    if(width!==1100)break;
  }
  await page.click('#walk');
  const first=await canvas.screenshot();
  await page.waitForTimeout(180);
  assert(!first.equals(await canvas.screenshot()));
  await canvas.press('Space');
  assert.equal(await page.locator('#play').getAttribute('data-running'),'false');
  await page.click('[data-angle="90"]');
  await canvas.press('+');
  assert.equal(await page.locator('output').textContent(),'110%');
  await page.click('#reset');
  assert.equal(await page.locator('output').textContent(),'100%');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(width,'OK');
 }
}finally{await browser.close()}
