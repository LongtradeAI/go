import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Prefer Node's built-in SQLite (Node 22.5+). Older Node versions retain the
// JSONL/JSON fallback so the project can still start without native addons.
const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(moduleDir, '..', 'data');
const snapshotPath = path.join(DATA_DIR, 'snapshots.json');
const tokensPath = path.join(DATA_DIR, 'tokens.json');
const eventsPath = path.join(DATA_DIR, 'events.jsonl');
const databasePath = path.join(DATA_DIR, 'longtrade.sqlite');
let db = null;
let sqliteError = null;

function ensure() { fs.mkdirSync(DATA_DIR, { recursive: true }); }

try {
  const { DatabaseSync } = await import('node:sqlite');
  ensure();
  db = new DatabaseSync(databasePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS pair_cache (
      mint TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pair_cache_updated ON pair_cache(updated_at DESC);
    CREATE TABLE IF NOT EXISTS feed_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      received_at INTEGER NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feed_events_received ON feed_events(received_at DESC);
    CREATE TABLE IF NOT EXISTS feed_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
} catch (error) {
  sqliteError = error?.message || String(error);
  db = null;
}

export function storageStatus() {
  return {
    engine: db ? 'SQLite' : 'JSON fallback',
    database: db ? path.basename(databasePath) : null,
    cachedPairs: db ? Number(db.prepare('SELECT COUNT(*) AS n FROM pair_cache').get().n) : null,
    savedAt: db ? Number(db.prepare("SELECT value FROM feed_meta WHERE key='savedAt'").get()?.value || 0) : null,
    fallbackReason: db ? null : sqliteError
  };
}

export function loadSnapshot() {
  try {
    ensure();
    if (db) return db.prepare('SELECT payload FROM pair_cache ORDER BY updated_at DESC').all()
      .map(row => JSON.parse(row.payload));
    const data = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
    return Array.isArray(data.pairs) ? data.pairs : [];
  } catch { return []; }
}

export function persistFeed(feed) {
  ensure();
  const pairs = feed.snapshot();
  const savedAt = Date.now();
  if (db) {
    const upsert = db.prepare(`INSERT INTO pair_cache(mint,payload,updated_at) VALUES(?,?,?)
      ON CONFLICT(mint) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const pair of pairs) {
        const mint = pair?.baseToken?.address;
        if (mint) upsert.run(mint, JSON.stringify(pair), savedAt);
      }
      db.prepare(`DELETE FROM pair_cache WHERE mint NOT IN
        (SELECT mint FROM pair_cache ORDER BY updated_at DESC LIMIT 600)`).run();
      db.prepare(`INSERT INTO feed_meta(key,value) VALUES('savedAt',?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(String(savedAt));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return;
  }
  const payload = { savedAt, solUsd: feed.solUsd, status: feed.status(), pairs };
  fs.writeFileSync(snapshotPath, JSON.stringify(payload, null, 2));
  fs.writeFileSync(tokensPath, JSON.stringify(pairs.map(p => p.baseToken), null, 2));
}

export function appendEvent(event) {
  ensure();
  const receivedAt = Date.now();
  if (db) {
    db.prepare('INSERT INTO feed_events(received_at,payload) VALUES(?,?)')
      .run(receivedAt, JSON.stringify(event));
    // Bound local history to prevent unbounded disk growth.
    db.prepare('DELETE FROM feed_events WHERE id NOT IN (SELECT id FROM feed_events ORDER BY id DESC LIMIT 50000)').run();
    return;
  }
  fs.appendFileSync(eventsPath, JSON.stringify({ receivedAt, ...event }) + '\n');
}
