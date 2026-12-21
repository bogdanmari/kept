// Папка Kept → база: полная пересборка и подхват правок, сделанных в файлах руками.
// Один плохой файл никогда не роняет приложение: битая карточка показывается как «файл повреждён»,
// битый файл настроек — предупреждением, удалённый файл агента — встроенной инструкцией.
import { Directory, File } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { db, notifyChange, nowIso, setMeta, getMeta } from '../db';
import { errorMessage, log } from '../db/log';
import { ulid } from '../lib/ids';
import { assembleCard, deleteCard } from '../cards';
import { DATA_TYPE_IDS, invalidateFields, seedFields } from '../fields';
import { invalidateTypes } from '../types';
import { restoreReminder, cancelAllFor } from '../reminders';
import { AGENTS, applyAgent } from './agents';
import { FormatError, parseAgent, parseCard, parseChat, parseSave, type CardFile } from './format';
import { clearIssue, setIssue, setProgress } from './issues';
import { cardSig, chatSig, dropState, getState, pauseMirror, putState, scheduleMirror } from './mirror';
import { existsUri, internalRoot, mtimeOf, readText, Target, yieldUi, type Entry } from './target';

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

/** Кладёт карточку из файла в базу (новую или поверх старой). Файл — уже готовая карточка, правки в нём учтены. */
export async function importCard(cf: CardFile, resolve: Resolve): Promise<string> {
  const d = db();
  const id = cf.id ?? ulid();
  const now = nowIso();
  const created = cf.created && !isNaN(new Date(cf.created).getTime()) ? cf.created : now;
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cf.props)) {
    props[k] = typeof v === 'string' && /^Saves\//.test(v) ? resolve(v) ?? v : v;
  }
  const card = { ...cf, props };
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

/** Битый файл карточки: показываем его как карточку «файл повреждён» с исходным текстом. */
export function importBroken(raw: string, fileName: string, reason: string, cardId?: string | null): string {
  const d = db();
  const now = nowIso();
  const existing = cardId ? d.getFirstSync<{ id: string; props: string | null }>('SELECT id, props FROM cards WHERE id = ?', cardId) : null;
  const extra = { broken_file: raw.slice(0, 20000), broken_reason: reason, broken_name: fileName };
  if (existing) {
    let props: Record<string, unknown> = {};
    try {
      props = JSON.parse(existing.props ?? '{}');
    } catch {}
    d.runSync("UPDATE cards SET state = 'error', error = ?, props = ?, updated_at = ? WHERE id = ?", `Файл повреждён: ${reason}`, JSON.stringify({ ...props, ...extra }), now, existing.id);
    return existing.id;
  }
  const id = ulid();
  const oid = ulid();
  d.runSync(`INSERT INTO originals(id, kind, source_app, captured_at) VALUES (?, 'text', 'manual', ?)`, oid, now);
  d.runSync(
    `INSERT INTO cards(id, original_id, type, title, state, error, props, created_at, updated_at) VALUES (?,?,?,?, 'error', ?, ?, ?, ?)`,
    id, oid, null, fileName.replace(/\.md$/i, ''), `Файл повреждён: ${reason}`, JSON.stringify(extra), now, now,
  );
  return id;
}

/** Строки чата из файла. */
function importChatRows(rows: Record<string, unknown>[]) {
  const cols = ['id', 'created_at', 'text', 'files', 'audio_path', 'kind', 'card_ids', 'question', 'answer', 'answer_ids', 'action', 'action_result', 'error', 'context', 'reply_to'];
  const d = db();
  for (const r of rows) {
    const vals = cols.map((c) => {
      const v = r[c];
      if (v === undefined || v === null) return c === 'files' || c === 'card_ids' || c === 'answer_ids' ? '[]' : c === 'kind' ? 'save' : null;
      return typeof v === 'string' || typeof v === 'number' ? v : JSON.stringify(v);
    });
    d.runSync(`INSERT OR REPLACE INTO chat(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...(vals as (string | number | null)[]));
  }
}

// ——— Настройки ———

type SettingsKind = 'categories' | 'fields' | 'spaces' | 'rules';

function issueFor(kind: SettingsKind, name: string, reason: string, restore: () => void) {
  setIssue({
    id: `settings:${kind}`,
    text: `Файл настроек ${name} повреждён (${reason}). Работают ${kind === 'categories' || kind === 'fields' ? 'последние рабочие' : 'обычные'} настройки.`,
    action: { label: 'Вернуть рабочую версию', run: restore },
  });
}

function restoreSettings(kind: SettingsKind) {
  clearIssue(`settings:${kind}`);
  dropState(`settings:${kind}`);
  scheduleMirror(300);
}

/** Применяет файл настроек. Ошибка формата → предупреждение, база не трогается. */
function applySettings(kind: SettingsKind, name: string, text: string): boolean {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text);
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
    clearIssue(`settings:${kind}`);
    return true;
  } catch (e) {
    const reason = e instanceof FormatError ? e.message : e instanceof SyntaxError ? 'ошибка в JSON' : errorMessage(e);
    log('warn', `Битый файл настроек ${name}`, reason);
    issueFor(kind, name, reason, () => restoreSettings(kind));
    return false;
  }
}

const SETTINGS: [SettingsKind, string][] = [
  ['categories', 'categories.json'],
  ['fields', 'fields.json'],
  ['spaces', 'spaces.json'],
  ['rules', 'rules.json'],
];

// ——— Агенты ———

async function loadAgents(t: Target) {
  const files = t.list('Settings/agents');
  for (const a of AGENTS) {
    const key = `agent:${a.id}`;
    const e = files.get(a.file);
    if (!e) {
      applyAgent(a.id, null);
      if (getState(key)) {
        // Файл писали, а теперь его нет: человек удалил — работаем по встроенной инструкции
        setIssue({
          id: key,
          text: `Файл агента «${a.title}» (${a.file}) удалён. Работает встроенная инструкция.`,
          action: {
            label: 'Восстановить файл',
            run: () => {
              clearIssue(key);
              dropState(key);
              scheduleMirror(300);
            },
          },
        });
      }
      continue;
    }
    clearIssue(key);
    try {
      const text = parseAgent(await readText(e.uri));
      applyAgent(a.id, text && text !== a.builtin.trim() ? text : null);
      if (!getState(key)) putState(key, 'from-folder', a.file, e.uri, mtimeOf(e.uri));
    } catch (err) {
      applyAgent(a.id, null);
      log('warn', `Не прочитан файл агента ${a.file}`, err);
    }
  }
}

// ——— Полная пересборка ———

let busy = false;

export function vaultBusy() {
  return busy;
}

async function readCardsDir(t: Target, resolve: Resolve, onEach: (i: number, n: number) => void): Promise<{ ok: number; broken: number }> {
  const entries = [...t.list('Cards').values()].filter((e) => !e.dir && /\.md$/i.test(e.name));
  let ok = 0;
  let broken = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    let raw = '';
    try {
      raw = await readText(e.uri);
      const cf = parseCard(raw, e.name);
      const id = await importCard(cf, resolve);
      putState(`card:${id}`, cardSig(id), e.name, e.uri, mtimeOf(e.uri));
      ok++;
    } catch (err) {
      const reason = err instanceof FormatError ? err.message : errorMessage(err);
      const id = importBroken(raw, e.name, reason);
      putState(`card:${id}`, cardSig(id), e.name, e.uri, mtimeOf(e.uri));
      broken++;
    }
    onEach(i + 1, entries.length);
    if (i % 5 === 4) await yieldUi(8);
  }
  return { ok, broken };
}

/** Собирает базу заново из папки Kept. Возвращает, сколько карточек прочитано и сколько файлов битых. */
export async function rebuildFromFolder(): Promise<{ cards: number; broken: number; saves: number }> {
  if (busy) throw new Error('Уже идёт пересборка');
  busy = true;
  pauseMirror(true);
  const d = db();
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

    // Настройки
    const settingsDir = t.list('Settings');
    for (const [kind, name] of SETTINGS) {
      const e = settingsDir.get(name);
      if (!e) {
        if (kind === 'fields') seedFields();
        continue;
      }
      try {
        const text = await readText(e.uri);
        if (applySettings(kind, name, text)) putState(`settings:${kind}`, 'from-folder', name, e.uri, mtimeOf(e.uri));
        else if (kind === 'fields') seedFields();
      } catch (err) {
        log('warn', `Не прочитан ${name}`, err);
        if (kind === 'fields') seedFields();
      }
    }
    await loadAgents(t);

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
    const r = await readCardsDir(t, resolve, (done, total) => setProgress({ text: 'Карточки', done, total }));

    // Чат
    for (const e of t.list('Chat').values()) {
      if (e.dir || !/^\d{4}-\d{2}\.md$/.test(e.name)) continue;
      try {
        importChatRows(parseChat(await readText(e.uri)));
        const m = e.name.slice(0, 7);
        putState(`chat:${m}`, chatSig(m), e.name, e.uri, mtimeOf(e.uri));
      } catch (err) {
        log('warn', `Чат не прочитан: ${e.name}`, errorMessage(err));
      }
      await yieldUi(8);
    }
    log('info', `Собрано из папки: карточек ${r.ok}, битых ${r.broken}, сохранений ${saves}`);
    console.log(`[vault] rebuild cards=${r.ok} broken=${r.broken} saves=${saves}`);
    return { cards: r.ok, broken: r.broken, saves };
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

// ——— Правки в папке, сделанные снаружи ———

let lastScan = 0;

/** Перечитывает файлы, которые поменяли руками, и замечает удалённые. Идёт кусками, экран не держит. */
export async function scanFolder(force = false): Promise<void> {
  if (busy || (!force && Date.now() - lastScan < 120_000)) return;
  lastScan = Date.now();
  const t = Target.current();
  if (getMeta('vault_target') !== t.id) {
    // Папка новая для этой базы: проверять нечего, но свои инструкции агентов в ней могут быть
    await loadAgents(t).catch(() => {});
    return;
  }
  busy = true;
  pauseMirror(true);
  let changed = false;
  try {
    // Настройки
    for (const [kind, name] of SETTINGS) {
      const st = getState(`settings:${kind}`);
      if (!st?.uri) continue;
      if (!existsUri(st.uri)) {
        // Файл удалили: допишем заново из базы
        dropState(`settings:${kind}`);
        clearIssue(`settings:${kind}`);
        continue;
      }
      const m = mtimeOf(st.uri);
      if (m && st.mtime && m === st.mtime) continue;
      try {
        if (applySettings(kind, name, await readText(st.uri))) {
          putState(`settings:${kind}`, 'from-folder', st.name, st.uri, m);
          changed = true;
        }
        // Битый файл: mtime не запоминаем, чтобы предупреждение показывалось при каждом запуске, пока файл не починят
      } catch (err) {
        log('warn', `Не прочитан ${name}`, err);
      }
      await yieldUi();
    }
    await loadAgents(t);

    // Карточки
    const known = db().getAllSync<{ key: string; uri: string | null; mtime: number | null; name: string | null }>("SELECT key, uri, mtime, name FROM vault_state WHERE key LIKE 'card:%' AND uri IS NOT NULL");
    const missing: string[] = [];
    for (let i = 0; i < known.length; i++) {
      const k = known[i];
      const id = k.key.slice(5);
      if (!existsUri(k.uri!)) missing.push(id);
      else {
        const m = mtimeOf(k.uri!);
        if (m && k.mtime && m !== k.mtime) {
          let raw = '';
          try {
            raw = await readText(k.uri!);
            const cf = parseCard(raw, k.name ?? undefined);
            await importCard({ ...cf, id }, (rel) => (t.kind === 'internal' ? new File(internalRoot(), ...rel.split('/')).uri : null));
          } catch (err) {
            importBroken(raw, k.name ?? 'карточка.md', err instanceof FormatError ? err.message : errorMessage(err), id);
          }
          putState(k.key, cardSig(id), k.name, k.uri, m);
          changed = true;
          console.log(`[vault] re-read hand-edited ${k.name}`);
        }
      }
      if (i % 20 === 19) await yieldUi(8);
    }
    console.log(`[vault] scan known=${known.length} missing=${missing.length} changed=${changed}`);
    if (missing.length) {
      // Файл карточки удалили в папке — удаляем карточку. Но если пропало слишком много сразу,
      // скорее всего, папка недоступна: ничего не трогаем.
      if (missing.length <= Math.max(3, Math.floor(known.length * 0.3))) {
        for (const id of missing) {
          await cancelAllFor(id);
          deleteCard(id);
          dropState(`card:${id}`);
        }
        changed = true;
        log('info', `Удалены карточки, чьи файлы убрали из папки: ${missing.length}`);
      } else {
        setIssue({ id: 'cards-missing', text: `В папке Kept не нашлось ${missing.length} карточек. Папка отключена или переименована? Ничего не удаляю.` });
      }
    } else clearIssue('cards-missing');
  } catch (e) {
    log('warn', 'Папка Kept не проверилась', e);
  } finally {
    busy = false;
    pauseMirror(false);
    if (changed) notifyChange();
  }
}

/** Лишняя проверка, что внутренняя папка есть. */
export function ensureInternal() {
  try {
    internalRoot();
    new Directory(internalRoot(), 'Saves').create({ intermediates: true, idempotent: true });
  } catch {}
}
