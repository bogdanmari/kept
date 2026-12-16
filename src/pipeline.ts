import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import { db, notifyChange, nowIso } from './db';
import { errorMessage, log } from './db/log';
import { ulid } from './lib/ids';
import { todayContext } from './lib/dates';
import { fetchPage, geocode, openLibraryLookup, wikiLookup } from './lib/web';
import { AiError, type AiPart } from './ai/provider';
import { GeminiProvider } from './ai/gemini';
import { ARCHIVIST } from './ai/skill';
import { FALLBACK_MODEL, getApiKey, getModel } from './settings';
import { assembleCard, getCard, setEnrichment, setState, type CardRow } from './cards';
import { getOriginal, type Original } from './originals';
import { syncAutoReminders } from './reminders';

let running = false;
let pausedUntil = 0;

async function provider() {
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
async function buildInput(o: Original, cardId: string): Promise<AiPart[]> {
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
      if (p.image) setEnrichment(cardId, 'props.image', p.image, 'page');
      if (p.title) setEnrichment(cardId, 'props.link_title', p.title, 'page');
      if (p.coords) {
        setEnrichment(cardId, 'lat', p.coords.lat, 'url');
        setEnrichment(cardId, 'lon', p.coords.lon, 'url');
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
    setEnrichment(cardId, 'props.image', o.file_path, 'original');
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

/** Обрабатывает одну карточку: ИИ → поля → опознание → напоминания. */
export async function processCard(cardId: string): Promise<void> {
  const d = db();
  const card = d.getFirstSync<CardRow>('SELECT * FROM cards WHERE id = ?', cardId);
  if (!card) return;
  const o = getOriginal(card.original_id);
  if (!o) {
    setState(cardId, 'error', 'Оригинал не найден');
    return;
  }
  d.runSync('UPDATE cards SET attempts = attempts + 1 WHERE id = ?', cardId);
  const parts = await buildInput(o, cardId);
  const p = await provider();
  let result;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      result = await p.classify({ parts, context: todayContext() }, ARCHIVIST);
      if (typeof result.json.type !== 'string' || typeof result.json.title !== 'string') {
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
  log('ai', `Ответ ИИ (${result.model}) для «${String(result.json.title)}»`, { input: parts.filter((x) => x.kind === 'text'), output: result.json });
  d.runSync(
    'INSERT INTO ai_results(id, card_id, skill_id, skill_version, model, raw_json, created_at) VALUES (?,?,?,?,?,?,?)',
    ulid(), cardId, ARCHIVIST.id, ARCHIVIST.version, result.model, JSON.stringify(result.json), nowIso(),
  );
  assembleCard(cardId);
  setState(cardId, 'ready', null);
  try {
    await enrich(cardId);
  } catch (e) {
    log('warn', 'Опознание объекта не удалось', errorMessage(e));
  }
  assembleCard(cardId);
  notifyChange();
  try {
    await syncAutoReminders(cardId);
  } catch (e) {
    log('warn', 'Напоминания не поставлены', errorMessage(e));
  }
}

/** Опознание во внешних базах. Не обязательно: при ошибке карточка остаётся как есть. */
export async function enrich(cardId: string) {
  const c = getCard(cardId);
  if (!c) return;
  if ((c.type === 'place' || c.type === 'event') && (c.lat === null || c.lon === null)) {
    const q = [c.place_name ?? (c.type === 'place' ? c.title : null), c.address, c.props.city].filter(Boolean).join(', ');
    if (q) {
      let g = await geocode(q);
      if (!g && c.props.city && c.place_name) g = await geocode(`${c.place_name} ${c.props.city}`);
      if (g) {
        setEnrichment(cardId, 'lat', g.lat, 'nominatim');
        setEnrichment(cardId, 'lon', g.lon, 'nominatim');
        setEnrichment(cardId, 'props.osm_id', g.osmId, 'nominatim');
        if (!c.address) setEnrichment(cardId, 'address', g.display.split(',').slice(0, 3).join(','), 'nominatim');
      }
    }
  }
  if (c.type === 'film') {
    const q = c.props.search_query || `${c.title} ${c.props.film_kind === 'series' ? 'сериал' : 'фильм'} ${c.props.year ?? ''}`;
    const w = await wikiLookup(q);
    if (w) {
      setEnrichment(cardId, 'entity_ref', `wiki:ru:${w.title}`, 'wikipedia');
      if (w.image) setEnrichment(cardId, 'props.image', w.image, 'wikipedia');
      if (w.extract) setEnrichment(cardId, 'props.about', w.extract.slice(0, 600), 'wikipedia');
      setEnrichment(cardId, 'props.wiki_url', w.url, 'wikipedia');
    }
  }
  if (c.type === 'book' && c.props.book_kind !== 'article') {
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
      try {
        await processCard(next.id);
      } catch (e) {
        const msg = errorMessage(e);
        const retryable = e instanceof AiError ? e.retryable : true;
        log('error', `Обработка не удалась: ${msg}`, e instanceof AiError ? { message: e.message, details: e.details } : e);
        if (retryable && next.attempts + 1 < 5) {
          // оставляем в очереди и делаем паузу
          db().runSync('UPDATE cards SET error = ? WHERE id = ?', msg, next.id);
          pausedUntil = Date.now() + (/\b429\b/.test(msg) ? 60_000 : 20_000);
          notifyChange();
          break;
        }
        setState(next.id, 'error', msg);
      }
    }
  } finally {
    running = false;
  }
}

export function retryCard(cardId: string) {
  db().runSync("UPDATE cards SET state = 'pending', error = NULL, attempts = 0 WHERE id = ?", cardId);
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
