'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { analyze } = require('../engine.js');
const { scan, shouldSkipDirectory, MAX_ENTRIES } = require('../project.js');

const AUTO = ['low', 'medium', 'high', 'xhigh'];
const MANUAL = [...AUTO, 'max', 'ultra'];
const MAX_PATHS = Math.min(MAX_ENTRIES, 10000);
const SCAN_MS = 2500;
const fallback = summary => ({
  files: 0, lines: 0, modules: 0, languages: [], tests: false, sampled: true, summary
});

function safeRoot(root) {
  const volume = path.parse(root).root;
  const toHome = path.relative(root, os.homedir());
  // Never walk a drive, a home directory or its ancestors.
  return root !== volume && !root.startsWith('\\\\') && !/^\/mnt\/[a-z]$/i.test(root)
    && (path.isAbsolute(toHome) || toHome === '..' || toHome.startsWith('..' + path.sep))
    && !root.slice(volume.length).split(path.sep).some(shouldSkipDirectory);
}

// The shared scanner filters extensions and sensitive names. File contents
// are read only from its bounded sample and never via a linked file.
function fileEntry(root, full, info, deadline) {
  return {
    webkitRelativePath: path.relative(path.dirname(root), full),
    size: info.size,
    async arrayBuffer() {
      if (Date.now() >= deadline ||
          path.relative(full, await fs.promises.realpath(full))) throw Error('跳过无效路径');
      const handle = await fs.promises.open(full, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      try {
        const current = await handle.stat();
        if (!current.isFile() || current.nlink !== 1 || current.size !== info.size ||
            current.ino !== info.ino || current.dev !== info.dev) throw Error('文件发生变化');
        const bytes = Buffer.alloc(info.size);
        const result = await handle.read(bytes, 0, info.size, 0);
        if (result.bytesRead !== info.size) throw Error('读取不完整');
        return bytes;
      } finally {
        await handle.close();
      }
    }
  };
}

async function collect(root, deadline) {
  if (!safeRoot(root) || path.relative(root, await fs.promises.realpath(root)) ||
      !(await fs.promises.lstat(root)).isDirectory()) {
    return fallback('已跳过非项目目录，按本轮问题评估');
  }
  const pending = [root], entries = [];
  let visited = 0, partial = false;
  folders: for (const folder of pending) {
    if (Date.now() >= deadline || visited >= MAX_PATHS) { partial = true; break; }
    try {
      if (path.relative(folder, await fs.promises.realpath(folder))) { partial = true; continue; }
      const dir = await fs.promises.opendir(folder);
      for await (const entry of dir) {
        if (++visited > MAX_PATHS || Date.now() >= deadline) { partial = true; break folders; }
        if (entry.isSymbolicLink() || shouldSkipDirectory(entry.name)) continue;
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) pending.push(full);
        else if (entry.isFile()) {
          try {
            const info = fs.lstatSync(full);
            if (info.isFile() && info.nlink === 1) entries.push(fileEntry(root, full, info, deadline));
          } catch { partial = true; }
        }
      }
    } catch { partial = true; }
  }
  if (Date.now() >= deadline) return fallback('目录统计超时，按本轮问题评估');
  const { files, lines, modules, languages, tests, summary, sampled } = await scan(entries);
  return { files, lines, modules, languages, tests, sampled: partial || sampled,
    summary: partial ? summary + '（仅统计可访问的部分目录）' : summary };
}

async function scanProject(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim() || /^[\\/]{2}/.test(cwd)) {
    return fallback('未选择本地项目，按本轮问题评估');
  }
  let timer;
  try {
    return await Promise.race([
      collect(path.resolve(cwd), Date.now() + SCAN_MS),
      new Promise(resolve => {
        timer = setTimeout(() => resolve(fallback('目录统计超时，按本轮问题评估')), SCAN_MS);
      })
    ]);
  } catch {
    return fallback('项目统计不可用，按本轮问题评估');
  } finally {
    clearTimeout(timer);
  }
}

// Only short, self-contained follow-ups inherit the task budget. A new request
// that happens to start with "继续" is independently assessed in full.
const continuation = /^(?:继续(?:吧|做|做吧|执行|处理|完成|上次的任务|上面的任务|上一个任务|下一步|修复)?|接着(?:做|执行|处理|完成)吧?|按(?:上面|上述|之前|刚才|这个|原)(?:的)?方案(?:做|执行|继续|实施)吧?|(?:请)?(?:修复|解决|处理|修正)(?:上面|上述|之前|刚才|这些|这个|该)的?(?:问题|错误|报错|bug)|continue|go on|proceed|keep going|do it|fix (?:it|that|the above (?:issue|problem|bug)))$/i;
const progress = /^(?:(?:进度|进展|状态)(?:如何|怎样|怎么样|呢)?了?|(?:做|完成)得?怎么样了?|(?:做完|做好|完成|好|结束)了?吗|还(?:有|要|需)(?:多久|多长时间)|(?:做|进行)?到哪(?:里|一步)?了?|(?:汇报|报告|说说|更新|告诉我|看)(?:一下|下)?(?:当前|目前|现在|最新)?(?:进度|进展|状态)|status(?: update)?|any (?:updates?|progress)|what(?:'s| is) the status)$/i;
const summaryOnly = /^(?:(?:用一句话|简要|简单|简短|简明)?(?:总结|概括|小结)(?:一下|下)?(?:上面|上述|刚才|本次|当前|之前)?的?(?:内容|结论|进度|工作|结果|进展)?|(?:briefly )?summari[sz]e(?: (?:it|so far|the above))?|tldr)$/i;

function route({ text, context, previous, priority = 'balanced', override = 'auto', efforts = AUTO }) {
  if (typeof text !== 'string') throw Error('任务描述必须是文本');
  if (!['balanced', 'speed', 'quality'].includes(priority)) throw Error('未知的推理偏好');
  if (override !== 'auto' && !MANUAL.includes(override)) throw Error('未知的手动档位');
  if (!Array.isArray(efforts)) throw Error('未获取到模型支持的推理档位');
  const supported = new Set(efforts.map(item => typeof item === 'string' ? item : item?.reasoningEffort));
  const result = analyze({ text, context, scope: context?.files ? 'project' : 'question', priority });
  const phrase = text.trim().normalize('NFKC').replace(/[。，!?.,\s]+$/u, '')
    .replace(/^(?:好的?|行|可以|ok(?:ay)?)[,。\s]+/i, '')
    .replace(/^(?:请|帮我|可以|麻烦|please )\s*/i, '');
  const prior = previous?.continuationEffort ?? previous?.effort;
  const hasPrior = MANUAL.includes(prior);
  const short = phrase.length <= 64;
  const continuationOnly = short && continuation.test(phrase);
  const follow = hasPrior && continuationOnly;
  const brief = phrase.replace(/^(?:目前|当前|现在|只要|仅需|只需)/, '');
  const simple = short && (progress.test(brief) || summaryOnly.test(brief));
  const impact = result.dimensions.find(d => d.key === 'impact').value >= 75;
  const inherited = override === 'auto' && follow;
  let requested = AUTO[result.level - 1], note = result.headline;
  if (override !== 'auto') {
    requested = override;
    note = '本轮使用手动选择的档位。';
  } else if (follow) {
    requested = AUTO.includes(prior) ? prior : 'xhigh';
    note = '本轮继续上一项任务，沿用其推理强度' + (prior !== requested ? '，自动档最高为 xhigh。' : '。');
  } else if (simple) {
    requested = 'low';
    note = '本轮只需说明进度或概括已有内容。';
  } else if ((result.status === 'clarify' || continuationOnly) && !impact) {
    requested = 'low';
    note = '信息不足，先用轻量档澄清关键条件。';
  }
  const needsVerification = impact || result.status === 'verify' || (follow && !!previous.needsVerification);
  if (impact && result.status === 'clarify') {
    note = '任务影响较大，先补齐信息并核验操作范围。';
  } else if (needsVerification && (follow || override !== 'auto')) {
    note += '关键结论仍需核验。';
  }
  const available = MANUAL.slice(0, MANUAL.indexOf(requested) + 1).filter(e => supported.has(e));
  const effort = available.at(-1) || (override==='auto' && AUTO.find(e=>supported.has(e)));
  if (!effort) throw Error('模型不支持可用的推理档位，请手动选择支持的档位。');
  if (effort !== requested) note += '模型不支持 ' + requested + (available.length?'，已降至 ':'，使用最低可用档 ')+effort+'。';
  // A progress check does not erase the main task when "继续" follows it.
  const continuationEffort = simple && hasPrior ? prior : effort;
  return { ...result, effort, inherited, note, continuationEffort, briefFollowUp:simple || continuationOnly,
    needsVerification: simple && hasPrior ? !!previous.needsVerification : needsVerification };
}

module.exports = { scanProject, route };
