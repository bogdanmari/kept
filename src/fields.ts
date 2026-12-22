// Словарь полей и типы данных.
// Поле = смысл («Моя оценка», «Рейтинг IMDb»). Тип данных = вид значения, общий для многих полей.
// Каждый тип данных хранит значение в одном нормальном виде (оценка — проценты),
// а показ выбирается отдельно из готового набора (звёзды, цифры, «через 2 дня»…).
import { db, notifyChange, nowIso } from './db';

export type { DataType } from './values';
import { DISPLAYS, TYPES, TYPE_IDS, resolveDisplay, displayInfo, fromInput, isValid, decodeRating, decodeMoney, decodeDuration, decodeChecklist, decodeDate, decodePeriod, decodePlace, decodeNumber, decodeBool, splitList, CURRENCY_SIGN, type DataType, type CheckItem, type Ctx } from './values';

type DataTypeInfo = { label: string; hint: string; displays: { id: string; label: string }[] };

/** Типы данных и их виды (для экранов). Сами правила — в values.ts. */
export const DATA_TYPES: Record<DataType, DataTypeInfo> = Object.fromEntries(
  TYPE_IDS.map((t) => [t, { label: TYPES[t].label, hint: `${TYPES[t].what}. Формат: ${TYPES[t].format}`, displays: DISPLAYS.filter((d) => d.dtype === t).map((d) => ({ id: d.id, label: d.label })) }]),
) as Record<DataType, DataTypeInfo>;

export const DATA_TYPE_IDS = TYPE_IDS;

export type FieldDef = {
  id: string;
  label: string;
  dtype: DataType;
  synonyms: string[];
  hint?: string | null;
  options?: string[] | null;
  unit?: string | null;
  display?: string | null;
  builtin?: boolean;
};

/** Стартовый словарь. Это не категории: из этих полей ИИ сам собирает категории под человека. */
const STARTER: FieldDef[] = [
  { id: 'author', label: 'Автор', dtype: 'person', synonyms: ['автор', 'писатель', 'кто написал'], hint: 'автор книги, статьи, песни' },
  { id: 'director', label: 'Режиссёр', dtype: 'person', synonyms: ['режиссёр', 'снял'] },
  { id: 'year', label: 'Год', dtype: 'number', synonyms: ['год', 'год выпуска', 'когда вышел'] },
  { id: 'genre', label: 'Жанр', dtype: 'many_of', synonyms: ['жанр', 'жанры', 'стиль'] },
  { id: 'my_rating', label: 'Моя оценка', dtype: 'rating', synonyms: ['моя оценка', 'оценка', 'понравилось', 'звёзды'], hint: 'оценка самого человека, только если он её назвал', display: 'stars' },
  { id: 'rating', label: 'Рейтинг', dtype: 'rating', synonyms: ['рейтинг', 'рейтинг imdb', 'кинопоиск', 'рейтинг google', 'отзывы'], hint: 'внешний рейтинг: IMDb, Кинопоиск, Google', display: 'of5' },
  { id: 'price', label: 'Цена', dtype: 'money', synonyms: ['цена', 'стоимость', 'сколько стоит', 'бюджет'] },
  { id: 'link', label: 'Ссылка', dtype: 'link', synonyms: ['ссылка', 'сайт', 'url', 'страница'] },
  { id: 'duration', label: 'Длительность', dtype: 'duration', synonyms: ['длительность', 'продолжительность', 'хронометраж', 'сколько идёт'] },
  { id: 'recommended_by', label: 'Кто советовал', dtype: 'person', synonyms: ['посоветовал', 'кто советовал', 'рекомендовал', 'по совету'] },
  { id: 'checklist', label: 'Что сделать', dtype: 'checklist', synonyms: ['чек-лист', 'список дел', 'что сделать', 'пункты', 'задачи'] },
  { id: 'ingredients', label: 'Ингредиенты', dtype: 'checklist', synonyms: ['ингредиенты', 'продукты', 'что купить'] },
  { id: 'category', label: 'Вид', dtype: 'string', synonyms: ['категория', 'вид заведения', 'тип места'], hint: 'например ресторан, бар, музей' },
  { id: 'cuisine', label: 'Кухня', dtype: 'many_of', synonyms: ['кухня', 'блюда'] },
  { id: 'film_kind', label: 'Фильм или сериал', dtype: 'one_of', synonyms: ['фильм или сериал'], options: ['Фильм', 'Сериал', 'Мультфильм', 'Документальный'] },
  { id: 'book_kind', label: 'Книга или статья', dtype: 'one_of', synonyms: ['книга или статья'], options: ['Книга', 'Статья', 'Аудиокнига', 'Комикс'] },
  { id: 'where_to_watch', label: 'Где смотреть', dtype: 'many_of', synonyms: ['где смотреть', 'кинопоиск', 'netflix', 'платформа'] },
  { id: 'pages', label: 'Страниц', dtype: 'number', synonyms: ['страниц', 'объём'], unit: 'стр.' },
  { id: 'shop', label: 'Магазин', dtype: 'string', synonyms: ['магазин', 'где купить', 'маркетплейс'] },
  { id: 'brand', label: 'Бренд', dtype: 'string', synonyms: ['бренд', 'марка', 'производитель'] },
  { id: 'size', label: 'Размер', dtype: 'string', synonyms: ['размер'] },
  { id: 'phone', label: 'Телефон', dtype: 'string', synonyms: ['телефон', 'номер'] },
  { id: 'hours', label: 'Часы работы', dtype: 'string', synonyms: ['часы работы', 'режим работы', 'открыто'] },
  { id: 'count', label: 'Количество', dtype: 'number', synonyms: ['количество', 'сколько штук'], unit: 'шт.' },
  { id: 'calories', label: 'Калории', dtype: 'number', synonyms: ['калории', 'ккал'], unit: 'ккал' },
  { id: 'servings', label: 'Порций', dtype: 'number', synonyms: ['порций', 'на сколько человек'] },
  { id: 'cooking_time', label: 'Время готовки', dtype: 'duration', synonyms: ['время готовки', 'сколько готовить'] },
  { id: 'gift_for', label: 'Для кого', dtype: 'person', synonyms: ['для кого', 'подарок для', 'кому'] },
  { id: 'venue', label: 'Площадка', dtype: 'place', synonyms: ['площадка', 'зал', 'клуб'] },
  { id: 'trip_dates', label: 'Даты поездки', dtype: 'period', synonyms: ['даты поездки', 'когда едем', 'отпуск'] },
  { id: 'related_card', label: 'Связано с', dtype: 'card_link', synonyms: ['связано с', 'относится к'] },
  { id: 'done', label: 'Сделано', dtype: 'bool', synonyms: ['сделано', 'готово', 'куплено'] },
];

type Row = { id: string; label: string; dtype: string; synonyms: string; hint: string | null; options: string | null; unit: string | null; display: string | null; builtin: number };

let cache: FieldDef[] | null = null;

const parseArr = (s: string | null): string[] => {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

export function seedFields() {
  const d = db();
  for (const f of STARTER) {
    d.runSync(
      'INSERT OR IGNORE INTO fields(id, label, dtype, synonyms, hint, options, unit, display, builtin, created_at) VALUES (?,?,?,?,?,?,?,?,1,?)',
      f.id, f.label, f.dtype, JSON.stringify(f.synonyms), f.hint ?? null, f.options ? JSON.stringify(f.options) : null, f.unit ?? null, f.display ?? null, nowIso(),
    );
  }
  cache = null;
}

export function allFields(): FieldDef[] {
  if (cache) return cache;
  try {
    cache = db()
      .getAllSync<Row>('SELECT * FROM fields ORDER BY builtin DESC, created_at ASC')
      .map((r) => ({
        id: r.id,
        label: r.label,
        dtype: (DATA_TYPE_IDS.includes(r.dtype as DataType) ? r.dtype : 'string') as DataType,
        synonyms: parseArr(r.synonyms),
        hint: r.hint,
        options: r.options ? parseArr(r.options) : null,
        unit: r.unit,
        display: r.display,
        builtin: !!r.builtin,
      }));
  } catch {
    cache = STARTER;
  }
  return cache;
}

export function getField(id: string): FieldDef | null {
  return allFields().find((f) => f.id === id) ?? null;
}

const low = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е');

/** Ищет поле по id, названию или синониму: ИИ сначала берёт существующее поле. */
export function findField(nameOrId: string): FieldDef | null {
  const k = low(nameOrId);
  if (!k) return null;
  return allFields().find((f) => f.id === nameOrId || low(f.label) === k || f.synonyms.some((s) => low(s) === k)) ?? null;
}

function slug(s: string): string {
  const map: Record<string, string> = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ы:'y',э:'e',ю:'yu',я:'ya' };
  return s.toLowerCase().split('').map((ch) => map[ch] ?? ch).join('').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'field';
}

/** Новое поле в словаре (если такого ещё нет). Возвращает id. */
export function ensureField(input: { id?: string; label: string; dtype?: string; synonyms?: string[]; options?: string[]; unit?: string; hint?: string }): string {
  const existing = (input.id && getField(input.id)) || findField(input.label) || (input.synonyms ?? []).map(findField).find(Boolean);
  if (existing) return existing.id;
  let id = slug(input.id || input.label);
  while (getField(id)) id += '_2';
  const dtype = DATA_TYPE_IDS.includes(input.dtype as DataType) ? (input.dtype as DataType) : 'string';
  db().runSync(
    'INSERT OR IGNORE INTO fields(id, label, dtype, synonyms, hint, options, unit, display, builtin, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)',
    id, input.label.trim(), dtype, JSON.stringify(input.synonyms ?? []), input.hint ?? null, input.options?.length ? JSON.stringify(input.options) : null, input.unit ?? null, null, nowIso(),
  );
  cache = null;
  return id;
}

/** Смена вида показа поля («сделай оценку цифрами»). Значения не трогаем: показ отдельно от хранения. */
export function setFieldDisplay(id: string, display: string): boolean {
  const f = getField(id);
  if (!f || displayInfo(display)?.dtype !== f.dtype) return false;
  db().runSync('UPDATE fields SET display = ? WHERE id = ?', display, id);
  cache = null;
  notifyChange();
  return true;
}

export function displayOf(f: Pick<FieldDef, 'dtype' | 'display'>): string {
  return resolveDisplay(f.dtype, f.display);
}

/** Описание словаря для ИИ. */
export function describeFields(): string {
  return allFields()
    .map((f) => `- ${f.id}: «${f.label}», ${DATA_TYPES[f.dtype].label}${f.unit ? `, ед. ${f.unit}` : ''}${f.options?.length ? `, варианты: ${f.options.join(' | ')}` : ''}${f.synonyms.length ? `; синонимы: ${f.synonyms.join(', ')}` : ''}${f.hint ? `; ${f.hint}` : ''}`)
    .join('\n');
}

// ——— Хранение: строгий текст (см. values.ts) ———

export type Money = { amount: number; currency: string };
export type { CheckItem };
export type Period = { from: string | null; to: string | null };

/** Деньги для показа: валюта знаком, если он есть. */
export function parseMoney(raw: unknown): Money | null {
  const m = typeof raw === 'string' ? decodeMoney(raw) : null;
  return m ? { amount: m.amount, currency: m.currency ? CURRENCY_SIGN[m.currency] ?? m.currency : '' } : null;
}

/** Оценка для показа — в процентах 0–100. В файле она 0–1. */
export function parseRating(raw: unknown): number | null {
  const v = typeof raw === 'string' ? decodeRating(raw) : null;
  return v === null ? null : Math.round(v * 1000) / 10;
}

/** Длительность для показа — в минутах. В файле «H:MM:SS». */
export function parseDuration(raw: unknown): number | null {
  const v = typeof raw === 'string' ? decodeDuration(raw) : null;
  return v === null ? null : v / 60;
}

export function parseChecklist(raw: unknown): CheckItem[] {
  return typeof raw === 'string' ? decodeChecklist(raw) ?? [] : [];
}

export function parseList(raw: unknown): string[] {
  return typeof raw === 'string' ? splitList(raw) : [];
}

export function parsePeriod(raw: unknown): Period | null {
  return typeof raw === 'string' ? decodePeriod(raw) : null;
}

/** Вход (ИИ, чат, ввод) → строгий текст. Непонятое остаётся текстом как есть: оно покажется с пометкой. */
export function parseValue(dtype: DataType, raw: unknown, ctx: Ctx = {}): string | null {
  return fromInput(dtype, raw, ctx);
}

export function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

/** Значение не по строгому формату типа: показываем как текст с пометкой «не понял». */
export function isUnclear(f: Pick<FieldDef, 'dtype' | 'options'>, v: unknown): boolean {
  if (isEmptyValue(v)) return false;
  if (typeof v !== 'string') return true;
  return !isValid(f.dtype, v, { options: f.options });
}

// ——— Показ ———

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEK = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 10;
  const b = Math.abs(n) % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}

function toDate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0);
}

/** «сегодня», «завтра», «через 2 дня», «3 дня назад». */
export function relativeDay(s: string): string {
  const d = toDate(s);
  if (!d) return s;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(d);
  day.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - today.getTime()) / 86400000);
  if (diff === 0) return 'сегодня';
  if (diff === 1) return 'завтра';
  if (diff === -1) return 'вчера';
  if (diff === 2) return 'послезавтра';
  if (diff > 0 && diff < 14) return `через ${diff} ${plural(diff, 'день', 'дня', 'дней')}`;
  if (diff < 0 && diff > -14) return `${-diff} ${plural(-diff, 'день', 'дня', 'дней')} назад`;
  if (diff > 0 && diff < 60) {
    const w = Math.round(diff / 7);
    return `через ${w} ${plural(w, 'неделю', 'недели', 'недель')}`;
  }
  return fullDate(s);
}

export function fullDate(s: string): string {
  const d = toDate(s);
  if (!d) return s;
  const time = /[T ]\d{2}:\d{2}/.test(s) ? `, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
  const year = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${WEEK[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}${year}${time}`;
}

export function shortDate(s: string): string {
  const d = toDate(s);
  if (!d) return s;
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear() !== new Date().getFullYear() ? `.${String(d.getFullYear()).slice(2)}` : ''}`;
}

export function formatNumber(v: number, compact = false): string {
  if (compact && Math.abs(v) >= 1000) {
    if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1).replace('.0', '').replace('.', ',')} млн`;
    return `${(v / 1e3).toFixed(1).replace('.0', '').replace('.', ',')} тыс.`;
  }
  const [i, f] = String(Math.round(v * 100) / 100).split('.');
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + (f ? `,${f}` : '');
}

export function formatMoney(m: Money, compact = false): string {
  if (m.amount === 0 && !m.currency) return 'Бесплатно';
  const n = formatNumber(m.amount, compact);
  if (!m.currency) return n;
  return ['$', '€', '£'].includes(m.currency) ? `${m.currency}${n}` : `${n}\u00a0${m.currency}`;
}

export function formatDuration(min: number, display: string): string {
  if (display === 'minutes') return `${formatNumber(min)} мин`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (display === 'clock') return `${h}:${String(m).padStart(2, '0')}`;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const hh = h % 24;
    return `${d} ${plural(d, 'день', 'дня', 'дней')}${hh ? ` ${hh} ч` : ''}`;
  }
  return [h ? `${h} ч` : '', m ? `${m} мин` : ''].filter(Boolean).join(' ') || '0 мин';
}

export function formatRating(p: number, display: string): string {
  if (display === 'of10') return `${(Math.round(p) / 10).toFixed(p % 10 ? 1 : 0).replace('.', ',')}/10`;
  if (display === 'percent' || display === 'bar') return `${Math.round(p)}%`;
  const v = Math.round((p / 20) * 10) / 10;
  return `${String(v).replace('.', ',')}/5`;
}

export function periodDays(p: Period): number | null {
  if (!p.from || !p.to) return null;
  const a = toDate(p.from);
  const b = toDate(p.to);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
}

/** Значение одной строкой (для списков, подписи, ИИ). Непонятное — как есть. Красивый показ — в FieldValue. */
export function valueText(f: Pick<FieldDef, 'dtype' | 'display' | 'unit'>, v: unknown): string {
  if (isEmptyValue(v)) return '';
  if (typeof v !== 'string') return String(v);
  const display = displayOf(f);
  switch (f.dtype) {
    case 'number': {
      const n = decodeNumber(v);
      if (n === null) return v;
      if (display === 'year') return String(n);
      return `${formatNumber(n, display === 'compact')}${f.unit ? `\u00a0${f.unit}` : ''}`;
    }
    case 'bool': {
      const b = decodeBool(v);
      return b === null ? v : b ? 'Да' : 'Нет';
    }
    case 'rating': {
      const p = parseRating(v);
      if (p === null) return v;
      return display === 'stars' ? '★'.repeat(Math.round(p / 20)) + '☆'.repeat(5 - Math.round(p / 20)) : formatRating(p, display);
    }
    case 'money': {
      const m = parseMoney(v);
      return m ? formatMoney(m, display === 'sum_short') : v;
    }
    case 'date':
      return decodeDate(v) ? (display === 'date_full' ? fullDate(v) : display === 'date_short' ? shortDate(v) : relativeDay(v)) : v;
    case 'period': {
      const p = parsePeriod(v);
      if (!p) return v;
      if (display === 'days') {
        const n = periodDays(p);
        if (n) return `${n} ${plural(n, 'день', 'дня', 'дней')}`;
      }
      if (!p.to) return `с ${fullDate(p.from!)}`;
      if (!p.from) return `до ${fullDate(p.to)}`;
      return p.from === p.to ? fullDate(p.from) : `${fullDate(p.from)} — ${fullDate(p.to)}`;
    }
    case 'duration': {
      const m = parseDuration(v);
      return m === null ? v : formatDuration(m, display);
    }
    case 'place':
      return decodePlace(v)?.name ?? v;
    case 'person':
    case 'many_of':
      return splitList(v).join(', ');
    case 'checklist': {
      const l = decodeChecklist(v);
      return l ? `${l.filter((x) => x.d).length} из ${l.length}` : v;
    }
    case 'link':
      return display === 'site' || display === 'preview' ? v.replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0] : v;
    case 'card_link':
      return v.replace(/^\[\[|\]\]$/g, '');
    case 'file':
      return /^\[([^\]]+)\]/.exec(v)?.[1] ?? v;
    default:
      return v;
  }
}

export function invalidateFields() {
  cache = null;
}

const MON_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEK_CAP = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

/** Подпись напоминания: «Сегодня, 19:00», «Завтра, 10:00», «Пт, 19:00» (неделя вперёд), «28 дек, 19:00» (этот год), «12 янв 2027». */
export function reminderLabel(at: Date, now = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(at) - day(now)) / 86400_000);
  const hm = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
  if (diff === 0) return `Сегодня, ${hm}`;
  if (diff === 1) return `Завтра, ${hm}`;
  if (diff === -1) return `Вчера, ${hm}`;
  if (diff > 1 && diff < 7) return `${WEEK_CAP[at.getDay()]}, ${hm}`;
  if (at.getFullYear() === now.getFullYear()) return `${at.getDate()} ${MON_SHORT[at.getMonth()]}, ${hm}`;
  return `${at.getDate()} ${MON_SHORT[at.getMonth()]} ${at.getFullYear()}`;
}
