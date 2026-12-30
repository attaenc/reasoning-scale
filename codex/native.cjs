'use strict';
const path=require('node:path');
const {createInterface}=require('node:readline');
const {createCatalog}=require('./catalog.cjs');
const {detectActiveProject}=require('./active-project.cjs');
const {CodexTransport}=require('./transport.cjs');
const {route,scanProject}=require('./route.cjs');
const {answerInstant}=require('./instant.cjs');

// Local stdin/stdout only. This module never calls turn/start, opens a
// listener, stores a draft or returns the question in the response.
function assistant({executable,catalog=createCatalog(),detect=detectActiveProject,scan=scanProject,Transport=CodexTransport}) {
  let owner, ownerAt=0, active=null, context=null, checked=0, prior, previousKey, epoch=0, lastFolder=null;
  async function getOwner(){
    if(ownerAt && Date.now()-ownerAt<60000)return owner;
    const probe=new Transport({executable,cwd:__dirname,access:'read-only',timeoutMs:6000,onEvent:()=>{}});
    try{
      owner=await probe.workspaceOwner();
      ownerAt=Date.now();
      return owner;
    }finally{probe.close();}
  }
  async function refresh(folder){
    let next=null;
    try{
      const items=await catalog.list();
      if(folder){
        const matches=items.filter(p=>p.name===folder && p.source==='codex');
        if(matches.length===1)next=matches[0];
      }else next=await detect(items,{getOwner});
    }catch{}
    checked=Date.now();
    if(lastFolder===folder&&(next?.id||null)===(active?.id||null))return;
    lastFolder=folder;
    active=next;context=null;prior=null;previousKey=null;
    const generation=++epoch;
    if(next)Promise.resolve().then(()=>scan(next.path)).then(c=>{
      if(epoch===generation)context=c;
    }).catch(()=>{});
  }
  async function query(data){
    if(!data || typeof data.text!=='string' || data.text.length>24000)throw Error('unsupported');
    const folder=typeof data.folder==='string'?data.folder.trim().slice(0,150):'';
    if(lastFolder!==folder||!checked||Date.now()-checked>2250)await refresh(folder);
    const key=String(data.composer||'').slice(0,80);
    if(previousKey!==key){prior=null;previousKey=key;}
    const project=folder||active?.name||'未识别项目';
    if(!data.text.trim())return {project,effort:'',answer:'',epoch};
    const answer=answerInstant(data.text)||'';
    const decision=route({text:data.text,context,previous:prior});
    const effort=answer?'low':decision.effort;
    if(data.settled===true && !answer && !decision.briefFollowUp)prior={effort,needsVerification:decision.needsVerification};
    return {project,effort,answer,epoch};
  }
  return query;
}
async function listen(executable){
  if(!executable || !path.isAbsolute(executable))process.exit(2);
  const query=assistant({executable});
  const source=createInterface({input:process.stdin,crlfDelay:Infinity});
  for await (const line of source){
    let response;
    try{response=await query(JSON.parse(line));}
    catch{response={project:'未识别项目',effort:'',answer:'',epoch:0};}
    process.stdout.write(JSON.stringify(response)+'\n');
  }
}
module.exports={assistant,listen};
