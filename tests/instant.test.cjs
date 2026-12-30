'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {answerInstant}=require('../codex/instant.cjs');

test('instant arithmetic respects precedence, parentheses, decimals and clear percentages',()=>{
  for (const [text,expected] of [
    ['1+1等于几？','2'],['请问一加一等于多少？','2'],['２×（３＋４）＝？','14'],
    ['12除以3加2乘以8','20'],['-(1+2) * 2 + 10','4'],['0.1+0.2','0.3'],['0.1+0.2-0.3','0'],
    ['1/3*3','1'],['请帮我算一下 1 ÷ 3','≈ 0.333333333333'],['-5/2','-2.5'],
    ['250 的 18% 是多少？','45'],['What is 18% of 250?','45'],['150*12.5%','18.75']
  ]) assert.equal(answerInstant(text),expected,text);
});

test('instant conversions are limited to compatible, case-sensitive units',()=>{
  for(const [text,expected] of [
    ['1.5公斤等于多少克','1500 克'],['把 2.5 千米换算成米','2500 米'],
    ['12.5cm = ? mm','125 mm'],['1小时多少秒','3600 秒'],['25分钟是几秒钟？','1500 秒钟'],
    ['convert 0.02 L to mL','20 mL'],['2500mg in kg','0.0025 kg']
  ])assert.equal(answerInstant(text),expected,text);
  for(const text of ['1米等于多少公斤','1 ml 转成克','1天等于多少小时','2月等于几天','1美元等于多少人民币','1公尺=多少斤','1 MS in s'])
    assert.equal(answerInstant(text),null,text);
});

test('instant date answers use the supplied local day without modifying it',()=>{
  const now=new Date(2024,2,1,1,30);
  assert.equal(answerInstant('今天星期几？',now),'星期五');
  assert.equal(answerInstant('昨天几月几号',now),'2024年2月29日 星期四');
  assert.equal(answerInstant('明天是周几',now),'星期六');
  assert.equal(answerInstant('今天是几号？',now),'2024年3月1日 星期五');
  assert.equal(now.getDate(),1);
  assert.equal(answerInstant('明天几号',new Date(2025,11,31,23,59)),'2026年1月1日 星期四');
  assert.equal(answerInstant('今天日期',new Date(NaN)),null);
  assert.equal(answerInstant('你好！'),'你好！');
  assert.equal(answerInstant('Hi!'),'你好！');
});

test('incomplete, ambiguous, context-dependent and multi-step drafts never become local answers',()=>{
  for (const text of [
    null,undefined,1,{},'','    ','1','+1','1+','1+2=4','1/0','(1/0)*0','1/(3-3)',
    '1..2+3','2²+2','1 2 + 3','1+2!','2^3','10%3','100+10%','100 - 20%','100%%',
    '2026-12-28','12/12/2026','123-456-7890','0.000000000001/1000','999999999999999*999999999999999',
    '继续','问一下进度','今天星期几，纽约时间','1+1 请解释原因','你好，请修改文件',
    '把一加一等于几翻译成英文','今天几号？\n1+1','1+1；2+2','120km 转 m 并告诉我过程',
    'process.exit()','1+2;throw 3','2+2//ok','1+1\u0000','('.repeat(130)+'1+1'+')'.repeat(130)
  ])assert.equal(answerInstant(text),null,String(text));
});
