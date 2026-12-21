import { Directory, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';

let _db: SQLite.SQLiteDatabase | null = null;
/** База создана только что (первый запуск или после старой сборки): можно собрать её из папки Kept. */
export let freshDb = false;

/** Версия схемы. Старых форматов больше нет: при другой версии база создаётся заново (данные живут в папке Kept). */
const SCHEMA_VERSION = 100;

const SCHEMA = `
  CREATE TABLE originals (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,            -- link | text | photo | audio
    file_path TEXT,
    mime TEXT,
    text TEXT,
    url TEXT,
    note TEXT,
    note_audio_path TEXT,
    source_app TEXT,
    meta TEXT,
    captured_at TEXT NOT NULL,
    lat REAL,
    lon REAL,
    dir TEXT                       -- папка сохранения внутри Kept: Saves/2026-12/2026-12-21 10-15-03
  );
  CREATE TABLE cards (
    id TEXT PRIMARY KEY,
    original_id TEXT NOT NULL,
    type TEXT,
    title TEXT,
    summary TEXT,
    archived_at TEXT,
    date_start TEXT,
    date_end TEXT,
    lat REAL,
    lon REAL,
    place_name TEXT,
    address TEXT,
    with_whom TEXT,
    tags TEXT,
    props TEXT,
    entity_ref TEXT,
    confidence REAL,
    state TEXT NOT NULL DEFAULT 'pending',  -- pending | ready | error
    error TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    slot INTEGER NOT NULL DEFAULT 0,
    favorite INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    types TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX cards_state ON cards(state);
  CREATE INDEX cards_date ON cards(date_start);
  CREATE INDEX cards_orig ON cards(original_id, slot);
  CREATE INDEX cards_created ON cards(created_at);
  CREATE TABLE ai_results (
    id TEXT PRIMARY KEY,
    card_id TEXT NOT NULL,
    original_id TEXT,
    skill_id TEXT,
    skill_version INTEGER,
    model TEXT,
    raw_json TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX ai_results_orig ON ai_results(original_id, created_at);
  CREATE TABLE corrections (
    id TEXT PRIMARY KEY,
    card_id TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX corrections_card ON corrections(card_id, created_at);
  CREATE TABLE enrichments (
    card_id TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT,
    source TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (card_id, field)
  );
  CREATE TABLE reminders (
    id TEXT PRIMARY KEY,
    card_id TEXT NOT NULL,
    fire_at TEXT NOT NULL,
    notification_id TEXT,
    auto INTEGER NOT NULL DEFAULT 1,
    done INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX reminders_card ON reminders(card_id);
  CREATE TABLE entities_cache (
    ref TEXT PRIMARY KEY,
    payload TEXT,
    fetched_at TEXT NOT NULL
  );
  CREATE TABLE logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL,
    message TEXT NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL
  );
  CREATE VIRTUAL TABLE cards_fts USING fts5(
    card_id UNINDEXED, content, tokenize = 'unicode61 remove_diacritics 2'
  );
  CREATE TABLE card_types (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    plural TEXT NOT NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    parent TEXT NOT NULL DEFAULT 'card',
    fields TEXT NOT NULL DEFAULT '[]',
    has_place INTEGER NOT NULL DEFAULT 0,
    builtin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE chat (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    text TEXT,
    files TEXT NOT NULL DEFAULT '[]',
    audio_path TEXT,
    kind TEXT NOT NULL DEFAULT 'pending',
    card_ids TEXT NOT NULL DEFAULT '[]',
    question TEXT,
    answer TEXT,
    answer_ids TEXT NOT NULL DEFAULT '[]',
    action TEXT,
    action_result TEXT,
    error TEXT,
    context TEXT,
    reply_to TEXT
  );
  CREATE INDEX chat_time ON chat(created_at);
  CREATE TABLE fields (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    dtype TEXT NOT NULL,
    synonyms TEXT NOT NULL DEFAULT '[]',
    hint TEXT,
    options TEXT,
    unit TEXT,
    display TEXT,
    builtin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  -- Что уже лежит в папке Kept: ключ (card:<id>, save:<id>, chat:2026-12, settings:fields…) → подпись, имя и адрес файла
  CREATE TABLE vault_state (
    key TEXT PRIMARY KEY,
    sig TEXT,
    name TEXT,
    uri TEXT,
    mtime REAL
  );
  CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`;

/** Новые колонки добавляются к той же схеме без пересоздания базы (только добавление, без переделки данных). */
const EXTRA_COLUMNS: [string, string, string][] = [
  ['cards', 'trashed_at', 'TEXT'],
  ['vault_state', 'size', 'INTEGER'],
  ['vault_state', 'hash', 'TEXT'],
];

function ensureColumns(d: SQLite.SQLiteDatabase) {
  for (const [table, col, type] of EXTRA_COLUMNS) {
    const have = d.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`).some((c) => c.name === col);
    if (!have) d.execSync(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

/** Старые сборки: внутренние папки со старыми файлами больше не нужны. */
function dropOldFiles() {
  try {
    for (const name of ['originals', 'card-photos']) {
      const d = new Directory(Paths.document, name);
      if (d.exists) d.delete();
    }
  } catch {}
}

export function db(): SQLite.SQLiteDatabase {
  if (_db) return _db;
  const d = SQLite.openDatabaseSync('kept.db');
  d.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;');
  const row = d.getFirstSync<{ user_version: number }>('PRAGMA user_version');
  if ((row?.user_version ?? 0) !== SCHEMA_VERSION) {
    // Старая или пустая база: начинаем с чистого листа
    const tables = d.getAllSync<{ name: string; type: string }>(
      "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'cards_fts_%'",
    );
    for (const t of tables) d.execSync(`DROP ${t.type === 'view' ? 'VIEW' : 'TABLE'} IF EXISTS "${t.name}"`);
    d.execSync(`BEGIN; ${SCHEMA}; PRAGMA user_version = ${SCHEMA_VERSION}; COMMIT;`);
    if ((row?.user_version ?? 0) > 0) dropOldFiles();
    freshDb = true;
  }
  ensureColumns(d);
  _db = d;
  return d;
}

// Простейшая подписка на изменения данных: экраны перечитывают базу.
type Listener = () => void;
const listeners = new Set<Listener>();
let pending = false;

export function notifyChange() {
  if (pending) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    listeners.forEach((l) => {
      try {
        l();
      } catch {}
    });
  }, 80);
}

export function onChange(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const nowIso = () => new Date().toISOString();

export function getMeta(key: string): string | null {
  return db().getFirstSync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)?.value ?? null;
}

export function setMeta(key: string, value: string | null) {
  if (value === null) db().runSync('DELETE FROM meta WHERE key = ?', key);
  else db().runSync('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)', key, value);
}
