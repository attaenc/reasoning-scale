'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');

const windows = process.platform === 'win32';
const keyOf = p => windows ? p.toLowerCase() : p;
const idOf = p => Buffer.from(keyOf(p)).toString('base64url');
const localPath = p => typeof p === 'string' && !p.includes('\0') &&
  (windows ? /^[a-z]:[\\/]/i.test(p) : p.startsWith('/') && !p.startsWith('//'));
const ancestor = (parent, child) => {
  const rel = path.relative(parent,child);
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
};

// This desktop cache is optional and version-dependent. Only select the
// display name and local roots. Immutable read mode avoids journal writes.
function desktopRoots(codexHome) {
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    const file = pathToFileURL(path.join(codexHome,'.codex-global-state.sqlite'));
    db = new DatabaseSync(file.href + '?mode=ro&immutable=1',
      {readOnly:true,allowExtension:false,timeout:200});
    return db.prepare(
      "SELECT json_extract(p.value,'$.name') AS name, r.value AS path " +
      "FROM settings s, json_each(s.value) p, json_each(p.value,'$.rootPaths') r " +
      "WHERE s.key='local-projects' AND r.type='text' LIMIT 1000"
    ).all();
  } catch { return []; }
  finally { db?.close(); }
}

// Look only one level down. Ignore hidden folders and migration backups.
async function folderRoots(directory) {
  const rows = [];
  try {
    for await (const ent of await fs.opendir(directory)) {
      if (!ent.isDirectory() || ent.name.startsWith('.') ||
          /\.migration-(?:verified|backup)-\d+$/i.test(ent.name)) continue;
      rows.push({name:ent.name,path:path.join(directory,ent.name)});
      if (rows.length >= 1000) break;
    }
  } catch { /* A redirected or absent Documents directory is optional. */ }
  return rows;
}

function createCatalog(options={}) {
  const home = path.resolve(options.home || os.homedir());
  const codexHome = options.codexHome || (!options.home && process.env.CODEX_HOME) || path.join(home,'.codex');
  const directory = options.documents || path.join(home,'Documents','ChatGPT');
  const local = (!options.home && process.env.LOCALAPPDATA) || path.join(home,'AppData','Local');
  const store = options.storeDir || path.join(local,'ReasoningScale');
  const prefs = path.join(store,'project-catalog.json');
  const now = options.now || Date.now;

  async function validate(folder) {
    if (!localPath(folder)) return null;
    try {
      const candidate = path.resolve(folder);
      const stat = await fs.lstat(candidate);
      if (stat.isSymbolicLink()) {
        const target = await fs.readlink(candidate);
        if (path.isAbsolute(target) && !localPath(target)) return null;
      }
      // Resolve registered directory junctions, so two aliases share one id.
      const actual = await fs.realpath(candidate);
      if (!localPath(actual) || path.parse(actual).root === actual ||
          ancestor(actual,home) || ancestor(codexHome,actual) ||
          !(await fs.stat(actual)).isDirectory()) return null;
      await fs.access(actual,fs.constants.R_OK);
      return actual;
    } catch { return null; }
  }

  async function readPrefs() {
    try {
      const info = await fs.lstat(prefs);
      if (!info.isFile() || info.size > 2097152) return [];
      const data = JSON.parse(await fs.readFile(prefs,'utf8'));
      return Array.isArray(data) ? data.filter(e=>localPath(e?.path)).slice(0,1000) : [];
    } catch { return []; }
  }
  async function save(rows) {
    const tmp = prefs + '.' + randomUUID() + '.tmp';
    try {
      await fs.mkdir(store,{recursive:true});
      await fs.writeFile(tmp,JSON.stringify(rows),{flag:'wx',mode:0o600});
      await fs.rename(tmp,prefs);
    } catch {
      await fs.unlink(tmp).catch(()=>{});
      throw Error('未能保存项目记录，请检查本机应用目录的写入权限。');
    }
  }

  async function collect(saved) {
    const dirs = await folderRoots(directory);
    const preferences = new Map(saved.map(p=>[idOf(p.path),p]));
    const seen = new Map();
    for (const [source,rows] of [['codex',desktopRoots(codexHome)],['folder',dirs],['manual',saved]]) {
      for (const row of rows) {
        const actual = await validate(row.path);
        if (!actual) continue;
        const id = idOf(actual);
        if (seen.has(id)) continue;
        const pref = preferences.get(id);
        const name = typeof row.name === 'string' && row.name.trim() || path.basename(actual);
        seen.set(id,{id,name,path:actual,source,pinned:pref?.pinned===true,
          lastUsed:Number.isSafeInteger(pref?.lastUsed) && pref.lastUsed>0 ? pref.lastUsed : 0});
      }
    }
    return [...seen.values()].sort((a,b)=>b.pinned-a.pinned || b.lastUsed-a.lastUsed ||
      Number(b.source==='codex')-Number(a.source==='codex') || a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
  }

  // Serialize edits from concurrent UI requests and recheck each target at
  // selection time. The preference file contains no source or prompt text.
  let pending=Promise.resolve();
  function update({id,folder,pin,manual=false}) {
    const work = pending.then(async()=>{
      const saved = await readPrefs();
      const entries = await collect(saved);
      let selected;
      if (manual) {
        const actual = await validate(folder);
        if (!actual) throw Error('请选择本机可访问的项目文件夹，避免根目录或用户主目录。');
        id = idOf(actual);
        selected = entries.find(p=>p.id===id) ||
          {id,name:path.basename(actual),path:actual,source:'manual',pinned:false,lastUsed:0};
      } else selected = entries.find(p=>p.id===id);
      if (!selected || await validate(selected.path)!==selected.path) {
        throw Error('项目已移动或不可访问，请刷新列表后重新选择。');
      }
      if (pin===undefined) selected.lastUsed = now();
      else selected.pinned = pin;
      const {path:folderPath,pinned,lastUsed}=selected;
      const rest = saved.filter(row=>idOf(row.path)!==id);
      await save([{path:folderPath,pinned,lastUsed},...rest].slice(0,1000));
      return selected;
    });
    pending = work.catch(()=>{});
    return work;
  }
  return {
    async list() { await pending; return collect(await readPrefs()); },
    select(id) { return update({id}); },
    add(folder) { return update({folder,manual:true}); },
    async pin(id,value) {
      if (typeof value !== 'boolean') throw Error('置顶设置无效。');
      return update({id,pin:value});
    }
  };
}

module.exports = {createCatalog};
