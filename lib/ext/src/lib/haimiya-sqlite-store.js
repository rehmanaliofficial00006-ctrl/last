// cr: Abdul MD
// SQLiteStore with Node 22 built-in node:sqlite and automatic atomic JSON fallback (no native better-sqlite3 required)
'use strict'
Object.defineProperty(exports, "__esModule", { value: true });
const __hmDef = (m) => (m && m.__esModule ? m.default : m);
const __hmExports = {};
const fs = __hmDef(require("fs"));
const path = __hmDef(require("path"));
const { writeJsonAtomicSync } = require("../../../atomicjson.js");

let SqliteEngine = null;
try {
  const { DatabaseSync } = require("node:sqlite");
  SqliteEngine = { type: "node", open: (f) => new DatabaseSync(f) };
} catch {}

const ARRAY_KEY = "__array__";

class SQLiteStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.jsonPath = filePath.replace(/\.db$/i, "") + ".fallback.json";
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this._snap = new Map();
    this._jsonState = { kv: {}, meta: {} };
    this.sql = null;

    if (SqliteEngine) {
      try {
        this.sql = SqliteEngine.open(filePath);
        this.sql.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA mmap_size = 0; PRAGMA cache_size = -2000;");
        this.sql.exec(`
          CREATE TABLE IF NOT EXISTS kv (
            store TEXT NOT NULL,
            key   TEXT NOT NULL,
            value TEXT NOT NULL,
            PRIMARY KEY (store, key)
          );
          CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT
          );
        `);
        this._selectAll = this.sql.prepare("SELECT key, value FROM kv WHERE store = ? ORDER BY rowid");
        this._upsert = this.sql.prepare("INSERT INTO kv (store, key, value) VALUES (?, ?, ?) ON CONFLICT(store, key) DO UPDATE SET value = excluded.value");
        this._delete = this.sql.prepare("DELETE FROM kv WHERE store = ? AND key = ?");
        this._count = this.sql.prepare("SELECT COUNT(*) AS n FROM kv WHERE store = ?");
        this._clear = this.sql.prepare("DELETE FROM kv WHERE store = ?");
      } catch {
        this.sql = null;
      }
    }

    if (!this.sql) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.jsonPath, "utf8"));
        if (parsed && typeof parsed === "object") {
          this._jsonState = { kv: parsed.kv || {}, meta: parsed.meta || {} };
        }
      } catch {}
    }
  }

  _persistJson() {
    try { writeJsonAtomicSync(this.jsonPath, this._jsonState); } catch {}
  }

  hasStore(name) {
    if (this.sql) return (this._count.get(name)?.n || 0) > 0;
    return Object.keys(this._jsonState.kv[name] || {}).length > 0;
  }

  getMeta(key) {
    if (this.sql) return this.sql.prepare("SELECT value FROM meta WHERE key = ?").get(key)?.value ?? null;
    return this._jsonState.meta[key] ?? null;
  }

  setMeta(key, value) {
    if (this.sql) {
      this.sql.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value));
      return;
    }
    this._jsonState.meta[key] = String(value);
    this._persistJson();
  }

  load(name, defaults) {
    const snap = new Map();
    let data;
    if (this.sql) {
      const rows = this._selectAll.all(name);
      if (rows.length === 0) {
        data = structuredClone(defaults);
      } else if (rows.length === 1 && rows[0].key === ARRAY_KEY) {
        data = JSON.parse(rows[0].value);
        snap.set(ARRAY_KEY, rows[0].value);
      } else {
        data = {};
        for (const r of rows) {
          data[r.key] = JSON.parse(r.value);
          snap.set(r.key, r.value);
        }
      }
    } else {
      const bucket = this._jsonState.kv[name] || {};
      const keys = Object.keys(bucket);
      if (keys.length === 0) {
        data = structuredClone(defaults);
      } else if (keys.length === 1 && keys[0] === ARRAY_KEY) {
        data = JSON.parse(bucket[ARRAY_KEY]);
        snap.set(ARRAY_KEY, bucket[ARRAY_KEY]);
      } else {
        data = {};
        for (const k of keys) {
          data[k] = JSON.parse(bucket[k]);
          snap.set(k, bucket[k]);
        }
      }
    }
    this._snap.set(name, snap);
    return data;
  }

  save(name, data) {
    const snap = this._snap.get(name) || new Map();
    const next = new Map();
    if (Array.isArray(data)) {
      next.set(ARRAY_KEY, JSON.stringify(data));
    } else {
      for (const k of Object.keys(data || {})) {
        const v = data[k];
        if (v === undefined) continue;
        next.set(k, JSON.stringify(v));
      }
    }
    const upserts = [];
    for (const [k, v] of next) if (snap.get(k) !== v) upserts.push([k, v]);
    const deletes = [];
    for (const k of snap.keys()) if (!next.has(k)) deletes.push(k);

    if (upserts.length || deletes.length) {
      if (this.sql) {
        this.sql.exec("BEGIN");
        try {
          for (const [k, v] of upserts) this._upsert.run(name, k, v);
          for (const k of deletes) this._delete.run(name, k);
          this.sql.exec("COMMIT");
        } catch (err) {
          try { this.sql.exec("ROLLBACK"); } catch {}
          throw err;
        }
      } else {
        this._jsonState.kv[name] = this._jsonState.kv[name] || {};
        for (const [k, v] of upserts) this._jsonState.kv[name][k] = v;
        for (const k of deletes) delete this._jsonState.kv[name][k];
        this._persistJson();
      }
    }
    this._snap.set(name, next);
    return { upserts: upserts.length, deletes: deletes.length };
  }

  clear(name) {
    if (this.sql) this._clear.run(name);
    else { delete this._jsonState.kv[name]; this._persistJson(); }
    this._snap.set(name, new Map());
  }

  checkpoint() {
    if (this.sql) { try { this.sql.exec("PRAGMA wal_checkpoint(TRUNCATE)"); } catch {} }
  }

  close() {
    try {
      this.checkpoint();
      if (this.sql) this.sql.close();
    } catch {}
  }
}

const _opened = new Map();

function openStore(filePath) {
  const key = path.resolve(filePath);
  let st = _opened.get(key);
  if (!st) {
    st = new SQLiteStore(key);
    _opened.set(key, st);
  }
  return st;
}

function importJsonOnce(store, name, jsonPath) {
  try {
    if (store.hasStore(name) || !fs.existsSync(jsonPath)) return null;
    const raw = fs.readFileSync(jsonPath, "utf-8").trim();
    if (!raw) return null;
    const data = JSON.parse(raw);
    store.load(name, Array.isArray(data) ? [] : {});
    store.save(name, data);
    fs.renameSync(jsonPath, `${jsonPath}.migrated.bak`);
    return data;
  } catch {
    return null;
  }
}

Object.defineProperty(__hmExports, "SQLiteStore", { enumerable: true, get: () => SQLiteStore });
Object.defineProperty(__hmExports, "openStore", { enumerable: true, get: () => openStore });
Object.defineProperty(__hmExports, "importJsonOnce", { enumerable: true, get: () => importJsonOnce });
Object.defineProperties(exports, Object.getOwnPropertyDescriptors(__hmExports));
