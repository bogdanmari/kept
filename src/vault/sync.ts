// Папка Kept → база: полная пересборка и проверка папки при каждом открытии приложения.
// Проверка дешёвая: у каждого файла сравнивается «отпечаток» (время изменения + размер). Только если он другой,
// файл читается и сравнивается хеш текста; если и текст другой — файл перечитывается.
// Правила: удалённая карточка исчезает; испорченная становится «не разобрана» с кнопкой «Обновить»;
// удалённый чат — просто нет сообщений; файлы настроек и агентов Kept восстанавливает и предупреждает;
// чужие файлы — предупреждение «Импортировать / Удалить»; папка Import разбирается как обычные сохранения.
import { Directory, File } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { Alert } from 'react-native';
import { db, notifyChange, nowIso, setMeta, getMeta } from '../db';
import { errorMessage, log } from '../db/log';
import { ulid } from '../lib/ids';
import { assembleCard, deleteCard } from '../cards';
import { DATA_TYPE_IDS, ensureField, invalidateFields, seedFields } from '../fields';
import { allTypes, createType, deleteType, ensureNoteType, getType, invalidateTypes, slugify, typeExists, type TypeField } from '../types';
import { displayByLabel } from '../values';
import { restoreReminder, cancelAllFor } from '../reminders';
import { AGENTS, applyAgent } from './agents';
import { DATA_FORMAT, FormatError, parseAgent, parseCard, parseCategory, parseChat, parseSave, type CardFile, type CategoryFile } from './format';
import { processImport } from './inbox';
import { clearIssue, setIssue, setProgress } from './issues';
import { cardSig, categoryText, chatSig, dropState, settingsFiles, getState, hash, mirrorIdle, pauseMirror, putState, scheduleMirror, setPrint, type VState } from './mirror';
import { internalRoot, printOf, readText, removeUri, Target, yieldUi, type Entry } from './target';

// ——— Карточка из файла ———

type Resolve = (rel: string) => string | null;

function originalFor(save: string | null, createdAt: string): string {
  if (save) {
    const o = db().getFirstSync<{ id: string }>('SELECT id FROM originals WHERE dir = ?', save);
    if (o) return o.id;
  }
  // Карточку завели руками в папке (или её сохранение потерялось): оригинал «вручную»
  const id = ulid();
  db().runSync(`INSERT INTO originals(id, kind, source_app, captured_at, dir) VALUES (?, 'text', 'manual', ?, ?)`, id, createdAt, save);
  return id;
}

const lowName = (x: string | null | undefined) => (x ?? '').trim().toLowerCase().replace(/ё/g, 'е');

/** Новый формат: значения записаны по подписям полей. Переводит их в ключи полей категории. */
function byKeys(cf: CardFile): CardFile {
  let type: string | null = null;
  if (cf.type_label) {
    const k = lowName(cf.type_label);
    type = allTypes().find((t) => lowName(t.label) === k || lowName(t.plural) === k)?.id ?? null;
    if (!type) {
      try {
        type = createType({ label: cf.type_label.trim() });
      } catch (e) {
        log('warn', `Не создана категория ${cf.type_label}`, e);
      }
    }
  }
  if (!type) type = ensureNoteType();
  const fields = getType(type).fields;
  const props: Record<string, unknown> = {};
  const removed: Record<string, string> = { ...(cf.removed ?? {}) };
  for (const [label, v] of Object.entries(cf.props)) {
    if (label.startsWith('@')) {
      props[label.slice(1)] = v;
      continue;
    }
    const f = fields.find((x) => lowName(x.label) === lowName(label));
    if (f) props[f.key] = v;
    else if (typeof v === 'string' && v) removed[label] = v; // такого поля в категории нет: не теряем
  }
  if (Object.keys(removed).length) props.__removed = removed;
  if (cf.extra) props.__extra = cf.extra;
  return { ...cf, type, props, byLabel: false };
}

/** Кладёт карточку из файла в базу (новую или поверх старой). Файл — уже готовая карточка, правки в нём учтены. */
export async function importCard(cf: CardFile, resolve: Resolve): Promise<string> {
  const d = db();
  const id = cf.id ?? ulid();
  const now = nowIso();
  const created = cf.created && !isNaN(new Date(cf.created).getTime()) ? cf.created : now;
  if (cf.byLabel) cf = byKeys(cf);
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cf.props)) {
    props[k] = typeof v === 'string' && /^Saves\//.test(v) ? resolve(v) ?? v : v;
  }
  const card = { ...cf, props };
  // Категории, которой нет в каталоге (карточку принесли из другой папки или бэкапа), заводим по подписи из файла
  if (cf.type && !typeExists(cf.type)) {
    try {
      createType({ id: cf.type, label: cf.type_label || cf.type });
    } catch (e) {
      log('warn', `Не создана категория ${cf.type}`, e);
    }
  }
  const exists = d.getFirstSync<{ original_id: string }>('SELECT original_id FROM cards WHERE id = ?', id);
  const originalId = exists?.original_id ?? originalFor(cf.save, created);
  const state = cf.state === 'pending' ? 'pending' : 'ready';
  if (!exists) {
    d.runSync(
      `INSERT INTO cards(id, original_id, type, title, state, slot, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`,
      id, originalId, cf.type, cf.title, state, cf.slot, created, now,
    );
  } else {
    // Файл победил: старые правки и дополнения уже внутри него
    d.runSync('DELETE FROM corrections WHERE card_id = ?', id);
    d.runSync('DELETE FROM enrichments WHERE card_id = ?', id);
    d.runSync('UPDATE cards SET state = ?, error = NULL WHERE id = ?', state, id);
  }
  d.runSync(
    'INSERT INTO ai_results(id, card_id, original_id, skill_id, skill_version, model, raw_json, created_at) VALUES (?,?,?,?,?,?,?,?)',
    ulid(), id, originalId, 'folder', 1, 'file', JSON.stringify({ folder: true, slot: cf.slot, card }), now,
  );
  // Архив, избранное и «скрыто» — ещё и правками: переживут повторный разбор ИИ
  const keep: [string, unknown][] = [
    ['archived_at', cf.archived_at],
    ['trashed_at', cf.trashed_at],
    ['favorite', cf.favorite ? 1 : null],
    ['hidden', cf.hidden ? 1 : null],
  ];
  for (const [field, value] of keep) {
    if (value) d.runSync('INSERT INTO corrections(id, card_id, field, value, created_at) VALUES (?,?,?,?,?)', ulid(), id, field, JSON.stringify(value), now);
  }
  assembleCard(id);
  // Напоминания — тоже из файла
  await cancelAllFor(id);
  for (const r of cf.reminders) await restoreReminder(id, new Date(r.at), !!r.auto, !!r.done);
  return id;
}

/** Строки чата из файла. */
export function importChatRows(rows: Record<string, unknown>[], keepExisting = false) {
  const cols = ['id', 'created_at', 'text', 'files', 'audio_path', 'kind', 'card_ids', 'question', 'answer', 'answer_ids', 'action', 'action_result', 'error', 'context', 'reply_to'];
  const d = db();
  for (const r of rows) {
    const vals = cols.map((c) => {
      const v = r[c];
      if (v === undefined || v === null) return c === 'files' || c === 'card_ids' || c === 'answer_ids' ? '[]' : c === 'kind' ? 'save' : null;
      return typeof v === 'string' || typeof v === 'number' ? v : JSON.stringify(v);
    });
    d.runSync(`INSERT OR ${keepExisting ? 'IGNORE' : 'REPLACE'} INTO chat(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...(vals as (string | number | null)[]));
  }
}

// ——— Отпечатки ———

/** Текст файла, если он поменялся с прошлого раза; null — тот же (отпечаток или хеш совпал). */
async function readIfChanged(st: VState | null, uri: string): Promise<string | null> {
  if (!st) return readText(uri);
  const p = printOf(uri);
  if (st.mtime != null && p.mtime === st.mtime && (st.size == null || p.size == null || p.size === st.size)) return null;
  const text = await readText(uri);
  if (st.hash && hash(text) === st.hash) {
    // Файл тронули, но текст тот же (скопировали, синхронизировали): запоминаем новый отпечаток
    setPrint(st.key, p.mtime, p.size);
    return null;
  }
  return text;
}

function remember(key: string, sig: string | null, e: Entry, text: string | null) {
  const p = printOf(e.uri);
  putState(key, sig, e.name, e.uri, p.mtime, text != null ? hash(text) : null, p.size);
}

/** Служебные файлы телефона и компьютера — не чужие. */
function ignorable(name: string) {
  return name.startsWith('.') || /^(desktop\.ini|thumbs\.db)$/i.test(name);
}

type Foreign = Entry & { rel: string };

// ——— Настройки ———

type SettingsKind = 'categories' | 'fields' | 'spaces' | 'rules';

const SETTINGS: [SettingsKind, string][] = [
  ['fields', 'fields.json'],
  ['spaces', 'spaces.json'],
  ['rules', 'rules.json'],
];

function warn(id: string, title: string, text: string) {
  setIssue({ id, title, text, dismissable: true });
}

/** Проверяет и применяет файл настроек. Бросает FormatError с понятной причиной. */
function applySettings(kind: SettingsKind, text: string) {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text);
  } catch {
    throw new FormatError('ошибка в JSON');
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new FormatError('ожидался объект { … }');
  const d = db();
  if (kind === 'categories') {
    const list = j.categories;
    if (!Array.isArray(list)) throw new FormatError('нет списка categories');
    const rows = list.map((c, i) => {
      if (!c || typeof c.id !== 'string' || typeof c.label !== 'string') throw new FormatError(`категория №${i + 1} без id или label`);
      const fields = Array.isArray(c.fields) ? c.fields.filter((f: { key?: unknown }) => f && typeof f.key === 'string').map((f: { key: string; label?: unknown }) => ({ key: f.key, label: typeof f.label === 'string' ? f.label : f.key })) : [];
      return [c.id, c.label, typeof c.plural === 'string' ? c.plural : c.label, typeof c.icon === 'string' ? c.icon : 'tag', typeof c.color === 'string' ? c.color : '#5E7A5A', JSON.stringify(fields), c.has_place ? 1 : 0];
    });
    d.withTransactionSync(() => {
      d.runSync('DELETE FROM card_types');
      for (const r of rows) d.runSync(`INSERT OR REPLACE INTO card_types(id, label, plural, icon, color, parent, fields, has_place, builtin, created_at) VALUES (?,?,?,?,?,'card',?,?,0,?)`, ...r, nowIso());
    });
    invalidateTypes();
  } else if (kind === 'fields') {
    const list = j.fields;
    if (!Array.isArray(list)) throw new FormatError('нет списка fields');
    const rows = list.map((f, i) => {
      if (!f || typeof f.id !== 'string' || typeof f.label !== 'string') throw new FormatError(`поле №${i + 1} без id или label`);
      if (!DATA_TYPE_IDS.includes(f.dtype)) throw new FormatError(`у поля «${f.label}» непонятный dtype «${String(f.dtype)}»`);
      return [f.id, f.label, f.dtype, JSON.stringify(Array.isArray(f.synonyms) ? f.synonyms.map(String) : []), typeof f.hint === 'string' ? f.hint : null, Array.isArray(f.options) ? JSON.stringify(f.options.map(String)) : null, typeof f.unit === 'string' ? f.unit : null, typeof f.display === 'string' ? f.display : null];
    });
    d.withTransactionSync(() => {
      d.runSync('DELETE FROM fields');
      for (const r of rows) d.runSync('INSERT OR REPLACE INTO fields(id, label, dtype, synonyms, hint, options, unit, display, builtin, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)', ...r, nowIso());
    });
    invalidateFields();
  } else if (kind === 'spaces') {
    if (!Array.isArray(j.spaces)) throw new FormatError('нет списка spaces');
  } else if (kind === 'rules') {
    if (j.storage !== undefined && !Array.isArray(j.storage)) throw new FormatError('storage должен быть списком');
  }
}

/** Файл настроек в папке поменялся (или его ещё не знали). Возвращает true, если каталог в базе изменился. */
function settingsChanged(kind: SettingsKind, name: string, e: Entry, text: string, known: boolean): boolean {
  const key = `settings:${kind}`;
  const restore = () => {
    // Файл убираем: Kept запишет правильный (из каталога или заводской)
    removeUri(e.uri);
    dropState(key);
  };
  if (kind === 'spaces') {
    // Своих пространств пока нет: любая правка — назад к заводским
    let valid = false;
    try {
      applySettings(kind, text);
      valid = true;
    } catch {}
    if (valid && !known) remember(key, 'from-folder', e, text);
    else restore();
    return false;
  }
  try {
    applySettings(kind, text);
    remember(key, 'from-folder', e, text);
    clearIssue(key);
    return kind === 'categories' || kind === 'fields';
  } catch (err) {
    const reason = err instanceof FormatError ? err.message : errorMessage(err);
    log('warn', `Битый файл настроек ${name}`, reason);
    restore();
    if (kind === 'rules') warn(key, 'Правила хранения сброшены', `В файле ${name} ошибка (${reason}). Kept записал его заново, пустым: хранятся все оригиналы.`);
    else warn(key, `Файл ${name} восстановлен`, `В файле ошибка (${reason}), твои изменения не применены. Kept записал его заново из своего каталога.`);
    if (kind === 'fields' && !allFieldsCount()) seedFields();
    return false;
  }
}

function allFieldsCount(): number {
  return db().getFirstSync<{ n: number }>('SELECT COUNT(*) n FROM fields')?.n ?? 0;
}

async function scanSettings(t: Target, foreign: Foreign[]): Promise<boolean> {
  let changed = false;
  const dir = t.list('Settings');
  const names = new Set(SETTINGS.map(([, n]) => n));
  const dirs = new Set(['agents', 'categories', 'data-types', 'displays']);
  // Старый файл категорий (папка до этапа 2): читаем один раз, дальше категории живут файлами
  const legacy = dir.get('categories.json');
  if (legacy && !legacy.dir) {
    const hasCats = !!db().getFirstSync("SELECT key FROM vault_state WHERE key LIKE 'cat:%' LIMIT 1");
    if (!hasCats) {
      try {
        applySettings('categories', await readText(legacy.uri));
        legacySeen = true;
        changed = true;
      } catch (err) {
        log('warn', 'Старый categories.json не прочитан', errorMessage(err));
      }
      removeUri(legacy.uri);
      dropState('settings:categories');
    } else foreign.push({ ...legacy, rel: 'Settings/categories.json' });
  }
  for (const e of dir.values()) {
    if (e.dir && dirs.has(e.name)) continue;
    if (e.name === 'categories.json') continue;
    if (!names.has(e.name) && !ignorable(e.name)) foreign.push({ ...e, rel: `Settings/${e.name}` });
  }
  for (const [kind, name] of SETTINGS) {
    const key = `settings:${kind}`;
    const st = getState(key);
    const e = dir.get(name) ?? (st?.name ? dir.get(st.name) : undefined);
    if (!e) {
      if (st) {
        // Файл удалили: Kept допишет его заново
        dropState(key);
        if (kind === 'fields') warn(key, `Файл ${name} восстановлен`, 'Его удалили из папки Kept. Kept записал его заново из своего каталога.');
        else if (kind === 'rules') warn(key, 'Правила хранения сброшены', `Файл ${name} удалили. Kept записал его заново, пустым: хранятся все оригиналы.`);
      }
      continue;
    }
    try {
      const text = await readIfChanged(st, e.uri);
      if (text != null && settingsChanged(kind, name, e, text, !!st)) changed = true;
    } catch (err) {
      log('warn', `Не прочитан ${name}`, err);
    }
    await yieldUi();
  }
  if (await scanCategories(t, foreign)) changed = true;
  await scanFactory(t, foreign);
  return changed;
}

/** Файл категории → каталог. existing — id категории, которой принадлежит файл. Бросает FormatError. */
export function applyCategory(cf: CategoryFile, existing: string | null): string {
  const prev = existing ? allTypes().find((x) => x.id === existing) ?? null : null;
  const fields: TypeField[] = [];
  for (const f of cf.fields) {
    const info = displayByLabel(f.display);
    if (!info) throw new FormatError(`у поля «${f.label}» непонятный вид «${f.display}» (список видов — в папке Settings/displays)`);
    const same = prev?.fields.find((x) => lowName(x.label) === lowName(f.label));
    const key = same?.key ?? ensureField({ label: f.label, dtype: info.dtype });
    if (fields.some((x) => x.key === key)) throw new FormatError(`поле «${f.label}» указано дважды`);
    fields.push({ key, label: f.label, display: info.id });
  }
  const d = db();
  const other = allTypes().find((x) => x.id !== prev?.id && (lowName(x.label) === lowName(cf.label) || lowName(x.plural) === lowName(cf.label)));
  if (other) throw new FormatError(`категория «${cf.label}» уже есть`);
  if (prev) {
    d.runSync('UPDATE card_types SET label = ?, plural = ?, icon = ?, color = ?, fields = ? WHERE id = ?', cf.label, cf.plural ?? (prev.label === prev.plural ? cf.label : prev.plural), cf.icon ?? prev.icon, cf.color ?? prev.color, JSON.stringify(fields), prev.id);
    invalidateTypes();
    return prev.id;
  }
  let id = cf.id && !typeExists(cf.id) ? cf.id : slugify(cf.label);
  while (typeExists(id) || id === 'card') id += '_2';
  d.runSync(
    `INSERT INTO card_types(id, label, plural, icon, color, parent, fields, has_place, builtin, created_at) VALUES (?,?,?,?,?,'card',?,0,0,?)`,
    id, cf.label, cf.plural ?? cf.label, cf.icon ?? 'tag', cf.color ?? '#5E7A5A', JSON.stringify(fields), nowIso(),
  );
  invalidateTypes();
  return id;
}

/** Папка Settings/categories: один файл на категорию + заводская «Основа». */
async function scanCategories(t: Target, foreign: Foreign[]): Promise<boolean> {
  let changed = false;
  const files = t.list('Settings/categories');
  const states = db().getAllSync<VState>("SELECT * FROM vault_state WHERE key LIKE 'cat:%' OR key = 'base'");
  const byName = new Map(states.filter((x) => x.name).map((x) => [x.name!, x]));
  const seen = new Set<string>();
  for (const e of files.values()) {
    if (e.dir || ignorable(e.name)) {
      if (e.dir) foreign.push({ ...e, rel: `Settings/categories/${e.name}` });
      continue;
    }
    const st = byName.get(e.name) ?? null;
    if (st) seen.add(st.key);
    if (e.name === 'Основа.md' || st?.key === 'base') {
      // Заводская, только для просмотра: правки молча возвращаем
      const text = await readIfChanged(st, e.uri).catch(() => null);
      const expect = settingsFiles().find((f) => f.key === 'base')!.text;
      if (st && text != null && text !== expect) {
        removeUri(e.uri);
        dropState('base');
      } else if (!st) {
        if ((await readText(e.uri).catch(() => '')) === expect) remember('base', hash(expect), e, expect);
        else removeUri(e.uri);
      }
      continue;
    }
    if (!/\.md$/i.test(e.name)) {
      foreign.push({ ...e, rel: `Settings/categories/${e.name}` });
      continue;
    }
    try {
      const text = await readIfChanged(st, e.uri);
      if (text == null) continue;
      const typeId = st ? st.key.slice(4) : null;
      try {
        const cf = parseCategory(text, e.name);
        const id = applyCategory(cf, typeId && typeExists(typeId) ? typeId : null);
        if (!st) seen.add(`cat:${id}`);
        // Подпись состояния = текст, который Kept записал бы сам: тогда зеркало не перепишет файл зря
        const own = categoryText(getType(id));
        remember(`cat:${id}`, hash(own), e, text);
        clearIssue(`cat:${id}`);
        changed = true;
      } catch (err) {
        const reason = err instanceof FormatError ? err.message : errorMessage(err);
        if (!st) {
          // Незнакомый файл, и это не категория: чужой
          foreign.push({ ...e, rel: `Settings/categories/${e.name}` });
          continue;
        }
        log('warn', `Битый файл категории ${e.name}`, reason);
        removeUri(e.uri);
        dropState(st.key);
        warn(st.key, `Категория ${e.name.replace(/\.md$/i, '')} восстановлена`, `В файле ошибка (${reason}), твои изменения не применены. Kept записал файл заново.`);
      }
    } catch (err) {
      log('warn', `Не прочитан ${e.name}`, err);
    }
    await yieldUi();
  }
  // Файл категории удалили: пустую категорию убираем, с карточками — записываем заново
  for (const st of states) {
    if (seen.has(st.key) || st.key === 'base') {
      if (st.key === 'base' && !seen.has('base') && ![...files.values()].some((e) => e.name === 'Основа.md')) dropState('base');
      continue;
    }
    dropState(st.key);
    const id = st.key.slice(4);
    if (!typeExists(id)) continue;
    if (deleteType(id)) changed = true;
    else warn(st.key, `Категория ${getType(id).label} восстановлена`, 'Её файл удалили, но в ней есть карточки. Kept записал файл заново. Чтобы убрать категорию, сначала перенеси или удали её карточки.');
  }
  return changed;
}

/** Словари типов данных и видов: заводские, только для просмотра. Правки и удаления молча возвращаем. */
async function scanFactory(t: Target, foreign: Foreign[]) {
  const all = settingsFiles().filter((f) => f.dir === 'Settings/data-types' || f.dir === 'Settings/displays');
  for (const dirRel of ['Settings/data-types', 'Settings/displays']) {
    const expected = new Map(all.filter((f) => f.dir === dirRel).map((f) => [f.name, f]));
    for (const e of t.list(dirRel).values()) {
      if (ignorable(e.name)) continue;
      const f = expected.get(e.name);
      if (!f || e.dir) {
        foreign.push({ ...e, rel: `${dirRel}/${e.name}` });
        continue;
      }
      const st = getState(f.key);
      try {
        const text = st ? await readIfChanged(st, e.uri) : await readText(e.uri);
        if (text == null) continue;
        if (text === f.text) remember(f.key, hash(f.text), e, text);
        else {
          removeUri(e.uri);
          dropState(f.key);
        }
      } catch {}
    }
    await yieldUi();
  }
  for (const f of all) {
    const st = getState(f.key);
    if (st && !t.list(f.dir).has(st.name ?? f.name)) dropState(f.key);
  }
}

// ——— Агенты ———

let agentsLoaded = false;

/** Инструкции агентов. При первом проходе за запуск читаются все файлы (инструкции живут в памяти). */
async function scanAgents(t: Target, foreign: Foreign[], loadAll: boolean, quiet = false) {
  const files = t.list('Settings/agents');
  const names = new Set(AGENTS.map((a) => a.file));
  for (const e of files.values()) if (!names.has(e.name) && !ignorable(e.name)) foreign.push({ ...e, rel: `Settings/agents/${e.name}` });
  for (const a of AGENTS) {
    const key = `agent:${a.id}`;
    const st = getState(key);
    const e = files.get(a.file);
    const restore = (why: string) => {
      applyAgent(a.id, null);
      if (e) removeUri(e.uri);
      dropState(key);
      warn(key, `Агент «${a.title}» восстановлен`, `${why} Kept вернул заводскую инструкцию и записал файл ${a.file} заново.`);
    };
    if (!e) {
      applyAgent(a.id, null);
      // quiet: папку только что подключили, файлов в ней ещё нет — это не «удалили»
      if (st && !quiet) restore('Его файл удалили из папки.');
      continue;
    }
    if (quiet && !st) {
      // В новой папке свой файл агента: применяем, состояние запишет зеркало
      try {
        const prompt = parseAgent(await readText(e.uri));
        applyAgent(a.id, prompt && prompt !== a.builtin.trim() ? prompt : null);
      } catch {}
      continue;
    }
    try {
      const text = loadAll || !st ? await readText(e.uri) : await readIfChanged(st, e.uri);
      if (text == null) continue;
      const prompt = parseAgent(text);
      if (!prompt) {
        restore('Его файл оказался пустым.');
        continue;
      }
      applyAgent(a.id, prompt !== a.builtin.trim() ? prompt : null);
      remember(key, 'from-folder', e, text);
    } catch (err) {
      log('warn', `Не прочитан файл агента ${a.file}`, err);
      restore('Его файл не читается.');
    }
  }
  agentsLoaded = true;
}

// ——— Полная пересборка ———

let busy = false;

export function vaultBusy() {
  return busy;
}

/** При пересборке попались файлы старого формата: после неё нужен перенос. */
let legacySeen = false;

async function readCardsDir(t: Target, resolve: Resolve, foreign: Foreign[], onEach: (i: number, n: number) => void): Promise<number> {
  const entries = [...t.list('Cards').values()].filter((e) => !ignorable(e.name));
  let ok = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    try {
      if (e.dir || !/\.md$/i.test(e.name)) throw new FormatError('не карточка');
      const raw = await readText(e.uri);
      const cf = parseCard(raw, e.name);
      if (!cf.byLabel) legacySeen = true;
      const id = await importCard(cf, resolve);
      remember(`card:${id}`, cardSig(id), e, raw);
      ok++;
    } catch {
      // Неизвестно, чья это карточка: покажем как чужой файл (импортировать или удалить)
      foreign.push({ ...e, rel: `Cards/${e.name}` });
    }
    onEach(i + 1, entries.length);
    if (i % 5 === 4) await yieldUi(8);
  }
  return ok;
}

/** Собирает базу заново из папки Kept. Возвращает, сколько карточек прочитано и сколько файлов непонятных. */
export async function rebuildFromFolder(): Promise<{ cards: number; broken: number; saves: number }> {
  if (busy) throw new Error('Уже идёт пересборка');
  busy = true;
  pauseMirror(true);
  await mirrorIdle();
  const d = db();
  const foreign: Foreign[] = [];
  try {
    const t = Target.current();
    setProgress({ text: 'Читаю папку…', done: 0, total: 0 });
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    d.withTransactionSync(() => {
      for (const table of ['cards', 'originals', 'ai_results', 'corrections', 'enrichments', 'reminders', 'cards_fts', 'chat', 'vault_state', 'card_types', 'fields']) d.runSync(`DELETE FROM ${table}`);
    });
    invalidateTypes();
    invalidateFields();
    setMeta('vault_target', t.id);
    legacySeen = false;

    // Настройки и агенты
    await scanSettings(t, foreign);
    if (!allFieldsCount()) seedFields();
    await scanAgents(t, foreign, true);

    // Сохранения
    let saves = 0;
    const saveDirs: { rel: string; e: Entry }[] = [];
    for (const m of t.list('Saves').values()) {
      if (!m.dir) continue;
      for (const s of t.list(`Saves/${m.name}`).values()) if (s.dir) saveDirs.push({ rel: `Saves/${m.name}/${s.name}`, e: s });
      await yieldUi(8);
    }
    const files = new Map<string, Map<string, Entry>>();
    for (let i = 0; i < saveDirs.length; i++) {
      const { rel, e } = saveDirs[i];
      setProgress({ text: 'Сохранения', done: i + 1, total: saveDirs.length });
      try {
        const inside = t.list(rel);
        files.set(rel, inside);
        const md = inside.get('text.md');
        if (!md) continue;
        const s = parseSave(await readText(md.uri));
        const fileUri = (n: string | null) => (n ? inside.get(n)?.uri ?? null : null);
        d.runSync(
          `INSERT OR REPLACE INTO originals(id, kind, file_path, mime, text, url, note, note_audio_path, source_app, meta, captured_at, lat, lon, dir)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          s.id, s.kind, fileUri(s.file), s.mime, s.text, s.url, s.note, fileUri(s.note_audio), s.source_app, s.meta ? JSON.stringify(s.meta) : null, s.captured_at, s.lat, s.lon, rel,
        );
        putState(`save:${s.id}`, 'v1', e.name, e.uri, null);
        saves++;
      } catch (err) {
        log('warn', `Сохранение не прочитано: ${rel}`, errorMessage(err));
      }
      if (i % 5 === 4) await yieldUi(8);
    }

    // Карточки
    const resolve: Resolve = (rel) => {
      const parts = rel.split('/');
      const dir = parts.slice(0, -1).join('/');
      if (t.kind === 'internal') return new File(internalRoot(), ...parts).uri;
      const inside = files.get(dir) ?? t.list(dir);
      return inside.get(parts[parts.length - 1])?.uri ?? null;
    };
    const ok = await readCardsDir(t, resolve, foreign, (done, total) => setProgress({ text: 'Карточки', done, total }));

    // Чат
    for (const e of t.list('Chat').values()) {
      if (e.dir || !/^\d{4}-\d{2}\.md$/.test(e.name)) continue;
      try {
        const raw = await readText(e.uri);
        importChatRows(parseChat(raw));
        const m = e.name.slice(0, 7);
        remember(`chat:${m}`, chatSig(m), e, raw);
      } catch (err) {
        log('warn', `Чат не прочитан: ${e.name}`, errorMessage(err));
      }
      await yieldUi(8);
    }
    if (t.kind === 'saf') reportForeign(t, foreign);
    // Папка уже в новом формате: переносить нечего
    setMeta('data_format', legacySeen ? '1' : String(DATA_FORMAT));
    log('info', `Собрано из папки: карточек ${ok}, непонятных файлов ${foreign.length}, сохранений ${saves}`);
    console.log(`[vault] rebuild cards=${ok} foreign=${foreign.length} saves=${saves}`);
    return { cards: ok, broken: foreign.length, saves };
  } finally {
    setProgress(null);
    busy = false;
    pauseMirror(false);
    notifyChange();
  }
}

/** Есть ли в папке данные Kept (для вопроса «восстановить?»). */
export function folderCardCount(t: Target = Target.current()): number {
  try {
    return [...t.list('Cards').values()].filter((e) => !e.dir && /\.md$/i.test(e.name)).length;
  } catch {
    return 0;
  }
}

// ——— Чужие файлы ———

const ROOT = new Set(['Saves', 'Cards', 'Chat', 'Settings', 'Import', 'Backups']);

function reportForeign(t: Target, list: Foreign[]) {
  if (!list.length) {
    clearIssue('foreign');
    return;
  }
  const names = list.slice(0, 3).map((f) => `«${f.rel}»`).join(', ') + (list.length > 3 ? ` и ещё ${list.length - 3}` : '');
  setIssue({
    id: 'foreign',
    title: list.length === 1 ? 'Чужой файл в папке Kept' : `Чужие файлы в папке Kept: ${list.length}`,
    text: `Kept не знает, что это: ${names}. «Импортировать» — разберу как новые сохранения. Дальше просто клади такие файлы в папку Kept/Import.`,
    actions: [
      {
        label: 'Импортировать',
        run: async () => {
          clearIssue('foreign');
          for (const f of list) {
            try {
              await t.moveInto('Import', f.uri, f.name, f.dir);
            } catch (e) {
              log('warn', `Не перенёсся в Import: ${f.rel}`, e);
            }
          }
          await processImport();
        },
      },
      {
        label: 'Удалить',
        danger: true,
        run: () =>
          Alert.alert(list.length === 1 ? 'Удалить файл?' : `Удалить файлы (${list.length})?`, `${names}\nОни сотрутся из папки Kept насовсем.`, [
            { text: 'Отмена', style: 'cancel' },
            {
              text: 'Удалить',
              style: 'destructive',
              onPress: () => {
                for (const f of list) removeUri(f.uri);
                clearIssue('foreign');
              },
            },
          ]),
      },
    ],
  });
}

// ——— Проверка папки при открытии ———

let lastScan = 0;

function resolverFor(t: Target): Resolve {
  return (rel) => (t.kind === 'internal' ? new File(internalRoot(), ...rel.split('/')).uri : null);
}

function markBroken(id: string, reason: string) {
  db().runSync(
    "UPDATE cards SET state = 'error', error = ?, updated_at = ? WHERE id = ?",
    `Файл карточки испорчен (${reason}). Нажми «Обновить» — Kept разберёт запись заново из сохранения.`,
    nowIso(),
    id,
  );
}

async function scanCards(t: Target, foreign: Foreign[]): Promise<boolean> {
  let changed = false;
  const listing = t.list('Cards');
  const known = db().getAllSync<VState>("SELECT * FROM vault_state WHERE key LIKE 'card:%'");
  const byName = new Map<string, VState>();
  for (const k of known) if (k.name) byName.set(k.name, k);
  const missing: VState[] = [];
  for (const k of known) if (!k.name || !listing.has(k.name)) missing.push(k);
  const resolve = resolverFor(t);
  let i = 0;
  for (const e of listing.values()) {
    if (++i % 20 === 0) await yieldUi(8);
    if (ignorable(e.name)) continue;
    const st = byName.get(e.name);
    if (!st) {
      // Незнакомый файл. Если это карточка, чей файл переименовали, — берём; иначе чужой.
      let adopted = false;
      if (!e.dir && /\.md$/i.test(e.name)) {
        try {
          const raw = await readText(e.uri);
          const cf = parseCard(raw, e.name);
          const lost = cf.id ? missing.findIndex((m) => m.key === `card:${cf.id}`) : -1;
          if (lost >= 0) {
            const id = await importCard(cf, resolve);
            remember(`card:${id}`, cf.byLabel ? cardSig(id) : null, e, raw);
            missing.splice(lost, 1);
            adopted = changed = true;
          }
        } catch {}
      }
      if (!adopted) foreign.push({ ...e, rel: `Cards/${e.name}` });
      continue;
    }
    const id = st.key.slice(5);
    let raw: string | null = null;
    try {
      raw = await readIfChanged(st, e.uri);
      if (raw == null) continue;
      const cf = parseCard(raw, e.name);
      await importCard({ ...cf, id }, resolve);
      // Файл старого формата зеркало перепишет в новом
      remember(st.key, cf.byLabel ? cardSig(id) : null, e, raw);
      console.log(`[vault] re-read hand-edited ${e.name}`);
    } catch (err) {
      const reason = err instanceof FormatError ? err.message : errorMessage(err);
      markBroken(id, reason);
      remember(st.key, 'broken', e, raw);
      console.log(`[vault] broken card file ${e.name}: ${reason}`);
    }
    changed = true;
  }
  console.log(`[vault] scan cards known=${known.length} missing=${missing.length} changed=${changed}`);
  if (missing.length) {
    // Файл карточки удалили — карточка исчезает. Но если пропало слишком много сразу,
    // скорее всего, папка недоступна: ничего не трогаем.
    if (missing.length <= Math.max(3, Math.floor(known.length * 0.3))) {
      for (const k of missing) {
        const id = k.key.slice(5);
        await cancelAllFor(id);
        deleteCard(id);
        dropState(k.key);
      }
      clearIssue('cards-missing');
      changed = true;
      log('info', `Удалены карточки, чьи файлы убрали из папки: ${missing.length}`);
    } else {
      setIssue({ id: 'cards-missing', title: 'Пропали карточки', text: `В папке Kept не нашлось ${missing.length} карточек. Папка отключена или переименована? Ничего не удаляю.` });
    }
  } else clearIssue('cards-missing');
  return changed;
}

async function scanChat(t: Target, foreign: Foreign[]): Promise<boolean> {
  let changed = false;
  const listing = t.list('Chat');
  const known = db().getAllSync<VState>("SELECT * FROM vault_state WHERE key LIKE 'chat:%'");
  const names = new Set(known.map((k) => k.name));
  for (const k of known) {
    if (k.name && listing.has(k.name)) continue;
    // Чат за месяц удалили: сообщений просто нет
    db().runSync('DELETE FROM chat WHERE substr(created_at, 1, 7) = ?', k.key.slice(5));
    dropState(k.key);
    changed = true;
  }
  for (const e of listing.values()) {
    if (ignorable(e.name) || names.has(e.name)) continue;
    if (!e.dir && /^\d{4}-\d{2}\.md$/.test(e.name)) {
      // Файл чата, которого база не знает (например, вернули из копии): добавляем сообщения
      try {
        const raw = await readText(e.uri);
        importChatRows(parseChat(raw), true);
        const m = e.name.slice(0, 7);
        remember(`chat:${m}`, chatSig(m), e, raw);
        changed = true;
        continue;
      } catch {}
    }
    foreign.push({ ...e, rel: `Chat/${e.name}` });
  }
  return changed;
}

async function scanSaves(t: Target, foreign: Foreign[]) {
  const known = new Set<string>();
  for (const r of db().getAllSync<{ dir: string; name: string | null }>("SELECT o.dir, v.name FROM originals o LEFT JOIN vault_state v ON v.key = 'save:' || o.id WHERE o.dir IS NOT NULL")) {
    known.add(r.dir);
    if (r.name) known.add(`${r.dir.split('/').slice(0, -1).join('/')}/${r.name}`);
  }
  for (const m of t.list('Saves').values()) {
    if (ignorable(m.name)) continue;
    if (!m.dir || !/^\d{4}-\d{2}$/.test(m.name)) {
      foreign.push({ ...m, rel: `Saves/${m.name}` });
      continue;
    }
    for (const s of t.list(`Saves/${m.name}`).values()) {
      const rel = `Saves/${m.name}/${s.name}`;
      if (!ignorable(s.name) && !known.has(rel)) foreign.push({ ...s, rel });
    }
    await yieldUi(8);
  }
}

/** Проверяет папку Kept: правки руками, удалённые и чужие файлы, папку Import. Идёт кусками, экран не держит. */
export async function scanFolder(force = false): Promise<void> {
  if (busy || (!force && Date.now() - lastScan < 30_000)) return;
  lastScan = Date.now();
  const t = Target.current();
  if (getMeta('vault_target') !== t.id) {
    // Папка новая для этой базы: проверять нечего, но свои инструкции агентов в ней могут быть
    await scanAgents(t, [], true, true).catch(() => {});
    return;
  }
  busy = true;
  pauseMirror(true);
  await mirrorIdle();
  let changed = false;
  const foreign: Foreign[] = [];
  const started = Date.now();
  try {
    if (t.kind === 'saf') {
      for (const e of t.list('').values()) if (!ROOT.has(e.name) && !ignorable(e.name)) foreign.push({ ...e, rel: e.name });
    }
    if (await scanSettings(t, foreign)) changed = true;
    await scanAgents(t, foreign, !agentsLoaded);
    if (await scanCards(t, foreign)) changed = true;
    if (await scanChat(t, foreign)) changed = true;
    if (t.kind === 'saf') {
      await scanSaves(t, foreign);
      reportForeign(t, foreign);
    }
    console.log(`[vault] scan done in ${Date.now() - started} ms foreign=${foreign.length}`);
  } catch (e) {
    log('warn', 'Папка Kept не проверилась', e);
  } finally {
    busy = false;
    pauseMirror(false);
    if (changed) notifyChange();
  }
  if (t.kind === 'saf') await processImport().catch((e) => log('warn', 'Import не разобран', e));
}

/** Лишняя проверка, что внутренняя папка есть. */
export function ensureInternal() {
  try {
    internalRoot();
    new Directory(internalRoot(), 'Saves').create({ intermediates: true, idempotent: true });
  } catch {}
}
