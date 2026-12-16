import { db, notifyChange, nowIso } from './db';
import { ulid } from './lib/ids';
import { normalizeDate } from './lib/dates';
import { CARD_TYPES, type CardType } from './theme';
import { getOriginal } from './originals';

export type CardState = 'pending' | 'ready' | 'error';

export type CardRow = {
  id: string;
  original_id: string;
  type: CardType | null;
  title: string | null;
  summary: string | null;
  archived_at: string | null;
  date_start: string | null;
  date_end: string | null;
  lat: number | null;
  lon: number | null;
  place_name: string | null;
  address: string | null;
  with_whom: string | null;
  tags: string | null;
  props: string | null;
  entity_ref: string | null;
  confidence: number | null;
  state: CardState;
  error: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
};

export type Props = {
  city?: string;
  category?: string;
  year?: number;
  film_kind?: 'film' | 'series';
  author?: string;
  book_kind?: 'book' | 'article';
  source_site?: string;
  price?: string;
  note_text?: string;
  transcript?: string;
  search_query?: string;
  clarify?: string;
  image?: string;
  link_title?: string;
  osm_id?: string;
  [k: string]: unknown;
};

export type Card = Omit<CardRow, 'tags' | 'props'> & { tags: string[]; props: Props };

export function parseCard(r: CardRow): Card {
  let tags: string[] = [];
  let props: Props = {};
  try {
    tags = r.tags ? JSON.parse(r.tags) : [];
  } catch {}
  try {
    props = r.props ? JSON.parse(r.props) : {};
  } catch {}
  return { ...r, tags: Array.isArray(tags) ? tags : [], props: props && typeof props === 'object' ? props : {} };
}

/** Поля, которые человек может поправить. Поля из props пишутся как 'props.<имя>'. */
export const TOP_FIELDS = ['type', 'title', 'summary', 'date_start', 'date_end', 'with_whom', 'place_name', 'address', 'lat', 'lon', 'tags', 'entity_ref', 'archived_at'] as const;

type Fields = Record<string, unknown> & { props: Props };

const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null);

/** Код переводит ответ ИИ в поля карточки. */
export function aiToFields(j: Record<string, unknown>): Fields {
  const type = CARD_TYPES.includes(j.type as CardType) ? (j.type as CardType) : 'note';
  const tags = Array.isArray(j.tags) ? (j.tags as unknown[]).map(s).filter(Boolean).slice(0, 3) : [];
  const props: Props = {};
  for (const k of ['city', 'category', 'film_kind', 'author', 'book_kind', 'source_site', 'price', 'note_text', 'transcript', 'search_query', 'clarify']) {
    const v = s(j[k]);
    if (v) props[k] = v;
  }
  const year = n(j.year);
  if (year) props.year = Math.round(year);
  const lat = n(j.lat);
  const lon = n(j.lon);
  const okCoords = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
  return {
    type,
    title: s(j.title),
    summary: s(j.summary),
    date_start: normalizeDate(j.date_start),
    date_end: normalizeDate(j.date_end),
    with_whom: s(j.with_whom),
    place_name: s(j.place_name),
    address: s(j.address),
    lat: okCoords ? lat : null,
    lon: okCoords ? lon : null,
    tags,
    confidence: n(j.confidence),
    props,
  };
}

function applyField(f: Fields, field: string, value: unknown) {
  if (field.startsWith('props.')) {
    const k = field.slice(6);
    if (value === null || value === undefined || value === '') delete f.props[k];
    else f.props[k] = value;
  } else {
    f[field] = value;
  }
}

/** Собирает карточку: ответ ИИ → дополнения из внешних баз → правки человека (правки всегда побеждают). */
export function assembleCard(cardId: string) {
  const d = db();
  const card = d.getFirstSync<CardRow>('SELECT * FROM cards WHERE id = ?', cardId);
  if (!card) return;
  const ai = d.getFirstSync<{ raw_json: string }>('SELECT raw_json FROM ai_results WHERE card_id = ? ORDER BY created_at DESC, id DESC LIMIT 1', cardId);
  let f: Fields;
  if (ai) {
    try {
      f = aiToFields(JSON.parse(ai.raw_json));
    } catch {
      f = { props: {} };
    }
  } else {
    const c = parseCard(card);
    f = { type: c.type, title: c.title, props: {}, tags: [] };
  }
  f.archived_at = null;
  f.entity_ref = null;
  const enr = d.getAllSync<{ field: string; value: string | null }>('SELECT field, value FROM enrichments WHERE card_id = ?', cardId);
  for (const e of enr) {
    const v = e.value === null ? null : JSON.parse(e.value);
    // Дополнения не затирают то, что уже дал ИИ, кроме координат и ссылок на объект
    const cur = e.field.startsWith('props.') ? f.props[e.field.slice(6)] : f[e.field];
    if (cur === null || cur === undefined || cur === '' || ['lat', 'lon', 'entity_ref'].includes(e.field)) applyField(f, e.field, v);
  }
  const corr = d.getAllSync<{ field: string; value: string | null }>(
    'SELECT field, value FROM corrections WHERE card_id = ? ORDER BY created_at ASC, id ASC',
    cardId,
  );
  for (const c of corr) applyField(f, c.field, c.value === null ? null : JSON.parse(c.value));

  const now = nowIso();
  d.runSync(
    `UPDATE cards SET type=?, title=?, summary=?, archived_at=?, date_start=?, date_end=?, lat=?, lon=?, place_name=?, address=?,
       with_whom=?, tags=?, props=?, entity_ref=?, confidence=?, updated_at=? WHERE id=?`,
    (f.type as string) ?? null,
    (f.title as string) ?? card.title,
    (f.summary as string) ?? null,
    (f.archived_at as string) ?? null,
    (f.date_start as string) ?? null,
    (f.date_end as string) ?? null,
    (f.lat as number) ?? null,
    (f.lon as number) ?? null,
    (f.place_name as string) ?? null,
    (f.address as string) ?? null,
    (f.with_whom as string) ?? null,
    JSON.stringify(f.tags ?? []),
    JSON.stringify(f.props ?? {}),
    (f.entity_ref as string) ?? null,
    (f.confidence as number) ?? card.confidence,
    now,
    cardId,
  );
  reindex(cardId);
}

export function reindex(cardId: string) {
  const d = db();
  const r = d.getFirstSync<CardRow>('SELECT * FROM cards WHERE id = ?', cardId);
  if (!r) return;
  const c = parseCard(r);
  const o = getOriginal(c.original_id);
  const parts = [
    c.title, c.summary, c.place_name, c.address, c.with_whom, c.tags.join(' '),
    ...Object.values(c.props).filter((v) => typeof v === 'string' || typeof v === 'number').map(String),
    o?.text, o?.url, o?.note,
  ].filter(Boolean);
  d.runSync('DELETE FROM cards_fts WHERE card_id = ?', cardId);
  d.runSync('INSERT INTO cards_fts(card_id, content) VALUES (?, ?)', cardId, parts.join('\n'));
}

export function addCorrection(cardId: string, field: string, value: unknown) {
  db().runSync(
    'INSERT INTO corrections(id, card_id, field, value, created_at) VALUES (?,?,?,?,?)',
    ulid(), cardId, field, value === undefined ? null : JSON.stringify(value), nowIso(),
  );
  assembleCard(cardId);
  notifyChange();
}

export function setEnrichment(cardId: string, field: string, value: unknown, source: string) {
  db().runSync(
    'INSERT OR REPLACE INTO enrichments(card_id, field, value, source, created_at) VALUES (?,?,?,?,?)',
    cardId, field, value === undefined ? null : JSON.stringify(value), source, nowIso(),
  );
}

export function correctedFields(cardId: string): Set<string> {
  const rows = db().getAllSync<{ field: string }>('SELECT DISTINCT field FROM corrections WHERE card_id = ?', cardId);
  return new Set(rows.map((r) => r.field));
}

export function archiveCard(cardId: string, archived = true) {
  addCorrection(cardId, 'archived_at', archived ? nowIso() : null);
}

export function deleteCard(cardId: string) {
  const d = db();
  for (const t of ['ai_results', 'corrections', 'enrichments', 'reminders', 'cards_fts']) d.runSync(`DELETE FROM ${t} WHERE card_id = ?`, cardId);
  d.runSync('DELETE FROM cards WHERE id = ?', cardId);
  notifyChange();
}

export function getCard(id: string): Card | null {
  const r = db().getFirstSync<CardRow>('SELECT * FROM cards WHERE id = ?', id);
  return r ? parseCard(r) : null;
}

export function allCards(includeArchived = false): Card[] {
  const rows = db().getAllSync<CardRow>(
    `SELECT * FROM cards ${includeArchived ? '' : 'WHERE archived_at IS NULL'} ORDER BY created_at DESC`,
  );
  return rows.map(parseCard);
}

export function searchCards(q: string, opts: { archived: boolean; types: CardType[]; period: 'all' | 'future' | 'past' }): Card[] {
  const tokens = q
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0)
    .slice(0, 8);
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (tokens.length) {
    where.push('id IN (SELECT card_id FROM cards_fts WHERE cards_fts MATCH ?)');
    args.push(tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' '));
  }
  where.push(opts.archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL');
  if (opts.types.length) {
    where.push(`type IN (${opts.types.map(() => '?').join(',')})`);
    args.push(...opts.types);
  }
  const today = new Date().toISOString().slice(0, 10);
  if (opts.period === 'future') {
    where.push('date_start >= ?');
    args.push(today);
  } else if (opts.period === 'past') {
    where.push('date_start < ?');
    args.push(today);
  }
  const rows = db().getAllSync<CardRow>(
    `SELECT * FROM cards WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 300`,
    ...args,
  );
  return rows.map(parseCard);
}

export function aiHistory(cardId: string) {
  return db().getAllSync<{ id: string; model: string; skill_id: string; skill_version: number; raw_json: string; created_at: string }>(
    'SELECT * FROM ai_results WHERE card_id = ? ORDER BY created_at DESC',
    cardId,
  );
}

export function setState(cardId: string, state: CardState, error: string | null = null) {
  db().runSync('UPDATE cards SET state = ?, error = ?, updated_at = ? WHERE id = ?', state, error, nowIso(), cardId);
  notifyChange();
}
