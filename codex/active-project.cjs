'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// The desktop route is a private, version-dependent hint. Never substitute a
// recent directory, conversation timestamp or display name for a project ID.
const native = p => typeof p === 'string' && !p.includes('\0') &&
  (process.platform === 'win32' ? /^[a-z]:[\\/]/i.test(p) : /^\/[^/]/.test(p));
const normalize = p => process.platform === 'win32' ? p.toLowerCase() : p;
// The current desktop store uses rollback journaling. A live WAL can make
// immutable SQLite snapshots stale. Fail closed without touching reader marks.
function stable(file) {
  if (fs.existsSync(file+'-journal') || fs.existsSync(file+'-wal')) return null;
  const info=fs.lstatSync(file,{bigint:true});
  return info.isFile() ? info.mtimeNs : null;
}

const ownerRequired=Symbol('scoped desktop');
function readSelection(file,owner) {
  const { DatabaseSync }=require('node:sqlite');
  let db;
  try {
    db=new DatabaseSync(pathToFileURL(file).href+'?mode=ro&immutable=1',
      {readOnly:true,allowExtension:false,timeout:100});
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN');
    // A machine can keep one last route for each signed-in account. Join
    // using the local workspace key, never a display name or row ordering.
    const scoped=db.prepare("SELECT 1 FROM settings WHERE key='settings-workspace-owner-v1' LIMIT 1").get();
    if(scoped&&!owner)return ownerRequired;
    const condition=scoped?
      " AND scope IN (SELECT s.scope FROM settings s, json_each(s.value) j WHERE s.key='settings-workspace-owner-v1' AND j.key=?)":"";
    const routes=db.prepare(
      "SELECT CASE json_type(value) WHEN 'text' THEN json_extract(value,'$') ELSE json_extract(value,'$.route') END route, json_extract(value,'$.row.sidebarThreadLocationId') location," +
      " json_extract(value,'$.projectId') projectId, json_extract(value,'$.projectPath') projectPath" +
      " FROM settings WHERE key='desktop-last-route-v1'"+condition+" LIMIT 2"
    ).all(...(scoped?[owner]:[]));
    if (routes.length!==1 || typeof routes[0].route!=='string') return null;
    const row=routes[0], url=row.route.split(/[?#]/,1)[0].replace(/\/+$/,'');
    const thread=/^\/(?:local|chatgpt|c|thread|threads|chatgpt\/c|chatgpt\/thread)\/([a-zA-Z0-9_-]+)$/.exec(url);
    const home=/^\/(?:(?:local|chatgpt)\/)?projects?\/([a-zA-Z0-9_-]+)$/.exec(url);
    const cloud=/^\/g\/(g-p-[a-fA-F0-9]{32})(?:-[^/]+)?\/project$/.exec(url);
    if (!thread && !home && !cloud && !/^(?:|\/(?:new|project|projects))$/.test(url)) return null;
    const ids=new Set();
    if (home || cloud) ids.add((home||cloud)[1]);
    if (typeof row.projectId==='string' && row.projectId) ids.add(row.projectId);
    const loc=/^(?:chatgpt-linked-project|chatgpt|codex|local|project):([a-zA-Z0-9_-]+)$/.exec(row.location);
    if (loc) ids.add(loc[1]);
    if (thread) {
      const selector='$."'+thread[1]+'"';
      const assignments=db.prepare(
        "SELECT json_extract(value,?) projectId, json_extract(value,?) kind " +
        "FROM settings WHERE key='thread-project-assignments' LIMIT 2"
      ).all(selector+'.projectId',selector+'.projectKind');
      if (assignments.length>1) return null;
      const link=assignments[0];
      if (link?.kind && !['local','chatgpt'].includes(link.kind)) return null;
      if (link?.projectId) ids.add(link.projectId);
      const host=db.prepare("SELECT json_extract(value,?) host FROM settings WHERE key='thread-project-membership-host-ids'").get(selector);
      if (host?.host && host.host!=='local') return null;
    }
    if (!ids.size) return native(row.projectPath)?row.projectPath:null;
    const lookup=db.prepare(
      "SELECT r.value path FROM settings s, json_each(s.value) p, json_each(p.value,'$.rootPaths') r " +
      "WHERE s.key='local-projects' AND (json_extract(p.value,'$.id')=? OR json_extract(p.value,'$.chatGptBacking.projectId')=?) LIMIT 2"
    );
    const candidates=new Set();
    for(const id of ids) {
      const rows=lookup.all(id,id);
      if (rows.length!==1 || !native(rows[0].path)) return null;
      candidates.add(rows[0].path);
    }
    if (row.projectPath) candidates.add(row.projectPath);
    return candidates.size===1 ? [...candidates][0] : null;
  } finally {db?.close();}
}

async function detectActiveProject(items,{codexHome=process.env.CODEX_HOME || path.join(os.homedir(),'.codex'),getOwner}={}) {
  try {
    if (!Array.isArray(items) || !items.length) return null;
    const file=path.join(codexHome,'.codex-global-state.sqlite');
    let stamp=stable(file);
    if (stamp===null) return null;
    let root=readSelection(file);
    if (root===ownerRequired) {
      const owner=await getOwner?.();
      if (!owner) return null;
      stamp=stable(file);
      if (stamp===null) return null;
      root=readSelection(file,owner);
    }
    if (!native(root)) return null;
    const actual=await fs.promises.realpath(root);
    if (!native(actual) || !(await fs.promises.stat(actual)).isDirectory()) return null;
    const matches=items.filter(p=>native(p.path) && normalize(p.path)===normalize(actual));
    return matches.length===1 && stamp===stable(file) ? matches[0] : null;
  } catch {return null;}
}
module.exports={detectActiveProject};
