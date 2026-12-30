'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {CodexTransport} = require('./transport.cjs');

const {router:ROUTER_PROMPT} = require('./prompts.json');
const levels = ['low','medium','high','xhigh'];

function question(text, context, previous) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('缺少待判档的任务。');
  const chars = Array.from(text.trim());
  const data = {task: chars.length <= 640 ? chars.join('')
    : chars.slice(0,480).join('') + '\n…（中间省略）…\n' + chars.slice(-160).join('')};
  for (const key of ['files','modules']) {
    const value = context?.[key];
    if (Number.isSafeInteger(value) && value > 0) data[key] = value;
  }
  const prior = previous?.continuationEffort ?? previous?.effort ?? previous;
  if (levels.includes(prior)) data.previous = levels.indexOf(prior)+1;
  return JSON.stringify(data);
}

// isolatedDynamicTools is an experimental handshake. Older servers may ignore
// unknown fields; never send the task until the server has confirmed isolation.
class IsolatedRouter extends CodexTransport {
  async _call(method, params) {
    if (method === 'initialize') {
      return super._call(method,{...params,capabilities:{experimentalApi:true}});
    }
    if (method === 'thread/start') {
      const result = await super._call(method,{
        ...params, ephemeral:true, isolatedDynamicTools:true, dynamicTools:[], environments:[],
        baseInstructions:'', developerInstructions:ROUTER_PROMPT,
        config:{model_reasoning_effort:'low',web_search:'disabled'}
      });
      const empty = x => Array.isArray(x) && x.length===0;
      if (result.isolatedDynamicTools !== true || result.thread?.ephemeral !== true ||
          result.sandbox?.type !== 'readOnly' || result.sandbox.networkAccess !== false ||
          !empty(result.thread.environments) || !empty(result.instructionSources) ||
          !empty(result.runtimeWorkspaceRoots) || !empty(result.thread.turns)) {
        throw new Error('Codex 未确认判档线程已隔离。');
      }
      this.isolated = true;
      return result;
    }
    if (method === 'turn/start') {
      if (!this.isolated || params.effort !== 'low') throw new Error('判档前置条件不满足。');
      this.isolated = false;
      return super._call(method,{...params,environments:[]});
    }
    return super._call(method,params);
  }
}

async function classify({executable,text,context,previous,signal,spawnFn,timeoutMs=10000}) {
  signal?.throwIfAborted();
  const payload = question(text,context,previous);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'reasoning-route-'));
  let client, timer, abort;
  try {
    return await new Promise((resolve,reject) => {
      let output;
      client = new IsolatedRouter({
        executable, cwd, access:'read-only', spawnFn, timeoutMs,
        onEvent(evt) {
          if (evt.type === 'delta') return;
          if (evt.type === 'message' && output === undefined && /^[1-4]$/.test(evt.text.trim())) {
            output = levels[Number(evt.text.trim())-1];
            return;
          }
          if (evt.type === 'done' && evt.status === 'completed' && output) resolve(output);
          else reject(new Error('未收到有效的单档判定。'));
        }
      });
      abort = () => reject(signal.reason || new Error('已取消判档。'));
      signal?.addEventListener('abort',abort,{once:true});
      timer = setTimeout(() => reject(new Error('判档超时。')), timeoutMs);
      client.send({text:payload,effort:'low'}).catch(reject);
    });
  } finally {
    clearTimeout(timer);
    if (abort) signal?.removeEventListener('abort',abort);
    // Windows may keep the working directory locked until process exit.
    // Only remove our empty directory, never files created by other programs.
    const cleanup = () => fs.rmdir(cwd,()=>{});
    if (client?.process && !client.closed) client.process.once('close',cleanup);
    client?.close();
    cleanup();
  }
}

module.exports = {classify, ROUTER_PROMPT};
