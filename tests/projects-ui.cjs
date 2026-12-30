'use strict';
const {chromium}=require('../tools/test-runtime.cjs')('playwright');
const {start}=require('../dist/auto.cjs');
const {createCatalog}=require('../codex/catalog.cjs');
const path=require('node:path');
const os=require('node:os');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');

(async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'picker-test-'));
  const home=path.join(root,'home'), documents=path.join(home,'Documents','ChatGPT');
  const extra=path.join(root,'导入的项目');
  const A='示例甲', B='验证 ERP', C='项目测试';
  const folder=name=>path.join(documents,name);
  let app,browser;
  try {
    for(const name of [A,B,C,'另一个项目'])await fs.mkdir(folder(name),{recursive:true});
    await fs.mkdir(extra);
    const catalog=createCatalog({home});
    const seen=[],scans=[],sent=[],closed=[],errors=[];
    let desktop=null, pickCount=0, detections=0;
    class DemoTransport {
      constructor({cwd,access,onEvent}) {
        this.emit=onEvent;
        this.cwd=cwd;
        seen.push({cwd,access});
      }
      async connect(){return {model:'local-test',efforts:['low','medium','high','xhigh'],signedIn:true};}
      async send({text,effort},verify) {
        if(verify && !await verify())throw Object.assign(Error('项目已变化'),{code:'PROJECT_CHANGED'});
        sent.push({cwd:this.cwd,text,effort});
        if(text!=='模拟未完成')setTimeout(()=>{
          this.emit({type:'message',text:'已回答 '+text});
          this.emit({type:'done',status:'completed'});
        },30);
        return {threadId:'local',turnId:'turn-'+sent.length};
      }
      async interrupt(){this.emit({type:'done',status:'interrupted'});}
      close(){closed.push(this.cwd);}
    }
    app=await start({
      executable:'unused',catalog,Transport:DemoTransport,
      detect:async items=>{detections++; return items.find(item=>item.name===desktop)||null;},
      pick:async()=>++pickCount===1?'':extra,
      judge:async({text})=>{
        if(text==='选档中换项目'){desktop=B;return 'high';}
        errors.push('unexpected classifier request');return 'low';
      },
      scan:async cwd=>{scans.push(cwd);return {files:2,lines:8,modules:1,languages:['JS'],summary:'测试数据'};}
    });
    const base=new URL(app.url);
    const api=async(name,data)=>fetch(base.origin+'/'+name,{method:'POST',headers:{
      'Content-Type':'application/json',Origin:base.origin,Authorization:'Bearer '+base.hash.slice(1)
    },body:JSON.stringify(data)});
    browser=await chromium.launch({channel:'msedge',headless:true});
    const page=await browser.newPage({viewport:{width:690,height:415}});
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',async r=>{if(r.status()>=400)console.warn(new URL(r.url()).pathname,await r.text().catch(()=>''));});
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,120));});
    page.setDefaultTimeout(6500);
    const get=selector=>page.locator(selector);
    const click=selector=>get(selector).click();
    const input=get('#input');
    const project=()=>get('#project').textContent();
    const ready=name=>page.waitForFunction(expected=>
      document.querySelector('#project').textContent===expected &&
      document.querySelector('#connection').dataset.state==='ready' &&
      !document.querySelector('#switchProject').disabled && !document.querySelector('#input').readOnly,name);
    const focus=()=>page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    const follow=async name=>{desktop=name;await focus();await ready(name);};
    const open=name=>get('.pick-project').filter({hasText:name}).first().click();
    const search=term=>get('#searchProjects').fill(term);
    const count=n=>page.waitForFunction(expected=>document.querySelectorAll('.pick-project').length===expected,n);
    const grid=async n=>{await click('#switchProject');await get('#projects').waitFor();await count(n);};
    const submit=async text=>{
      await input.fill(text);await click('#send');
      await get('.message-body').filter({hasText:'已回答 '+text}).waitFor();
      await get('#switchProject:enabled').waitFor();
    };
    const noProject=async()=>{
      await get('#hint').filter({hasText:'请选择本地项目'}).waitFor();
      assert.equal(await project(),'选择项目');
      assert.equal(await get('#send').isDisabled(),true);
    };
    await page.goto(app.url,{waitUntil:'domcontentloaded'});
    await noProject();
    assert.ok(detections>0);
    assert.deepEqual(seen,[]);assert.deepEqual(scans,[]);
    await input.fill('没有目标');await input.press('Enter');
    assert.equal(await input.inputValue(),'没有目标');await input.fill('');
    assert.equal((await api('select',{id:extra})).status,400);
    assert.equal((await api('send',{text:'不能发送'})).status,400);
    assert.equal(sent.length,0);
    await page.keyboard.press('Control+k');await count(4);
    for(const width of [320,390,530,690]){
      await page.setViewportSize({width,height:415});
      assert.equal(await get('#projects').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    }
    await search('erp');await count(1);await click('.pin-project');
    await get('.pin-project[aria-pressed=true]').waitFor();
    await page.reload({waitUntil:'domcontentloaded'});await noProject();await grid(4);
    assert.match(await get('.pick-project').first().textContent(),/ERP/);
    await click('[data-kind=pinned]');await count(1);
    await click('[data-kind=recent]');await count(0);
    await click('[data-kind=all]');await search('documents/chatgpt/示例');await count(1);
    await search('没有对应项目');await count(0);assert.match(await get('#projectGrid').textContent(),/没有匹配/);
    await page.keyboard.press('Escape');await count(4);
    await click('#addProject');await get('#addProject:enabled').waitFor();
    assert.equal(pickCount,1);assert.equal(seen.length,0);
    await fs.mkdir(folder('新增项目'));await click('#refreshProjects');await count(5);
    await page.keyboard.press('Escape');await noProject();
    assert.deepEqual(seen,[]);assert.deepEqual(scans,[]);
    console.log('OK · 无匹配时不默认选项目，搜索、置顶、筛选、刷新、取消添加均未触发扫描或发送');

    // Automatic switching can reuse idle read-only conversations, but a
    // missing target or an outstanding draft must never silently retarget it.
    await follow(A);
    assert.deepEqual(seen,[{cwd:folder(A),access:'read-only'}]);
    assert.deepEqual(scans,[folder(A)]);
    await submit('证明有无穷多个质数。');
    assert.equal(sent[0].effort,'high');assert.equal(sent[0].cwd,folder(A));
    await follow(B);
    assert.equal(await get('.question').count(),0);
    await follow(A);
    assert.equal(seen.length,2);
    await click('#history');await get('.message-body').filter({hasText:'已回答'}).waitFor();
    await input.fill('保留原项目草稿');
    for(const other of [null,B]) {
      desktop=other;await focus();
      await get('#hint').filter({hasText:other?'项目已变更':'未识别桌面项目'}).waitFor();
      assert.equal(await project(),A);
      assert.ok(await get('#send').isDisabled());await input.press('Enter');
      assert.equal(await input.inputValue(),'保留原项目草稿');
      assert.equal(sent.length,1);
    }
    await follow(A);await get('#send:enabled').waitFor();
    assert.equal(await input.inputValue(),'保留原项目草稿');
    desktop=B;await focus();await get('#connection[data-state=warn]').waitFor();
    await input.fill('');await ready(B);
    await submit('继续');assert.equal(sent[1].effort,'low');assert.equal(sent[1].cwd,folder(B));
    console.log('OK · 自动跟随项目，恢复只读对话，草稿或识别失效时暂停发送，桌面返回后恢复');

    await input.fill('模拟未完成');await click('#send');await get('#stop:enabled').waitFor();
    const check=page.waitForResponse(r=>r.url()===base.origin+'/active');
    desktop=C;await focus();await check;
    assert.ok(await get('#switchProject').isDisabled());
    assert.ok(await get('#follow').isDisabled());assert.equal(await project(),B);
    await input.fill('尚未提交');await input.press('Enter');
    assert.equal(sent.length,3);
    await click('#stop');await get('#connection[data-state=warn]').waitFor();
    assert.equal(await project(),B);assert.equal(await input.inputValue(),'尚未提交');
    assert.ok(await get('#send').isDisabled());
    await input.fill('');await ready(C);assert.equal(await get('#access').inputValue(),'read-only');
    console.log('OK · 忙时冻结项目和跟随开关，中断后保留草稿，清空草稿后恢复切换');

    await grid(5);await search(A);await get('#searchProjects').press('Enter');await ready(A);
    assert.equal(await get('#follow').getAttribute('aria-pressed'),'false');
    await get('#access').selectOption('workspace-write');
    await page.waitForFunction(()=>document.querySelector('#access').value==='workspace-write'&&!document.querySelector('#access').disabled);
    await submit('手选固定');
    assert.equal(sent.at(-1).cwd,folder(A));assert.equal(seen.at(-1).access,'workspace-write');
    await input.fill('待发送的草稿');
    await grid(5);await click('[data-kind=recent]');await count(1);
    await click('#switchProject');assert.equal(await input.inputValue(),'待发送的草稿');
    await grid(5);await open(B);await click('#dismiss');await click('#switchProject');
    assert.equal(await project(),A);assert.equal(await input.inputValue(),'待发送的草稿');
    const closedBeforeSwitch=closed.length;
    await grid(5);await open(B);await click('#confirm');await ready(B);
    assert.equal(await get('#access').inputValue(),'read-only');
    assert.equal(await get('.question').count(),0);assert.equal(await input.inputValue(),'');
    assert.ok(closed.slice(closedBeforeSwitch).includes(folder(A)));
    await grid(5);await click('#addProject');await ready(path.basename(extra));
    assert.equal(seen.at(-1).cwd,extra);assert.equal(sent.length,4);
    await grid(6);await click('[data-kind=recent]');await count(3);
    assert.equal((await catalog.list()).length,6);
    await click('#switchProject');await click('#follow');await ready(C);
    assert.equal(await get('#follow').getAttribute('aria-pressed'),'true');
    await click('#settings');await get('#method').selectOption('model');await click('#settings');
    await input.fill('选档中换项目');await click('#send');
    await get('.failed').filter({hasText:'未发送'}).waitFor();
    await get('#connection[data-state=warn]').waitFor();
    assert.equal(await project(),C);assert.equal(await input.inputValue(),'选档中换项目');
    assert.equal(sent.length,4);assert.ok(await get('#send').isDisabled());
    await click('#status');await click('#confirm');await ready(B);
    assert.equal(await input.inputValue(),'选档中换项目');
    assert.equal(sent.length,4);assert.equal(await get('#follow').getAttribute('aria-pressed'),'true');
    assert.deepEqual(errors,[]);
    console.log('OK · 手动固定、取消切换保留草稿、切换重置权限和上下文、添加和最近记录、重新跟随');
  } finally {
    app?.stop();await browser?.close();
    assert.equal(path.dirname(root),path.resolve(os.tmpdir()));
    assert.match(path.basename(root),/^picker-test-\w{6}$/);
    await fs.rm(root,{force:true,recursive:true,maxRetries:4});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
