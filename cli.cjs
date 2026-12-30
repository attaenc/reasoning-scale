#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const MAX_TEXT = 24000;
const LEVELS = ['轻量', '标准', '深度', '极高'];
const EFFORT = ['low', 'medium', 'high', 'xhigh'];
const STATUS = { ready: '可开始', clarify: '先补充信息', verify: '先核验' };
const HELP = `推理刻度 · 离线评估

用法
  node cli.cjs "任务描述" [--project 目录] [--priority 偏好] [--json]
  echo "任务描述" | node cli.cjs --json
  node cli.cjs --project 目录

选项
  --project  仅在指定的本地目录收集项目统计，跳过链接和依赖目录
  --priority speed（速度）、balanced（均衡，默认）、quality（质量）
  --json     输出评估结果和 effort，适合接入脚本
  -h, --help 显示帮助

未指定任务时从标准输入读取 UTF-8 文本，最多 ${MAX_TEXT} 个字符。
仅提供目录时会先提示补充目标，本次档位为初步估计。
effort 的 low / medium / high / xhigh 是本工具的档位映射。
请先检查 status，确认目标模型支持相应档位后再使用。`;

class UsageError extends Error {}

function argumentsForRun() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        help: { type: 'boolean', short: 'h' },
        json: { type: 'boolean' },
        project: { type: 'string' },
        priority: { type: 'string', default: 'balanced' }
      }
    });
  } catch {
    throw new UsageError('参数格式错误，请运行 node cli.cjs --help 查看用法。');
  }
}

async function readTask(words) {
  let text = words.join(' ');
  if (!words.length && !process.stdin.isTTY) {
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) {
      text += chunk;
      if (text.length > MAX_TEXT + 2) throw new UsageError(`任务过长，请精简到 ${MAX_TEXT} 个字符以内。`);
    }
  }
  text = text.trim();
  if (text.length > MAX_TEXT) throw new UsageError(`任务过长，请精简到 ${MAX_TEXT} 个字符以内。`);
  return text;
}

// Adapt filesystem entries to the same lazy file interface as the browser.
async function projectContext(directory) {
  const scanner = require('./project.js');
  const root = path.resolve(directory);
  if (!directory.trim() || !path.basename(root) || root.startsWith('\\\\') ||
      scanner.shouldSkipDirectory(path.basename(root)) ||
      !fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    throw new UsageError('请选择存在的本地项目目录，避开根目录、隐藏目录、链接和依赖目录。');
  }

  const pending = [root], files = [];
  let visited = 0;
  while (pending.length) {
    const current = pending.pop();
    if (!fs.lstatSync(current).isDirectory()) continue;
    const dir = fs.opendirSync(current);
    try {
      let entry;
      while ((entry = dir.readSync())) {
        if (++visited > scanner.MAX_ENTRIES) {
          throw new UsageError('项目条目过多，请指定较小的子项目。');
        }
        const name = entry.name, full = path.join(current, name);
        if (entry.isDirectory() && !scanner.shouldSkipDirectory(name)) pending.push(full);
        if (!entry.isFile()) continue;
        files.push({
          name, webkitRelativePath: path.relative(path.dirname(root), full),
          get size() { return fs.lstatSync(full).size; },
          async arrayBuffer() {
            if (!fs.lstatSync(full).isFile()) throw new Error();
            return fs.promises.readFile(full);
          }
        });
      }
    } finally {
      dir.closeSync();
    }
  }
  const { files: count, lines, modules, languages, tests, summary } = await scanner.scan(files);
  if (!count) throw new UsageError('未识别到源码，请选择包含源码的项目目录。');
  return { files: count, lines, modules, languages, tests, summary };
}

async function main() {
  const { values, positionals } = argumentsForRun();
  if (values.help) return console.log(HELP);
  if (!['speed', 'balanced', 'quality'].includes(values.priority)) {
    throw new UsageError('偏好可选 speed、balanced 或 quality。');
  }
  const text = await readTask(positionals);
  if (!text && values.project === undefined) {
    throw new UsageError('请提供任务描述，可使用命令行参数或标准输入。');
  }
  const context = values.project === undefined ? undefined : await projectContext(values.project);
  const result = require('./engine.js').analyze({
    text, scope: context ? 'project' : 'question', priority: values.priority, context, options: {}
  });
  const effort = EFFORT[result.level - 1];
  if (values.json) return console.log(JSON.stringify({ ...result, effort }));
  console.log(`${result.status === 'clarify' ? '初步估计为' : '建议使用'}${LEVELS[result.level - 1]}推理（${effort}） · ${result.score}/100 · ${STATUS[result.status]}`);
  console.log(result.headline);
  if (context) console.log(context.summary);
  for (const [title, items] of [['判断依据', result.reasons], ['下一步', result.checks]]) {
    if (items.length) console.log('\n' + title + '\n' + items.map(s => '  • ' + s).join('\n'));
  }
}

main().catch(error => {
  // Never print a filesystem error or a parser exception containing user input.
  const usage = error instanceof UsageError;
  console.error(usage ? error.message : '评估失败，请检查目录访问权限和程序文件是否完整。');
  process.exitCode = usage ? 2 : 1;
});
