/* Local heuristic for choosing an initial reasoning effort. Scores are not probabilities. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ReasoningEngine = api;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  const clamp = (value, min = 0, max = 100) => Math.min(max, Math.max(min, value));
  const matches = (rules, text) => rules.filter(([, re]) => re.test(text)).map(([name]) => name);
  const dimension = (key, label, value, note) => ({ key, label, value: clamp(Math.round(value)), note });

  // Count independent requirements once. Repeating a keyword or pasting a large file
  // must not, by itself, raise the effort level.
  const requirements = [
    ['可用性', /零停机|不停机|无停机|高可用|容灾|可用性|无中断|不中断|99\.9+%|zero[- ]downtime|without downtime|high availability|\bsla\b/],
    ['一致性', /一致性|强一致|幂等|不丢失|不重不漏|零丢失|不重复|原子性|exactly[- ]once|consistency|idempoten|no data loss|no duplicate/],
    ['性能', /延迟|吞吐|响应时间|峰值|耗时|性能|每秒|\b(?:p9[059]|qps|tps|latency|throughput|performance)\b|\d\s*ms\b/],
    ['兼容性', /兼容|旧版|跨平台|不(?:修改|改变|改动)|保持.{0,8}不变|compatib|cross-platform|without changing/],
    ['资源限制', /预算|成本|内存|算力|无依赖|不依赖|离线|禁止使用|不允许使用|budget|memory limit|no dependencies|offline/],
    ['权限与隐私', /授权|鉴权|权限|隐私|加密|审计|脱敏|合规|privacy|encryption|security|authorization|compliance/],
    ['故障恢复', /回滚|灰度|故障转移|降级|恢复策略|故障演练|断点续传|rollback|roll back|canary|failover|disaster recovery/],
    ['结果验证', /测试|验证|验收|校验|证明|对账|模拟故障|可复现|\b(?:tests?|testing|prove|verify|validate|proof|reproduce)\b/],
    ['并发条件', /高并发|并发|同时写|竞态|死锁|多线程|并行|concurren|race condition|deadlock|multi[- ]?thread/],
    ['边界情况', /边界条件|异常处理|网络分区|部分失败|网络故障|乱序|重试|超时|edge case|partition|retries|timeout|out of order/],
    ['交付格式', /字以[内下]|不超过|仅输出|只输出|表格|按.{0,8}格式|以内|at most|json only|in a table|under \d+ words/],
    ['时间限制', /截止日期|工作日内|[0-9一二三四五六七八九十两][天月周年]内|交付时间|工期|deadline|within \d+ (?:days|weeks|months)/],
    ['场景变化', /敏感性分析|情景分析|[种个]场景|多场景|多情景|不同假设|不同情景|sensitivity analysis|scenarios/],
    ['风险应对', /风险(?:控制|应对|评估|分析|管理)|应急预案|规避风险|risk (?:analysis|mitigation|management|assessment)/]
  ];

  const components = [
    ['前端', /前端|客户端|小程序|front[- ]?end|client app/],
    ['后端', /后端|服务端|接口|后臺|后台|\bapi\b|back[- ]?end/],
    ['存储', /数据库|缓存|存储|数据仓库|database|\b(?:sql|redis|mysql|postgres(?:ql)?|cache)\b/],
    ['消息', /队列|消息总线|事件流|消息系统|消息中间件|queue|kafka|message bus/],
    ['交易', /支付|结算|扣款|交易|payment|billing|charge[s ]/],
    ['订单', /订单|购物车|库存|order service|inventory|shopping cart/],
    ['身份', /登录|注册|认证|用户管理|单点登录|login|sign[- ]?in|oauth/],
    ['运维', /网关|负载均衡|容器集群|部署|gateway|load balancer|deployment|kubernetes/]
  ];

  const transform = /翻译|译成|译为|改成.{0,6}(?:英文|中文|英语|汉语)|英译中|中译英|改写|润色|纠错|错别字|错字|校对|摘录|概括|归纳总结|总结|摘要|缩写|提取|排版|转为大写|转为小写|重命名|换个说法|\b(?:translate|rewrite|summari[sz]e|rephrase|proofread|extract|rename|typos?|spelling)\b/;
  const investigation = /排查|追查|定位.{0,10}(?:故障|原因|问题|错误|异常|bug)|诊断|复现|根因|故障分析|分析.{0,10}(?:原因|时序)|原因是|什么原因|为何.{0,10}(?:失败|出错|异常)|debug|diagnose|troubleshoot|root cause|investigate|what.{0,16}(?:caus(?:ing|es|ed)|went wrong)|reason for/;
  const multifactor = /多(?:变量|因素|维度|目标|情景|场景|准则)|敏感性分析|情景分析|因果推断|动态规划|交互作用|多重约束|相互影响|效益.{0,8}风险|(?:分析|研究|评估).{0,30}[、,与和].{1,20}(?:对.{1,20}的影响|相互关系)|multi[- ]?(?:factor|variable|criteria|objective)|sensitivity analysis|scenario analysis|causal inference|interactions? between/;
  const scheduling = /调度|资源分配|路径规划|排程|排产|scheduling|resource allocation|route planning/;
  const geometry = /运动路径|运动学|轨迹|装配|机械|零部件|仿真|kinematics|assembly|trajectory/;
  const engineering = /软件|代码|程序|项目文件|日志|系统|故障|硬件|部署|机械|电路|模具|零件|工程|数据库|开发|开发者|网络|生产环境|脚本|模块|并发|性能测试|报错|服务端|前端|后端|应用|订单|扣款|服务间|接口|架构|运行时|\b(?:software|code|app|program|design file|system|script|service|database|production|debug|python|javascript|network|api|log|hardware|bug|failure)\b/;
  const tradeoff = /权衡|取舍|对比|比较|选型|优劣|评估|利弊|优缺点|比较分析|compare|trade[- ]?offs?|evaluate|pros and cons/;
  const construction = /实现|开发|创建|写(?:一|个|段|出|代码|脚本)|编写|做(?:一|个)|搭建|制作|设计|改造|重构|构建|合并|迁移|修复|优化|上线|部署|建模|\b(?:create|implement|write|develop|design|build|deploy|refactor|repair|fix|optimi[sz]e|migrate|plan|merge)\b/;
  const hardProof = /证明|推导|形式化|数学归纳法|证伪|求证|推演|严格论证|渐近复杂度|反例|最优解|最优性|可行性证明|\b(?:prove|proof|derive|derivation|disprove|counterexample|optimality|formal verification)\b/;
  const difficult = /分布式|死锁|竞态|并发写|网络分区|线性一致|时序|重复扣款|偶发|间歇性|数据丢失|内存泄漏|容错|跨地域|跨区域|零停机|不停机|多目标|组合优化|非线性|多变量|递归关系|distributed|deadlock|race condition|intermittent|sporadic|memory leak|double charge|duplicate charge|zero[- ]downtime|multi[- ]region|linearizab|nonlinear/;
  const coupled = /跨(?:系统|平台|端|模块|服务|地域|区域|机房|集群|团队|数据中心|库)|多(?:系统|端协同|模块|服务|区域|集群|团队)|微服务|分布式|服务间|全链路|端到端|全栈|系统集成|前后端|多方协作|cross[- ](?:system|service|region|module)|microservices?|distributed|multi[- ](?:system|region|service|module)|end[- ]to[- ]end|full[- ]stack|across .{1,30}(?:regions|systems|services|modules)/;

  function getIntent(input) {
    const raw = String(input ?? '').trim();
    // Bound work on very large pastes while retaining instructions after an excerpt.
    let text = (raw.length > 24000 ? raw.slice(0, 16000) + '\n' + raw.slice(-8000) : raw)
      .normalize('NFKC').toLowerCase();
    // A named file or URL after a colon does not supply the contents.
    const content = text.includes('.') || text.includes('://')
      ? text.replace(/https?:\/\/\S+|[^\s:,;!?“”「」'"]{1,256}\.(?:pdf|docx?|xlsx?|csv|txt|md|pptx?|zip|png|jpe?g|log|json|xml)\b/g, '') : text;
    const supplied = /(?:已(?:提供|给出)|already provided|is provided)/.test(content)
      || /[:\n][ \t]*[^\s。.!?]/.test(content) || content.includes('\x60\x60\x60') || /“[^“”]+”|「[^「」]+」|『[^『』]+』|"[^"\n]+"|‘[^‘’]+’/.test(content);
    const stripped = text
      .replace(/\x60{3}[\s\S]*?\x60{3}|“[^“”]*”|「[^「」]*」|『[^『』]*』|"[^"\n]*"|‘[^‘’]*’|\x60[^\x60\n]*\x60/g, ' ')
      .trim();
    if (stripped.replace(/[。！!？，,?.\s]/g, '')) text = stripped;
    // Ignore explicitly excluded work, except negative constraints such as "不能停机".
    text = text
      .replace(/(?:不需要|无需|不用|不要|别去|不涉及|不必|无需考虑|do not|don't|no need to|without)\s*(?:再|去)?(?:设计|分析|实现|考虑|讨论|展开|深入|编写|优化|验证|解释|推导|证明|排查|改造|修改|迁移|部署|design|implement|analy[sz]e|explain|prove|migrate|deploy)[^。.!?？！,\n;，；但]{0,48}/g, ' ')
      .replace(/(?:不涉及|不含|不考虑|不包括|不需要|无需|不用|不做|不必|排除|excluding|no need for)\s*[^。.!?？！,\n;，；但]{1,32}/g, ' ')
      .replace(/请?(?:深度|深入|仔细|认真|反复)思考|think (?:very |really )?(?:hard|deeply|carefully)/g, ' ').trim();
    const head = text.split(/[:\n]/, 1)[0];
    if (transform.test(head) && !investigation.test(head) && !hardProof.test(head) &&
        (text[head.length] === ':' || /以下|下面|如下|following/.test(head))) text = head;
    return { text, supplied };
  }

  // Remove filler in one pass. Avoid an anchored repetition of overlapping
  // alternatives, which can take exponential time on long, repetitive input.
  function unspecified(t) {
    if (t.length > 256) return false;
    return !t.replace(/请|麻烦|帮我|帮忙|能否|可以|你能|我想要?|我有|需求|继续|回答|制定|看看|一下子|一下|这个|那个|这些|这里|这样|该|我的|现有|当前|有个|一个|个|项目|代码|系统|程序|网站|软件|方案|它|设计|做|开发|写|制作|搭建|怎么|如何|处理|优化|完善|改进|修复|分析|看下|改一?改|改|查|排查|报错了?|出错了?|坏了|不行了?|有问题|怎么办|有点问题|越快越好|问题|解决|测试|试试|吗|吧|\b(?:please|my|help|improve|optimize|fix|this|it|project|code|bug|app|the|me|with|a|build|test|continue|answer|question)\b|[\s,.!?:;。！？、]/g, '');
  }

  function analyze(input = {}) {
    const { text: t, supplied } = getIntent(input.text);
    const opts = input.options || {};
    const project = input.scope === 'project';
    const context = project && input.context || {};
    const { files = 0, lines = 0, modules = 0, languages = [], tests = false } = context;
    const large = files >= 100 || lines >= 20000 || modules >= 5 || languages.length >= 4;
    const hasFiles = files > 0;
    const definition = /什么是|是什么意思|指的是|是什么(?:意思)?[?？。!！\s]*$|(?:简单|简要|通俗|一句话)(?:介绍|解释|说明)|解释一下|解释下|解释.{0,8}(?:含义|概念)|^(?:(?:请|帮我)?解释|explain )[^,。;]{1,30}$|\b(?:define|meaning of|what (?:is|are)|explain .{0,30} simply)\b/.test(t);
    const arithmetic = /[\d一二三四五六七八九十]/.test(t) && !t.replace(/请|现在|把|帮我|算一下|算算|计算|求|等于|多少|结果|是|几|什么|加上?|减去?|乘以?|除以?|what is|calculate|of|[\d一二三四五六七八九十零百千万两\s+×=÷*/%()^?.!。-]/g, '');
    const brief = /(?:一句|一条|几个|一个|一段|讲个|说个|来个).{0,8}(?:祝福|问候|口号|标语|文案|标题|名字|笑话|短句|广告语|开场白|短信|通知)|取.{0,5}名(?:字)?|hello[ ,]+world|(?:one|a) (?:short )?(?:sentence|title|joke|greeting|tagline)/.test(t);
    const localEdit = /(?:只|仅|就)?(?:改|修改|调整|替换|修正|更换|改动).{0,20}(?:颜色|标题|文案|字号|按钮(?:文字|文本|标签)|背景色|文件名|标点|拼写|注释)|(?:change|edit|update).{0,24}(?:colou?r|title|label|comment|font size)/.test(t);
    const compare = tradeoff.test(t);
    const diagnose = investigation.test(t);
    // A secondary request to extract a summary or change a label must not
    // hide a destructive or automated operation in the same instruction.
    const destructive = /不可逆|永久删除|清空|删库|数据丢失|覆盖.{0,12}数据|删除.{0,24}(?:数据|库|表|记录)|丢失数据|灾难恢复|drop table|data loss|irreversible|delete.{0,36}(?:database|record|data)/.test(t);
    const automation = /批量|脚本|自动化|批处理|\b(?:bulk|batch|script|automate)\b/.test(t);
    const operation = destructive || automation || /上线|部署|写入|删除|覆盖|执行迁移|\b(?:deploy|delete|overwrite|purge)\b/.test(t);
    const create = construction.test(t) || automation;
    const proof = hardProof.test(t) && !/证明(?:文件|材料|书)|身份[证]?明|开具.{0,6}证明|(?:解释|什么是).{0,12}(?:证明|推导)(?:法|的含义|的概念)?[?。!]*$/.test(t);
    const transformOnly = transform.test(t) && !operation && !diagnose && !compare && !proof && !/设计|编写|开发|实现|构建|搭建|制作|写.{0,5}(?:程序|工具)|分析原因|评估|验证|排查|\b(?:implement|develop|design|build|parser|analy[sz]e|evaluate|debug)\b/.test(t);
    const factual = !arithmetic && /今天|今日|最新|当前|目前|现行|截至|本周|今年|昨日|昨天|现在.{0,14}(?:几|时间|价格|汇率|多少|谁|哪|天气|行情|版本)|明天|后天|下周|天气预报|实时(?:汇率|价格|行情|天气)|\b(?:today|tomorrow|forecast|currently|latest|right now|this week|as of|up[- ]to[- ]date)\b/.test(t)
      && !/最新(?:一条|记录|数据行|文件|消息|订单)|按(?:当前|今天)|(?:目前|当前)(?:代码|项目|系统|实现|逻辑|函数)|latest (?:row|record|file|entry|message)/.test(t)
      && (!create || /版本|政策|单价|价格|汇率|新闻|法规|数据来源|行情|天气|version|rate|news|price|law|weather/.test(t));
    const evidence = (factual || /(?:引用|给出|列明|列出|注明|标注|附|提供|要求|核对).{0,10}(?:来源|出处)|核实|查证|查一下|查找资料|收集资料|参考文献|查阅|文献综述|fact[- ]?check|cite sources|look up|references/.test(t)) && !transformOnly;
    const sensitive = /用药|开药|药量|剂量|就医|诊疗|吃.{0,8}药|药.{0,8}(?:吃|几|多少|用量|服用|喂)|停药|治疗方案|医疗决策|法律意见|起诉|诉讼|合同风险|投资建议|投资决策|仓位|买入|卖出|人身安全|人命|dosage|dose\b|prescri|medical advice|legal advice|invest(?:ment)? advice/.test(t)
      && (!definition || /多少|该|可以|能否|适合|建议|how much|recommended|should|my | for /.test(t));
    const direct = transformOnly || arithmetic || (localEdit || brief) && !operation && !diagnose && !proof && !sensitive || (/^(?:你好|您好|早上好|谢谢|好的|好呀|收到|hi|hello|thanks|ok(?:ay)?)[\s!。,.]*$/.test(t))
      || (!compare && !diagnose && !proof && !sensitive && !/为什么|分析|怎么做|如何|因果|原理|why|how (?:can|does|do)/.test(t)
        && (definition || !create && !operation && (factual || /多少|哪里|是谁|哪年|是哪|拼音|英文怎么说|列出.{0,8}(?:名字|单词)|单位换算|who (?:is|was)|when (?:is|was)|where is/.test(t))));

    const topics = direct ? [] : matches(components, t);
    const constraints = matches(requirements, t);
    const cross = Boolean(opts.crossSystem || !direct && (coupled.test(t) || topics.length >= 3));
    const motion = !direct && geometry.test(t) && /碰撞|干涉|避障|间隙|轨迹规划|collision|interference|clearance/.test(t);
    const multivariate = !direct && (multifactor.test(t) || scheduling.test(t) &&
      /预算|高峰|动态|优化|约束|强化学习|deadline|dynamic|optimization|reinforcement learning/.test(t));
    const technical = !multivariate && (engineering.test(t) || topics.length >= 2 || Boolean(opts.crossSystem));
    const hard = !direct && (proof || multivariate || motion || difficult.test(t));
    const system = !direct && /架构|系统|应用程序|平台|工程|网站|软件|项目|方案|全局|代码库|\b(?:architecture|system|app|project|platform|software|codebase)\b/.test(t);
    const production = /生产(?:环境|系统|库|数据|服务器)|线上(?:环境|服务|业务|系统|数据|故障|订单)|投产|正式上线|生产事故|production|\bprod\b/.test(t);
    const money = /扣款|支付|转账|清算|结算|资金|交易失败|账户余额|payments?|billing|double charg|duplicate charg/.test(t);
    const migration = /迁移|切换|割接|migrat|cutover/.test(t);
    const critical = Boolean(opts.highImpact || !direct && (production || sensitive || money || destructive
      || migration && (cross || constraints.includes('可用性'))));
    const broad = cross || !direct && (system || project || topics.length >= 2 || multivariate || motion);
    const phases = direct ? 0 : [compare, diagnose, create, proof, constraints.includes('结果验证') && !proof].filter(Boolean).length;
    const constraintCount = direct ? Math.min(1, constraints.length) : constraints.length;

    // Missing evidence changes what to do next. It is not itself a reason to
    // purchase more computation. A directory summary is not the file contents.
    const absent = /未提供|没有(?:提供|附上|上传)|暂无(?:材料|数据|代码)|缺少(?:材料|数据|代码)|not provided|missing (?:data|file|code)/.test(t);
    const needsSource = !supplied && (/附件|(?:这(?:份|段|篇|张|个|些)|以下|下面|上面|下方|上文|之前|(?:上传|发来?|提供|给你|提交)(?:过|了)?)(?:的)?(?:内容|资料|材料|代码|文章|报告|文件|合同|协议|截图|表格|论文|图片|文档|数据|数字|文字|文本|原文|话|图)|根据.{0,6}(?:文件|资料|材料|文档|报告|原文|附录)|attached|following (?:text|code|file)|this (?:article|document|code|image|file|contract)/.test(t)
      || /^(?:帮我|请)?(?:翻译|总结|改写|润色|概括|校对|译)(?:为|成|一下)?(?:中文|英文|英语|日语|法语|汉语)?[!?.。]*$/.test(t));
    const missing = Boolean(opts.missingInfo || absent || needsSource || !supplied && unspecified(t));
    const verify = evidence || critical || opts.strict || !direct && diagnose && hard;
    const status = missing ? 'clarify' : verify ? 'verify' : 'ready';

    const difficulty = direct ? 12 : proof ? 90 : hard ? 80 : diagnose ? 65 : compare ? 56 : create && broad ? 60 : 46;
    const difficultyNote = direct ? '操作本身较为简单' : proof ? '需要逐步论证或推导' : multivariate ? '需要区分多个因素的影响' : hard ? '需要推演复杂条件下的行为'
      : diagnose ? '需要排查并验证可能的原因' : compare ? '需要对比方案、说明取舍' : create && broad ? '需要拆分任务并组织实施步骤' : '常规分析或分步处理';
    const limits = clamp(8 + constraintCount * 16 + Math.max(0, phases - 1) * 6 + (opts.strict ? 18 : 0));
    const limitNote = [opts.strict && '严格验收', ...constraints.slice(0, direct ? 1 : 3)].filter(Boolean).join('、')
      || (phases > 1 ? '需完成多个相互关联的步骤' : '未识别出多项独立限制');
    const dependency = cross ? 78 + Math.min(16, topics.length * 4) : direct ? 8 : broad ? 38 + Math.min(18, topics.length * 8) : 16;
    const dependencyNote = cross ? '需要协调多个模块或系统' : direct ? '任务集中在单个对象或操作' : motion ? '部件间的空间关系会随运动变化' : multivariate ? '多个变量或假设可能互相影响' : topics.length >= 2 ? '需联动处理' + topics.slice(0, 3).join('、')
      : project && hasFiles ? '目录统计可提示范围，实际依赖仍待确认' : system ? '需结合项目背景判断' : '未发现明显的跨系统依赖';
    const impact = critical ? 90 : direct ? 6 : migration || constraints.includes('权限与隐私') ? 54 : broad || opts.strict ? 32 : 14;
    const impactNote = opts.highImpact ? '已标记为高影响任务' : critical ? sensitive ? '涉及重要个人决策' : money ? '判断失误可能影响交易' : '操作可能影响业务或数据'
      : impact >= 50 ? '需要检查数据或权限边界' : impact >= 30 ? '需检查结论对其他环节的影响' : '未识别出明显的高代价操作';
    const dimensions = [
      dimension('difficulty', '推理难度', difficulty + Math.min(10, Math.max(0, phases - 1) * 5), difficultyNote),
      dimension('constraints', '约束数量', limits, limitNote),
      dimension('dependencies', '依赖范围', dependency + (broad && large && !direct ? 6 : 0), dependencyNote),
      dimension('impact', '出错影响', impact, impactNote)
    ];

    const baseScore = Math.round(dimensions.reduce((sum, d, i) => sum + d.value * [0.42, 0.24, 0.20, 0.14][i], 0));
    const delta = input.priority === 'speed' ? -6 : input.priority === 'quality' ? 6 : 0;
    // Preserve safety floors when speed is preferred. Reserve the top tier for
    // simultaneous reasoning, coordination and validation difficulties.
    const deep = !direct && (hard || (cross && (create || diagnose || compare)) || (critical && (diagnose || destructive || migration || sensitive)));
    const exceptional = deep && cross && (hard || proof) && limits >= 60 && (critical || proof);
    const min = deep ? 50 : critical || cross || !direct && (create || compare || diagnose) ? 25 : 0;
    const max = exceptional ? 100 : direct ? (critical || cross ? 49 : 24) : 79;
    const score = clamp(baseScore + delta, min, max);
    const level = score < 25 ? 1 : score < 50 ? 2 : score < 80 ? 3 : 4;

    const reasons = [], checks = [], signals = [];
    const add = (label, reason) => { signals.push(label); reasons.push(reason); };
    if (missing) add('信息不足', '先确认' + (absent || needsSource ? '缺少的原始材料' : '任务目标和完成标准') + '，避免自行补全关键条件。');
    if (evidence) add(factual ? '时效信息' : '需要来源', factual ? '答案取决于信息的更新时间，需要查证。' : '结论需要可追溯的原始资料。');
    if (direct) add(transformOnly || localEdit ? '局部处理' : '简单任务', transformOnly || localEdit ? '只需处理指定内容，无需展开背景分析。' : '问题本身较简单，额外推演的帮助有限。');
    else if (proof) add('严谨论证', '需要逐步验证前提、推导过程和结论。');
    else if (motion) add('运动分析', '需要检查运动过程中的相对位置和几何边界。');
    else if (multivariate) add('多因素分析', '需要区分各因素的独立影响和共同作用。');
    else if (diagnose) add('原因排查', '需要提出可能的原因，再逐项排除或验证。');
    else if (compare) add('方案比较', '需要按同一组标准比较选项，并说明取舍。');
    else if (hard) add('复杂推演', '需要分析不同条件下可能出现的结果。');
    else if (!missing && !critical) add(broad ? '任务拆分' : '常规任务', broad ? '需要先划分工作范围，再分步实施。' : '可按常规步骤完成，先检查主要结果即可。');
    if (cross) add('跨系统', '需要梳理' + (topics.length >= 2 ? topics.slice(0, 3).join('、') : '各模块') + '之间的依赖和影响。');
    if (critical) add('高影响', impactNote + '，应核实关键假设。');
    if (constraintCount >= 2 || opts.strict) add(constraintCount >= 2 ? '多项约束' : '严格验收', '需要检查' + limitNote + '。');
    if (reasons.length < 2) {
      if (missing) reasons.push('补齐信息后再评估实际工作量。');
      else if (project && hasFiles) reasons.push(direct ? '目录规模不会扩大这次局部处理的范围。' : '目录统计只能提示规模，具体工作取决于涉及的文件。');
      else if (constraintCount) reasons.push('重点检查' + limitNote + '。');
      else reasons.push(dependencyNote + '。');
    }
    if (missing) checks.push(absent || needsSource ? '请提供待处理的原文、文件或最小示例。' : '请说明当前情况、期望结果和判断完成的标准。');
    if (evidence) checks.push(factual ? '查看一手来源，标明信息日期和适用范围。' : '逐条核对出处，找不到依据时明确标注。');
    if (motion) checks.push('沿完整路径检查部件间隙，特别核对路径转折与最近接触处。');
    if (multivariate) checks.push('明确基准情景，逐个改变假设并比较结果。');
    if (!direct && diagnose) checks.push(technical ? '收集日志和复现步骤，用证据区分根因与猜测。' : '为每种可能的原因寻找证据，检查是否存在其他解释。');
    if (critical && destructive) checks.push('先核实授权和操作范围，并在副本上验证备份可恢复。');
    else if (critical) checks.push(technical && !sensitive ? '先在隔离环境验证，确认失败时可安全恢复。' : '用可靠资料核对关键事实，并请专业人士复核。');
    if (automation && transform.test(t) && !direct) checks.push('先用少量副本试运行，检查冲突、异常和恢复步骤。');
    if (!direct && proof) checks.push('列出假设，逐步检查推导并尝试寻找反例。');
    if (cross) checks.push(technical ? '按依赖顺序检查接口、边界条件和失败路径。' : '按依赖顺序检查各环节的前提和备选方案。');
    if (opts.strict) checks.push('把每项验收条件对应到具体测试或检查结果。');
    if (project && hasFiles && !direct && !missing && technical) checks.push(tests ? '查看相关代码并运行覆盖本次变更的测试。' : '先定位受影响的文件，补充一个最小验证用例。');
    if (!checks.length) checks.push(transformOnly ? '对照原文核对含义、数字和专有名词。' : direct ? '核对结果和要求的表达形式，满足后即可停止。' : compare ? '明确比较标准，检查换一个前提是否会改变结论。' : '用一个典型示例和一个边界示例检查结果。');
    const headline = missing ? '先补齐关键信息，再决定是否需要更多推理。' : evidence ? '先核对原始资料，再给出有依据的答案。'
      : level === 4 ? '分阶段推演方案，逐项验证关键假设和失败路径。' : multivariate ? '拆分影响因素，比较不同假设下的结果。' : diagnose ? '先收集证据，再逐项验证可能的原因。'
      : critical ? '先确认操作边界，再独立复核关键结论。' : level === 3 ? '拆分关键步骤，检查它们之间的依赖和边界。'
      : level === 2 ? '按步骤完成任务，用具体示例检查结果。' : '直接完成任务，核对结果后即可停止。';

    return { level, score, status, headline, reasons: reasons.slice(0, 4), checks: checks.slice(0, 3), dimensions, signals: signals.slice(0, 4) };
  }

  return Object.freeze({ analyze });
});
