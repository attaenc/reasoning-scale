'use strict';
const {chromium} = require('../tools/test-runtime.cjs')('playwright');
const {start} = require('../dist/auto.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');

let transcript = [], approved, attempts=0;
const decisions=[];
const judge=async({text,signal})=>{
  decisions.push(text);
  if(text==='中断判档')return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error()),{once:true}));
  if(text==='格式错误')return 'invalid';
  return 'high';
};
class DemoTransport {
  constructor({onEvent,access}) { this.emit=onEvent;this.access=access; }
  async connect() { return {model:'gpt-6.3-astra',efforts:['low','medium','high','xhigh','max','ultra'],signedIn:true}; }
  async send(data) {
    const n=++attempts;
    transcript.push({...data,access:this.access});
    if (data.text==='演示失败') throw Error('模拟失败');
    setTimeout(()=>{
      this.emit({type:'activity',text:'正在处理'});
      if (data.text==='需要审批') return this.emit({type:'approval',id:'k',description:'演示审批要求 <div>'});
      if (data.text==='等待中断') return;
      this.emit({type:'delta',text:'正在生成'});
      this.emit({type:'message',text:'确认第 '+n+' 轮。\n```js\nlet a = 1;\n```\n<img src=/> 已完成。'});
      this.emit({type:'done',status:'completed'});
    },75);
    return {threadId:'test-thread',turnId:'turn-'+n};
  }
  async respond(id,value){approved={id,value};this.emit({type:'done',status:'completed'});}
  async interrupt(){this.emit({type:'done',status:'interrupted'});}
  close(){}
}

(async()=>{
  const app=await start({executable:'unused',cwd:path.resolve(__dirname,'..'),Transport:DemoTransport,judge,scan:async()=>({files:12,modules:2,summary:'测试项目'})});
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const u=new URL(app.url), errors=[];
    const request=(origin,key)=>fetch(u.origin+'/send',{method:'POST',body:'{}',headers:{'Content-Type':'application/json',origin,authorization:'Bearer '+key}});
    assert.equal((await request('https://example.invalid',u.hash.slice(1))).status,403);
    assert.equal((await request(u.origin,'bad-key')).status,403);
    const page=await browser.newPage({viewport:{width:732,height:190},deviceScaleFactor:1.5});
    page.setDefaultTimeout(6500);
    await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.copied=s;}}}));
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text().slice(0,140));});
    const get=sel=>page.locator(sel);
    const wait=sel=>get(sel).waitFor();
    const click=sel=>get(sel).click();
    const type=async text=>{await get('#input').fill(text);};
    const ready=()=>wait('#connection[data-state=ready]');
    const complete=()=>wait('#switchProject:enabled');
    const send=async text=>{await type(text);await get('#input').press('Enter');};
    await page.goto(app.url,{waitUntil:'domcontentloaded'});
    await ready();
    assert.equal(page.url(),u.origin+'/');
    const size=async height=>{
      const rect=await get('#popup').boundingBox();
      assert.equal(rect.width,690);assert.equal(rect.height,height);
    };
    await size(144);
    assert.ok(await get('#projects').isHidden());
    await type('排查订单和支付服务之间偶发的重复扣款，分析并发时序。');
    await get('#override option').first().filter({hasText:'深度'}).waitFor({state:'attached'});
    assert.equal(transcript.length,0);
    if (process.env.SCREENSHOTS==='yes') await page.screenshot({path:'dist/Codex自动版预览.png'});
    await type('');
    await page.setViewportSize({width:732,height:434});
    await send('1+1等于几？');await wait('.message-body pre');
    await size(388);await click('#history');await size(144);
    await send('请证明有无穷多个质数。');await get('.message-body pre').nth(1).waitFor();
    await send('进度如何？');await get('.message-body pre').nth(2).waitFor();
    await send('继续');await get('.message-body pre').nth(3).waitFor();
    await get('#override').selectOption('ultra');
    await send('手动');await get('.message-body pre').nth(4).waitFor();
    assert.equal(await get('#override').inputValue(),'auto');
    assert.deepEqual(transcript.map(x=>x.effort),['low','high','low','high','ultra']);
    assert.ok(transcript.every(x=>x.access==='read-only'));
    assert.equal(await get('.message-body img').count(),0);
    await get('#input').fill('');await page.reload({waitUntil:'domcontentloaded'});await ready();
    await size(144);await click('#history');await wait('.message-body pre >> nth=4');
    assert.equal(await get('.question').count(),5);
    await click('#new');await click('#confirm');await wait('#access:enabled');await ready();
    await get('#access').selectOption('workspace-write');
    await get('#access:not([disabled])').waitFor();await ready();
    await send('需要审批');await wait('#approval');await click('#deny');await wait('#send');
    assert.equal(transcript.at(-1).access,'workspace-write');assert.deepEqual(approved,{id:'k',value:false});
    await send('等待中断');await click('#stop');await wait('.failed');
    await send('演示失败');await get('.failed').filter({hasText:'模拟失败'}).waitFor();
    await click('#settings');await size(341);
    assert.equal(await get('#method').inputValue(),'local');
    await get('#method').selectOption('model');
    const prompts=require('../codex/prompts.json');
    for(const key of Object.keys(prompts)){
      await get('#template').selectOption(key);
      assert.equal(await get('#promptText').inputValue(),prompts[key]);
      await click('#copyPrompt');
      assert.equal(await page.evaluate(()=>window.copied),prompts[key]);
    }
    await click('#settings');
    await type('合并两个文件');
    await get('#hint').filter({hasText:'先用 low 判档'}).waitFor();
    assert.equal(decisions.length,0);
    await get('#input').press('Enter');
    await get('.effort').filter({hasText:'提示词选档'}).waitFor();await complete();
    assert.equal(transcript.at(-1).text,'合并两个文件');
    assert.equal(transcript.at(-1).effort,'high');
    await send('进度如何？');await get('.message-body pre').nth(1).waitFor();await complete();
    await send('继续');await get('.message-body pre').nth(2).waitFor();await complete();
    await get('#override').selectOption('medium');
    await send('本轮手动');await get('.message-body pre').nth(3).waitFor();await complete();
    assert.deepEqual(decisions,['合并两个文件']);
    assert.deepEqual(transcript.slice(-3).map(x=>x.effort),['low','high','medium']);
    await send('格式错误');await get('.effort').filter({hasText:'回退本地'}).waitFor();await complete();
    const count=transcript.length;
    await send('中断判档');await wait('#stop:enabled');await click('#stop');await complete();
    assert.equal(transcript.length,count);
    assert.deepEqual(decisions,['合并两个文件','格式错误','中断判档']);
    for (const width of [390,790,950,1350]) {
      await page.setViewportSize({width,height:790});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
    assert.deepEqual(errors,[]);
    console.log('OK · 紧凑浮窗、自动改档、单次手选、预览、审批、停止、重连、复制提示词、两阶段选档、降级、判档中断、访问校验与窄屏。');
  } finally {app.stop();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
