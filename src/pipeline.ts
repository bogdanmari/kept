import { syncFolderSoon } from './folder';
import { File } from 'expo-file-system';
import * as Network from 'expo-network';
import * as ImageManipulator from 'expo-image-manipulator';
import { db, notifyChange, nowIso } from './db';
import { errorMessage, log } from './db/log';
import { ulid } from './lib/ids';
import { formatDate, parseLocal, todayContext } from './lib/dates';
import { fetchPage, geocode, openLibraryLookup, reverseGeocode, wikiLookup } from './lib/web';
import { AiError, type AiPart } from './ai/provider';
import { GeminiProvider } from './ai/gemini';
import { ARCHIVIST } from './ai/skill';
import { FALLBACK_MODEL, getApiKey, getModel } from './settings';
import { aiCards, assembleCard, getCard, setEnrichment, setState, type CardRow } from './cards';
import { addTypeField, allTypes, createType, getType } from './types';
import { getField } from './fields';

const IMPLICIT_TYPES: Record<string, [string, string, string]> = {
  place: ['Место', 'Места', 'place'],
  film: ['Фильм', 'Фильмы', 'film'],
  series: ['Сериал', 'Сериалы', 'film'],
  book: ['Книга', 'Книги', 'book'],
  article: ['Статья', 'Статьи', 'book'],
  event: ['Событие', 'События', 'event'],
  note: ['Заметка', 'Заметки', 'note'],
  shopping: ['Покупка', 'Покупки', 'product'],
  product: ['Покупка', 'Покупки', 'product'],
  recipe: ['Рецепт', 'Рецепты', 'recipe'],
  idea: ['Идея', 'Идеи', 'idea'],
  task: ['Дело', 'Дела', 'project'],
  todo: ['Дело', 'Дела', 'project'],
  music: ['Музыка', 'Музыка', 'music'],
  gift: ['Подарок', 'Подарки', 'gift'],
  travel: ['Поездка', 'Поездки', 'travel'],
  person: ['Человек', 'Люди', 'person'],
};
import { notifyFailed, notifyInfo, notifyReady } from './notify';
import { COMMAND_HINT, INTENT } from './ai/intent';
import type { AiProvider } from './ai/provider';
import { addReminder, remindersFor } from './reminders';
import { getOriginal, type Original } from './originals';
import { syncAutoReminders } from './reminders';

let running = false;
let pausedUntil = 0;

export async function provider() {
  const model = await getModel();
  return new GeminiProvider(await getApiKey(), model, model === FALLBACK_MODEL ? 'gemini-flash-lite-latest' : FALLBACK_MODEL);
}

async function imagePart(uri: string, label: string): Promise<AiPart> {
  try {
    const ctx = ImageManipulator.ImageManipulator.manipulate(uri);
    ctx.resize({ width: 1600 });
    const img = await ctx.renderAsync();
    const out = await img.saveAsync({ compress: 0.8, format: ImageManipulator.SaveFormat.JPEG, base64: true });
    if (out.base64) return { kind: 'media', mime: 'image/jpeg', base64: out.base64, label };
  } catch (e) {
    log('warn', 'Не удалось уменьшить картинку, отправляю как есть', e);
  }
  return { kind: 'media', mime: 'image/jpeg', base64: await new File(uri).base64(), label };
}

function audioMime(m: string | null): string {
  if (!m) return 'audio/ogg';
  if (m === 'application/ogg' || m === 'audio/opus') return 'audio/ogg';
  if (m === 'audio/m4a' || m === 'audio/x-m4a') return 'audio/mp4';
  return m;
}

/** Готовит вход для модели из оригинала. */
async function buildInput(o: Original, enr: [string, unknown][]): Promise<AiPart[]> {
  const parts: AiPart[] = [];
  const lines: string[] = [];
  if (o.source_app) lines.push(`Источник: ${o.source_app}`);
  if (o.url) {
    lines.push(`Ссылка: ${o.url}`);
    try {
      const p = await fetchPage(o.url);
      if (p.finalUrl && p.finalUrl !== o.url) lines.push(`Ссылка после переходов: ${p.finalUrl}`);
      if (p.siteName) lines.push(`Сайт: ${p.siteName}`);
      if (p.title) lines.push(`Заголовок страницы: ${p.title}`);
      if (p.description) lines.push(`Описание страницы: ${p.description}`);
      if (p.coords) lines.push(`Координаты из ссылки: ${p.coords.lat}, ${p.coords.lon}`);
      if (p.text) lines.push(`Текст страницы (начало): ${p.text.slice(0, 3000)}`);
      if (p.image) enr.push(['props.image', p.image]);
      if (p.title) enr.push(['props.link_title', p.title]);
      if (p.coords) {
        enr.push(['lat', p.coords.lat]);
        enr.push(['lon', p.coords.lon]);
      }
    } catch (e) {
      lines.push('(Страницу открыть не удалось, опирайся на ссылку и фразу пользователя.)');
      log('warn', `Не удалось открыть ссылку ${o.url}`, errorMessage(e));
    }
  }
  if (o.text) lines.push(`Текст: ${o.text}`);
  if (o.meta) {
    try {
      const m = JSON.parse(o.meta);
      if (m?.title) lines.push(`Заголовок от приложения-источника: ${m.title}`);
    } catch {}
  }
  if (o.note) lines.push(`Фраза пользователя: ${o.note}`);
  if (o.kind === 'photo' && o.file_path) {
    lines.push('Картинка приложена ниже.');
    enr.push(['props.image', o.file_path]);
  }
  if (o.kind === 'audio' && o.file_path) lines.push('Голосовое сообщение приложено ниже: расшифруй его в transcript.');
  if (o.note_audio_path) lines.push('Пользователь надиктовал фразу голосом (второй аудиофайл): учти её как фразу пользователя.');
  parts.push({ kind: 'text', text: lines.join('\n') || '(пусто)' });
  if (o.kind === 'photo' && o.file_path) parts.push(await imagePart(o.file_path, 'photo'));
  if (o.kind === 'audio' && o.file_path) {
    parts.push({ kind: 'media', mime: audioMime(o.mime), base64: await new File(o.file_path).base64(), label: 'audio' });
  }
  if (o.note_audio_path) {
    parts.push({ kind: 'media', mime: 'audio/mp4', base64: await new File(o.note_audio_path).base64(), label: 'note' });
  }
  return parts;
}

const cityCache = new Map<string, string | null>();
async function locationContext(o: Original): Promise<string> {
  if (o.lat == null || o.lon == null) return '';
  const k = `${o.lat.toFixed(2)},${o.lon.toFixed(2)}`;
  if (!cityCache.has(k)) {
    try {
      const r = await reverseGeocode(o.lat, o.lon);
      cityCache.set(k, r?.city ?? null);
    } catch {
      cityCache.set(k, null);
    }
  }
  const city = cityCache.get(k);
  return `Пользователь при сохранении находился здесь: ${o.lat.toFixed(4)}, ${o.lon.toFixed(4)}${city ? ` (город ${city})` : ''}.`;
}


type IntentResult = {
  forcedType: string | null;
  done: string[];
  reminders: Date[];
  noCard: boolean;
  transcript: string | null;
  content: string | null;
};

/** Слой 0: разбор указаний человека. Указания выполняет код, и всегда первыми. */
async function runIntent(o: Original, parts: AiPart[], p: AiProvider, context: string): Promise<IntentResult | null> {
  const words = [o.kind === 'text' ? o.text : null, o.note].filter(Boolean).join('\n');
  const audio = parts.filter((x) => x.kind === 'media' && (x.label === 'audio' || x.label === 'note'));
  const types = allTypes();
  const low = words.toLowerCase();
  const hint = COMMAND_HINT.test(words) || types.some((t) => low.includes(t.plural.toLowerCase()) || low.includes(t.label.toLowerCase()));
  if (!audio.length && !(words && hint)) return null;
  const extra = [o.url ? `Кроме слов, человек поделился ссылкой: ${o.url}` : null, o.kind === 'photo' ? 'Кроме слов, человек сохранил картинку.' : null]
    .filter(Boolean)
    .join('\n');
  const input: AiPart[] = [{ kind: 'text', text: `Слова человека: ${words || '(в голосовом ниже)'}${extra ? '\n' + extra : ''}` }, ...audio];
  let json: Record<string, any>;
  try {
    json = (await p.classify({ parts: input, context, types }, INTENT)).json;
  } catch (e) {
    log('warn', 'Разбор указаний не удался, идём без него', errorMessage(e));
    return null;
  }
  const r: IntentResult = { forcedType: null, done: [], reminders: [], noCard: false, transcript: json.transcript || null, content: json.content || null };
  for (const c of (Array.isArray(json.commands) ? json.commands : []) as any[]) {
    if (c?.action === 'create_type' && c.type_label) {
      const existed = allTypes().some((t) => [t.label, t.plural].some((v) => v.toLowerCase() === String(c.type_label).toLowerCase() || v.toLowerCase() === String(c.type_plural ?? '').toLowerCase()));
      const id = createType({ label: c.type_label, plural: c.type_plural, icon: c.icon, fields: c.fields, hasPlace: !!c.has_place });
      r.forcedType = id;
      r.done.push(existed ? `Положено в «${getType(id).plural}»` : `Создан тип «${getType(id).plural}»`);
    } else if (c?.action === 'use_type' && c.type_id) {
      const t = allTypes().find((x) => x.id === c.type_id || x.label.toLowerCase() === String(c.type_id).toLowerCase() || x.plural.toLowerCase() === String(c.type_id).toLowerCase());
      if (t) {
        r.forcedType = t.id;
        r.done.push(`Положено в «${t.plural}»`);
      }
    } else if (c?.action === 'remind' && c.remind_at) {
      const d = parseLocal(String(c.remind_at));
      if (d && d.getTime() > Date.now()) {
        r.reminders.push(d);
        r.done.push(`Напомню ${formatDate(String(c.remind_at))}`);
      }
    } else if (c?.action === 'no_card') {
      r.noCard = true;
    }
  }
  // Карточку не делаем, только если сохранять действительно нечего
  if (r.noCard && (r.content || o.url || o.kind === 'photo')) r.noCard = false;
  log('ai', `Указания: ${r.done.join('; ') || 'нет'}`, json);
  return r;
}

/** Обрабатывает одно сохранение: ИИ → одна или несколько карточек → опознание → напоминания. */
export async function processCard(cardId: string): Promise<void> {
  const d = db();
  const card = d.getFirstSync<CardRow>('SELECT * FROM cards WHERE id = ?', cardId);
  if (!card) return;
  const o = getOriginal(card.original_id);
  if (!o) {
    setState(cardId, 'error', 'Оригинал не найден');
    return;
  }
  d.runSync('UPDATE cards SET attempts = attempts + 1 WHERE original_id = ?', o.id);
  const enr: [string, unknown][] = [];
  let parts = await buildInput(o, enr);
  const p = await provider();
  let context = [todayContext(), await locationContext(o)].filter(Boolean).join('\n');
  const intent = await runIntent(o, parts, p, context);
  if (intent?.noCard) {
    // Было только указание («создай категорию Проекты»): карточку не создаём, оригинал остаётся
    d.runSync('DELETE FROM cards WHERE original_id = ?', o.id);
    notifyChange();
    if (intent.done.length) void notifyInfo('Готово', intent.done.join('\n'));
    return;
  }
  if (intent) {
    if (intent.done.length) context += `\nУказания человека уже выполнены приложением, это не содержимое: ${intent.done.join('; ')}.`;
    if (intent.forcedType) context += `\nТип первой карточки обязательно «${intent.forcedType}» (человек сам так сказал).`;
    if (intent.content) context += `\nЧто человек сохраняет, без указаний: ${intent.content}`;
    if (intent.transcript) {
      // Голос уже расшифрован: второй раз звук не отправляем
      parts = [...parts.filter((x) => !(x.kind === 'media' && (x.label === 'audio' || x.label === 'note'))), { kind: 'text', text: `Расшифровка голоса: ${intent.transcript}` }];
    }
  }
  let result;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      result = await p.classify({ parts, context, types: allTypes() }, ARCHIVIST);
      const items = aiCards(result.json);
      if (!items.length || items.some((c) => typeof c.type !== 'string' || typeof c.title !== 'string')) {
        throw new AiError('Ответ без типа или названия', true, result.raw);
      }
      break;
    } catch (e) {
      lastErr = e;
      result = undefined;
      if (e instanceof AiError && (!e.retryable || /\b429\b/.test(e.message))) break;
    }
  }
  if (!result) throw lastErr;
  const json = result.json;
  // Новые типы, которые предложил ИИ
  if (Array.isArray(json.new_types)) {
    for (const nt of json.new_types as any[]) {
      if (!nt?.label) continue;
      const id = createType({ id: nt.id, label: nt.label, plural: nt.plural, icon: nt.icon, fields: nt.fields, hasPlace: !!nt.has_place });
      // ИИ мог сослаться на тип по своему id, а мы нормализовали его
      for (const c of aiCards(json)) if (c.type === nt.id) c.type = id;
      log('info', `ИИ завёл новый тип «${nt.label}»`, nt);
    }
  }
  const items = aiCards(json);
  if (intent?.forcedType && items[0]) items[0].type = intent.forcedType;
  // ИИ иногда ссылается на категорию, которую забыл описать в new_types: заводим её сама
  // и добавляем в категорию поля словаря, которые он заполнил в карточке
  for (const it of items) {
    const tid = typeof it.type === 'string' ? it.type.trim() : '';
    if (tid && !allTypes().some((t) => t.id === tid)) {
      const known = IMPLICIT_TYPES[tid];
      if (known) it.type = createType({ id: tid, label: known[0], plural: known[1], icon: known[2], hasPlace: tid === 'place' || tid === 'event' });
    }
    const t = allTypes().find((x) => x.id === it.type);
    if (!t || !Array.isArray(it.fields)) continue;
    for (const f of it.fields as { key?: unknown }[]) {
      const def = typeof f?.key === 'string' ? getField(f.key) : null;
      if (def && !getType(t.id).fields.some((x) => x.key === def.id)) addTypeField(t.id, def.label, def.dtype);
    }
  }
  if (intent?.transcript && !json.transcript) json.transcript = intent.transcript;
  log('ai', `Ответ ИИ (${result.model}): ${items.map((c) => `«${String(c.title)}»`).join(', ')}`, { input: parts.filter((x) => x.kind === 'text'), output: json });
  d.runSync(
    'INSERT INTO ai_results(id, card_id, original_id, skill_id, skill_version, model, raw_json, created_at) VALUES (?,?,?,?,?,?,?,?)',
    ulid(), cardId, o.id, ARCHIVIST.id, ARCHIVIST.version, result.model, JSON.stringify(json), nowIso(),
  );
  // Карточки этого сохранения: по одной на каждую карточку из ответа
  const existing = d.getAllSync<{ id: string; slot: number }>('SELECT id, slot FROM cards WHERE original_id = ? ORDER BY slot', o.id);
  const ids: string[] = [];
  for (let i = 0; i < items.length; i++) {
    let id = existing.find((e) => e.slot === i)?.id;
    if (!id) {
      id = ulid();
      const now = nowIso();
      d.runSync(
        `INSERT INTO cards(id, original_id, type, title, state, slot, created_at, updated_at) VALUES (?,?,?,?, 'pending', ?, ?, ?)`,
        id, o.id, null, String(items[i].title ?? ''), i, now, now,
      );
    }
    ids.push(id);
  }
  for (const id of ids) {
    for (const [field, value] of enr) setEnrichment(id, field, value, 'page');
    setEnrichment(id, 'props.instructions', intent?.done.length ? intent.done : null, 'intent');
    assembleCard(id);
    setState(id, 'ready', null);
  }
  for (const e of existing) if (!ids.includes(e.id)) setState(e.id, 'ready', null);
  notifyChange();
  for (const id of ids) {
    try {
      await enrich(id, o);
    } catch (e) {
      log('warn', 'Опознание объекта не удалось', errorMessage(e));
    }
    assembleCard(id);
    try {
      await syncAutoReminders(id);
    } catch (e) {
      log('warn', 'Напоминания не поставлены', errorMessage(e));
    }
  }
  if (intent?.reminders.length && ids[0]) {
    const have = new Set(remindersFor(ids[0]).map((r) => new Date(r.fire_at).getTime()));
    for (const at of intent.reminders) if (!have.has(at.getTime())) await addReminder(ids[0], at);
  }
  notifyChange();
  void notifyReady(ids);
}

/** Опознание во внешних базах. Не обязательно: при ошибке карточка остаётся как есть. */
export async function enrich(cardId: string, o?: Original | null) {
  const c = getCard(cardId);
  if (!c) return;
  const orig = o ?? getOriginal(c.original_id);
  const near = orig?.lat != null && orig?.lon != null ? { lat: orig.lat, lon: orig.lon } : null;
  // Что это за объект, говорит ИИ (entity_kind); у старых карточек смотрим на категорию
  const kind = typeof c.props.entity_kind === 'string' ? c.props.entity_kind : c.type === 'film' ? 'film' : c.type === 'book' ? (c.props.book_kind === 'article' ? 'article' : 'book') : c.type === 'place' ? 'place' : null;
  const wantsPlace = getType(c.type).hasPlace || !!c.place_name || !!c.address || kind === 'place';
  if (wantsPlace && (c.lat === null || c.lon === null)) {
    const q = [c.place_name ?? (getType(c.type).hasPlace ? c.title : null), c.address, c.props.city].filter(Boolean).join(', ');
    if (q) {
      // Город не назван: ищем рядом с человеком
      const useNear = !c.props.city ? near : null;
      let g = await geocode(q, useNear);
      if (!g && c.props.city && c.place_name) g = await geocode(`${c.place_name} ${c.props.city}`);
      if (!g && useNear && c.place_name) g = await geocode(c.place_name, useNear);
      if (g) {
        setEnrichment(cardId, 'lat', g.lat, 'nominatim');
        setEnrichment(cardId, 'lon', g.lon, 'nominatim');
        setEnrichment(cardId, 'props.osm_id', g.osmId, 'nominatim');
        if (!c.address) setEnrichment(cardId, 'address', g.display.split(',').slice(0, 3).join(','), 'nominatim');
      }
    }
  }
  if (kind === 'film' || kind === 'series') {
    const series = kind === 'series' || ['series', 'Сериал'].includes(String(c.props.film_kind));
    const q = c.props.search_query || `${c.title} ${series ? 'сериал' : 'фильм'} ${c.props.year ?? ''}`;
    const w = await wikiLookup(q);
    if (w) {
      setEnrichment(cardId, 'entity_ref', `wiki:ru:${w.title}`, 'wikipedia');
      if (w.image) setEnrichment(cardId, 'props.image', w.image, 'wikipedia');
      if (w.extract) setEnrichment(cardId, 'props.about', w.extract.slice(0, 600), 'wikipedia');
      setEnrichment(cardId, 'props.wiki_url', w.url, 'wikipedia');
    }
  }
  if (kind === 'book') {
    const q = c.props.search_query || [c.title, c.props.author].filter(Boolean).join(' ');
    const b = await openLibraryLookup(q);
    if (b) {
      setEnrichment(cardId, 'entity_ref', `openlibrary:${b.key}`, 'openlibrary');
      if (b.cover) setEnrichment(cardId, 'props.image', b.cover, 'openlibrary');
      if (b.pages) setEnrichment(cardId, 'props.pages', b.pages, 'openlibrary');
      if (b.author) setEnrichment(cardId, 'props.author', b.author, 'openlibrary');
    }
  }
}

async function online(): Promise<boolean> {
  try {
    const st = await Network.getNetworkStateAsync();
    return st.isConnected !== false && st.isInternetReachable !== false;
  } catch {
    return true;
  }
}

/** Как только появилась сеть, сразу разбираем очередь. */
export function watchNetwork(): () => void {
  const sub = Network.addNetworkStateListener((st) => {
    if (st.isConnected && st.isInternetReachable !== false) {
      pausedUntil = 0;
      void processQueue();
    }
  });
  return () => sub.remove();
}

/** Очередь обработки: по одной карточке, с паузой при лимитах и без сети. */
export async function processQueue(): Promise<void> {
  if (running || Date.now() < pausedUntil) return;
  running = true;
  try {
    for (let guard = 0; guard < 50; guard++) {
      const next = db().getFirstSync<{ id: string; attempts: number }>(
        "SELECT id, attempts FROM cards WHERE state = 'pending' ORDER BY created_at ASC LIMIT 1",
      );
      if (!next) break;
      if (!(await online())) break;
      try {
        await processCard(next.id);
      } catch (e) {
        const msg = errorMessage(e);
        const retryable = e instanceof AiError ? e.retryable : true;
        log('error', `Обработка не удалась: ${msg}`, e instanceof AiError ? { message: e.message, details: e.details } : e);
        if (retryable && next.attempts + 1 < 5) {
          // оставляем в очереди и делаем паузу
          db().runSync('UPDATE cards SET error = ? WHERE original_id = (SELECT original_id FROM cards WHERE id = ?)', msg, next.id);
          pausedUntil = Date.now() + (/\b429\b/.test(msg) ? 60_000 : 20_000);
          notifyChange();
          break;
        }
        db().runSync("UPDATE cards SET state = 'error', error = ? WHERE original_id = (SELECT original_id FROM cards WHERE id = ?) AND state = 'pending'", msg, next.id);
        notifyChange();
        void notifyFailed(next.id, msg);
      }
    }
  } finally {
    running = false;
    syncFolderSoon();
  }
}

export function retryCard(cardId: string) {
  db().runSync("UPDATE cards SET state = 'pending', error = NULL, attempts = 0 WHERE original_id = (SELECT original_id FROM cards WHERE id = ?)", cardId);
  pausedUntil = 0;
  notifyChange();
  void processQueue();
}

/** Пересборка: заново прогоняет оригиналы через ИИ. Правки человека сохраняются. */
export function rebuildAll(): number {
  const r = db().runSync("UPDATE cards SET state = 'pending', error = NULL, attempts = 0");
  pausedUntil = 0;
  notifyChange();
  void processQueue();
  return r.changes;
}

export function pendingCount(): number {
  return db().getFirstSync<{ n: number }>("SELECT COUNT(*) AS n FROM cards WHERE state = 'pending'")?.n ?? 0;
}
