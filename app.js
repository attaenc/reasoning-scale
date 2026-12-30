(() => {
'use strict';

const $ = id => document.getElementById(id);
const all = sel => [...document.querySelectorAll(sel)];
const glyphs = {
  shield:'M12 2 4 5v6c0 5 3 9 8 11 5-2 8-6 8-11V5Z M8.5 12l2.4 2.4 4.8-5',
  history:'M3 4v5h5 M3.4 9a9 9 0 1 1 .6 7 M12 7v5l3.7 2.2',
  help:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M9 9a3 3 0 0 1 6 0c0 2.4-3 2.4-3 4.4 M12 17h.01',
  plus:'M5 12h14M12 5v14', close:'m6 6 12 12M6 18 18 6',
  message:'M8 19l-5 2 1-4a9 9 0 1 1 4 2Z M8 10h8 M8 14h5',
  folder:'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  folderPlus:'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z M12 10v7M8.5 13.5h7',
  dice:'M3 6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z M7.5 7.5h.2M12 12h.2M16.5 16.5h.2M7.5 16.5h.2M16.5 7.5h.2',
  down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14 M10 10v7M14 10v7',
  layers:'m12 3 10 5-10 5L2 8Z M2 12l10 5 10-5 M2 16l10 5 10-5',
  sliders:'M3 7h4m4 0h10M3 17h10m4 0h4 M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  alert:'m10.3 4.5-8 14A1.7 1.7 0 0 0 4 21h16a1.7 1.7 0 0 0 1.7-2.5l-8-14a2 2 0 0 0-3.4 0Z M12 9v5 M12 17.5h.01',
  bolt:'M13.5 2 4 14h7l-.5 8L20 10h-7Z',
  scale:'M12 3v18 M6 21h12M3 7l9-2 9 2 M5 7 2 15q3 4 6 0L5 7Zm14 0-3 8q3 4 6 0l-3-8Z',
  target:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 12h.01',
  gauge:'M3 18a10 10 0 1 1 18 0H3Z M12 14l5-5 M6.5 12h.3 M9.2 8.3l.2.3 M13.8 7.6l-.1.3',
  chart:'M4 20V11h3v9H4Zm6.5 0V5h3v15h-3Zm6.5 0V8h3v12h-3Z',
  info:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M12 11v5 M12 7.5h.01',
  light:'M9 17v-.7c0-2.3-3.5-3.1-3.5-7a6.5 6.5 0 1 1 13 0c0 3.9-3.5 4.7-3.5 7v.7H9Z M10 21h4 M12 17v-5l2-2m-2 2-2-2',
  copy:'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2',
  check:'m5 12 5 5 9-10',
  tick:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M8 12l2.7 2.7 5.4-5.4',
  translate:'M2 5h12m-6 0V2M5 8c.8 3 3 5.5 6 7 M12 5c-1 6-5 10-9 12 M12 21l5-12 5 12M14 17h6',
  code:'m7 6-6 6 6 6M17 6l6 6-6 6m-3-15-4 18',
  globe:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M2.5 12h19M12 2.5c-6 4-6 15 0 19 6-4 6-15 0-19Z'
};
const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+glyphs[key]+'"/></svg>';
all('[data-icon]').forEach(el => { el.outerHTML = icon(el.dataset.icon); });
const element = (tag, content, className) => {
  const el = document.createElement(tag);
  if (content != null) el.textContent = content;
  if (className) el.className = className;
  return el;
};
function button(label, callback, className) {
  const b = element('button', label, className);
  b.onclick = callback;
  return b;
}

const levels = [
  { name:'轻量', code:'low', color:'#b1e7d7', desc:'简单问答、翻译和局部修改。', guide:'直接给出所需结果，核对后停止，不延伸到无关背景。' },
  { name:'标准', code:'medium', color:'#5ec9ab', desc:'日常分析、常规编程和分步任务。', guide:'按必要步骤完成，简要说明关键依据并核对结果。' },
  { name:'深度', code:'high', color:'#109a7b', desc:'多因素分析、复杂排查或严谨推导。', guide:'拆分关键问题，区分事实和假设，给出可复核的依据与验证方法。' },
  { name:'极高', code:'xhigh', color:'#075649', desc:'多系统耦合，且需同时满足多项严格条件的难题。', guide:'分阶段比较可行方案，重点检验关键假设、反例和失败路径。给出取舍与验收条件。' }
];
const examples = [
  ['translate','英文翻译','question','把“明天下午三点开项目会，请准时参加”翻译成英文，语气自然。'],
  ['code','编写数据处理脚本','question','用 Python 写一个脚本，合并文件夹里的 CSV 文件，按邮箱去重并保留最新记录。'],
  ['layers','排查重复扣款','question','排查电商系统中偶发的重复扣款问题。需要分析订单服务、支付回调和消息队列之间的时序，找出并发下的根因，给出修复方案和回归测试用例。'],
  ['globe','跨地域数据库迁移','project','设计跨地域的分布式数据库在线迁移方案。涉及 12 个微服务，要求零停机、数据强一致，需证明切换过程的正确性，分析网络分区与并发写入风险，给出灰度、回滚和故障演练方案。'],
  ['help','需求不明确的项目','project','帮我优化一下这个项目。'],
  ['history','查证最新信息','question','今天人民币兑美元的汇率是多少？请注明数据来源和更新时间。']
];
const statuses = { ready:'可直接开始', verify:'需要核验', clarify:'先补充信息' };
const priorities = {speed:'速度优先', balanced:'均衡', quality:'质量优先'};
function stopRule(data) {
  if (data.status === 'clarify') return '先用轻量档澄清需求。等目标和材料齐全后，再评估正式任务。';
  if (data.signals.some(s => ['时效信息','需要来源'].includes(s))) return '如果找不到可靠来源，就注明无法核实。不要反复推演缺失的事实。';
  return [
    '完成指定操作并核对一次即可。只有出现新的限制或需要比较方案时，再考虑标准档。',
    '示例和验收条件都通过后即可停止。若问题仍可复现，带上失败证据再用深度档排查。',
    '关键结论有证据、验证通过后即可停止。只有多项约束仍然冲突时，才考虑极高档。',
    '只在关键决策和冲突验证环节使用极高档，资料整理和结果汇总可回到标准档。'
  ][data.level - 1];
}
const empty = scope => ({scope, text:'', options:{}, priority:'balanced', context:null, sample:false});
const drafts = { question:empty('question'), project:empty('project') };
let state = drafts.question;
let result = null;
let scanId = 0, scanning = false, timer;
const task = $('task'), modal = $('modal'), modalBody = $('modalBody');
const past = [];

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { $('toast').hidden = true; }, 2400);
}

// Four equally spaced bands represent discrete effort settings, not probabilities.
function drawDial() {
  const point = (a, r) => {
    const rad = a * Math.PI / 180;
    return (160 - r * Math.cos(rad)).toFixed(3) + ' ' + (159 - r * Math.sin(rad)).toFixed(3);
  };
  let marks = '';
  levels.forEach(({name, color, desc}, i) => {
    const a = i * 45 + 1, b = (i+1) * 45 - 1;
    marks += '<path class="band" fill="' + color + '" d="M'+point(a,145)+' A145 145 0 0 1 '+point(b,145)+' L'+point(b,119)+' A119 119 0 0 0 '+point(a,119)+'Z" stroke="'+color+'" stroke-linejoin="round" stroke-width="2.4"/>';
    const label = element('span');
    label.title = desc;
    const square = element('b');
    square.style.backgroundColor = color;
    label.append(square, name);
    $('legend').append(label);
  });
  for (let i=0;i<=48;i++) {
    const major = i % 6 === 0;
    marks += '<path d="M'+point(i*3.75,110)+' L'+point(i*3.75,major?100:105)+'" stroke="'+(major?'#92aba5':'#c3d1cd')+'" stroke-width="'+(major?'1.65':'1.15')+'" stroke-linecap="round"/>';
  }
  marks += '<g id="knob"><circle cx="28" cy="159" r="14" fill="#144139" opacity=".14"/><circle cx="28" cy="159" r="11.5" fill="#173c36" stroke="white" stroke-width="4.5"/></g>';
  $('meter').innerHTML = marks;
  for (const label of ['推理难度','约束数量','依赖范围','出错影响']) {
    const row = element('div',null,'dimension');
    const track = element('div',null,'track');
    track.append(element('div',null,'fill'));
    row.append(element('span',label),track,element('span','—'));
    $('dimensions').append(row);
  }
}
function renderResult(data) {
  result = data;
  const index = data ? data.level - 1 : -1;
  const level = levels[index];
  const preliminary = data?.status === 'clarify';
  $('result').classList.toggle('pending', !data);
  $('detailsButton').hidden = !data;
  $('levelName').textContent = level?.name ?? '待评估';
  $('levelCode').textContent = level ? (preliminary?'预估 · ':'') + level.code.toUpperCase() : '等待开始';
  $('headline').textContent = data?.headline ?? '填写任务描述后，点击“开始评估”。';
  all('.band').forEach((path, i) => {
    path.style.fill = path.style.stroke = data ? levels[i].color : '#e1ebe9';
  });
  all('.legend span').forEach((el, i) => el.classList.toggle('selected',i === index));
  $('knob').style.visibility = data ? 'visible' : 'hidden';
  $('knob').style.transform = 'rotate('+(data ? index * 45 + 22.5 : 0)+'deg)';
  all('.dimension').forEach((row,i) => {
    const d = data?.dimensions[i];
    row.title = d?.note ?? '';
    if (d) row.firstElementChild.textContent = d.label;
    const bar = row.querySelector('.fill');
    bar.style.width = (d?.value ?? 0) + '%';
    const band = d?.value < 25 ? 0 : d?.value < 50 ? 1 : d?.value < 75 ? 2 : 3;
    bar.style.backgroundColor = ['#84cebb','#57bda4','#2aa488','#13896f'][band];
    row.lastElementChild.textContent = d ? ['低','较低','中等','高'][band] : '—';
  });
  $('advice').hidden = !data;
  if (!data) return;
  $('status').textContent = statuses[data.status];
  $('status').dataset.status = data.status;
  $('budget').textContent = stopRule(data);
  $('checks').replaceChildren();
  for (const check of data.checks) {
    const item = element('div',null,'check');
    item.innerHTML = icon('tick');
    item.append(element('span',check));
    $('checks').append(item);
  }
  const phases = $('phases');
  phases.hidden = state.scope !== 'project' || preliminary;
  phases.replaceChildren();
  if (!phases.hidden) {
    // Allocate the main budget to the core problem only.
    const review = data.status === 'verify' ? Math.max(2, Math.min(3, data.level)) : Math.min(2, data.level);
    for (const [name, rank] of [['梳理需求',Math.min(2,data.level)],['核心任务',data.level],['结果复核',review]]) {
      const item = element('span',name);
      item.append(element('strong', levels[rank - 1].name));
      phases.append(item);
    }
  }
}

// Drafts and history stay in memory. A scan stores counts only, never File objects.
function counter() {
  $('sampleNote').textContent = state.sample ? '示例任务' : '';
  $('counter').textContent = task.value.length.toLocaleString('zh-CN') + ' / 24,000';
  $('clearButton').disabled = !task.value;
  $('fieldError').hidden = true;
}
function fieldError(text) {
  $('fieldError').textContent = text;
  $('fieldError').hidden = false;
}
function renderContext() {
  const ctx = state.context;
  $('projectSection').hidden = state.scope !== 'project';
  $('chooseFolder').hidden = !!ctx || scanning;
  $('scanBox').hidden = !ctx && !scanning;
  $('runButton').disabled = scanning;
  $('scanName').textContent = ctx?.name ?? '正在本机分析…';
  $('scanDetails').textContent = ctx
    ? [ctx.summary, ctx.languages.slice(0,4).join(' / '), ctx.truncated ? '仅统计前 50,000 个条目' : ''].filter(Boolean).join(' · ')
    : '';
}
function setControls() {
  all('[data-scope]').forEach(b => b.setAttribute('aria-pressed', b.dataset.scope === state.scope));
  all('[data-priority]').forEach(b => b.setAttribute('aria-pressed', b.dataset.priority === state.priority));
  all('[data-flag]').forEach(b => {
    const on = !!state.options[b.dataset.flag];
    b.setAttribute('aria-pressed', on);
    b.dataset.glyph ??= b.querySelector('svg').outerHTML;
    b.querySelector('svg').outerHTML = on ? icon('check') : b.dataset.glyph;
  });
}
function switchDraft(next, assessed = false) {
  scanId++;
  $('files').value = '';
  scanning = false;
  state = next;
  drafts[next.scope] = state;
  task.value = next.text;
  task.scrollTop = 0;
  $('taskLabel').textContent = next.scope === 'question' ? '任务描述' : '项目目标与本次任务';
  task.placeholder = next.scope === 'question' ? '输入你想让 AI 完成的任务，可以补充目标、限制和验收标准…'
    : '说明项目背景、这次要做的改动和限制。非代码项目也可以直接描述…';
  counter();
  setControls();
  renderContext();
  if (assessed || state.assessed) evaluate(false);
  else renderResult(null);
}
function invalidate() {
  state.assessed = false;
  if (result) renderResult(null);
}
function newTask() {
  drafts.question = empty('question');
  drafts.project = empty('project');
  switchDraft(drafts.question);
  task.focus();
}
function evaluate(explicit = true) {
  if (scanning) return;
  if (!state.text.trim() && !state.context) {
    task.focus();
    fieldError(state.scope === 'question' ? '请先输入任务描述，或从右上方选择一个示例。' : '请描述本次任务，或选择含源码的项目文件夹。');
    return;
  }
  state.assessed = true;
  const data = window.ReasoningEngine.analyze(state);
  renderResult(data);
  if (explicit) {
    const snapshot = {...state, options:{...state.options}};
    const signature = JSON.stringify(snapshot);
    const prior = past.findIndex(entry => entry.signature === signature);
    if (prior >= 0) past.splice(prior,1);
    past.unshift({snapshot, signature, level:data.level, time:new Date(), preliminary:data.status==='clarify'});
    past.length = Math.min(20, past.length);
    if (matchMedia('(max-width:900px)').matches) {
      $('result').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
    } else {
      toast((data.status === 'clarify' ? '初步建议' : '建议') + levels[data.level-1].name + '推理 · ' + statuses[data.status]);
    }
  }
}
$('runButton').onclick = () => evaluate();
$('clearButton').onclick = () => {
  task.value = state.text = '';
  state.sample = false;
  counter();
  invalidate();
  task.focus();
};
$('newButton').onclick = newTask;
task.oninput = () => {
  state.text = task.value;
  state.sample = false;
  counter();
  invalidate();
};
// Make the demonstration prompt easy to replace in a single paste.
task.onfocus = () => { if (state.sample) task.select(); };
task.addEventListener('paste', event => {
  const text = event.clipboardData?.getData('text/plain');
  if (text && task.value.length - task.selectionEnd + task.selectionStart + text.length > task.maxLength) {
    event.preventDefault();
    fieldError('粘贴后超过 24,000 字符，已保留现有内容。请精简后重试。');
  }
});
all('[data-scope]').forEach(b => {
  b.onclick = () => { if (b.dataset.scope !== state.scope) switchDraft(drafts[b.dataset.scope]); };
});
all('[data-flag],[data-priority]').forEach(b => {
  b.onclick = () => {
    const flag = b.dataset.flag;
    if (flag) state.options[flag] = !state.options[flag];
    else state.priority = b.dataset.priority;
    setControls();
    if (result) evaluate(false);
  };
});
$('chooseFolder').onclick = () => $('files').click();
$('removeFolder').onclick = () => {
  scanId++;
  scanning = false;
  state.context = null;
  $('files').value = '';
  renderContext();
  invalidate();
};
$('files').onchange = async event => {
  const selection = event.target.files;
  if (!selection.length || state.scope !== 'project') return;
  // Keep a bounded snapshot. Clearing a live FileList releases browser access
  // to unused files without interfering with in-flight reads in this job.
  const selected = Array.prototype.slice.call(selection, 0, window.ProjectScanner.MAX_ENTRIES);
  selected.length = selection.length;
  event.target.value = '';
  const job = ++scanId;
  $('fieldError').hidden = true;
  scanning = true;
  renderContext();
  invalidate();
  try {
    const summary = await window.ProjectScanner.scan(selected, n => {
      if (job === scanId) $('scanDetails').textContent = Math.round(n*100) + '%';
    });
    if (job !== scanId) return;
    if (!summary.files) fieldError('没有识别到源码。可更换目录，或直接按上方的项目描述评估。');
    else state.context = summary;
  } catch (_) {
    if (job === scanId) fieldError('目录读取失败。请尝试较小的目录，或直接填写项目描述。');
  } finally {
    if (job === scanId) {
      $('files').value = '';
      scanning = false;
      renderContext();
    }
  }
};
function showExample(i) {
  const [,,scope,text] = examples[i];
  switchDraft({...empty(scope), text, sample:true}, true);
}
function menu(show) {
  $('exampleMenu').hidden = !show;
  $('exampleButton').setAttribute('aria-expanded',show);
}
examples.forEach(([glyph,label], i) => {
  const b = button(label, () => { menu(false); showExample(i); $('exampleButton').focus(); });
  b.insertAdjacentHTML('afterbegin',icon(glyph));
  $('exampleMenu').append(b);
});
$('exampleButton').onclick = () => menu($('exampleMenu').hidden);
document.addEventListener('click', ev => { if (!ev.target.closest('.menu-wrap')) menu(false); });
document.addEventListener('focusin', ev => { if (!ev.target.closest('.menu-wrap')) menu(false); });
document.addEventListener('keydown', ev => {
  if (modal.open || ev.isComposing) return;
  if (ev.key === 'Escape' && !$('exampleMenu').hidden) { menu(false); $('exampleButton').focus(); }
  if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); evaluate(); }
});
if (/Mac/.test(navigator.platform)) document.querySelector('kbd').textContent = '⌘ ↵';

function openDialog(title, nodes, buttons = []) {
  $('modalTitle').textContent = title;
  modalBody.replaceChildren(...nodes);
  $('modalButtons').replaceChildren(...buttons);
  $('modalButtons').hidden = !buttons.length;
  if (!modal.open) modal.showModal();
  modalBody.scrollTop = 0;
}
$('closeDialog').onclick = () => modal.close();
modal.onclick = ev => {
  if (ev.target !== modal) return;
  const r = modal.getBoundingClientRect();
  if (ev.clientX < r.left || ev.clientY < r.top || ev.clientX > r.right || ev.clientY > r.bottom) modal.close();
};

function list(entries) {
  const ul = element('ul');
  for (const entry of entries) ul.append(element('li',entry));
  return ul;
}
const title = t => element('h3',t);
const para = t => element('p',t);
const privacy = () => [
  title('离线分析'),
  para('评估只在本机执行，不调用大模型，也不会把输入或文件发到服务器。推理档位需要你在所用的模型中选择。'),
  title('项目文件'),
  para('选择文件夹时，浏览器可能显示“上传”确认框。这会授权本地页面读取所选文件。工具按文件路径识别语言、测试和模块，并读取部分源码统计非空行，不能确认代码逻辑或测试是否通过。'),
  para('按路径跳过常见依赖、隐藏目录和疑似凭据文件。最多检查 50,000 个条目，读取 512 个源码文件，每个不超过 512 KiB，累计不超过 12 MiB。抽样时只报告实际读到的行数。'),
  title('评估历史'),
  para('仅在当前页面内存中保留最近 20 条手动评估的任务、选项和目录统计。不会保留项目文件内容。刷新或关闭页面即可清空。复制的内容会进入系统剪贴板。')
];
$('privacyButton').onclick = () => openDialog('本地运行与隐私',privacy());
function rules() {
  return [
    title('四个维度如何影响结果'),
    para('推理难度占 42%，约束数量占 24%，依赖范围占 20%，出错影响占 14%。按任务意图识别所需操作，重复词语不会重复加分。目录规模只辅助判断依赖范围。'),
    para('速度优先减 6 分，质量优先加 6 分，均衡不调整。简单任务限制上限，高影响或复杂任务保留最低档位。极高只用于多项难点叠加的任务。'),
    para('最终推荐分低于 25 为轻量，25–49 为标准，50–79 为深度，80 以上为极高。分值是规则估计，无法预测正确率、算力消耗或幻觉概率。')
  ];
}
$('guideButton').onclick = () => {
  const bands = levels.map(l => {
    const line = element('div',null,'level-line');
    line.append(element('b',l.name + ' · ' + l.code),element('span',l.desc));
    return line;
  });
  openDialog('使用指南',[
    title('先评估具体任务'),
    para('用自己的描述替换示例，写明要做什么、有哪些限制、怎样算完成。项目可直接填写背景，也可选择代码文件夹。点击“开始评估”或按 Ctrl + Enter，修改补充条件或偏好可即时对比。'),
    title('选择推理档位'), ...bands,
    para('英文档位是本工具的参考映射。使用时请核对模型支持的选项。先用够用的档位，只有在验证失败、出现矛盾或新约束时才考虑升级。'),
    title('如何减少无依据的回答'),
    para('显示“先补充信息”时，档位只是初步估计。先澄清问题，补齐材料再评估。显示“需要核验”时，应查证来源或做实际测试，增加推理量无法弥补证据缺口。'),
    ...rules(), ...privacy()
  ]);
};
$('metricHelp').onclick = () => openDialog('复杂度分析方法',rules());
$('detailsButton').onclick = () => {
  if (!result) return;
  const level = levels[result.level-1], box = element('div',null,'rule-summary');
  const label = result.status==='clarify'?'初步估计为':'建议使用';
  box.append(element('b',label+level.name+'推理 · '+result.score+' 分'),priorities[state.priority]+' · '+statuses[result.status]);
  const items = [box, title('判断依据'), list(result.reasons),
    title('分项信号'),list(result.dimensions.map(d => d.label+'（'+d.value+'/100）'+d.note+'。'))];
  if (state.context) items.push(title('项目统计'),para(state.context.summary+'。模块数按清单和目录估算。未验证实际依赖或测试结果。'));
  openDialog('评估依据', [...items,...rules()]);
};

function historyDialog() {
  const nodes = [para(past.length ? '点击记录恢复任务和当时的选项。当前页面最多保留 20 条，刷新后清空。' : '还没有评估记录。点击“开始评估”后，任务会保留在这里，直到刷新或关闭页面。')];
  for (const {snapshot, level, time, preliminary} of past) {
    const b = button('', () => {
      switchDraft({...snapshot, options:{...snapshot.options}}, true);
      modal.close();
    }, 'history-item');
    const content = element('div');
    content.append(para(snapshot.text.trim() || snapshot.context?.name), element('small',[
      snapshot.scope === 'question' ? '单个问题' : '项目评估', priorities[snapshot.priority], time.toLocaleTimeString('zh-CN',{hour12:false})].join(' · ')));
    b.append(content, element('strong',(preliminary?'预估 · ':'')+levels[level-1].name));
    nodes.push(b);
  }
  const clear = button('清空记录', () => {
    openDialog('清空评估历史', [para('确认删除当前页面的全部评估记录？当前任务仍会保留。')], [
      button('返回',historyDialog,'secondary'),button('确认清空',() => { past.length=0; historyDialog(); },'primary')
    ]);
  }, 'secondary');
  openDialog('评估历史', nodes, past.length ? [clear] : []);
}
$('historyButton').onclick = historyDialog;

function makePrompt() {
  const level = levels[result.level-1];
  const inputs = [state.text.trim() || '我想处理一个本地代码项目，尚未明确具体任务。'];
  if (state.context) inputs.push('项目概况（仅统计）\n'+state.context.summary+'。主要语言为 '+state.context.languages.slice(0,4).join('、')+'。尚未附上源码。');
  if (result.status === 'clarify') {
    const missing = result.checks[0].includes('原文') ? '需要我提供的原文、文件或最小示例' : '尚不明确的目标、限制或完成标准';
    inputs.push('请先指出'+missing+'。仅向我追问影响结论的关键问题，最多三项。材料不足时请等待我补充，不要自行假定。');
  } else {
    const notes = [level.guide];
    if (result.level !== 1 || result.status === 'verify') notes.push(...result.checks);
    if (result.status === 'verify') notes.push('无法核实的结论请标明不确定性。不要编造引用、数据或未执行的测试结果。');
    if (state.options.missingInfo || state.context) notes.push('如缺少必要的文件或输入，请先向我索取。');
    inputs.push(notes.join('\n'));
  }
  return inputs.join('\n\n');
}
$('promptButton').onclick = () => {
  if (!result) return;
  const text = element('textarea');
  text.id = 'promptText';
  text.setAttribute('aria-label','可编辑的执行提示词');
  text.value = makePrompt();
  const meta = element('p', result.status==='clarify'
    ? '先发送以下问题补齐信息，再重新评估档位。'
    : '建议在模型中手动选择'+levels[result.level-1].name+'档。可编辑以下文字后复制。', 'prompt-meta');
  const copy = button('复制提示词', async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text.value);
      ok = true;
    } catch (_) {
      text.focus(); text.select();
      try { ok = document.execCommand('copy'); } catch (_) { /* Manual copy remains available. */ }
    }
    if (ok) {
      modal.close();
      toast('提示词已复制');
    } else {
      meta.textContent = '浏览器限制了自动复制。已选中文字，请按 Ctrl + C 或长按复制。';
    }
  },'primary');
  text.oninput = () => { copy.disabled = !text.value.trim(); };
  openDialog('执行提示词',[meta,text],[button('关闭',()=>modal.close(),'secondary'),copy]);
};
drawDial();
showExample(2);
})();
