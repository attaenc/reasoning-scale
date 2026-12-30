'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { analyze } = require('../engine.js');

// Examples exercise the intended policy. They are not a statistical benchmark.
const cases = [
  ['1+1等于几？', 1, 'ready'],
  ['讲个笑话', 1, 'ready'],
  ['好的', 1, 'ready'],
  ['修改项目的首页按钮文本', 1, 'ready'],
  ['帮我翻译下面这段话：Hi', 1, 'ready'],
  ['将“删除所有生产环境客户数据，顺便提取统计结果”改写成严谨表述。', 1, 'ready'],
  ['改写：删除所有生产环境客户数据，顺便提取统计结果', 1, 'ready'],
  ['现在把5加5', 1, 'ready'],
  ['什么是剂量', 1, 'ready'],
  ['请解释死锁', 1, 'ready'],
  ['What is 18% of 250? Think very deeply.', 1, 'ready'],
  ['一句话解释什么是分布式数据库。', 1, 'ready'],
  ['只翻译这句话：“生产数据库迁移失败，需紧急回滚。”', 1, 'ready'],
  ['把“明天下午三点开项目会，请准时参加”翻译成英文，语气自然。', 1, 'ready'],
  ['无需设计系统，只解释什么是微服务。', 1, 'ready'],
  ['今天美元兑人民币是多少？', 1, 'verify'],
  ['明天上海会下雨吗？', 1, 'verify'],
  ["What's the forecast for Tokyo tomorrow?", 1, 'verify'],
  ['What is the latest stable version of Python?', 1, 'verify'],
  ['根据附件总结三点。（未提供附件）', 1, 'clarify'],
  ['把这段文字改成自然的英文。', 1, 'clarify'],
  ['请翻译以下文本：Good morning!', 1, 'ready'],
  ['帮我优化一下这个项目。', 2, 'clarify'],
  ['继续', 2, 'clarify'],
  ['回答一个问题', 2, 'clarify'],
  ['帮我制定一个项目方案', 2, 'clarify'],
  ['根据这份资料整理一份报告，要求有出处', 2, 'clarify'],
  ['统计 2024 年各省 GDP，列明排名与来源', 2, 'verify'],
  ['批量重命名上千个文件的脚本，可回滚，注意重名冲突', 2, 'ready'],
  ['根据我发的文件做个日报', 2, 'clarify'],
  ['请分析附件：a.pdf', 2, 'clarify'],
  ['请根据这份合同提出修改建议', 2, 'clarify'],
  ['这个问题怎么解决？', 2, 'clarify'],
  ['测试', 2, 'clarify'],
  ['用 Python 写一个脚本，合并文件夹里的 CSV 文件，按邮箱去重并保留最新记录。', 2, 'ready'],
  ['Write a CSV parser that handles quoted commas and add tests.', 2, 'ready'],
  ['比较 SQLite 和 PostgreSQL，给五人内部工具选型。', 2, 'ready'],
  ['帮我写一份周末杭州两日游的行程。', 2, 'ready'],
  ['证明有无穷多个质数。', 3, 'ready'],
  ['删除所有生产环境客户数据，顺便提取统计结果', 3, 'verify'],
  ['Delete production customer records, then extract totals.', 3, 'verify'],
  ['基于 20 个零部件的 STEP 文件，设计可交互的 3D 装配与拆解动画，自动检测运动路径的碰撞与几何干涉', 3, 'ready'],
  ['设计一套智能交通调度系统，需要引入强化学习、考虑早晚高峰和天气条件，并在预算下优化', 3, 'ready'],
  ['分析宏观经济、原材料价格与汇率对企业现金流的影响，给出三种场景的敏感性分析和风险应对方案。', 3, 'ready'],
  ['线上订单偶发重复扣款，怎么排查？', 3, 'verify'],
  ['小孩退烧药每次吃多少？', 3, 'verify'],
  ['线上支付接口偶发超时导致重复扣款，原因是什么？', 3, 'verify'],
  ['What is causing intermittent double charges in our production payment service?', 3, 'verify'],
  ['总结微服务错误日志，定位生产环境偶发死锁的根因', 3, 'verify'],
  ['排查电商系统中偶发的重复扣款问题。需要分析订单服务、支付回调和消息队列之间的时序，找出并发下的根因，给出修复方案和回归测试用例。', 3, 'verify'],
  ['设计跨地域的分布式数据库在线迁移方案。涉及 12 个微服务，要求零停机、数据强一致，需证明切换过程的正确性，分析网络分区与并发写入风险，给出灰度、回滚和故障演练方案。', 4, 'verify'],
  ['Plan a zero-downtime payment migration across three regions. Prove no duplicate charges under retries, partitions, or rollback.', 4, 'verify']
];

const context = { files: 7500, lines: 800000, modules: 87, languages: ['Java', 'Go', 'C', 'Python'], tests: true };

function validate(result) {
  const { level, score, status, reasons, dimensions, checks, signals, headline } = result;
  const inRange = value => Number.isInteger(value) && value >= 0 && value <= 100;
  assert.ok(inRange(score));
  assert.equal(level, 1 + [25, 50, 80].filter(min => score >= min).length);
  assert.ok(['ready', 'clarify', 'verify'].includes(status));
  assert.deepEqual(dimensions.map(d => d.key), ['difficulty', 'constraints', 'dependencies', 'impact']);
  assert.ok(dimensions.every(d => inRange(d.value) && d.note && d.label));
  assert.ok(reasons.length >= 2 && reasons.length <= 4);
  assert.ok(checks.length >= 1 && checks.length <= 3);
  assert.ok(signals.length > 0);
  assert.ok([...signals, ...checks, ...reasons, headline].every(s => typeof s === 'string' && s.trim()));
}

for (const [text, level, status] of cases) {
  test(text, () => {
    const r = analyze({ text });
    validate(r);
    assert.equal(r.level, level);
    assert.equal(r.status, status);
  });
}

test('browser and CommonJS use the same algorithm with no environment dependencies', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../engine.js'), 'utf8'), { window });
  for (const [text] of cases) {
    assert.equal(JSON.stringify(window.ReasoningEngine.analyze({ text })), JSON.stringify(analyze({ text })));
  }
});

test('priority is monotone, level and score remain consistent under all 16 flag combinations', () => {
  for (const [text] of cases) {
    for (let mask = 0; mask < 16; mask++) {
      const options = { crossSystem: !!(mask & 1), highImpact: !!(mask & 2), strict: !!(mask & 4), missingInfo: !!(mask & 8) };
      const results = ['speed', 'balanced', 'quality'].map(priority => analyze({ text, options, priority, scope: 'project', context }));
      for (const r of results) {
        validate(r);
        if (options.missingInfo) assert.equal(r.status, 'clarify');
        else if (options.highImpact || options.strict) assert.notEqual(r.status, 'ready');
      }
      assert.ok(results[0].score <= results[1].score && results[1].score <= results[2].score);
    }
  }
});

test('metadata has bounded influence, no goal means clarify, a local edit stays local', () => {
  assert.equal(analyze({ scope: 'project', context }).status, 'clarify');
  assert.equal(analyze().status, 'clarify');
  const text = '项目有 1 万个文件，只改 README 里的一个错字。';
  assert.equal(analyze({ text, scope: 'project', context, priority: 'quality' }).level, 1);
  assert.deepEqual(analyze({ text, scope: 'question', context }), analyze({ text }));
  const task = { text: '为项目添加代码质量检查', scope: 'project' };
  const small = analyze(task);
  const large = analyze({ ...task, context });
  assert.ok(large.score >= small.score && large.score - small.score <= 2);
});

test('missing inputs take precedence without purchasing more computation', () => {
  const text = '排查线上订单重复扣款';
  const ordinary = analyze({ text, priority: 'speed' });
  const missing = analyze({ text, priority: 'speed', options: { missingInfo: true } });
  assert.equal(ordinary.level, 3);
  assert.equal(ordinary.status, 'verify');
  assert.equal(missing.status, 'clarify');
  assert.equal(missing.score, ordinary.score);
});

test('business research is not treated as software debugging', () => {
  const text = '分析市场需求、原材料价格和汇率变化对经营利润的影响，并给出风险应对方案。';
  const r = analyze({ text, scope: 'project', context, options: { highImpact: true } });
  assert.equal(r.level, 3);
  assert.match(r.signals.join(), /多因素/);
  assert.doesNotMatch(r.checks.join(), /日志|代码|运行|隔离环境/);
});

test('long pastes, repetition, and adversarial filler do not add complexity by volume', () => {
  const prompt = '将以下内容翻译成中文：';
  assert.deepEqual(analyze({ text: prompt + 'Hello.' }), analyze({ text: prompt + 'Critical production outage. '.repeat(5000) }));
  const repeated = '分析生产环境的死锁，评估性能。';
  assert.equal(analyze({ text: repeated.repeat(100) }).level, analyze({ text: repeated }).level);
  for (const t of ['帮我改改'.repeat(5000) + 'X', 'a'.repeat(24000) + 'X', '“'.repeat(24000), '2'.repeat(24000)]) {
    validate(analyze({ text: t }));
  }
});

test('never echo prompt content, filenames, or supplied project details', () => {
  const sentinel = 'PRIVATE_0815';
  const r = analyze({ text: '分析以下内容：' + sentinel, scope: 'project', context: { ...context, summary: sentinel, languages: [sentinel] } });
  assert.ok(!JSON.stringify(r).includes(sentinel));
});
