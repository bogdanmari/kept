// Словарь полей и типы данных.
// Поле = смысл («Моя оценка», «Рейтинг IMDb»). Тип данных = вид значения, общий для многих полей.
// Каждый тип данных хранит значение в одном нормальном виде (оценка — проценты),
// а показ выбирается отдельно из готового набора (звёзды, цифры, «через 2 дня»…).
import { db, notifyChange, nowIso } from './db';
import { normalizeDate } from './lib/dates';

export type DataType =
  | 'string'
  | 'text'
  | 'number'
  | 'bool'
  | 'rating'
  | 'money'
  | 'date'
  | 'period'
  | 'duration'
  | 'place'
  | 'link'
  | 'person'
  | 'one_of'
  | 'many_of'
  | 'checklist'
  | 'card_link'
  | 'file';

type DataTypeInfo = { label: string; hint: string; displays: { id: string; label: string }[] };

export const DATA_TYPES: Record<DataType, DataTypeInfo> = {
  string: { label: 'Строка', hint: 'короткий текст', displays: [{ id: 'plain', label: 'Текст' }] },
  text: { label: 'Текст', hint: 'длинный текст, несколько предложений', displays: [{ id: 'plain', label: 'Абзац' }, { id: 'quote', label: 'Цитата' }] },
  number: { label: 'Число', hint: 'число; единица измерения задаётся у поля', displays: [{ id: 'plain', label: 'Цифрами' }, { id: 'compact', label: 'Коротко (1,2 тыс.)' }] },
  bool: { label: 'Да/нет', hint: 'да или нет', displays: [{ id: 'check', label: 'Галочка' }, { id: 'words', label: 'Словами' }] },
  rating: {
    label: 'Рейтинг',
    hint: 'оценка; пиши как «4/5», «8/10» или «80%»',
    displays: [
      { id: 'stars', label: 'Звёзды' },
      { id: 'digits5', label: 'Из 5' },
      { id: 'ten', label: 'Из 10' },
      { id: 'percent', label: 'Проценты' },
      { id: 'bar', label: 'Полоска' },
    ],
  },
  money: { label: 'Деньги', hint: 'сумма с валютой, например «6 490 ₽» или «20 USD»', displays: [{ id: 'plain', label: 'Сумма' }, { id: 'compact', label: 'Коротко' }] },
  date: { label: 'Дата', hint: 'YYYY-MM-DD или YYYY-MM-DDTHH:mm', displays: [{ id: 'relative', label: '«Через 2 дня»' }, { id: 'full', label: 'Полностью' }, { id: 'short', label: 'Коротко' }] },
  period: { label: 'Период', hint: 'две даты через «/», например 2026-12-20/2026-12-25', displays: [{ id: 'range', label: 'С — по' }, { id: 'days', label: 'Сколько дней' }] },
  duration: { label: 'Длительность', hint: 'например «2 ч 15 мин» или «135 мин»', displays: [{ id: 'hm', label: '2 ч 15 мин' }, { id: 'minutes', label: 'В минутах' }, { id: 'clock', label: '2:15' }] },
  place: { label: 'Место', hint: 'название или адрес места', displays: [{ id: 'line', label: 'Строкой' }] },
  link: { label: 'Ссылка', hint: 'адрес https://…', displays: [{ id: 'domain', label: 'Сайт' }, { id: 'full', label: 'Полностью' }] },
  person: { label: 'Человек', hint: 'имя человека', displays: [{ id: 'chip', label: 'С кружком' }, { id: 'plain', label: 'Текстом' }] },
  one_of: { label: 'Один из списка', hint: 'одно значение из вариантов поля', displays: [{ id: 'chip', label: 'Плашкой' }, { id: 'plain', label: 'Текстом' }] },
  many_of: { label: 'Несколько из списка', hint: 'несколько значений через запятую', displays: [{ id: 'chips', label: 'Плашками' }, { id: 'plain', label: 'Через запятую' }] },
  checklist: { label: 'Чек-лист', hint: 'пункты через «;», сделанные пометь «[x]»', displays: [{ id: 'list', label: 'Список с прогрессом' }, { id: 'progress', label: 'Только прогресс' }] },
  card_link: { label: 'Связь с карточкой', hint: 'название другой карточки', displays: [{ id: 'row', label: 'Карточкой' }] },
  file: { label: 'Файл', hint: 'файл', displays: [{ id: 'chip', label: 'Плашкой' }] },
};

export const DATA_TYPE_IDS = Object.keys(DATA_TYPES) as DataType[];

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
  { id: 'rating', label: 'Рейтинг', dtype: 'rating', synonyms: ['рейтинг', 'рейтинг imdb', 'кинопоиск', 'рейтинг google', 'отзывы'], hint: 'внешний рейтинг: IMDb, Кинопоиск, Google', display: 'digits5' },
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
  { id: 'source_site', label: 'Сайт', dtype: 'string', synonyms: ['источник', 'издание'] },
  { id: 'note_text', label: 'Текст', dtype: 'text', synonyms: ['текст', 'заметка', 'мысль'] },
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
  if (!f || !DATA_TYPES[f.dtype].displays.some((d) => d.id === display)) return false;
  db().runSync('UPDATE fields SET display = ? WHERE id = ?', display, id);
  cache = null;
  notifyChange();
  return true;
}

export function displayOf(f: Pick<FieldDef, 'dtype' | 'display'>): string {
  const ds = DATA_TYPES[f.dtype].displays;
  return f.display && ds.some((d) => d.id === f.display) ? f.display : ds[0].id;
}

/** Описание словаря для ИИ. */
export function describeFields(): string {
  return allFields()
    .map((f) => `- ${f.id}: «${f.label}», ${DATA_TYPES[f.dtype].label}${f.unit ? `, ед. ${f.unit}` : ''}${f.options?.length ? `, варианты: ${f.options.join(' | ')}` : ''}${f.synonyms.length ? `; синонимы: ${f.synonyms.join(', ')}` : ''}${f.hint ? `; ${f.hint}` : ''}`)
    .join('\n');
}

// ——— Хранение: любое значение приводим к одному виду ———

export type Money = { amount: number; currency: string };
export type CheckItem = { t: string; d: boolean };
export type Period = { from: string | null; to: string | null };

const num = (s: string): number | null => {
  const m = /-?\d[\d\s\u00a0]*(?:[.,]\d+)?/.exec(s);
  if (!m) return null;
  const v = Number(m[0].replace(/[\s\u00a0]/g, '').replace(',', '.'));
  return isFinite(v) ? v : null;
};

const CURRENCIES: [RegExp, string][] = [
  [/₽|руб|rub|р\.(\s|$)/i, '₽'],
  [/\$|usd|доллар/i, '$'],
  [/€|eur|евро/i, '€'],
  [/₾|gel|лари/i, '₾'],
  [/£|gbp|фунт/i, '£'],
  [/₸|kzt|тенге/i, '₸'],
  [/₴|uah|грн|гривн/i, '₴'],
  [/₺|try|лир/i, '₺'],
  [/¥|cny|юан/i, '¥'],
];

export function parseMoney(raw: unknown): Money | null {
  if (raw && typeof raw === 'object' && 'amount' in (raw as Money)) return raw as Money;
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (/бесплатн|free/i.test(s)) return { amount: 0, currency: '' };
  const amount = num(s);
  if (amount === null) return null;
  const cur = CURRENCIES.find(([re]) => re.test(s))?.[1] ?? '';
  return { amount, currency: cur };
}

/** Оценка хранится в процентах 0–100. */
export function parseRating(raw: unknown): number | null {
  if (typeof raw === 'number' && isFinite(raw)) return Math.max(0, Math.min(100, raw));
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const stars = (s.match(/★/g) ?? []).length;
  if (stars) return Math.min(100, stars * 20);
  const frac = /(-?\d+(?:[.,]\d+)?)\s*(?:\/|из)\s*(\d+(?:[.,]\d+)?)/.exec(s);
  if (frac) {
    const a = Number(frac[1].replace(',', '.'));
    const b = Number(frac[2].replace(',', '.'));
    if (b > 0) return Math.max(0, Math.min(100, Math.round((a / b) * 100)));
  }
  const v = num(s);
  if (v === null) return null;
  if (/%/.test(s)) return Math.max(0, Math.min(100, v));
  if (v <= 5) return Math.round(v * 20);
  if (v <= 10) return Math.round(v * 10);
  return Math.max(0, Math.min(100, v));
}

/** Длительность хранится в минутах. */
export function parseDuration(raw: unknown): number | null {
  if (typeof raw === 'number' && isFinite(raw)) return raw;
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  const clock = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const iso = /^pt(?:(\d+)h)?(?:(\d+)m)?$/.exec(s);
  if (iso) return Number(iso[1] ?? 0) * 60 + Number(iso[2] ?? 0);
  const h = /(\d+(?:[.,]\d+)?)\s*(ч|час|h)/.exec(s);
  const m = /(\d+)\s*(м|min)/.exec(s);
  const d = /(\d+)\s*(д|day|сут)/.exec(s);
  if (h || m || d) return Math.round((d ? Number(d[1]) * 1440 : 0) + (h ? Number(h[1].replace(',', '.')) * 60 : 0) + (m ? Number(m[1]) : 0));
  const v = num(s);
  return v;
}

export function parseChecklist(raw: unknown): CheckItem[] {
  if (Array.isArray(raw)) {
    return raw
      .map((x) => (typeof x === 'string' ? { t: x, d: false } : x && typeof x === 'object' ? { t: String((x as CheckItem).t ?? ''), d: !!(x as CheckItem).d } : null))
      .filter((x): x is CheckItem => !!x && !!x.t.trim());
  }
  const s = String(raw ?? '').trim();
  if (!s) return [];
  return s
    .split(/[;\n]+/)
    .map((x) => x.trim().replace(/^[-•*]\s*/, ''))
    .filter(Boolean)
    .map((x) => {
      const done = /^\[(x|х|✓)\]\s*/i.test(x) || /^✓\s*/.test(x);
      return { t: x.replace(/^\[(x|х|✓| )\]\s*/i, '').replace(/^✓\s*/, ''), d: done };
    });
}

export function parseList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  return String(raw ?? '')
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

export function parsePeriod(raw: unknown): Period | null {
  if (raw && typeof raw === 'object' && ('from' in (raw as Period) || 'to' in (raw as Period))) return raw as Period;
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const parts = s.split(/\s*(?:\/|—|–|\.\.|\sпо\s|\sto\s)\s*/);
  const from = normalizeDate(parts[0]);
  const to = parts[1] ? normalizeDate(parts[1]) : null;
  return from || to ? { from, to } : null;
}

const LEGACY_OPTIONS: Record<string, string> = { film: 'Фильм', series: 'Сериал', book: 'Книга', article: 'Статья' };

/** Приводит значение к нормальному виду хранения для типа данных. null = пусто. */
export function parseValue(dtype: DataType, raw: unknown): unknown {
  if (raw === null || raw === undefined || raw === '') return null;
  switch (dtype) {
    case 'number': {
      if (typeof raw === 'number') return isFinite(raw) ? raw : null;
      return num(String(raw));
    }
    case 'bool': {
      if (typeof raw === 'boolean') return raw;
      const s = String(raw).trim().toLowerCase();
      if (/^(да|yes|true|1|есть|✓|сделано|готово)$/.test(s)) return true;
      if (/^(нет|no|false|0|не)$/.test(s)) return false;
      return null;
    }
    case 'rating':
      return parseRating(raw);
    case 'money':
      return parseMoney(raw);
    case 'date':
      return normalizeDate(raw);
    case 'period':
      return parsePeriod(raw);
    case 'duration':
      return parseDuration(raw);
    case 'many_of': {
      const l = parseList(raw);
      return l.length ? l : null;
    }
    case 'checklist': {
      const l = parseChecklist(raw);
      return l.length ? l : null;
    }
    case 'one_of': {
      const s = String(raw).trim();
      return LEGACY_OPTIONS[s] ?? (s || null);
    }
    default: {
      const s = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : Array.isArray(raw) ? raw.join(', ') : JSON.stringify(raw);
      return s || null;
    }
  }
}

export function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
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
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(s);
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
  const time = /T\d{2}:\d{2}/.test(s) ? `, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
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
  if (display === 'ten') return `${(Math.round(p) / 10).toFixed(p % 10 ? 1 : 0).replace('.', ',')}/10`;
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

/** Значение одной строкой (для списков, подписи, ИИ). Красивый показ — в FieldValue. */
export function valueText(f: Pick<FieldDef, 'dtype' | 'display' | 'unit'>, v: unknown): string {
  if (isEmptyValue(v)) return '';
  const display = displayOf(f);
  switch (f.dtype) {
    case 'number': {
      const n = typeof v === 'number' ? v : parseValue('number', v);
      return typeof n === 'number' ? `${formatNumber(n, display === 'compact')}${f.unit ? `\u00a0${f.unit}` : ''}` : String(v);
    }
    case 'bool':
      return v === true || parseValue('bool', v) === true ? 'Да' : 'Нет';
    case 'rating': {
      const p = parseRating(v);
      if (p === null) return String(v);
      return display === 'stars' ? '★'.repeat(Math.round(p / 20)) + '☆'.repeat(5 - Math.round(p / 20)) : formatRating(p, display);
    }
    case 'money': {
      const m = parseMoney(v);
      return m ? formatMoney(m, display === 'compact') : String(v);
    }
    case 'date':
      return typeof v === 'string' ? (display === 'full' ? fullDate(v) : display === 'short' ? shortDate(v) : relativeDay(v)) : String(v);
    case 'period': {
      const p = parsePeriod(v);
      if (!p) return String(v);
      if (display === 'days') {
        const n = periodDays(p);
        if (n) return `${n} ${plural(n, 'день', 'дня', 'дней')}`;
      }
      return [p.from ? fullDate(p.from) : '…', p.to ? fullDate(p.to) : '…'].join(' — ');
    }
    case 'duration': {
      const m = parseDuration(v);
      return m === null ? String(v) : formatDuration(m, display);
    }
    case 'many_of':
      return parseList(v).join(', ');
    case 'checklist': {
      const l = parseChecklist(v);
      return `${l.filter((x) => x.d).length} из ${l.length}`;
    }
    case 'link':
      return display === 'domain' ? String(v).replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0] : String(v);
    default:
      return typeof v === 'string' ? v : String(v);
  }
}
