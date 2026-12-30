(() => {
'use strict';
const $=id=>document.getElementById(id);
const icons={
  folder:'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  down:'m6 9 6 6 6-6',link:'m10 14 4-4 M9 7l2-2a5 5 0 0 1 7 7l-2 2M15 17l-2 2a5 5 0 0 1-7-7l2-2',
  chat:'M4 5h16v12H9l-5 4V5Z M8 9h8M8 13h5',new:'M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M17 3l4 4-10 10H7v-4Z',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4 M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  pin:'M14.5 3 21 9.5l-3.2.6-4.3 5.2-.6 4.1-8.3-8.3 4.1-.6 5.2-4.3zM8.8 15.2 3 21',
  min:'M5 12h14',close:'M5.5 5.5l13 13M5.5 18.5l13-13',plus:'M4 12h16M12 4v16',
  gauge:'M3 18a10 10 0 1 1 18 0H3Z M12 14l5-5 M6.5 12h.3 M9.2 8.3l.2.3 M13.8 7.6l-.1.3',
  shield:'M12 2 4 5v6c0 5 3 9 8 11 5-2 8-6 8-11V5Z M8.5 12l2.4 2.4 4.8-5',
  up:'M12 20V4m-7 7 7-7 7 7',stop:'M6 6h12v12H6Z',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  refresh:'M20 9a8.5 8.5 0 0 0-15-3L3 9m0-5v5h5M4 15a8.5 8.5 0 0 0 15 3l2-3m0 5v-5h-5',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3'
};
const icon=key=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="'+icons[key]+'"/></svg>';
document.querySelectorAll('[data-i]').forEach(i=>{i.outerHTML=icon(i.dataset.i);});
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const bridge=window.chrome?.webview;
if(bridge) document.body.classList.add('native');
const post=msg=>bridge?.postMessage(msg);
const input=$('input'), search=$('searchProjects'), names={low:'轻量',medium:'标准',high:'深度',xhigh:'极高',max:'Max',ultra:'Ultra'};
const sizes={compact:144,projects:342,preferences:341,conversation:388,approval:316,notice:215};
const sessionKey='scale-popup';
let token=location.hash.slice(1);
try {
  if(token) sessionStorage.setItem(sessionKey,token);
  else token=sessionStorage.getItem(sessionKey);
} catch {}
if(location.hash)history.replaceState(null,'','/');
let state=null,online=false,opened=false,manual=false,target=null,identified=false;
let view='compact',tiles=[],filter='all',switching=false,detecting=false,sending=false;
let preview=null,previewTimer,revision=0,toastTimer,confirmTask,priorView,readFrame;
let prompts={},waitingToShow=false;
const current=()=>state?.turns.at(-1);
const busy=()=>!!(state?.busy||sending||switching);
const ready=()=>online&&state?.connection==='ready';
const same=p=>!!state&&p?.path===state.project.cwd;
const outOfSync=()=>!manual&&(!identified||!same(target));
const expanded=()=>view!=='compact';
const hasDraft=()=>!!input.value.trim();
function toast(text){
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},3300);
}
async function call(name,data={}) {
  const r=await fetch('/'+name,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({...data,sessionId:state?.sessionId}),cache:'no-store',redirect:'error'});
  if(!r.ok)throw Error((await r.json()).error||'本机连接异常。');
  return name==='stream'?r.body:r.json();
}
function safely(p){p.catch(e=>toast(e.message));}
function setView(next) {
  if(state?.approvals.length&&next!=='notice')next='approval';
  view=next;
  $('popup').dataset.view=view;
  for(const [k,id] of Object.entries({projects:'projects',preferences:'preferences',conversation:'conversation',approval:'approval',notice:'noticePanel'}))$(id).hidden=k!==view;
  $('composer').hidden=!['compact','conversation'].includes(view);
  $('history').setAttribute('aria-expanded',view==='conversation');
  $('settings').setAttribute('aria-expanded',view==='preferences');
  $('switchProject').setAttribute('aria-expanded',view==='projects');
  post('resize:'+sizes[view]);
  if(view==='projects')search.focus();
  else if(!$('composer').hidden) input.focus({preventScroll:true});
  if(view==='conversation') requestAnimationFrame(()=>renderTurns(true));
  if(view==='preferences')preferences();
  if(view==='compact')void sync();
}
function confirmAction(description,label,fn) {
  priorView=view==='notice'?'compact':view;confirmTask=fn;
  $('explanation').textContent=description;$('confirm').textContent=label;
  setView('notice');
}
$('dismiss').onclick=()=>setView(priorView);
$('confirm').onclick=()=>{const fn=confirmTask;confirmTask=null;if(fn)fn();};
$('grip').onpointerdown=e=>{if(e.button===0&&!e.target.closest('button'))post('drag');};
$('pinWin').onclick=()=>{
  const checked=$('pinWin').getAttribute('aria-pressed')!=='true';
  $('pinWin').setAttribute('aria-pressed',checked);post(checked?'pin:on':'pin:off');
};
$('minimize').onclick=()=>post('minimize');
$('close').onclick=()=>{
  const exit=async()=>{
    if(state?.busy)await Promise.race([call('interrupt').catch(()=>{}),new Promise(r=>setTimeout(r,750))]);
    if(bridge)post('close');else window.close();
  };
  if(busy()||hasDraft())confirmAction('关闭浮窗将中断当前任务并清空未发送的草稿。','确认关闭',exit);
  else exit();
};
$('history').onclick=()=>setView(view==='conversation'?'compact':'conversation');
$('settings').onclick=()=>setView(view==='preferences'?'compact':'preferences');
function clearDraft(){clearTimeout(previewTimer);input.value='';$('override').value='auto';preview=null;revision++;}
$('new').onclick=()=>{
  const run=()=>{clearDraft();setView('compact');safely(call('new',{access:'read-only'}));};
  if(hasDraft()||state?.turns.length)confirmAction('新对话将清空当前浮窗内容，重新以只读方式连接该项目。','新建对话',run);else run();
};
$('access').onchange=()=>safely(call('new',{access:$('access').value}));
$('stop').onclick=()=>safely(call('interrupt'));
for (const id of ['deny','accept'])$(id).onclick=()=>{
  if(state?.approvals[0])safely(call('approve',{id:state.approvals[0].id,accept:id==='accept'}));
};
document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){
    if(view==='notice')$('dismiss').click();
    else if(view==='projects'&&search.value){search.value='';drawGrid();}
    else if(expanded())setView('compact');
    else post('minimize');
  }
  if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('switchProject').click();}
});
async function copy(text) {
  try {await navigator.clipboard.writeText(text);}
  catch {
    const temp=node('textarea');temp.value=text;document.body.append(temp);temp.select();
    let copied=false;try{copied=document.execCommand('copy');}catch{}
    temp.remove();
    if(!copied){toast('请选中文字后按 Ctrl+C 复制。');return;}
  }
  toast('已复制');
}
function preferences() {
  const useModel=$('method').value==='model';
  $('priority').disabled=useModel;
  $('methodHint').textContent=useModel?'先用默认模型额外请求一次，只取一位数字。失败时改用本地判断。手选、简短续做和问进度可跳过。':'本地选档不消耗模型 token。发送后由 Codex 按选定档位完成任务，计入账号用量。';
  const k=$('template').value;
  $('promptText').value=prompts[k]||'';
  $('templateHint').textContent=k==='single'?'可复制到任意对话，用来控制分析深浅。浮窗通过运行参数实际切换强度。':
    k==='router'?'单独用低档调用。1、2、3、4 依次对应 low、medium、high、xhigh。':'调用方先设置所选档位，再发送这段提示词和原始问题。';
  $('about').textContent=[state?.model,state?.project.summary,state?.project.cwd||'仅跟随 Codex 桌面上能唯一匹配本地目录的项目。'].filter(Boolean).join(' · ');
}
$('template').onchange=preferences;
$('method').onchange=()=>{preferences();updateDraft();};
$('copyPrompt').onclick=()=>copy($('promptText').value);

function drawGrid() {
  const normalize=s=>s.normalize('NFKC').toLowerCase().replaceAll('\\','/');
  const words=normalize(search.value.trim()).split(/\s+/);
  const visible=tiles.filter(p=>(filter==='all'||(filter==='recent'?p.lastUsed:p.pinned))&&words.every(w=>normalize(p.name+' '+p.path).includes(w)));
  if(filter==='recent')visible.sort((a,b)=>b.lastUsed-a.lastUsed);
  for(const b of document.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(filter===b.dataset.kind));
  $('detected').textContent=target?'桌面项目 · '+target.name:'未识别桌面项目';
  const grid=$('projectGrid');
  grid.replaceChildren();
  for(const p of visible){
    const row=node('div',null,'project-tile'+(same(p)?' active':''));
    const pick=node('button',null,'pick-project'),pin=node('button',null,'pin-project');
    pick.innerHTML=icon('folder');pick.title=p.path;
    pick.append(node('b',p.name),node('small',p.path));
    if(same(p)||p.id===target?.id)pick.append(node('em',same(p)?'当前':'桌面'));
    pick.onclick=()=>choose(p);
    pin.innerHTML=icon('pin');pin.setAttribute('aria-pressed',String(p.pinned));
    pin.title=p.pinned?'取消置顶':'置顶';pin.setAttribute('aria-label',pin.title+' '+p.name);
    pin.onclick=()=>safely(call('pin',{id:p.id,pinned:!p.pinned}).then(r=>{tiles=r.items;drawGrid();}));
    row.append(pick,pin);grid.append(row);
  }
  if(!visible.length)grid.append(node('div',search.value.trim()?'没有匹配的项目':filter==='all'?'未发现本地项目，可点击“添加”':'这个列表暂时为空','empty'));
}
async function loadProjects(){
  const r=await call('projects');tiles=r.items;$('addProject').hidden=!r.canBrowse;drawGrid();
}
function choose(p) {
  if(busy())return;
  if(same(p)){manual=true;setView('compact');controls();return;}
  const run=()=>{void selectProject(p,false);};
  if(!state)return run();
  if(hasDraft()||state?.turns.length)confirmAction('打开「'+p.name+'」将开始新对话。'+(hasDraft()?'当前草稿将被清空。':'')+'手选项目将暂停自动跟随。','切换项目',run);
  else run();
}
async function selectProject(item,auto) {
  if(busy())return;
  const prior=state;
  clearTimeout(previewTimer);revision++;
  switching=true;controls();
  try {
    const result=await call('select',{id:item.id,follow:auto});
    if(!auto){
      manual=true;
      if(prior&&!result.unchanged)clearDraft();
    }
    if(!auto||view==='notice')setView('compact');
  }catch(e){
    if(!auto||view==='notice')toast(e.message);
    if(view==='notice')setView(auto?'compact':'projects');
  }
  finally{switching=false;controls();updateDraft();}
}
$('switchProject').onclick=()=>{
  if(view==='projects'){setView('compact');return;}
  search.value='';filter='all';setView('projects');safely(loadProjects());void sync(true);
};
$('refreshProjects').onclick=()=>{safely(loadProjects());void sync(true);};
$('addProject').onclick=async()=>{
  if(busy())return;
  $('addProject').disabled=true;
  try {const result=await call('browse');if(result.item){await loadProjects();choose(result.item);}}
  catch(e){toast(e.message);}
  finally{$('addProject').disabled=false;}
};
search.oninput=drawGrid;
search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('projectGrid').querySelector('.pick-project')?.click();};
document.querySelectorAll('[data-kind]').forEach(b=>{b.onclick=()=>{filter=b.dataset.kind;drawGrid();};});
$('follow').onclick=()=>{
  manual=!manual;
  if(!manual){identified=false;void sync(true);}
  controls();
  toast(manual?'已暂停跟随，固定当前项目':'自动跟随桌面项目');
};
async function sync(force=false) {
  if(!online||detecting||switching||(manual&&!force)||document.hidden)return;
  detecting=true;
  try {
    const {item}=await call('active');
    const changed=target?.id!==item?.id;
    target=item;identified=true;
    if(view==='projects'&&changed)drawGrid();
    if(!manual&&item&&!same(item)&&!busy()&&state?.connection!=='connecting'&&
        ['compact','conversation'].includes(view)&&!hasDraft())await selectProject(item,true);
  }catch{target=null;identified=true;}
  finally{detecting=false;controls();}
}
window.addEventListener('focus',()=>void sync());
document.addEventListener('visibilitychange',()=>void sync());
setInterval(()=>void sync(),2400);

function controls() {
  input.readOnly=switching || (sending && !state?.busy) || current()?.status==='judging';
  if (opened) {try {sessionStorage.setItem('fixed',manual?'1':'0');}catch{}}
  const canSend=ready()&&!busy()&&!outOfSync()&&hasDraft();
  $('send').disabled=!canSend;
  $('send').hidden=!!state?.busy;
  $('stop').hidden=!state?.busy;
  $('stop').disabled=!online||current()?.status==='starting';
  $('switchProject').disabled=busy()||state?.connection==='connecting';
  $('new').disabled=!ready()||busy()||outOfSync();
  $('override').disabled=!ready()||busy();
  $('access').disabled=!ready()||busy()||outOfSync()||!!state?.turns.length;
  $('permissions').title=state?.turns.length?'新对话可重新选择文件权限。':'可在第一次发送前设置文件权限';
  $('method').disabled=busy();
  $('follow').disabled=busy();
  $('follow').setAttribute('aria-pressed',String(!manual));
  $('follow').querySelector('span').textContent=manual?'已固定':outOfSync()&&identified?'待确认':'跟随中';
  $('follow').title=manual?'恢复自动跟随桌面项目':'暂停跟随，固定当前项目';
  $('project').textContent=state?.project.name||(!identified&&!manual?'识别项目…':'选择项目');
  $('switchProject').title=state?.project.cwd||'选择项目（Ctrl + K）';
  let text='',color=state?.connection||'waiting';
  if (!online) text=opened?'本机连接中断':'连接中…';
  else if (state?.busy)text=state.activity;
  else if (switching||state?.connection==='connecting')text='正在连接 Codex…';
  else if (!state)text=!identified&&!manual?'正在识别项目…':!manual&&target?'点击确认 · '+target.name:'请选择本地项目';
  else if (outOfSync()) {color='warn';text=!identified?'核对项目中…':target?'项目已变更 · 点击确认':'未识别桌面项目 · 点击选择';}
  else if (state.connection==='failed')text='连接失败 · 点击重试';
  else if (hasDraft()&&$('method').value==='model'&&$('override').value==='auto'&&!preview?.briefFollowUp)text=state.efforts.includes('low')?'先用 low 判档':'无 low 档 · 本地判断';
  else if (hasDraft()&&preview)text=preview.note;
  else if (current()?.status==='failed')text='本轮失败 · 查看回答';
  else if (current())text=(current().status==='interrupted'?'已停止':'本轮 '+names[current().route.effort])+' · '+current().route.effort;
  else text='已连接 · '+state.model;
  $('connection').dataset.state=color;
  $('hint').textContent=text;
  $('status').title=state?.error||preview?.note||current()?.route.note||text;
  const label=preview&&$('override').value==='auto'&&($('method').value==='local'||preview.briefFollowUp)?'自动 · '+names[preview.effort]:'自动推理';
  if($('override').options[0].textContent!==label)$('override').options[0].textContent=label;
}
$('status').onclick=()=>{
  if(!busy()&&outOfSync()&&identified&&target&&hasDraft()){
    const requested=target;
    return confirmAction('切换到桌面项目「'+requested.name+'」并保留草稿？确认后仍需手动发送。','带草稿切换',()=>void selectProject(requested,true));
  }
  if(!state||outOfSync())return $('switchProject').click();
  if(state.connection==='failed')return safely(call('new',{access:'read-only'}));
  if(current()&&!hasDraft())return $('history').click();
  setView('preferences');
};
const params=()=>({text:input.value,priority:$('method').value==='model'?'balanced':$('priority').value,method:$('method').value,override:$('override').value,follow:!manual});
function updateDraft() {
  const seq=++revision;
  clearTimeout(previewTimer);preview=null;controls();
  if(!hasDraft()){if(outOfSync())void sync();return;}
  if(!ready()||busy())return;
  previewTimer=setTimeout(async()=>{
    if(seq!==revision||busy()||!ready()||!hasDraft())return;
    try{const p=await call('preview',params());if(seq===revision){preview=p;controls();}}
    catch(e){if(seq===revision)$('hint').textContent=e.message;}
  },160);
}
input.oninput=updateDraft;
input.onpaste=e=>{
  const text=e.clipboardData?.getData('text/plain');
  if(text&&input.value.length-input.selectionEnd+input.selectionStart+text.length>input.maxLength){
    e.preventDefault();toast('粘贴后超过 24,000 个字符，请精简。');
  }
};
$('priority').onchange=$('override').onchange=updateDraft;
async function send() {
  if(!ready()||busy()||!hasDraft())return;
  if(outOfSync()){toast('请先确认项目，草稿未发送。');return;}
  const data=params();
  sending=true;waitingToShow=true;clearDraft();controls();
  try {await call('send',data);}
  catch(e){
    waitingToShow=false;
    if (!input.value)input.value=data.text;
    toast(e.message);void sync();
  } finally{sending=false;updateDraft();}
}
input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();safely(send());}
};
$('send').onclick=()=>safely(send());
function renderTurns(force=false) {
  const scroll=$('scroller'),chat=$('chat');
  const bottom=force||scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<50;
  const pieces=[];
  if(!state?.turns.length)pieces.push(node('p','还没有回答。发送问题后，可在这里查看本次对话。','empty'));
  for(const t of state?.turns||[]){
    const title=node('div',null,'title');
    const badge=t.status==='judging'?'正在判档':names[t.route.effort]+' · '+t.route.effort;
    const method=({model:'提示词选档',manual:'手动选择',local:'本地判断',inherited:'沿用上轮',fallback:'已回退本地'})[t.route.method];
    const desc=node('span',badge+(method&&t.status!=='judging'?'  /  '+method:''),'effort');
    desc.title=t.route.note;
    title.append(node('strong','Codex'),desc);
    const body=node('div',null,'message-body');
    const text=[...t.messages,t.draft].filter(Boolean).join('\n\n');
    if(text){
      const b=node('button','复制');
      b.insertAdjacentHTML('afterbegin',icon('copy'));b.onclick=()=>copy(text);title.append(b);
      text.split(/\x60\x60\x60/).forEach((piece,i)=>body.append(i%2?node('pre',piece.replace(/^[a-z0-9_+.#-]*\r?\n/i,'')):document.createTextNode(piece)));
    }
    if(t.error||t.status==='interrupted'){
      body.append(node('div',t.error||'本轮已停止。','failed'));
      const retry=node('button','重填问题');
      retry.onclick=()=>{if(!hasDraft()){input.value=t.text;updateDraft();input.focus();}else toast('请先处理输入栏的草稿。');};
      title.append(retry);
    }else if(!text)body.textContent=t.status==='completed'?'本轮已结束。':state.activity;
    pieces.push(node('div',t.text,'question'),title,body);
  }
  chat.replaceChildren(...pieces);
  if(bottom)scroll.scrollTop=scroll.scrollHeight;
}
function displayAnswer() {
  if(waitingToShow){waitingToShow=false;if(view==='compact')setView('conversation');}
  if(view==='conversation'&&!readFrame)readFrame=requestAnimationFrame(()=>{readFrame=null;renderTurns();});
}
function receive(e) {
  if(e.type==='init'){
    if(!opened){manual=!!e.manual;try{if(sessionStorage.getItem('fixed')!=null)manual=sessionStorage.getItem('fixed')==='1';}catch{}}
    prompts=e.prompts;$('addProject').hidden=!e.canBrowse;
    if(view==='preferences')preferences();
    online=true;opened=true;return;
  }
  if(e.type==='choose'){controls();void sync(true);return;}
  if(e.type==='state'){
    const before=state,changed=state?.sessionId!==e.state.sessionId;
    state=e.state;
    if(changed){
      waitingToShow=false;
      $('access').value=state.access;
      $('override').value='auto';
      $('chat').replaceChildren();
      if(view!=='compact')setView('compact');
    }
    if(state.efforts.join()!==$('override').dataset.choices){
      $('override').replaceChildren(new Option('自动推理','auto'));
      for(const effort of state.efforts)$('override').add(new Option(names[effort]+' · '+effort,effort));
      $('override').dataset.choices=state.efforts.join();
    }
    $('access').value=state.access;
    if(state.approvals.length) {
      $('request').textContent=state.approvals[0].description;
      setView('approval');
    }else if(view==='approval')setView('conversation');
    if(before?.busy&&!state.busy&&!changed){
      if(current()?.notSent){
        if(!hasDraft())input.value=current().text;
        identified=false;void sync();
      }
      displayAnswer();
    }
    if(view==='conversation')renderTurns();
    if(state.connection==='failed'&&before?.connection!=='failed')toast(state.error);
    if(!before&&!manual)void sync();
    if(view==='preferences')preferences();
    updateDraft();return;
  }
  if(e.type==='activity'&&state){state.activity=e.text;controls();return;}
  const t=current();
  if(!t)return;
  if(e.type==='delta')t.draft+=e.text;
  else if(e.type==='message'){t.messages.push(e.text||t.draft);t.draft='';}
  else return;
  displayAnswer();
}
async function connect() {
  try{
    if(!token)throw Error();
    const reader=(await call('stream')).pipeThrough(new TextDecoderStream()).getReader();
    let rest='';
    while(true){
      const {done,value}=await reader.read();if(done)break;
      const lines=(rest+value).split('\n');rest=lines.pop();
      for(const line of lines)if(line)receive(JSON.parse(line));
    }
  }catch{}
  online=false;controls();
  if(opened)setTimeout(connect,1800);else toast('本机连接已过期，请重新启动浮窗。');
}
controls();input.focus();connect();
})();
