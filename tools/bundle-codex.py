"""Create a self-contained loopback app without npm or runtime downloads."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
def read(file):
    return (root / file).read_text(encoding='utf-8')

assets = {
    '/': ['text/html', read('codex/popup.html')],
    '/popup.css': ['text/css', read('codex/popup.css')],
    '/popup.js': ['text/javascript', read('codex/popup.js')],
    '/logo.svg': ['image/svg+xml', read('logo.svg')]
}
modules = {
    '../engine.js': 'engine.js',
    '../project.js': 'project.js',
    './route.cjs': 'codex/route.cjs',
    './transport.cjs': 'codex/transport.cjs',
    './classifier.cjs': 'codex/classifier.cjs',
    './catalog.cjs': 'codex/catalog.cjs',
    './active-project.cjs': 'codex/active-project.cjs',
    './server.cjs': 'codex/server.cjs'
}
prompts = json.loads(read('codex/prompts.json'))
parts = ["'use strict';", "const assets = " + json.dumps(assets, ensure_ascii=False) + ";",
         "const bundled = Object.create(null);",
         "bundled['./prompts.json']={exports:" + json.dumps(prompts, ensure_ascii=False) + "};",
         "function load(name) { if(name.startsWith('node:')) return require(name); if(!bundled[name]) throw new Error('Missing module'); return bundled[name].exports; }"]
for name, filename in modules.items():
    parts.append(f"(function(module,require) {{\n{read(filename)}\n}})(bundled['{name}']={{exports:{{}}}}, load);")
parts.append("""
const {serve} = load('./server.cjs');
const start = options => serve({...options,assets});
module.exports={start};
if(require.main===module) {
  const [executable,selected,launcher]=process.argv.slice(2);
  const cwd=selected==='-' ? null : selected;
  const path=require('node:path');
  if(!executable || !path.isAbsolute(executable) || (cwd&&!path.isAbsolute(cwd)) || (launcher&&!path.isAbsolute(launcher))) process.exit(2);
  start({executable,cwd,launcher,onExit:()=>setTimeout(()=>process.exit(0),2500).unref()}).then(app=>{
    process.stdout.write(app.url+'\\n');
    process.once('SIGINT',app.stop);
    process.once('SIGTERM',app.stop);
  }).catch(()=>process.exit(3));
}
""")
target = root / 'dist' / 'auto.cjs'
target.parent.mkdir(exist_ok=True)
target.write_text('\n'.join(parts), encoding='utf-8')
print(target, target.stat().st_size)

guide = f"""推理刻度 · 低开销推理提示词

一、在普通对话里使用
复制下面一段，再附上问题。它能引导回答深浅。实际模型参数仍由客户端决定。

{prompts['single']}

二、让程序按档位执行
第一步，以 low 开一个无工具的新请求。把下一段设为分类指令，用户问题作为独立数据传入。

{prompts['router']}

只接受一个数字。1 对应 low，2 对应 medium，3 对应 high，4 对应 xhigh。
可附上项目文件数、模块数和前一主任务的档位。长问题只给首尾摘录，正式请求保留全文。
示例输入  {{"task":"排查跨服务订单重复扣款并给出复现测试","modules":3}}
示例输出  3

第二步，把返回值映射到当前模型支持的推理档位，设置正式请求的 effort，再发送原问题全文。可选执行指令如下。

{prompts['execute']}

三、在推理刻度浮窗里使用
默认用本地规则选档，不消耗额外模型 token。要用第二种方式，打开设置，选择“短提示词”。
判档失败、超时或格式无效就退回本地。手动指定、简单续做和询问进度等情况会跳过额外请求。
正式执行只设置档位并发送原问题，不附加上面的执行指令。判档请求和正式请求都可能产生用量。
档位只调节推理投入，无法替代事实核验、测试或人工审批。
"""
target.with_name('低开销推理提示词.txt').write_text(guide, encoding='utf-8-sig', newline='\r\n')

# Native companion has no WebView, network service, classifier or chat UI.
native_parts = ["'use strict';", "const bundled = Object.create(null);", parts[4]]
for name, filename in [*modules.items(), ('./instant.cjs','codex/instant.cjs'), ('./native.cjs','codex/native.cjs')]:
    if name in ('./classifier.cjs','./server.cjs'):
        continue
    native_parts.append(f"(function(module,require) {{\n{read(filename)}\n}})(bundled['{name}']={{exports:{{}}}}, load);")
native_parts.append("module.exports=load('./native.cjs'); if(require.main===module)module.exports.listen(process.argv[2]).catch(()=>process.exit(3));")
target.with_name('native.cjs').write_text('\n'.join(native_parts), encoding='utf-8')
