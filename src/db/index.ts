import * as SQLite from 'expo-sqlite';

let _db: SQLite.SQLiteDatabase | null = null;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS originals (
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
    captured_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cards (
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
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS cards_state ON cards(state);
  CREATE INDEX IF NOT EXISTS cards_date ON cards(date_start);
  CREATE TABLE IF NOT EXISTS ai_results (
    id TEXT PRIMARY KEY,
    card_id TEXT NOT NULL,
    skill_id TEXT,
    skill_version INTEGER,
    model TEXT,
    raw_json TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ai_results_card ON ai_results(card_id, created_at);
  CREATE TABLE IF NOT EXISTS corrections (
    id TEXT PRIMARY KEY,
    card_id TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS corrections_card ON corrections(card_id, created_at);
  CREATE TABLE IF NOT EXISTS enrichments (
    card_id TEXT NOT NULL,
    field TEXT NOT NULL,
    value TEXT,
    source TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (card_id, field)
  );
  CREATE TABLE IF NOT EXISTS reminders (
    id TEXT PRIMARY KEY,
    card_id TEXT NOT NULL,
    fire_at TEXT NOT NULL,
    notification_id TEXT,
    auto INTEGER NOT NULL DEFAULT 1,
    done INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS reminders_card ON reminders(card_id);
  CREATE TABLE IF NOT EXISTS entities_cache (
    ref TEXT PRIMARY KEY,
    payload TEXT,
    fetched_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL,
    message TEXT NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS cards_fts USING fts5(
    card_id UNINDEXED, content, tokenize = 'unicode61 remove_diacritics 2'
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS card_types (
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
  ALTER TABLE cards ADD COLUMN slot INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE ai_results ADD COLUMN original_id TEXT;
  UPDATE ai_results SET original_id = (SELECT original_id FROM cards WHERE cards.id = ai_results.card_id);
  CREATE INDEX IF NOT EXISTS ai_results_orig ON ai_results(original_id, created_at);
  CREATE INDEX IF NOT EXISTS cards_orig ON cards(original_id, slot);
  ALTER TABLE originals ADD COLUMN lat REAL;
  ALTER TABLE originals ADD COLUMN lon REAL;
  `,
  `
  CREATE TABLE IF NOT EXISTS chat (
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
    context TEXT
  );
  CREATE INDEX IF NOT EXISTS chat_time ON chat(created_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS fields (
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
  ALTER TABLE cards ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cards ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cards ADD COLUMN expires_at TEXT;
  ALTER TABLE cards ADD COLUMN types TEXT;
  UPDATE cards SET types = json_array(type) WHERE type IS NOT NULL;
  `,
  `
  ALTER TABLE chat ADD COLUMN reply_to TEXT;
  `,
];

export function db(): SQLite.SQLiteDatabase {
  if (_db) return _db;
  const d = SQLite.openDatabaseSync('kept.db');
  d.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;');
  const row = d.getFirstSync<{ user_version: number }>('PRAGMA user_version');
  let v = row?.user_version ?? 0;
  while (v < MIGRATIONS.length) {
    d.execSync(`BEGIN; ${MIGRATIONS[v]}; PRAGMA user_version = ${v + 1}; COMMIT;`);
    v++;
  }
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
  }, 30);
}

export function onChange(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const nowIso = () => new Date().toISOString();
