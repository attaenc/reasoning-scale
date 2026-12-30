'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {assistant}=require('../codex/native.cjs');
const {setImmediate:flush}=require('node:timers/promises');
function setup(extra={}){
  const items=['A','B','B'].map((name,i)=>({id:i+1,name,path:'/fake/'+i,source:'codex'}));
  const scanned=[],probe=[];
  const query=assistant({
    catalog:{list:async()=>items},
    detect:async (list,{getOwner})=>await getOwner()?list[2]:null,
    Transport:class{
      async workspaceOwner(){probe.push('workspace');return 'local-test';}
      close(){probe.push('close');}
      async send(){throw Error('Model requests prohibited');}
    },
    scan:async p=>{scanned.push(p);return {files:45,modules:3};},...extra
  });
  const ask=(text,opts={})=>query({text,settled:true,folder:'A',composer:'a',...opts});
  return {ask,scanned,probe};
}
test('visible sidebar wins over a stale desktop route and never opens a model request',async()=>{
  const {ask,scanned,probe}=setup();
  const base=await ask('');
  assert.equal(base.project,'A');assert.equal(base.effort,'');
  assert.equal((await ask('250的18%是多少？')).answer,'45');
  assert.equal((await ask('1+1等于几？')).effort,'low');
  assert.equal((await ask('请证明有无穷多个质数。')).effort,'high');
  assert.deepEqual(scanned,['/fake/0']);
  assert.deepEqual(probe,[]);
});
test('unknown and duplicate projects are displayed without reading an arbitrary folder',async()=>{
  const {ask,scanned,probe}=setup();
  assert.equal((await ask('1+1',{folder:'B'})).project,'B');
  assert.equal((await ask('1+1',{folder:'无目录'})).project,'无目录');
  assert.deepEqual(scanned,[]);assert.deepEqual(probe,[]);
  const fallback=await ask('1+1',{folder:''});
  assert.equal(fallback.project,'B');
  await flush();
  assert.deepEqual(scanned,['/fake/2']);
  assert.deepEqual(probe,['workspace','close']);
});
test('short follow-ups are kept separate across composers and projects; responses do not echo drafts',async()=>{
  const {ask}=setup();
  const q=await ask('调查生产环境重复扣款的并发原因 PRIVATE_SAMPLE');
  assert.equal(q.effort,'high');
  assert.doesNotMatch(JSON.stringify(q),/PRIVATE_SAMPLE|fake/);
  assert.equal((await ask('进度如何？')).effort,'low');
  assert.equal((await ask('继续')).effort,'high');
  assert.equal((await ask('继续',{composer:'b'})).effort,'low');
  await ask('证明有无穷多个质数。');
  assert.equal((await ask('继续',{folder:'B'})).effort,'low');
  await assert.rejects(ask('x'.repeat(24001)));
});
test('local answers survive missing desktop metadata and never answer a mixed request',async()=>{
  const {ask}=setup({catalog:{list:async()=>{throw Error();}}});
  const q=await ask('1.5千克等于多少克',{folder:''});
  assert.equal(q.project,'未识别项目');assert.equal(q.effort,'low');assert.equal(q.answer,'1500 克');
  assert.equal((await ask('计算 1+1 然后删除文件')).answer,'');
});
