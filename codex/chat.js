'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const names={low:'轻量',medium:'标准',high:'深度',xhigh:'极高',max:'Max',ultra:'Ultra'};
  const input=$('input');
  const key='reasoning-scale-session';
  let token=location.hash.slice(1);
  try {
    if (token) sessionStorage.setItem(key,token);
    else token=sessionStorage.getItem(key);
  } catch {}
  if (location.hash) history.replaceState(null,'','/');
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  let state, online=false, sending=false, preview=null, previewTimer, notification, revision=0;
  const picker=window.createProjectPicker({call,toast,state:()=>state,hasDraft:()=>!!input.value.trim(),help:dialog});
  let currentText, rendered=[], frame;
  const label=e=>names[e]+' · '+e;
  const last=()=>state?.turns.at(-1);
  const usable=()=>online && state?.connection==='ready';
  const draft=()=>({text:input.value,priority:$('priority').value,override:$('override').value});
  function toast(message) {
    $('notice').textContent=message;
    $('notice').hidden=false;
    clearTimeout(notification);
    notification=setTimeout(()=>{$('notice').hidden=true;},4000);
  }
  async function call(action, data={}) {
    if (state) data={...data,sessionId:state.sessionId};
    const r=await fetch('/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(data),cache:'no-store',redirect:'error'});
    if (!r.ok) throw Error((await r.json()).error||'连接异常。');
    return action==='stream'?r.body:r.json();
  }
  function showEffort() {
    const d=state?.busy?last()?.route:input.value.trim()?preview:last()?.route;
    const e=d?.effort;
    $('effort').textContent=e?names[e]:'自动';
    $('code').textContent=e?e.toUpperCase():'AUTO';
    $('note').textContent=d?.note||'发送前根据问题和项目重新选档。';
    [...document.querySelectorAll('.bars i')].forEach((b,i)=>b.classList.toggle('lit',i<=Object.keys(names).indexOf(e)));
    $('hint').textContent=!usable()?'':state.busy?'执行中':input.value.trim()?(preview?'预计使用 '+label(preview.effort):'正在评估…'):'每轮重新评估';
    $('send').disabled=!usable()||!input.value.trim()||sending||state.busy;
  }
  function updateDraft() {
    const seq=++revision;
    clearTimeout(previewTimer);
    preview=null;
    showEffort();
    if (!usable() || state.busy || !input.value.trim()) return;
    previewTimer=setTimeout(async()=>{
      try {
        const d=await call('preview',draft());
        if (revision===seq) { preview=d; showEffort(); }
      } catch(e) {
        if (revision===seq) $('hint').textContent=e.message;
      }
    },170);
  }
  const nearEnd=()=>{const n=$('scroller');return n.scrollHeight-n.scrollTop-n.clientHeight<140;};
  function scroll() { const n=$('scroller'); n.scrollTop=n.scrollHeight; }
  function renderText(container,t) {
    const text=[...t.messages,t.draft].filter(Boolean).join('\n\n');
    const pieces=text.split(/\x60\x60\x60/);
    const children=pieces.map((part,i)=>i%2?el('pre',part.replace(/^[a-z0-9_+.#-]*\r?\n/i,'')):document.createTextNode(part));
    if (t.error||t.status==='interrupted') children.push(el('div',t.error||'已停止本轮。','failed'));
    if (!text&&t.status==='completed') children.push(el('p','本轮已结束。','meta'));
    container.replaceChildren(...children);
  }
  function showTurns() {
    const n=$('chat');
    const jump=state.turns.length!==rendered.length||nearEnd();
    const signature=t=>t.id||t.text;
    if (rendered.length>state.turns.length || rendered.some((v,i)=>v!==signature(state.turns[i]))) {
      n.replaceChildren();rendered=[];currentText=null;
    }
    for (const t of state.turns.slice(rendered.length)) {
      const q=el('div',t.text,'question'), answer=el('article',undefined,'answer'),top=el('div',undefined,'message-title');
      const image=el('img');image.src='/logo.svg';image.alt='';
      const badge=el('span',label(t.route.effort),'effort');badge.title=t.route.note;
      const copy=el('button','复制回答');
      const content=el('div',undefined,'message-body');
      copy.onclick=async()=>{
        try {await navigator.clipboard.writeText(content.innerText);toast('回答已复制');}
        catch {const range=document.createRange();range.selectNodeContents(content);const s=getSelection();s.removeAllRanges();s.addRange(range);toast('已选中回答，请按 Ctrl + C 复制。');}
      };
      top.append(image,el('b','Codex'),badge,copy);
      answer.append(top,content);
      renderText(content,t);
      currentText=content;
      n.append(q,answer);
      rendered.push(signature(t));
    }
    if (currentText&&last()) renderText(currentText,last());
    if (jump) scroll();
  }
  function showActivity(){
    $('activity').hidden=!state.busy;
    $('activity').textContent=state.approvals.length?'等待确认':state.activity;
  }
  function controls() {
    const busy=!!state?.busy;
    $('switchProject').disabled=!online||!state||busy||sending||state.connection==='connecting';
    $('switchProject').title=busy?'请先结束本轮任务。':'选择其他本地项目';
    $('new').disabled=!usable()||busy||sending;
    $('access').disabled=!usable()||busy||sending||!!state?.turns.length;
    $('accessNote').textContent=state?.turns.length?'新建对话可重新选择权限。':'首次发送前可切换权限。';
    $('override').disabled=!usable()||busy||sending;
    $('priority').disabled=busy||sending;
    $('send').hidden=busy;
    $('stop').hidden=!busy;
    $('stop').disabled=!online || last()?.status==='starting';
    $('connection').dataset.state=online&&state?state.connection:'offline';
    $('connection').textContent=!online?'连接中断':({ready:'已连接',failed:'未连接',connecting:'正在连接',waiting:'正在启动'})[state?.connection]||'请选择项目';
    showEffort();
  }
  function paint() {
    $('project').textContent=state.project.name;
    $('project').title=state.project.cwd;
    $('summary').textContent=state.project.summary;
    $('model').textContent=state.model||'Codex';
    $('access').value=state.access;
    const isError=state.connection==='failed';
    $('errorBox').hidden=!isError;
    $('error').textContent=state.error;
    $('samples').hidden=isError;
    $('welcome').hidden=state.turns.length>0;
    if (state.efforts.join()!==$('override').dataset.list) {
      $('override').replaceChildren(new Option('自动选档','auto'));
      for (const e of state.efforts) $('override').add(new Option(label(e),e));
      $('override').dataset.list=state.efforts.join();
    }
    $('approval').hidden=!state.approvals.length;
    $('request').textContent=state.approvals[0]?.description||'';
    controls();showActivity();showTurns();updateDraft();
  }
  function receive(event) {
    if (event.type==='choose') {online=true;picker.show();return;}
    if (event.type==='state') {
      online=true;
      const changed=state?.sessionId!==event.state.sessionId;
      if(changed) {
        input.value='';$('override').value='auto';
        $('chat').replaceChildren();rendered=[];currentText=null;
        for(const box of document.querySelectorAll('dialog[open]'))box.close('cancel');
      }
      state=event.state;
      if(changed)picker.showChat();
      paint();return;
    }
    if (event.type==='activity') {state.activity=event.text;showActivity();return;}
    const t=last();
    if (!t||!currentText) return;
    if (event.type==='delta') t.draft+=event.text;
    else if (event.type==='message') {t.messages.push(event.text||t.draft);t.draft='';}
    else return;
    if (!frame) frame=requestAnimationFrame(()=>{
      frame=null;
      if (!currentText||!last()) return;
      const jump=nearEnd();renderText(currentText,last());if(jump)scroll();
    });
  }
  async function connect() {
    try {
      if(!token) throw Error('请从自动版启动器打开。');
      const reader=(await call('stream')).pipeThrough(new TextDecoderStream()).getReader();
      let rest='';
      while(true) {
        const {done,value}=await reader.read();
        if (done) break;
        const lines=(rest+value).split('\n');rest=lines.pop();
        for (const line of lines) {if (line) receive(JSON.parse(line));}
      }
    } catch {}
    online=false;controls();
    if (!state) {
      picker.failed('本机连接已过期，请重新打开推理刻度 Codex 自动版。');
      if (token) setTimeout(connect,2500);
    } else setTimeout(connect,1500);
  }
  async function send() {
    if (!usable()||picker.visible()||sending||state.busy||!input.value.trim()) return;
    const params=draft();
    sending=true;
    input.value='';
    $('override').value='auto';
    controls();updateDraft();
    try { await call('send',params); }
    catch (e) {
      if (!input.value) input.value=params.text;
      toast(e.message||'发送状态未知，请核对对话后再试。');
    } finally { sending=false;controls();updateDraft();input.focus(); }
  }
  $('send').onclick=send;
  input.onkeydown=e=>{
    if (e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229) {e.preventDefault();send();}
  };
  input.onpaste=e=>{
    const text=e.clipboardData?.getData('text/plain');
    if(text&&input.value.length-input.selectionEnd+input.selectionStart+text.length>input.maxLength) {
      e.preventDefault();toast('内容超过 24,000 字符，请精简后再粘贴。');
    }
  };
  input.oninput=updateDraft;
  $('priority').onchange=$('override').onchange=updateDraft;
  document.querySelectorAll('#samples button').forEach(b=>{
    b.onclick=()=>{input.value=b.lastChild.textContent;input.focus();updateDraft();};
  });
  async function action(name,params) {
    try {await call(name,params);}
    catch(e){toast(e.message||'操作未完成。');}
  }
  $('stop').onclick=()=>action('interrupt');
  $('accept').onclick=()=>action('approve',{id:state.approvals[0]?.id,accept:true});
  $('deny').onclick=()=>action('approve',{id:state.approvals[0]?.id,accept:false});
  $('access').onchange=()=>action('new',{access:$('access').value});
  $('retry').onclick=()=>action('new',{access:'read-only'});
  function dialog(heading,details,confirm=false) {
    $('heading').textContent=heading;
    $('details').textContent=details;
    $('confirm').hidden=!confirm;
    $('dismiss').textContent=confirm?'取消':'关闭';
    $('dialog').showModal();
  }
  $('dismiss').onclick=()=>$('dialog').close();
  $('new').onclick=()=>{
    if (!state.turns.length&&!input.value) $('confirm').click();
    else dialog('新建对话','当前窗口会清空，下一次发送将开始新的 Codex 会话。已保存的 Codex 历史不会被删除。',true);
  };
  $('confirm').onclick=()=>{
    $('dialog').close();input.value='';$('override').value='auto';
    $('sidebar').classList.remove('open');action('new',{access:'read-only'});
  };
  $('guide').onclick=()=>dialog('使用说明与隐私',
    '选择项目后，本机统计源码文件和模块。输入时只在本机估算档位，按发送键才会把问题交给 Codex。\n\n自动档范围为 low、medium、high、xhigh。你可以手动指定某一轮，发送后恢复自动。每条回复显示实际提交的档位。短追问会参考前一项任务。资料不足时仍需核对来源。\n\n默认只读。如需编辑，在第一次发送前选择“可修改工作区”。请核对每次额外权限申请，拒绝不明操作。\n\n这是单独的 Codex 会话。Codex 能使用所选项目的上下文，联网处理请求、消耗用量并按本机设置记录历史。页面只显示最近 40 轮。关窗前请等待任务完成或点击停止。\n\n点击侧栏的“切换项目”即可返回项目列表。选择其他项目将开始新的只读对话。');
  $('menu').onclick=()=>$('sidebar').classList.toggle('open');
  document.addEventListener('pointerdown',ev=>{if(!ev.target.closest('aside,#menu'))$('sidebar').classList.remove('open');});
  window.addEventListener('beforeunload',e=>{if (state?.busy || input.value.trim()) {e.preventDefault();e.returnValue=true;}});
  connect();
})();
