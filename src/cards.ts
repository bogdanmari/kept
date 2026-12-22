import { db, notifyChange, nowIso } from './db';
import { ulid } from './lib/ids';
import { normalizeDate } from './lib/dates';
import type { CardType } from './theme';
import { ensureNoteType, ensureTypeField, getType, typeExists, typeFields, type ResolvedField } from './types';
import { decodeDate, decodePeriod, decodePlace, encodePlace, fromLegacy, isValid, splitList, encodeList } from './values';
import { findField, getField, parseValue } from './fields';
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
  slot: number;
  favorite: number;
  hidden: number;
  expires_at: string | null;
  types: string | null;
  trashed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Props = {
  city?: string;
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
export const TOP_FIELDS = ['type', 'title', 'summary', 'date_start', 'date_end', 'with_whom', 'place_name', 'address', 'lat', 'lon', 'tags', 'entity_ref', 'archived_at', 'favorite', 'hidden', 'expires_at', 'trashed_at'] as const;

type Fields = Record<string, unknown> & { props: Props };

const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null);

/** Достаёт из ответа ИИ список карточек {cards:[...]}. */
export function aiCards(raw: Record<string, unknown>): Record<string, unknown>[] {
  return Array.isArray(raw.cards) ? (raw.cards.filter((c) => c && typeof c === 'object') as Record<string, unknown>[]) : [];
}

/** Служебные значения из ответа ИИ, которые хранятся в props. */
const AI_PROPS = ['city', 'search_query', 'clarify', 'entity_kind'];

/** Код переводит одну карточку из ответа ИИ в поля карточки. */
export function aiToFields(j: Record<string, unknown>, raw?: Record<string, unknown>): Fields {
  const t = s(j.type);
  const type = t && typeExists(t) ? t : ensureNoteType();
  const tags = Array.isArray(j.tags) ? (j.tags as unknown[]).map(s).filter(Boolean).slice(0, 5) : [];
  const props: Props = {};
  for (const k of AI_PROPS) {
    const v = s(j[k]);
    if (v) props[k] = v;
  }
  const own = typeFields(getType(type));
  if (Array.isArray(j.fields)) {
    for (const f of j.fields as { key?: unknown; value?: unknown }[]) {
      const rawKey = s(f?.key);
      if (!rawKey || f?.value === undefined || f?.value === null || f?.value === '') continue;
      // Ключ — id поля словаря; если ИИ написал название или синоним, находим поле по нему
      const def = own.find((x) => x.key === rawKey) ?? getField(rawKey) ?? findField(rawKey);
      const key = def ? ('key' in def ? (def as { key: string }).key : def.id) : rawKey;
      const v = def ? parseValue(def.dtype, f.value) : s(f.value);
      if (v !== null && v !== undefined) props[key] = v;
    }
  }
  const tr = raw ? s(raw.transcript) : null;
  if (tr && !props.transcript) props.transcript = tr;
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
    expires_at: normalizeDate(j.expires_at),
    confidence: n(j.confidence),
    props,
  };
}

/** Карточка, прочитанная из файла папки Kept (см. vault/format.ts), в поля карточки. */
export function folderToFields(c: Record<string, unknown>): Fields {
  const props = c.props && typeof c.props === 'object' && !Array.isArray(c.props) ? { ...(c.props as Props) } : {};
  const type = s(c.type);
  return {
    type: type && typeExists(type) ? type : ensureNoteType(),
    title: s(c.title) ?? '',
    summary: s(c.summary),
    date_start: normalizeDate(c.date_start),
    date_end: normalizeDate(c.date_end),
    with_whom: s(c.with_whom),
    place_name: s(c.place_name),
    address: s(c.address),
    lat: n(c.lat),
    lon: n(c.lon),
    tags: Array.isArray(c.tags) ? (c.tags as unknown[]).map(s).filter(Boolean) : [],
    expires_at: normalizeDate(c.expires_at),
    archived_at: s(c.archived_at),
    trashed_at: s(c.trashed_at),
    favorite: c.favorite ? 1 : 0,
    hidden: c.hidden ? 1 : 0,
    entity_ref: s(c.entity_ref),
    confidence: n(c.confidence),
    props,
  };
}

// ——— Бывшие общие поля «Когда», «Где», «С кем» живут в полях категории ———

const LEGACY_TOP = ['date_start', 'date_end', 'place_name', 'address', 'lat', 'lon', 'with_whom'];

/**
 * ИИ, геокодер и старые правки дают «Когда/Где/С кем» отдельными колонками. Переносим их в поля категории
 * when / where / with_whom (поле добавляется в категорию само). override — колонки, которые человек поправил:
 * они побеждают значение поля.
 */
function foldLegacy(f: Fields, override: Set<string>) {
  const type = f.type as string | null;
  const has = (k: string) => f.props[k] !== undefined && f.props[k] !== null && f.props[k] !== '';
  const ds = s(f.date_start);
  const de = s(f.date_end);
  if ((ds || de) && (!has('when') || override.has('date_start') || override.has('date_end'))) {
    const a = ds ? fromLegacy('date', ds) : null;
    const b = de ? fromLegacy('date', de) : null;
    const period = b && b !== a;
    if (type) ensureTypeField(type, 'when', period ? 'from_to' : undefined);
    const wantPeriod = type ? typeFields(getType(type)).find((x) => x.key === 'when')?.dtype === 'period' : false;
    f.props.when = period || wantPeriod ? `${a ?? ''}/${b ?? a ?? ''}` : a;
  }
  const lat = n(f.lat);
  const lon = n(f.lon);
  const pn = s(f.place_name);
  const ad = s(f.address);
  if ((pn || ad || (lat !== null && lon !== null)) && (!has('where') || ['place_name', 'address', 'lat', 'lon'].some((k) => override.has(k)))) {
    const name = [pn, ad && ad !== pn ? ad : null].filter(Boolean).join(', ');
    const v = encodePlace({ name, lat, lon });
    if (v) {
      if (type) ensureTypeField(type, 'where');
      f.props.where = v;
    }
  }
  const ww = s(f.with_whom);
  if (ww && (!has('with_whom') || override.has('with_whom'))) {
    if (type) ensureTypeField(type, 'with_whom');
    f.props.with_whom = encodeList(ww.split(/\s*[;,]\s*/));
  }
}

/** Значения полей категории — строгим текстом. Старые числа/списки/объекты переводим; непонятный текст оставляем как есть. */
function normalizeProps(f: Fields) {
  const type = f.type as string | null;
  if (!type) return;
  for (const fd of typeFields(getType(type))) {
    const v = f.props[fd.key];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'string') continue;
    const t = fromLegacy(fd.dtype, v, { options: fd.options, unit: fd.unit });
    if (t === null) delete f.props[fd.key];
    else f.props[fd.key] = t;
  }
}

/** Колонки для Календаря, Карты, Ленты и списков — из полей категории (первое поле с датой, первое с местом). */
function deriveColumns(f: Fields) {
  const type = f.type as string | null;
  const fields: ResolvedField[] = type ? typeFields(getType(type)) : [];
  const ordered = (pred: (x: ResolvedField) => boolean, prefer: string) => [...fields.filter((x) => x.key === prefer && pred(x)), ...fields.filter((x) => x.key !== prefer && pred(x))];
  f.date_start = null;
  f.date_end = null;
  for (const fd of ordered((x) => x.dtype === 'date' || x.dtype === 'period', 'when')) {
    const v = f.props[fd.key];
    if (typeof v !== 'string') continue;
    const tIso = (x: string | null) => (x ? x.replace(' ', 'T') : null);
    if (fd.dtype === 'date' && decodeDate(v)) {
      f.date_start = tIso(v);
      break;
    }
    const p = fd.dtype === 'period' ? decodePeriod(v) : null;
    if (p && (p.from || p.to)) {
      f.date_start = tIso(p.from ?? p.to);
      f.date_end = p.from && p.to && p.to !== p.from ? tIso(p.to) : null;
      break;
    }
  }
  f.place_name = null;
  f.address = null;
  f.lat = null;
  f.lon = null;
  for (const fd of ordered((x) => x.dtype === 'place', 'where')) {
    const v = f.props[fd.key];
    if (typeof v !== 'string' || !v) continue;
    const pl = decodePlace(v);
    if (!pl) continue;
    f.place_name = pl.name;
    f.lat = pl.lat;
    f.lon = pl.lon;
    break;
  }
  const who = f.props.with_whom;
  const wf = fields.find((x) => x.key === 'with_whom');
  f.with_whom = typeof who === 'string' && who && (!wf || wf.dtype === 'person' || isValid(wf.dtype, who)) ? splitList(who).join(', ') : null;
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
  const results = d.getAllSync<{ raw_json: string }>(
    'SELECT raw_json FROM ai_results WHERE original_id = ? ORDER BY created_at DESC, id DESC LIMIT 10',
    card.original_id,
  );
  let f: Fields | null = null;
  let fromFolder = false;
  for (const r of results) {
    try {
      const raw = JSON.parse(r.raw_json);
      if (raw && raw.folder && raw.card && (raw.slot ?? 0) === (card.slot ?? 0)) {
        // Карточка из файла в папке Kept: файл — это уже готовая карточка со всеми правками
        f = folderToFields(raw.card);
        fromFolder = true;
        break;
      }
      const item = aiCards(raw)[card.slot ?? 0];
      if (item) {
        f = aiToFields(item, raw);
        break;
      }
    } catch {}
  }
  if (!f) {
    const c = parseCard(card);
    // Карточка «вручную»: всё в правках, основа пустая (иначе «Отмена» не вернула бы старое название)
    const manual = d.getFirstSync<{ s: string | null }>('SELECT source_app s FROM originals WHERE id = ?', card.original_id)?.s === 'manual';
    f = { type: c.type, title: manual ? '' : c.title, props: {}, tags: [] };
  }
  f = f as Fields;
  if (!fromFolder) {
    f.archived_at = null;
    f.trashed_at = null;
    f.entity_ref = null;
    f.favorite = 0;
    f.hidden = 0;
  }
  const enr = fromFolder ? [] : d.getAllSync<{ field: string; value: string | null }>('SELECT field, value FROM enrichments WHERE card_id = ?', cardId);
  for (const e of enr) {
    const v = e.value === null ? null : JSON.parse(e.value);
    // Дополнения не затирают то, что уже дал ИИ, кроме координат и ссылок на объект
    const cur = e.field.startsWith('props.') ? f.props[e.field.slice(6)] : f[e.field];
    if (cur === null || cur === undefined || cur === '' || ['lat', 'lon', 'entity_ref'].includes(e.field)) applyField(f, e.field, v);
  }
  foldLegacy(f, new Set());
  const corr = d.getAllSync<{ field: string; value: string | null }>(
    'SELECT field, value FROM corrections WHERE card_id = ? ORDER BY created_at ASC, id ASC',
    cardId,
  );
  const touched = new Set<string>();
  for (const c of corr) {
    applyField(f, c.field, c.value === null ? null : JSON.parse(c.value));
    if (LEGACY_TOP.includes(c.field)) touched.add(c.field);
  }
  if (touched.size) foldLegacy(f, touched);
  normalizeProps(f);
  deriveColumns(f);

  const now = nowIso();
  d.runSync(
    `UPDATE cards SET type=?, title=?, summary=?, archived_at=?, date_start=?, date_end=?, lat=?, lon=?, place_name=?, address=?,
       with_whom=?, tags=?, props=?, entity_ref=?, confidence=?, favorite=?, hidden=?, expires_at=?, types=?, trashed_at=?, updated_at=? WHERE id=?`,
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
    f.favorite ? 1 : 0,
    f.hidden ? 1 : 0,
    (f.expires_at as string) ?? null,
    // Карточка хранит список типов; пока используется один, главный
    JSON.stringify(f.type ? [f.type] : []),
    (f.trashed_at as string) ?? null,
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
    ...Object.values(c.props).flatMap((v) =>
      typeof v === 'string' || typeof v === 'number' ? [String(v)] : Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? String((x as { t?: unknown }).t ?? '') : '')) : [],
    ),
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

/** Несколько правок разом (например, место с карты: координаты + адрес). */
export function addCorrections(cardId: string, changes: [string, unknown][]) {
  const now = nowIso();
  for (const [field, value] of changes) {
    db().runSync(
      'INSERT INTO corrections(id, card_id, field, value, created_at) VALUES (?,?,?,?,?)',
      ulid(), cardId, field, value === undefined ? null : JSON.stringify(value), now,
    );
  }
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
  for (const t of ['corrections', 'enrichments', 'reminders', 'cards_fts']) d.runSync(`DELETE FROM ${t} WHERE card_id = ?`, cardId);
  d.runSync('DELETE FROM cards WHERE id = ?', cardId);
  notifyChange();
}

export function getCard(id: string): Card | null {
  const r = db().getFirstSync<CardRow>('SELECT * FROM cards WHERE id = ?', id);
  return r ? parseCard(r) : null;
}

/** Скрытые карточки не показываются нигде, пока их явно не попросить. */
export function allCards(includeArchived = false, includeHidden = false): Card[] {
  const where = ['trashed_at IS NULL', includeArchived ? null : 'archived_at IS NULL', includeHidden ? null : 'hidden = 0'].filter(Boolean);
  const rows = db().getAllSync<CardRow>(`SELECT * FROM cards ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC`);
  return rows.map(parseCard);
}

export function favoriteCards(): Card[] {
  return db().getAllSync<CardRow>('SELECT * FROM cards WHERE favorite = 1 AND archived_at IS NULL AND trashed_at IS NULL ORDER BY updated_at DESC').map(parseCard);
}

export function hiddenCards(): Card[] {
  return db().getAllSync<CardRow>('SELECT * FROM cards WHERE hidden = 1 AND trashed_at IS NULL ORDER BY created_at DESC').map(parseCard);
}

/** Карточки, у которых прошёл срок «Актуально до»: Kept предлагает убрать их в архив. */
export function expiredCards(): Card[] {
  const today = new Date();
  const d = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return db().getAllSync<CardRow>('SELECT * FROM cards WHERE archived_at IS NULL AND trashed_at IS NULL AND expires_at IS NOT NULL AND substr(expires_at, 1, 10) < ? ORDER BY expires_at', d).map(parseCard);
}

export function searchCards(q: string, opts: { archived: boolean | null; types: CardType[]; period: 'all' | 'future' | 'past'; hidden?: boolean }): Card[] {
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
  if (opts.archived !== null) where.push(opts.archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL');
  if (!opts.hidden) where.push('hidden = 0');
  where.push('trashed_at IS NULL');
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

export function aiHistory(originalId: string) {
  return db().getAllSync<{ id: string; model: string; skill_id: string; skill_version: number; raw_json: string; created_at: string }>(
    'SELECT * FROM ai_results WHERE original_id = ? ORDER BY created_at DESC',
    originalId,
  );
}

/** «Связанное»: карточки из того же сохранения и похожие (тот же человек, то же место, общие теги). */
export function relatedCards(card: Card, limit = 6): { card: Card; reason: string }[] {
  const out: { card: Card; reason: string }[] = [];
  const seen = new Set([card.id]);
  const push = (rows: CardRow[], reason: string) => {
    for (const r of rows) {
      if (seen.has(r.id) || out.length >= limit) continue;
      seen.add(r.id);
      out.push({ card: parseCard(r), reason });
    }
  };
  const d = db();
  push(d.getAllSync<CardRow>('SELECT * FROM cards WHERE original_id = ? AND id != ? AND trashed_at IS NULL ORDER BY slot', card.original_id, card.id), 'из того же сохранения');
  if (card.with_whom) {
    push(d.getAllSync<CardRow>("SELECT * FROM cards WHERE archived_at IS NULL AND trashed_at IS NULL AND lower(with_whom) = lower(?) ORDER BY created_at DESC LIMIT 10", card.with_whom), `тоже с ${card.with_whom}`);
  }
  if (card.place_name) {
    push(d.getAllSync<CardRow>('SELECT * FROM cards WHERE archived_at IS NULL AND trashed_at IS NULL AND lower(place_name) = lower(?) ORDER BY created_at DESC LIMIT 10', card.place_name), `тоже в ${card.place_name}`);
  }
  for (const tag of card.tags) {
    push(d.getAllSync<CardRow>(`SELECT * FROM cards WHERE archived_at IS NULL AND trashed_at IS NULL AND tags LIKE ? ORDER BY created_at DESC LIMIT 10`, `%"${tag}"%`), `тег «${tag}»`);
  }
  return out;
}

export type RelatedGroup = { name: string; filter: string; count: number; cards: Card[] };

/** «Связанное» по причинам: люди, места, варианты из списков, теги; у каждой группы — сколько всего таких карточек. */
export function relatedGroups(card: Card, maxGroups = 5, perGroup = 8): RelatedGroup[] {
  const d = db();
  const groups: RelatedGroup[] = [];
  const live = 'trashed_at IS NULL AND hidden = 0 AND id != ?';
  const same = d.getAllSync<CardRow>(`SELECT * FROM cards WHERE original_id = ? AND ${live} ORDER BY slot`, card.original_id, card.id);
  if (same.length) groups.push({ name: 'Из того же сохранения', filter: '', count: same.length, cards: same.slice(0, perGroup).map(parseCard) });
  const seen = new Set<string>();
  const values: string[] = [];
  const add = (v: string | null | undefined) => {
    const t = (v ?? '').trim();
    const k = t.toLowerCase();
    if (t.length < 2 || t.length > 60 || seen.has(k)) return;
    seen.add(k);
    values.push(t);
  };
  const fields = card.type ? typeFields(getType(card.type)) : [];
  for (const kind of ['person', 'place', 'one_of', 'many_of'] as const) {
    for (const f of fields) {
      if (f.dtype !== kind) continue;
      const v = card.props[f.key];
      if (typeof v !== 'string') continue;
      if (kind === 'place') add(decodePlace(v)?.name ?? null);
      else for (const x of splitList(v)) add(x);
    }
  }
  for (const t of card.tags) add(t);
  for (const v of values) {
    if (groups.length >= maxGroups) break;
    const like = `%${v.replace(/[%_]/g, '')}%`;
    const where = `${live} AND archived_at IS NULL AND (props LIKE ? OR tags LIKE ? OR with_whom LIKE ? OR place_name LIKE ?)`;
    const count = d.getFirstSync<{ n: number }>(`SELECT COUNT(*) n FROM cards WHERE ${where}`, card.id, like, like, like, like)?.n ?? 0;
    if (!count) continue;
    const rows = d.getAllSync<CardRow>(`SELECT * FROM cards WHERE ${where} ORDER BY created_at DESC LIMIT ?`, card.id, like, like, like, like, perGroup);
    groups.push({ name: v, filter: v, count, cards: rows.map(parseCard) });
  }
  return groups;
}

export function allTags(): string[] {
  const rows = db().getAllSync<{ tags: string | null }>('SELECT tags FROM cards WHERE tags IS NOT NULL AND trashed_at IS NULL');
  const m = new Map<string, number>();
  for (const r of rows) {
    try {
      for (const t of JSON.parse(r.tags ?? '[]') as string[]) m.set(t, (m.get(t) ?? 0) + 1);
    } catch {}
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

export function typeCounts(): Map<string, number> {
  const rows = db().getAllSync<{ type: string | null; n: number }>('SELECT type, COUNT(*) n FROM cards WHERE archived_at IS NULL AND hidden = 0 AND trashed_at IS NULL GROUP BY type');
  return new Map(rows.map((r) => [r.type ?? 'note', r.n]));
}

export function setState(cardId: string, state: CardState, error: string | null = null) {
  db().runSync('UPDATE cards SET state = ?, error = ?, updated_at = ? WHERE id = ?', state, error, nowIso(), cardId);
  notifyChange();
}

/** Снимок карточек перед удалением, чтобы «Отменить» вернуло их как были. */
export type CardsSnapshot = { table: string; rows: Record<string, unknown>[] }[];

const SNAP_TABLES = ['cards', 'corrections', 'enrichments', 'reminders'] as const;

export function snapshotCards(ids: string[]): CardsSnapshot {
  if (!ids.length) return [];
  const q = ids.map(() => '?').join(',');
  return SNAP_TABLES.map((t) => ({
    table: t,
    rows: db().getAllSync<Record<string, unknown>>(`SELECT * FROM ${t} WHERE ${t === 'cards' ? 'id' : 'card_id'} IN (${q})`, ...ids),
  }));
}

export function restoreCards(snap: CardsSnapshot) {
  const d = db();
  d.withTransactionSync(() => {
    for (const { table, rows } of snap) {
      for (const r of rows) {
        const cols = Object.keys(r);
        d.runSync(
          `INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
          ...cols.map((k) => r[k] as string | number | null),
        );
      }
    }
  });
  for (const r of snap.find((s) => s.table === 'cards')?.rows ?? []) reindex(String(r.id));
  notifyChange();
}

export function deleteCards(ids: string[]) {
  const d = db();
  d.withTransactionSync(() => {
    for (const id of ids) {
      for (const t of ['corrections', 'enrichments', 'reminders', 'cards_fts']) d.runSync(`DELETE FROM ${t} WHERE card_id = ?`, id);
      d.runSync('DELETE FROM cards WHERE id = ?', id);
    }
  });
  notifyChange();
}

/** Корзина: карточка пропадает отовсюду, но её можно вернуть или удалить навсегда. */
export function trashCards(ids: string[], trashed = true) {
  for (const id of ids) addCorrection(id, 'trashed_at', trashed ? nowIso() : null);
}

export function trashedCards(): Card[] {
  return db().getAllSync<CardRow>('SELECT * FROM cards WHERE trashed_at IS NOT NULL ORDER BY trashed_at DESC').map(parseCard);
}

export function archiveCards(ids: string[], archived = true) {
  for (const id of ids) addCorrection(id, 'archived_at', archived ? nowIso() : null);
}

/** Карточка, которую человек заполняет сам (пустой шаблон категории). Оригинал — запись «вручную». */
export function createManualCard(typeId: string): string {
  const d = db();
  const now = nowIso();
  const oid = ulid();
  const id = ulid();
  d.runSync(`INSERT INTO originals(id, kind, source_app, captured_at) VALUES (?, 'text', 'manual', ?)`, oid, now);
  d.runSync(`INSERT INTO cards(id, original_id, type, title, state, types, created_at, updated_at) VALUES (?,?,?,?, 'ready', ?, ?, ?)`, id, oid, typeId, '', JSON.stringify([typeId]), now, now);
  notifyChange();
  return id;
}

/** «Отмена» в правке: убираем правки, сделанные после начала правки. */
export function dropCorrectionsSince(cardId: string, since: string) {
  db().runSync('DELETE FROM corrections WHERE card_id = ? AND created_at >= ?', cardId, since);
  assembleCard(cardId);
  notifyChange();
}

/** Пустой черновик из шаблона, который так и не заполнили, удаляется вместе с оригиналом. */
export function discardManualCard(cardId: string) {
  const r = db().getFirstSync<{ original_id: string }>('SELECT original_id FROM cards WHERE id = ?', cardId);
  deleteCard(cardId);
  if (r) db().runSync("DELETE FROM originals WHERE id = ? AND source_app = 'manual'", r.original_id);
  notifyChange();
}
