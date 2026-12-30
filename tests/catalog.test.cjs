'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {createCatalog}=require('../codex/catalog.cjs');
let DatabaseSync;
try { ({DatabaseSync}=require('node:sqlite')); } catch {}

function fixture(t) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'scale-catalog-'));
  t.after(()=>{
    assert.equal(path.dirname(base),path.resolve(os.tmpdir()));
    assert.match(path.basename(base),/^scale-catalog-\w{6}$/);
    fs.rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  });
  const mkdir=(...parts)=>{
    const p=path.join(...parts);
    fs.mkdirSync(p,{recursive:true});
    return p;
  };
  const home=mkdir(base,'演示用户 #1');
  const codexHome=mkdir(home,'.codex');
  const documents=mkdir(home,'Documents','ChatGPT');
  const storeDir=path.join(base,'preferences');
  const db=path.join(codexHome,'.codex-global-state.sqlite');
  let time=1700000000000;
  const options={home,storeDir,now:()=>++time};
  return {base,mkdir,home,codexHome,documents,storeDir,db,options,catalog:createCatalog(options)};
}

test('Codex names and paths only, merged with direct folders, real junctions, no side effects', {skip:!DatabaseSync},async t=>{
  const {base,mkdir,home,codexHome,documents,storeDir,db,catalog}=fixture(t);
  const local=mkdir(documents,'工程 A');
  const external=mkdir(base,'另一个位置');
  const duplicate=path.join(documents,'别名');
  fs.symlinkSync(external,duplicate,process.platform==='win32'?'junction':'dir');
  mkdir(documents,'B','child');
  mkdir(documents,'.hidden');
  mkdir(documents,'工程 A.migration-verified-20261224');
  fs.writeFileSync(path.join(documents,'not-a-project.txt'),'');
  const sql=new DatabaseSync(db);
  sql.exec('CREATE TABLE settings (scope TEXT, key TEXT, value TEXT)');
  const write=sql.prepare("INSERT INTO settings VALUES('global',?,?)");
  write.run('other',JSON.stringify({hidden:{name:'PRIVATE',rootPaths:[base]}}));
  write.run('local-projects',JSON.stringify({
    local:{name:'自定义名称',rootPaths:[local],metadata:'PRIVATE'},
    remote:{name:'云端',rootPaths:[]},
    alias:{name:'路径别名',rootPaths:[duplicate,external]},
    invalid:{name:'无效',rootPaths:[home,base,path.parse(home).root,codexHome,path.join(base,'missing')]}
  }));
  sql.close();
  const before=fs.readFileSync(db);
  const rows=await catalog.list();
  assert.equal(rows.length,3);
  assert.equal(rows.find(x=>x.path===local).name,'自定义名称');
  assert.equal(rows.find(x=>x.path===external).name,'路径别名');
  assert.deepEqual(rows.map(x=>x.source),['codex','codex','folder']);
  assert.ok(rows.every(r=>!r.pinned && !r.lastUsed));
  assert.doesNotMatch(JSON.stringify(rows),/PRIVATE|child|migration-verified|云端/);
  assert.deepEqual(fs.readFileSync(db),before);
  assert.deepEqual(fs.readdirSync(codexHome),['.codex-global-state.sqlite']);
  assert.equal(fs.existsSync(storeDir),false);
});

test('fallback is one level deep and refresh notices new folders without SQLite',async t=>{
  const {mkdir,documents,db,catalog}=fixture(t);
  assert.deepEqual(await catalog.list(),[]);
  assert.ok(!fs.existsSync(db));
  fs.writeFileSync(db,'not a valid database');
  mkdir(documents,'新建项目','src');
  assert.deepEqual((await catalog.list()).map(r=>r.name),['新建项目']);
  mkdir(documents,'第二项');
  assert.equal((await catalog.list()).length,2);
});

test('pins outrank recency; manual paths and timestamps survive a new instance',async t=>{
  const {mkdir,documents,base,catalog,options,storeDir}=fixture(t);
  const a=mkdir(documents,'A'), b=mkdir(documents,'B'), c=mkdir(base,'C');
  const [first,second]=await catalog.list();
  assert.equal((await catalog.add(a)).source,'folder');
  await catalog.pin(first.id,true);
  const manual=await catalog.add(c);
  assert.equal(manual.source,'manual');
  await catalog.select(second.id);
  let list=await createCatalog(options).list();
  assert.deepEqual(list.map(r=>r.path),[a,b,c]);
  assert.ok(list[0].pinned);
  assert.ok(list[1].lastUsed>list[2].lastUsed);
  await catalog.pin(first.id,false);
  list=await createCatalog(options).list();
  assert.deepEqual(list.map(r=>r.path),[b,c,a]);
  assert.deepEqual(fs.readdirSync(storeDir),['project-catalog.json']);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(storeDir,'project-catalog.json')))[0]).sort(),['lastUsed','path','pinned']);
});

test('stale selections and nonproject locations fail without adding records',async t=>{
  const {mkdir,base,home,codexHome,documents,catalog,storeDir}=fixture(t);
  const project=mkdir(documents,'待移动');
  const plain=path.join(documents,'plain.txt');
  fs.writeFileSync(plain,'');
  const [row]=await catalog.list();
  fs.renameSync(project,path.join(base,'moved'));
  await assert.rejects(catalog.select(row.id),/刷新/);
  await assert.rejects(catalog.pin(row.id,true),/刷新/);
  await assert.rejects(catalog.pin(row.id,'false'),/置顶/);
  for (const invalid of [null,'','../',path.parse(home).root,home,base,codexHome,plain,project,'//example.invalid/work']) {
    await assert.rejects(catalog.add(invalid),/项目文件夹/);
  }
  assert.equal(fs.existsSync(storeDir),false);
  assert.deepEqual(await catalog.list(),[]);
});

test('simultaneous add and pin actions retain both changes',async t=>{
  const {mkdir,base,documents,catalog}=fixture(t);
  mkdir(documents,'项目一');
  const [item]=await catalog.list();
  const other=mkdir(base,'项目二');
  await Promise.all([catalog.pin(item.id,true),catalog.add(other),catalog.select(item.id)]);
  const [a,b]=await catalog.list();
  assert.equal(a.pinned,true);
  assert.equal(a.id,item.id);
  assert.equal(b.path,other);
  assert.ok(a.lastUsed>b.lastUsed);
});
