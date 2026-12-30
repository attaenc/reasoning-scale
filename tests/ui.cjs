'use strict';
// End-to-end checks on the packaged local file. The clipboard is a test double
// to leave the user's real clipboard untouched.
const assert = require('node:assert/strict');
const {chromium} = require('../tools/test-runtime.cjs')('playwright');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const fs = require('node:fs');
const os = require('node:os');
const root = path.resolve(__dirname,'..');
const file = process.argv[2] || path.join(root,'dist','推理刻度.html');
const work = fs.mkdtempSync(path.join(os.tmpdir(),'reasoning-ui-'));
const write = (name,data) => {
  const target = path.join(work,name);
  fs.mkdirSync(path.dirname(target), {recursive:true});
  fs.writeFileSync(target, data);
};
write('示例项目/frontend/main.ts','const text = "PRIVATE_SENTINEL";\nconsole.log("test");');
write('示例项目/backend/tests/access.py','print("never execute")');
write('示例项目/.env','placeholder');
write('示例项目/credentials.py','ignored');
write('示例项目/node_modules/demo/script.js','ignored');
write('空目录/说明.txt','not a project');
(async () => {
  const browser=await chromium.launch({channel:'msedge', headless:true});
  const errors=[], outgoing=[];
  try {
    const page = await browser.newPage({viewport:{width:1366,height:768}, reducedMotion:'reduce'});
    page.setDefaultTimeout(4500);
    page.on('pageerror',err => errors.push(err.message));
    page.on('console',message => { if(message.type()==='error') errors.push(message.text().slice(0,180)) });
    page.on('request',request => { if(!/^(file:|data:)/.test(request.url())) outgoing.push(request.url()) });
    await page.addInitScript(() => {
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async t => {window.copied = t;}}});
    });
    await page.goto(pathToFileURL(file).href);
    const get = sel => page.locator(sel);
    const click = sel => get(sel).click();
    const label = sel => get(sel).textContent();
    const exists = sel => get(sel).isVisible();
    const type = value => get('#task').fill(value);
    const choose = async index => {
      await click('#exampleButton');
      await get('#exampleMenu button').nth(index).click();
    };
    const close = () => click('#closeDialog');
    assert.equal(await label('#levelName'),'深度');
    assert.equal(await label('#status'),'需要核验');
    assert.equal(await get('.dimension').count(),4);
    await click('#detailsButton');
    assert.match(await label('#modalBody'),/评估|推理/);
    assert.match(await label('#modalBody'),/跨|依赖/);
    await page.keyboard.press('Escape');
    assert.equal(await exists('#modal'),false);
    for (const b of ['#guideButton','#privacyButton','#metricHelp']) {
      await click(b); assert.equal(await exists('#modal'),true); await close();
    }
    for(const [i,expected,status] of [[0,'轻量','可直接开始'],[1,'标准','可直接开始'],[2,'深度','需要核验'],[3,'极高','需要核验'],[4,'标准','先补充信息'],[5,'轻量','需要核验']]){
      await choose(i);
      assert.equal(await label('#levelName'),expected);
      assert.equal(await label('#status'),status);
      assert.equal(await exists('#phases'),i===3);
    }
    console.log('OK · 四档、六个示例、依据和帮助');
    await click('#newButton'); await click('#runButton');
    assert.equal(await exists('#fieldError'),true);
    assert.equal(await exists('#advice'),false);
    await type('把“春天”翻译成英文。');
    await page.keyboard.press('Control+Enter');
    assert.equal(await label('#levelName'),'轻量');
    await click('[data-flag=missingInfo]');
    assert.equal(await label('#status'),'先补充信息');
    assert.match(await label('#budget'),/澄清/);
    await click('[data-flag=missingInfo]');
    for (const flag of ['highImpact','crossSystem','strict']) {
      await click('[data-flag='+flag+']');
      assert.equal(await get('[data-flag='+flag+']').getAttribute('aria-pressed'),'true');
      await click('[data-flag='+flag+']');
    }
    await click('[data-priority=speed]'); await click('[data-priority=quality]');
    assert.equal(await label('#levelName'),'轻量');
    await click('#promptButton');
    assert.match(await get('#promptText').inputValue(),/春天/);
    await get('#promptText').fill('自定义测试');
    await get('#modalButtons .primary').click();
    assert.equal(await page.evaluate(()=>window.copied),'自定义测试');
    await click('#clearButton');
    assert.equal(await label('#levelName'),'待评估');
    await type('<img src=x> 请用 Python 写一个计算斐波那契数的函数。');
    await click('#runButton');
    await click('#historyButton');
    assert.equal(await get('.history-item').count(),2);
    assert.equal(await get('#modal img').count(),0);
    await get('.history-item').last().click();
    assert.match(await get('#task').inputValue(),/春天/);
    assert.equal(await label('#levelName'),'轻量');
    console.log('OK · 空输入、快捷键、条件、偏好、提示词编辑与复制接口、历史还原和文本转义');
    await click('[data-scope=project]');
    assert.equal(await get('#task').inputValue(),'');
    await get('#files').setInputFiles(path.join(work,'空目录'));
    await get('#fieldError').waitFor();
    assert.match(await label('#fieldError'),/没有识别/);
    await get('#files').setInputFiles(path.join(work,'示例项目'));
    await get('#scanDetails').filter({hasText:'非空行'}).waitFor();
    assert.match(await label('#scanDetails'),/2 个源码文件.*3 个非空行.*2 个模块.*发现测试文件/);
    await click('#runButton');
    assert.equal(await label('#status'),'先补充信息');
    await type('修改首页按钮颜色和标题');
    await click('#runButton');
    assert.equal(await label('#levelName'),'轻量');
    assert.equal(await exists('#phases'),true);
    await click('#promptButton');
    assert.match(await get('#promptText').inputValue(),/非空行/);
    assert.doesNotMatch(await get('#promptText').inputValue(),/PRIVATE_SENTINEL|main.ts|access.py/);
    await close();
    await click('#removeFolder'); assert.equal(await exists('#scanBox'),false);
    await click('[data-scope=question]');
    assert.match(await get('#task').inputValue(),/春天/);
    await click('#historyButton'); await get('.history-item').first().click();
    assert.equal(await exists('#scanBox'),true);
    await click('#historyButton'); await click('#modalButtons .secondary'); await click('#modalButtons .primary');
    assert.equal(await get('.history-item').count(),0);
    await close();
    console.log('OK · 真实目录导入、无源码提示、敏感路径过滤、阶段建议、标签切换和历史清理');
    for (const width of [320,360,390,600,768,900,920,1024,1140,1280,1536]) {
      await page.setViewportSize({width,height:800});
      const overflows = await page.evaluate(()=>[...document.querySelectorAll('body, .card, .card-head, .field-top, .header-content, .segmented, .advice-top, .metric-title, .scan-status')].filter(el => el.scrollWidth>el.clientWidth+1).map(el=>el.className));
      assert.deepEqual(overflows,[],width+'px 宽度横向溢出 '+overflows);
    }
    await page.setViewportSize({width:390,height:844});
    await click('#newButton'); await type('1+1等于多少？'); await click('#runButton');
    assert.equal(await label('#levelName'),'轻量');
    assert.ok(await get('#result').evaluate(el=>el.getBoundingClientRect().top < 100));
    await page.reload(); await click('#historyButton');
    assert.equal(await get('.history-item').count(),0);
    assert.deepEqual(outgoing,[]); assert.deepEqual(errors,[]);
    console.log('OK · 11 种宽度、移动端跳转、刷新后清空、无外部请求或运行时错误');
  } finally {
    await browser.close();
    assert.equal(path.dirname(work),path.resolve(os.tmpdir()));
    assert.match(path.basename(work),/^reasoning-ui-\w{6}$/);
    fs.rmSync(work,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
