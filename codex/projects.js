'use strict';
window.createProjectPicker = function({call, toast, state, hasDraft, help}) {
  const $=id=>document.getElementById(id);
  const grid=$('projectGrid'),status=$('projectStatus'),search=$('searchProjects'),add=$('addProject');
  const icons={
    back:'M20 12H4m7-7-7 7 7 7',
    switch:'M3 7h17l-4-4M21 17H4l4 4',
    search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
    clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
    refresh:'M20 9a8.5 8.5 0 0 0-15-3L3 9m0-5v5h5M4 15a8.5 8.5 0 0 0 15 3l2-3m0 5v-5h-5',
    arrow:'M5 12h14m-6-6 6 6-6 6',
    help:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M9 9a3 3 0 0 1 6 0c0 2.4-3 2.4-3 4.4M12 17h.01',
    pin:'M14.5 3 21 9.5l-3.2.6-4.3 5.2-.6 4.1-8.3-8.3 4.1-.6 5.2-4.3zM8.8 15.2 3 21',
    plus:'M5 12h14M12 5v14'
  };
  const symbol=name=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>';
  document.querySelectorAll('[data-symbol]').forEach(n=>{n.outerHTML=symbol(n.dataset.symbol);});
  const palette=[['#269974','#5cc8a5'],['#427eca','#79aef4'],['#c18a2a','#edbc5f'],['#7764bb','#ab99e9'],['#278eae','#67bad1'],['#c97559','#eb9c81']];
  function folder(color) {
    const [dark,light]=palette[color%palette.length];
    return '<svg class="folder-mark" aria-hidden="true" viewBox="0 0 52 42"><path fill="'+dark+'" d="M2 7a5 5 0 0 1 5-5h12a5 5 0 0 1 3 1l6 5h16a5 5 0 0 1 5 5v21a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5Z"/><rect x="7" y="11" width="37" height="20" rx="3" fill="white" opacity=".87"/><path fill="'+light+'" d="m1.6 19 .9 16a5 5 0 0 0 5 5h37a5 5 0 0 0 5-5l1.4-16a4.2 4.2 0 0 0-4.3-4.6H6a4.3 4.3 0 0 0-4.4 4.6Z"/><path fill="#fff" opacity=".1" d="m1.6 19 .9 16a5 5 0 0 0 5 5h13l19-25.6H6a4.3 4.3 0 0 0-4.4 4.6Z"/></svg>';
  }
  const node=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;};
  let items=[],kind='all',loading=false,canBrowse=false,ready=false,busy=false;
  const colors=new Map();
  const filters=[...document.querySelectorAll('#filters button')];
  const visible=()=>document.body.classList.contains('choosing');
  const normalize=s=>s.normalize('NFKC').toLowerCase().replaceAll('\\','/');
  function relative(ms) {
    const minutes=Math.max(0,Math.floor((Date.now()-ms)/60000));
    if (minutes<1) return '刚刚打开';
    if (minutes<60) return minutes+' 分钟前';
    if (minutes<1440) return Math.floor(minutes/60)+' 小时前';
    if (minutes<10080) return Math.floor(minutes/1440)+' 天前';
    return new Date(ms).toLocaleDateString('zh-CN');
  }
  const isCurrent=p=>state()?.project.cwd===p.path;
  function tile(p) {
    const card=node('article','project-tile'+(isCurrent(p)?' active':''));
    const button=node('button','pick-project'),pin=node('button','pin-project');
    button.title=p.path;
    button.setAttribute('aria-label','打开 '+p.name+'，'+p.path);
    if(!colors.has(p.id))colors.set(p.id,colors.size);
    button.innerHTML=folder(colors.get(p.id));
    const title=node('span','title');
    title.append(node('b','',p.name));
    if (isCurrent(p)) title.append(node('em','','当前项目'));
    const foot=node('span','project-foot');
    foot.append(node('span','source',({codex:'Codex 项目',folder:'本地文件夹',manual:'手动添加'})[p.source]||'本地项目'));
    if (p.lastUsed) {
      const ago=node('span','when',relative(p.lastUsed));
      ago.title=new Date(p.lastUsed).toLocaleString('zh-CN');
      foot.append(ago);
    }
    foot.insertAdjacentHTML('beforeend',symbol('arrow'));
    button.append(title,node('span','project-path',p.path),foot);
    button.onclick=()=>choose(p);
    pin.innerHTML=symbol('pin');
    pin.title=p.pinned?'取消置顶':'置顶项目';
    pin.setAttribute('aria-label',pin.title+' '+p.name);
    pin.setAttribute('aria-pressed',String(p.pinned));
    pin.onclick=async()=>{
      if(busy||loading)return;
      busy=true;
      try {
        ({items}=await call('pin',{id:p.id,pinned:!p.pinned}));
        render();
        toast(p.pinned?'已取消置顶':'已置顶 '+p.name);
      }catch(e){toast(e.message);}
      finally{busy=false;}
    };
    card.append(button,pin);return card;
  }
  function matches(){
    const words=normalize(search.value.trim()).split(/\s+/);
    const list=items.filter(p=>(kind==='all'||(kind==='pinned'?p.pinned:p.lastUsed>0))&&
        words.every(w=>normalize(p.name+' '+p.path).includes(w)));
    if (kind==='recent') list.sort((a,b)=>b.lastUsed-a.lastUsed);
    return list;
  }
  function render() {
    if (!ready)return;
    const list=matches();
    filters.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===kind)));
    $('countProjects').textContent=items.length;
    status.textContent=list.length?'':search.value.trim()?'没有匹配的项目，请检查名称、路径或切换到全部项目。':
      kind==='recent'?'打开过的项目会按时间出现在这里。':kind==='pinned'?'点击项目卡片右上角的图钉，即可将常用项目置顶。':'没有发现可用的本地项目，请添加项目文件夹。';
    grid.replaceChildren(...list.map(tile));
    add.hidden=!canBrowse;
    if (canBrowse) grid.append(add);
  }
  function showChat() {
    document.body.classList.remove('choosing');
    document.title=(state()?.project.name||'推理刻度')+' · Codex 自动版';
    $('input').focus({preventScroll:true});
  }
  async function load() {
    if (loading||busy)return;
    loading=true;
    const refresh=$('refreshProjects');
    refresh.classList.add('working');refresh.disabled=true;
    try {
      ({items,canBrowse}=await call('projects'));
      ready=true;render();
    }catch(e){status.textContent='无法获取项目列表。'+e.message;}
    finally{loading=false;refresh.classList.remove('working');refresh.disabled=false;}
  }
  function show() {
    document.body.classList.add('choosing');$('sidebar').classList.remove('open');
    $('backChat').hidden=!state();
    document.title='选择项目 · 推理刻度';
    search.value='';kind='all';$('chooser').scrollTop=0;
    load();
  }
  function confirmSwitch(p) {
    const box=$('switchDialog');
    $('switchDescription').textContent='将打开「'+p.name+'」并开始新的只读对话。已保存的 Codex 历史会保留。'+(hasDraft()?'\n\n当前未发送的草稿会被清空。':'');
    return new Promise(resolve=>{
      $('cancelSwitch').onclick=()=>box.close('cancel');
      $('openSwitch').onclick=()=>box.close('open');
      box.returnValue='';
      box.onclose=()=>resolve(box.returnValue==='open');
      box.showModal();
    });
  }
  async function choose(p) {
    if (!p||busy||loading)return;
    if (isCurrent(p)) {showChat();return;}
    busy=true;
    try {
      if ((state()?.turns.length||hasDraft()) && !(await confirmSwitch(p)))return;
      status.textContent='正在打开「'+p.name+'」…';
      const result=await call('select',{id:p.id});
      if(result.unchanged)showChat();
    } catch(e){status.textContent=e.message;}
    finally{busy=false;}
  }
  add.onclick=async()=>{
    if (busy||loading)return;
    busy=true;add.disabled=true;
    status.textContent='请在 Windows 窗口中选择要添加的文件夹。';
    let item;
    try {
      ({item}=await call('browse'));
      if (item) {search.value='';kind='all';items=[item,...items.filter(p=>p.id!==item.id)];}
      render();
    }catch(e){status.textContent=e.message;}
    finally{busy=false;add.disabled=false;}
    if(item)await choose(item);
  };
  $('refreshProjects').onclick=load;
  $('switchProject').onclick=show;
  $('backChat').onclick=()=>{if(!busy&&state())showChat();};
  $('projectHelp').onclick=()=>help('项目来源',
    '这里显示 Codex 桌面版登记的本机项目、文档中 ChatGPT 文件夹下的一级项目和你手动添加的文件夹。仅存在于云端、没有本地路径的项目不会出现。\n\n搜索支持名称和路径。点击图钉可置顶，最近使用只记录在自动版中打开过的项目。置顶、路径和打开时间保存在本机，不会改变 Codex 的项目设置。\n\n若列表里没有需要的项目，可刷新列表或点击“添加项目”。选择后才会读取项目统计并连接 Codex。');
  filters.forEach(b=>b.onclick=()=>{kind=b.dataset.kind;render();});
  search.oninput=render;
  search.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229)choose(matches()[0]);
  };
  document.addEventListener('keydown',e=>{
    if (!visible()||document.querySelector('dialog[open]'))return;
    if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();search.focus();search.select();}
    if (e.key==='Escape'&&!search.value&&state()&&!busy)showChat();
  });
  return {show,showChat,visible,failed(message){status.textContent=message;}};
};
