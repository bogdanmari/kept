// Папка Kept — главная копия данных. База приложения — быстрый индекс, который из неё собирается.
// После каждого изменения Kept дописывает в папку только то, что поменялось: по одному файлу,
// с паузами между файлами, чтобы экран не замирал (раньше вся папка переписывалась разом и всё зависало).
import { db, onChange } from '../db';
import { log } from '../db/log';
import { parseCard as parseCardRow, type CardRow } from '../cards';
import { allFields, getField, isEmptyValue } from '../fields';
import { toLocalDateTime } from '../lib/dates';
import { allTypes, getType, typeFields, type CardTypeDef } from '../types';
import { DISPLAYS, TYPES, TYPE_IDS, displayInfo, displaysOf, legacyDisplay } from '../values';
import { AGENTS } from './agents';
import { renderAgent, renderCard, renderCategory, renderChat, renderSave, safeName, SERVICE_PROPS, type CardFile, type ChatRow } from './format';
import { Directory, File } from 'expo-file-system';
import { internalRoot, nameOfUri, relOf, removeUri, Target, yieldUi } from './target';

// ——— Состояние: что уже лежит в папке ———

export type VState = { key: string; sig: string | null; name: string | null; uri: string | null; mtime: number | null; size: number | null; hash: string | null };

export function getState(key: string): VState | null {
  return db().getFirstSync<VState>('SELECT * FROM vault_state WHERE key = ?', key);
}

/** Запоминает, что лежит в папке. mtime + size — «отпечаток» файла: если он тот же, файл не читаем. hash — хеш текста. */
export function putState(key: string, sig: string | null, name: string | null, uri: string | null, mtime: number | null, hash: string | null = null, size: number | null = null) {
  db().runSync('INSERT OR REPLACE INTO vault_state(key, sig, name, uri, mtime, size, hash) VALUES (?,?,?,?,?,?,?)', key, sig, name, uri, mtime, size, hash);
}

/** Тот же отпечаток файла, без чтения и хеша. */
export function setPrint(key: string, mtime: number | null, size: number | null) {
  db().runSync('UPDATE vault_state SET mtime = ?, size = ? WHERE key = ?', mtime, size, key);
}

export function setSig(key: string, sig: string | null) {
  db().runSync('UPDATE vault_state SET sig = ? WHERE key = ?', sig, key);
}

export function dropState(key: string) {
  db().runSync('DELETE FROM vault_state WHERE key = ?', key);
}

/** Подпись карточки: меняется при любой правке и при смене напоминаний. */
export const CARD_SIG_SQL = `c.updated_at || '|' || c.state || '|' || coalesce((SELECT group_concat(r.fire_at || ':' || r.done, ',') FROM reminders r WHERE r.card_id = c.id), '')`;

export const CHAT_SIG_SQL = `count(*) || '|' || max(id) || '|' || sum(length(kind) + length(coalesce(answer, '')) + length(coalesce(card_ids, '')) + length(coalesce(action_result, '')) + length(coalesce(error, '')))`;

export function cardSig(id: string): string | null {
  return db().getFirstSync<{ s: string }>(`SELECT ${CARD_SIG_SQL} s FROM cards c WHERE c.id = ?`, id)?.s ?? null;
}

export function chatSig(month: string): string | null {
  return db().getFirstSync<{ s: string }>(`SELECT ${CHAT_SIG_SQL} s FROM chat WHERE substr(created_at, 1, 7) = ?`, month)?.s ?? null;
}

export function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length}:${(h >>> 0).toString(36)}`;
}

// ——— Что пишется ———

export function cardFileOf(r: CardRow): CardFile {
  const c = parseCardRow(r);
  const o = db().getFirstSync<{ dir: string | null }>('SELECT dir FROM originals WHERE id = ?', c.original_id);
  // Напоминания в файле — по местному времени
  const reminders = db()
    .getAllSync<{ fire_at: string; done: number; auto: number }>('SELECT fire_at, done, auto FROM reminders WHERE card_id = ? ORDER BY fire_at', c.id)
    .map((x) => ({ at: toLocalDateTime(new Date(x.fire_at)), done: !!x.done, auto: !!x.auto }));
  const removed = c.props.__removed && typeof c.props.__removed === 'object' ? (c.props.__removed as Record<string, string>) : {};
  return {
    id: c.id,
    title: c.title ?? '',
    type: c.type,
    type_label: c.type ? getType(c.type).label : null,
    summary: c.summary,
    save: o?.dir ?? null,
    slot: c.slot ?? 0,
    date_start: null,
    date_end: null,
    with_whom: null,
    place_name: null,
    address: null,
    lat: null,
    lon: null,
    tags: c.tags,
    favorite: !!c.favorite,
    hidden: !!c.hidden,
    expires_at: c.expires_at,
    archived_at: c.archived_at,
    trashed_at: c.trashed_at,
    entity_ref: c.entity_ref,
    confidence: c.confidence,
    reminders,
    state: c.state,
    created: c.created_at,
    updated: c.updated_at,
    props: {},
    removed,
    extra: typeof c.props.__extra === 'string' ? c.props.__extra : null,
  };
}

const asText = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v));

export function cardText(r: CardRow): string {
  const file = cardFileOf(r);
  const c = parseCardRow(r);
  const fields = c.type ? typeFields(getType(c.type)) : [];
  const keys = new Set(fields.map((f) => f.key));
  const service: Record<string, unknown> = {};
  const removed = { ...(file.removed ?? {}) };
  for (const [k, v] of Object.entries(c.props)) {
    if (keys.has(k) || k.startsWith('__') || isEmptyValue(v)) continue;
    const def = k in SERVICE_PROPS ? null : getField(k);
    // Значение поля, которого больше нет в категории, — в «Убранные поля»
    if (def) removed[def.label] = asText(v) ?? '';
    // Файлы внутри Kept пишем путём от корня папки: так ссылка переживёт переустановку
    else service[k] = typeof v === 'string' ? relOf(v) ?? v : v;
  }
  return renderCard({ ...file, removed }, fields.map((f) => ({ label: f.label, text: asText(c.props[f.key]) })), service);
}

const CATEGORY_ABOUT = 'Категория карточек. Здесь поля и вид каждого поля для всех карточек этой категории. Тип данных следует из вида (список видов — в Settings/displays). Можно править: Kept перечитает файл при следующем запуске.';
const BASE_ABOUT = 'Основа: поля, которые есть у каждой карточки. Пока только для просмотра, менять их можно будет после MVP.';
const TYPES_ABOUT = 'Тип данных: как Kept понимает текст в файле карточки. Пока только для просмотра, менять можно будет после MVP.';
const DISPLAYS_ABOUT = 'Вид: как значение показывается в карточке и что делает тап. Сами виды живут внутри Kept. Пока только для просмотра.';
const FIELDS_HELP = 'Словарь полей. dtype — тип данных: string, text, number, bool, rating, money, date, period, duration, place, link, person, one_of, many_of, checklist, card_link, file.';

/** Файл настроек. db — пишется из каталога Kept при каждом изменении; factory — заводской, пишется, только если его нет. */
export type SettingsFile = { key: string; dir: string; name: string; text: string; factory: boolean };

export function categoryText(t: CardTypeDef): string {
  return renderCategory(
    { id: t.id, label: t.label, plural: t.plural, icon: t.icon, color: t.color, fields: typeFields(t).map((f) => ({ label: f.label, display: displayInfo(f.display)?.label ?? f.display })) },
    CATEGORY_ABOUT,
  );
}

export function settingsFiles(): SettingsFile[] {
  const fields = allFields().map((f) => ({ id: f.id, label: f.label, dtype: f.dtype, synonyms: f.synonyms, hint: f.hint ?? undefined, options: f.options ?? undefined, unit: f.unit ?? undefined, display: f.display ? legacyDisplay(f.dtype, f.display) : undefined }));
  const out: SettingsFile[] = [
    { key: 'settings:fields', dir: 'Settings', name: 'fields.json', text: JSON.stringify({ about: FIELDS_HELP, version: 2, fields }, null, 2), factory: false },
    { key: 'settings:spaces', dir: 'Settings', name: 'spaces.json', text: JSON.stringify(DEFAULT_SPACES, null, 2), factory: true },
    { key: 'settings:rules', dir: 'Settings', name: 'rules.json', text: JSON.stringify(DEFAULT_RULES, null, 2), factory: true },
    {
      key: 'base',
      dir: 'Settings/categories',
      name: 'Основа.md',
      text: renderCategory({ id: null, label: 'Основа', plural: null, icon: null, color: null, fields: [{ label: 'Описание', display: 'Абзац' }, { label: 'Теги', display: 'Облачка' }] }, BASE_ABOUT),
      factory: true,
    },
  ];
  for (const t of allTypes()) out.push({ key: `cat:${t.id}`, dir: 'Settings/categories', name: `${safeName(t.label)}.md`, text: categoryText(t), factory: false });
  for (const id of TYPE_IDS) {
    const ti = TYPES[id];
    const text = [`# ${ti.label}`, '', TYPES_ABOUT, '', `- Что это: ${ti.what}`, `- Что можно ввести: ${ti.input}`, `- Формат в файле: ${ti.format}`, `- Что не угадываем: ${ti.unclear}`, `- Виды: ${displaysOf(id).map((d) => d.label).join('; ')}`, `- id: ${id}`, ''].join('\n');
    out.push({ key: `dtype:${id}`, dir: 'Settings/data-types', name: `${safeName(ti.label)}.md`, text, factory: true });
  }
  for (const d of DISPLAYS) {
    const text = [`# ${d.label}`, '', DISPLAYS_ABOUT, '', `- Тип: ${TYPES[d.dtype].label}`, `- Как выглядит: ${d.looks}`, `- По тапу: ${d.tap}`, `- id: ${d.id}`, ''].join('\n');
    out.push({ key: `disp:${d.id}`, dir: 'Settings/displays', name: `${safeName(d.label)}.md`, text, factory: true });
  }
  return out;
}

export const DEFAULT_SPACES = {
  about: 'Пространства. Пока это готовые экраны, свои пространства появятся позже.',
  version: 1,
  spaces: [
    { id: 'map', title: 'Карта' },
    { id: 'calendar', title: 'Календарь' },
    { id: 'gallery', title: 'Галерея' },
    { id: 'people', title: 'Люди' },
    { id: 'checklists', title: 'Чек-листы' },
  ],
};

export const DEFAULT_RULES = {
  about: 'Правила хранения. Пока пусто: Kept хранит все оригиналы. Позже сюда попадут правила, которые ты скажешь словами.',
  version: 1,
  storage: [] as unknown[],
};

function chatReply(r: ChatRow): string | null {
  if (r.kind === 'save') {
    let ids: string[] = [];
    try {
      ids = JSON.parse(String(r.card_ids ?? '[]'));
    } catch {}
    if (!ids.length) return 'Сохранил';
    const titles = db()
      .getAllSync<{ title: string | null }>(`SELECT title FROM cards WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids)
      .map((x) => x.title || 'без названия');
    return `Сохранил: ${titles.join(', ') || 'карточка удалена'}`;
  }
  if (r.kind === 'ask') return [r.answer, r.action_result].filter(Boolean).join(' ') || null;
  if (r.kind === 'error') return `Ошибка: ${String(r.error ?? '')}`;
  return null;
}

// ——— Проход ———

let running = false;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let paused = false;

/** Пока идёт пересборка из папки, запись в папку стоит. */
export function pauseMirror(p: boolean) {
  paused = p;
  if (!p) scheduleMirror(500);
}

/** Ждёт, пока текущая запись в папку закончится (проверка папки не должна видеть полузаписанный файл). */
export async function mirrorIdle(): Promise<void> {
  for (let i = 0; running && i < 600; i++) await yieldUi(100);
}

export function scheduleMirror(delay = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void runMirror();
  }, delay);
}

export function startMirror(): () => void {
  scheduleMirror(3000);
  return onChange(() => scheduleMirror());
}

export async function runMirror(): Promise<void> {
  if (paused) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      const t = Target.current();
      if (db().getFirstSync<{ value: string }>("SELECT value FROM meta WHERE key = 'vault_target'")?.value !== t.id) {
        // Новая папка: всё запишем в неё заново
        db().runSync('DELETE FROM vault_state');
        db().runSync("INSERT OR REPLACE INTO meta(key, value) VALUES ('vault_target', ?)", t.id);
      }
      await mirrorPass(t);
    } while (again && !paused);
  } catch (e) {
    log('warn', 'Папка Kept: запись прервалась', e);
  } finally {
    running = false;
  }
}

async function step<T>(what: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    const r = await fn();
    await yieldUi();
    return r;
  } catch (e) {
    log('warn', `Папка Kept: не записалось (${what})`, e);
    await yieldUi(50);
    return null;
  }
}

async function mirrorPass(t: Target) {
  const d = db();
  // Папка Import: сюда человек кидает файлы, Kept разбирает их при открытии
  if (t.kind === 'saf' && !t.findDir('Import')) await step('Import', async () => void t.dir('Import'));

  // Настройки и агенты. categories/fields — из базы (это каталог Kept); spaces, rules и агенты — заводские,
  // пишутся, только если файла нет (проверка папки сбрасывает состояние, когда файл надо вернуть).
  const files = settingsFiles();
  for (const f of files) {
    if (paused) return;
    const sig = hash(f.text);
    const st = getState(f.key);
    if (f.factory ? st : st?.sig === sig) continue;
    await step(f.name, async () => {
      const w = await t.writeText(f.dir, f.name, f.text, st?.uri, f.name.endsWith('.json') ? 'application/json' : 'text/markdown');
      putState(f.key, sig, w.name, w.uri, w.mtime, sig, w.size);
    });
  }
  // Удалённые категории: убираем их файлы
  const live = new Set(files.map((f) => f.key));
  for (const g of d.getAllSync<{ key: string; uri: string | null }>("SELECT key, uri FROM vault_state WHERE key LIKE 'cat:%'")) {
    if (live.has(g.key) || paused) continue;
    await step('удаление категории', async () => {
      if (g.uri) removeUri(g.uri);
      dropState(g.key);
    });
  }
  for (const a of AGENTS) {
    const key = `agent:${a.id}`;
    if (getState(key)) continue;
    const text = renderAgent(a.title, a.builtin);
    await step(a.file, async () => {
      const w = await t.writeText('Settings/agents', a.file, text, null);
      putState(key, hash(text), w.name, w.uri, w.mtime, hash(text), w.size);
    });
  }

  // Сохранения (оригиналы): один раз, и заново, если в папку добавили фото карточки
  const saves = d.getAllSync<{ id: string }>(
    "SELECT o.id FROM originals o LEFT JOIN vault_state v ON v.key = 'save:' || o.id WHERE (v.sig IS NULL OR v.sig != 'v1') AND o.dir IS NOT NULL ORDER BY o.captured_at",
  );
  for (const { id } of saves) {
    if (paused || again) break;
    await step(`сохранение ${id}`, () => writeSave(t, id));
  }

  // Карточки: новые и изменённые. Совсем свежие «разбираю…» подождут, пока ИИ даст название.
  const fresh = new Date(Date.now() - 10 * 60_000).toISOString();
  const dirty = d.getAllSync<CardRow & { sig: string; vuri: string | null; vsig: string | null }>(
    `SELECT c.*, ${CARD_SIG_SQL} sig, v.uri vuri, v.sig vsig FROM cards c LEFT JOIN vault_state v ON v.key = 'card:' || c.id
     WHERE (v.sig IS NULL OR v.sig != ${CARD_SIG_SQL}) AND (c.state != 'pending' OR c.created_at < ?)
       AND NOT (coalesce(v.sig, '') = 'broken' AND c.state = 'error') ORDER BY c.created_at`,
    fresh,
  );
  for (const r of dirty) {
    if (paused || again) break;
    await step(`карточка ${r.title ?? r.id}`, async () => {
      const name = `${safeName(r.title)}.md`;
      const text = cardText(r);
      const w = await t.writeText('Cards', name, text, r.vuri);
      putState(`card:${r.id}`, r.sig, w.name, w.uri, w.mtime, hash(text), w.size);
    });
  }

  // Удалённые карточки: убираем их файлы
  const gone = d.getAllSync<{ key: string; uri: string | null }>(
    "SELECT key, uri FROM vault_state WHERE key LIKE 'card:%' AND substr(key, 6) NOT IN (SELECT id FROM cards)",
  );
  for (const g of gone) {
    if (paused) break;
    await step('удаление карточки', async () => {
      if (g.uri) removeUri(g.uri);
      dropState(g.key);
    });
  }

  // Чат: файл на месяц, переписывается, только если в этом месяце что-то поменялось
  const months = d.getAllSync<{ m: string; sig: string }>(`SELECT substr(created_at, 1, 7) m, ${CHAT_SIG_SQL} sig FROM chat GROUP BY m ORDER BY m`);
  for (const { m, sig } of months) {
    if (paused || again) break;
    const key = `chat:${m}`;
    const st = getState(key);
    if (st?.sig === sig) continue;
    await step(`чат ${m}`, async () => {
      const rows = d.getAllSync<ChatRow>('SELECT * FROM chat WHERE substr(created_at, 1, 7) = ? ORDER BY created_at, id', m);
      const text = renderChat(m, rows, chatReply);
      const w = await t.writeText('Chat', `${m}.md`, text, st?.uri);
      putState(key, sig, w.name, w.uri, w.mtime, hash(text), w.size);
    });
  }
}

type OrigRow = {
  id: string; kind: string; file_path: string | null; mime: string | null; text: string | null; url: string | null; note: string | null;
  note_audio_path: string | null; source_app: string | null; meta: string | null; captured_at: string; lat: number | null; lon: number | null; dir: string | null;
};

async function writeSave(t: Target, id: string) {
  const o = db().getFirstSync<OrigRow>('SELECT * FROM originals WHERE id = ?', id);
  if (!o?.dir) return;
  const parts = o.dir.split('/');
  const parentRel = parts.slice(0, -1).join('/');
  const prev = getState(`save:${id}`);
  // Папка сохранения: внутри приложения она уже есть; в «Документах» создаём (или берём ту, что уже создали)
  let where: string;
  let dirName = parts[parts.length - 1];
  if (t.kind === 'internal') where = o.dir;
  else if (prev?.uri) where = prev.uri;
  else {
    const made = t.newDir(parentRel, dirName);
    where = made.uri;
    dirName = made.name;
    // Сразу запоминаем папку: если запись оборвётся, второй папки не будет
    putState(`save:${id}`, 'partial', dirName, where, null);
  }
  const fileName = (u: string | null) => (u ? decodeURIComponent(u).split('/').pop() ?? null : null);
  let meta: unknown = null;
  try {
    meta = o.meta ? JSON.parse(o.meta) : null;
  } catch {}
  // Вложения: оригинал, голосовая фраза и фото карточек из внутренней папки сохранения
  const local = new Directory(internalRoot(), ...parts);
  let oldText: string | null = null;
  if (t.kind === 'saf') {
    const have = new Map<string, string>();
    try {
      for (const item of new Directory(where).list()) have.set(nameOfUri(item.uri), item.uri);
    } catch {}
    oldText = have.get('text.md') ?? null;
    if (local.exists) {
      for (const item of local.list()) {
        const name = nameOfUri(item.uri);
        if (!name || have.has(name) || name === 'text.md' || item instanceof Directory) continue;
        await t.copyFile(where, name, item.uri, guessMimeByName(name));
        await yieldUi();
      }
    }
  } else {
    const f = new File(local, 'text.md');
    oldText = f.exists ? f.uri : null;
  }
  const text = renderSave({
    id: o.id,
    kind: o.kind,
    captured_at: o.captured_at,
    url: o.url,
    note: o.note,
    source_app: o.source_app,
    lat: o.lat,
    lon: o.lon,
    file: fileName(o.file_path),
    mime: o.mime,
    note_audio: fileName(o.note_audio_path),
    meta,
    text: o.text,
  });
  await t.writeText(where, 'text.md', text, oldText);
  putState(`save:${id}`, 'v1', dirName, where, null);
}

function guessMimeByName(name: string): string {
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
  const map: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', md: 'text/markdown' };
  return map[ext] ?? 'application/octet-stream';
}
