'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {detectActiveProject}=require('../codex/active-project.cjs');
let DatabaseSync;
try { ({DatabaseSync}=require('node:sqlite')); } catch {}
const cloudId='g-p-'+'8'.repeat(32);

function setup(t) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'project-follow-'));
  const codexHome=path.join(base,'桌面 #1');
  const folderA=path.join(base,'程序甲'), folderB=path.join(base,'程序乙');
  const alias=path.join(base,'别名');
  for (const folder of [codexHome,folderA,folderB]) fs.mkdirSync(folder);
  fs.symlinkSync(folderB,alias,process.platform==='win32'?'junction':'dir');
  const file=path.join(codexHome,'.codex-global-state.sqlite');
  const db=new DatabaseSync(file);
  t.after(()=>{
    db.close();
    assert.equal(path.dirname(base),path.resolve(os.tmpdir()));
    assert.match(path.basename(base),/^project-follow-\w{6}$/);
    fs.rmSync(base,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  });
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY,value TEXT)');
  const stmt=db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)');
  const put=(key,value)=>stmt.run(key,JSON.stringify(value));
  const show=(route,rest={})=>put('desktop-last-route-v1',{route,...rest});
  const roots=[{id:'a',rootPaths:[folderA]},{id:'b',rootPaths:[alias],chatGptBacking:{projectId:cloudId}}];
  put('local-projects',roots);
  put('thread-project-assignments',{
    first:{projectId:'a',projectKind:'local'},second:{projectId:'b',projectKind:'local'}
  });
  put('new-task-project-by-computer',{local:'a'});
  const items=[{id:'A',path:folderA,lastUsed:Date.now()},{id:'B',path:folderB,lastUsed:0}];
  const read=()=>detectActiveProject(items,{codexHome});
  return {db,file,items,codexHome,read,roots,put,show};
}
const run=(name,fn)=>test(name,{skip:!DatabaseSync},fn);

run('poll current desktop route and resolve a linked project through a junction; preserve store',async t=>{
  const {file,codexHome,items,read,show}=setup(t);
  show('/local/first');
  assert.equal(await read(),items[0]);
  show('/local/second',{row:{sidebarThreadLocationId:'chatgpt-linked-project:'+cloudId}});
  const before=fs.readFileSync(file);
  assert.equal(await read(),items[1]);
  assert.deepEqual(fs.readFileSync(file),before);
  assert.deepEqual(fs.readdirSync(codexHome),[path.basename(file)]);
  show('/local/first?tab=1');
  assert.equal(await read(),items[0]);
});

run('mapped chat, explicit project and local-path home routes',async t=>{
  const {items,read,show}=setup(t);
  show('/chatgpt/c/attached',{row:{sidebarThreadLocationId:'chatgpt-linked-project:'+cloudId}});
  assert.equal(await read(),items[1]);
  show('/project/a');
  assert.equal(await read(),items[0]);
  show('/projects',{projectId:'b'});
  assert.equal(await read(),items[1]);
  show('/project',{projectPath:items[0].path});
  assert.equal(await read(),items[0]);
  show('/g/'+cloudId+'-demo/project');
  assert.equal(await read(),items[1]);
});

run('unmapped, stale, remote, ambiguous or conflicting identifiers never select a recent project',async t=>{
  const {items,put,roots,read,show}=setup(t);
  for (const route of ['/','/settings','/local/unknown','/project/missing','/chatgpt/c/cloudonly']) {
    show(route);assert.equal(await read(),null);
  }
  show('/local/first',{row:{sidebarThreadLocationId:'chatgpt-linked-project:'+cloudId}});
  assert.equal(await read(),null);
  show('/local/first');
  put('thread-project-membership-host-ids',{first:'remote'});
  assert.equal(await read(),null);
  show('/project/b');
  put('local-projects',[roots[0],{...roots[1],rootPaths:items.map(p=>p.path)}]);
  assert.equal(await read(),null);
  put('local-projects',roots);
  items.pop();
  assert.equal(await read(),null);
});

run('active WAL returns no hint without changing the database, WAL or reader marks',async t=>{
  const {db,file,show,read}=setup(t);
  show('/local/first');
  db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0');
  show('/local/second');
  const snapshot=()=>['','-wal','-shm'].map(s=>fs.readFileSync(file+s));
  const before=snapshot();
  assert.equal(await read(),null);
  assert.deepEqual(snapshot(),before);
});

run('independent desktop accounts use their own local scope or pause on an ambiguous match',async t=>{
  const {db,items,codexHome,read}=setup(t);
  db.exec("ALTER TABLE settings RENAME TO old; CREATE TABLE settings(scope TEXT,key TEXT,value TEXT,PRIMARY KEY(scope,key)); INSERT INTO settings SELECT 'global',key,value FROM old");
  const insert=db.prepare("INSERT OR REPLACE INTO settings VALUES(?,?,?)");
  const owner=id=>JSON.stringify([id,'user','local']);
  const pick=id=>detectActiveProject(items,{codexHome,getOwner:async()=>owner(id)});
  for(const [id,route] of [['one','/local/first'],['two',{route:'/local/second'}]]){
    insert.run(id,'desktop-last-route-v1',JSON.stringify(route));
    insert.run(id,'settings-workspace-owner-v1',JSON.stringify({[owner(id)]:{}}));
  }
  assert.equal(await read(),null);
  assert.equal(await pick('one'),items[0]);
  assert.equal(await pick('two'),items[1]);
  assert.equal(await pick('missing'),null);
  insert.run('two','settings-workspace-owner-v1',JSON.stringify({[owner('one')]:{}}));
  assert.equal(await pick('one'),null);
});
