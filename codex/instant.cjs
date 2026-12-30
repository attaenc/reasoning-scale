'use strict';

// This parser accepts only complete, unambiguous requests. It has no I/O.
// Use exact decimal fractions throughout, including intermediate operations.
const NUMBER = '(?:0|[1-9][0-9]{0,14})(?:\\.[0-9]{1,12})?';
const numberToken = new RegExp('^'+NUMBER);
function fraction(s) {
  const [whole, decimals='']=s.split('.');
  return [BigInt(whole + decimals),10n**BigInt(decimals.length)];
}
function format([n,d]) {
  if (!d) return null;
  const sign=n*d < 0n ? '-' : '';
  n=n<0n?-n:n;
  d=d<0n?-d:d;
  const scale=1000000000000n;
  if (n>=d*1000000000000000000n) return null;
  const rounded=(n*scale+d/2n)/d;
  if (!rounded && n) return null;
  const tail=String(rounded%scale).padStart(12,'0').replace(/0+$/,'');
  return (n*scale%d?'≈ ':'')+sign+String(rounded/scale)+(tail?'.'+tail:'');
}

const ofPercent=new RegExp('^('+NUMBER+')\\s*%\\s*of\\s+('+NUMBER+')$','i');
const percentOf=new RegExp('^('+NUMBER+')\\s*的\\s*('+NUMBER+')\\s*%$');
function arithmetic(text) {
  let s=text.replace(/^(?:请)?(?:帮我)?(?:计算|算一下|算一算|算算)(?:一下)?\s*:? *|^(?:what is|calculate)\s+/i,'')
    .replace(/\s*(?:(?:等于|是|=)\s*(?:多少|几)?|多少)$/,'').trim();
  const en=ofPercent.exec(s), zh=percentOf.exec(s);
  if (en) s=en[2]+'*'+en[1]+'%';
  if (zh) s=zh[1]+'*'+zh[2]+'%';
  if (/^[零一二三四五六七八九](?:加|减|乘以?|除以)[零一二三四五六七八九]$/.test(s))
    s=s.replace(/[零一二三四五六七八九]/g,c=>'零一二三四五六七八九'.indexOf(c));
  s=s.replace(/加/g,'+').replace(/[减−]/g,'-')
    .replace(/乘以?|×/g,'*').replace(/除以|÷/g,'/');
  // Avoid mistaking identifiers, phone numbers and dates for subtraction.
  if (/^\d+[/-]\d+[/-]\d+$/.test(s)) return null;
  if (!/^[\d \t.+*/%()-]+$/.test(s)) return null;
  // Some calculators treat 100+10% as 110 while others return 100.1.
  if (s.includes('%') && /[+-]/.test(s.slice(1))) return null;

  let operations=0;
  function eat(c) {
    if (!s.startsWith(c)) return false;
    s=s.slice(c.length).trimStart();
    return true;
  }
  function factor() {
    const sign=eat('-')?-1n:1n;
    if (eat('(')) {
      const [n,d]=sum();
      if (!eat(')')) throw Error();
      return [sign*n,d];
    }
    const token=numberToken.exec(s)?.[0];
    if (!token) throw Error();
    eat(token);
    const [n,d]=fraction(token);
    return [sign*n,eat('%')?100n*d:d];
  }
  function product() {
    let [n,d]=factor();
    while(s[0]==='*'||s[0]==='/') {
      operations++;
      const divide=eat('/');
      if (!divide) eat('*');
      const [x,y]=factor();
      if (divide && !x) throw Error();
      n*=divide?y:x;
      d*=divide?x:y;
    }
    return [n,d];
  }
  function sum() {
    let [n,d]=product();
    while(s[0]==='+'||s[0]==='-') {
      operations++;
      const subtract=eat('-');
      if (!subtract) eat('+');
      const [x,y]=product();
      n=n*y+(subtract?-x:x)*d;
      d*=y;
    }
    return [n,d];
  }
  try {
    const result=sum();
    return s||!operations?null:format(result);
  } catch {return null;}
}

const units=new Map();
for (const [family,rows] of Object.entries({
  length:[[1,'毫米','mm'],[10,'厘米','cm'],[1000,'米','m'],[1000000,'公里','千米','km']],
  mass:[[1,'毫克','mg'],[1000,'克','g'],[1000000,'公斤','千克','kg'],[1000000000,'吨','t']],
  time:[[1,'毫秒','ms'],[1000,'秒','秒钟','s'],[60000,'分钟','分','min'],[3600000,'小时','h']],
  volume:[[1,'毫升','mL','ml'],[1000,'升','L','l']]
})) for (const [multiplier,...labels] of rows) {
  for(const label of labels) units.set(label,{family,scale:BigInt(multiplier)});
}
const convert=new RegExp('^(?:把|将|convert )?\\s*('+NUMBER+')\\s*([a-zA-Z\\u4e00-\\u9fff]{1,3})\\s*'+
  '(?:换算成|换成|折合|转为|转成|转|等于|是|=|to|in|多少)\\s*(?:多少|几|\\?)?\\s*([a-zA-Z\\u4e00-\\u9fff]{1,3})$');
function conversion(s) {
  const result=convert.exec(s);
  if (!result) return null;
  const [,amount,from,to]=result;
  const src=units.get(from),dst=units.get(to);
  if (!src||!dst||src.family!==dst.family) return null;
  const [n,d]=fraction(amount);
  const value=format([n*src.scale,d*dst.scale]);
  return value===null?null:value+' '+to;
}

function answerInstant(text, now=new Date()) {
  if(typeof text!=='string'||text.length>128||/[\r\n\u2028\u2029]/.test(text))return null;
  // NFKC would silently turn 2² into 22. Only convert full-width ASCII.
  const s=text.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0))
    .replace(/　/g,' ').trim().replace(/[?。]+$/,'').replace(/^请问[，, ]*/,'').trim();
  if(!s)return null;
  if(/^(你好(?:呀|啊)?|您好|嗨|哈喽|早上好|下午好|晚上好|hi|hello)!*$/i.test(s))return '你好！';
  const day=/^(今天|今日|明天|昨天)(?:是)?(几月几(?:日|号)|几号|日期|什么日期|星期几|周几|礼拜几)$/.exec(s);
  if (day) {
    if (!(now instanceof Date) || !Number.isFinite(now.getTime()))return null;
    const date=new Date(now.getTime());
    date.setDate(date.getDate()+(day[1]==='明天'?1:day[1]==='昨天'?-1:0));
    const weekday='星期'+'日一二三四五六'[date.getDay()];
    if(/^(?:星期|周|礼拜)/.test(day[2]))return weekday;
    return date.getFullYear()+'年'+(date.getMonth()+1)+'月'+date.getDate()+'日 '+weekday;
  }
  return conversion(s)??arithmetic(s);
}
module.exports={answerInstant};
