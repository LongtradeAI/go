import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Resolve paths from this module's actual filesystem location (Windows-safe).
const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(moduleDir, '..', 'data');
const snapshotPath = path.join(DATA_DIR, 'snapshots.json');
const tokensPath = path.join(DATA_DIR, 'tokens.json');
const eventsPath = path.join(DATA_DIR, 'events.jsonl');
function ensure(){ fs.mkdirSync(DATA_DIR,{recursive:true}); }
export function loadSnapshot(){
  try { ensure(); const data=JSON.parse(fs.readFileSync(snapshotPath,'utf8')); return Array.isArray(data.pairs)?data.pairs:[]; }
  catch { return []; }
}
export function persistFeed(feed){
  ensure(); const pairs=feed.snapshot();
  const payload={savedAt:Date.now(),solUsd:feed.solUsd,status:feed.status(),pairs};
  fs.writeFileSync(snapshotPath,JSON.stringify(payload,null,2));
  fs.writeFileSync(tokensPath,JSON.stringify(pairs.map(p=>p.baseToken),null,2));
}
export function appendEvent(event){
  ensure(); fs.appendFileSync(eventsPath,JSON.stringify({receivedAt:Date.now(),...event})+'\n');
}
