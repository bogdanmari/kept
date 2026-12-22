// Значения полей. Правило Kept: пишем строго, читаем строго.
// Значение поля хранится текстом ровно в том виде, в каком оно лежит в файле карточки (.md):
// рейтинг «0.8», деньги «6490 RUB», дата «2026-05-12 19:00», место «Гоча, Батуми (41.6461, 41.6405)».
// decode* читают ТОЛЬКО строгий формат; всё, что не подходит, остаётся текстом и показывается с пометкой «не понял».
// fromInput — вход (ИИ, ввод в приложении, смена типа): понимает вольную запись и переводит в строгий формат.
// Только чистые функции: файл можно проверить через node --experimental-strip-types.

export type DataType =
  | 'string' | 'text' | 'number' | 'bool' | 'rating' | 'money' | 'date' | 'period' | 'duration'
  | 'place' | 'link' | 'person' | 'one_of' | 'many_of' | 'checklist' | 'card_link' | 'file';

export type Money = { amount: number; currency: string | null };
export type CheckItem = { t: string; d: boolean };
export type Period = { from: string | null; to: string | null };
export type Place = { name: string; lat: number | null; lon: number | null };
export type Ctx = { options?: string[] | null; unit?: string | null };

// ——— Типы данных ———

export type TypeInfo = { label: string; what: string; input: string; format: string; unclear: string };

export const TYPES: Record<DataType, TypeInfo> = {
  string: { label: 'Строка', what: 'Короткий текст в одну строку', input: 'Любой текст в одну строку, в том числе телефон', format: 'Как написано', unclear: 'Понятно всё. Страну телефона не определяем' },
  text: { label: 'Текст', what: 'Длинный текст, можно с абзацами', input: 'Любой текст, можно с абзацами', format: 'Как написано', unclear: 'Понятно всё' },
  number: { label: 'Число', what: 'Число; единица хранится у поля', input: '1200; 1 200; 1,5; 1.5; «320 стр.», если у поля единица «стр.»', format: '1200 или 1.5: без пробелов, дробь через точку', unclear: '«примерно 300», «10–12»' },
  bool: { label: 'Да/нет', what: 'Да или нет', input: 'да, нет, yes, no, true, false, 1, 0, +, −, ✓, [x], [ ]', format: 'да или нет', unclear: '«может быть»' },
  rating: { label: 'Рейтинг', what: 'Оценка', input: '4/5; 4 из 5; 8,7/10; 80%; ★★★★☆', format: 'Число от 0 до 1: 0.8', unclear: '«4» без шкалы, «6/5»' },
  money: { label: 'Деньги', what: 'Сумма с валютой', input: '6 490 ₽; 6490 руб.; $20; 1,234.50 $; 1.234,50 €; 5 тыс. ₽; 50 AED; бесплатно', format: 'Число и код валюты: 6490 RUB. Бесплатно это 0', unclear: '«10 000–15 000 ₽», «от 500 ₽», «100 крон»' },
  date: { label: 'Дата', what: 'День, можно со временем', input: '12.05.2026; 12 мая 2026; то же со временем: 12.05.2026 19:00', format: '2026-05-12 или 2026-05-12 19:00', unclear: '«05/12/2026», «31.02.2026», «май 2026»' },
  period: { label: 'Период', what: 'С какого по какое', input: '20–25 декабря 2026; 20.12.2026 - 25.12.2026; с … по …; с …; до …', format: 'Две даты через «/»: 2026-12-20/2026-12-25', unclear: 'Конец раньше начала' },
  duration: { label: 'Длительность', what: 'Сколько длится', input: '2 ч 15 мин; 135 мин; 1,5 ч; 2:15; 30 сек; 3 дня; 2 недели', format: 'Часы:минуты:секунды: 2:15:00', unclear: '«135» без единицы, «2 месяца»' },
  place: { label: 'Место', what: 'Название или адрес и точка на карте', input: 'Название, адрес или точка на карте', format: 'Название и координаты в скобках: Гоча, Батуми (41.6461, 41.6405)', unclear: 'Какую точку взять, если нашлось несколько' },
  link: { label: 'Ссылка', what: 'Адрес страницы', input: 'https://site.com/page; site.com/page', format: 'Полный адрес: https://site.com/page', unclear: 'Текст, в котором нет адреса' },
  person: { label: 'Человек', what: 'Имя или несколько имён', input: 'Имя или несколько имён', format: 'Имена через «;»: Лера; Настя', unclear: 'Понятно всё' },
  one_of: { label: 'Один из списка', what: 'Один вариант из списка поля', input: 'Вариант из списка или новый', format: 'Точно как в списке вариантов: Сериал', unclear: 'Понятно всё' },
  many_of: { label: 'Несколько из списка', what: 'Несколько вариантов', input: 'Варианты из списка или новые', format: 'Варианты через «;»: драма; комедия', unclear: 'Понятно всё' },
  checklist: { label: 'Чек-лист', what: 'Пункты с галочками', input: 'Пункты по одному; список с новой строки или через «;»', format: 'Каждый пункт с новой строки: - [ ] молоко, сделанный: - [x] хлеб', unclear: 'Понятно всё' },
  card_link: { label: 'Связь с карточкой', what: 'Другая карточка', input: 'Выбираешь карточку или пишешь её название', format: '[[Название карточки]]', unclear: 'Какую карточку взять, если названия одинаковые' },
  file: { label: 'Файл', what: 'Файл', input: 'Выбираешь файл', format: '[договор.pdf](путь к файлу)', unclear: 'Понятно всё' },
};

export const TYPE_IDS = Object.keys(TYPES) as DataType[];

// ——— Виды (представления) ———

export type TapKind = 'edit' | 'toggle' | 'menu';
export type DisplayInfo = { id: string; label: string; dtype: DataType; looks: string; tap: string; tapKind: TapKind; actions?: string[] };

const EDIT = 'Правка';
export const DISPLAYS: DisplayInfo[] = [
  { id: 'line', label: 'Одной строкой', dtype: 'string', looks: 'Nike Air Max', tap: EDIT, tapKind: 'edit' },
  { id: 'phone', label: 'Телефон', dtype: 'string', looks: '+995 555 12-34-56', tap: 'Меню: Позвонить, Скопировать, Изменить', tapKind: 'menu', actions: ['call', 'copy', 'edit'] },
  { id: 'paragraph', label: 'Абзац', dtype: 'text', looks: 'Обычный текст в несколько строк', tap: EDIT, tapKind: 'edit' },
  { id: 'quote', label: 'Цитата', dtype: 'text', looks: 'Курсив с полоской слева', tap: EDIT, tapKind: 'edit' },
  { id: 'digits', label: 'Цифрами', dtype: 'number', looks: '1 200 стр.', tap: EDIT, tapKind: 'edit' },
  { id: 'compact', label: 'Сокращённо', dtype: 'number', looks: '1,2 тыс.', tap: EDIT, tapKind: 'edit' },
  { id: 'year', label: 'Год', dtype: 'number', looks: '2008', tap: EDIT, tapKind: 'edit' },
  { id: 'check', label: 'Галочка', dtype: 'bool', looks: '☑', tap: 'Сразу переключается', tapKind: 'toggle' },
  { id: 'yesno', label: 'Да или нет', dtype: 'bool', looks: 'Да', tap: 'Сразу переключается', tapKind: 'toggle' },
  { id: 'stars', label: 'Звёзды', dtype: 'rating', looks: '★★★★☆', tap: 'Правка: выбираешь звезду', tapKind: 'edit' },
  { id: 'of5', label: 'Из пяти', dtype: 'rating', looks: '4/5', tap: EDIT, tapKind: 'edit' },
  { id: 'of10', label: 'Из десяти', dtype: 'rating', looks: '8/10', tap: EDIT, tapKind: 'edit' },
  { id: 'percent', label: 'Проценты', dtype: 'rating', looks: '80%', tap: EDIT, tapKind: 'edit' },
  { id: 'bar', label: 'Полоска', dtype: 'rating', looks: '▰▰▰▰▱ 80%', tap: EDIT, tapKind: 'edit' },
  { id: 'sum', label: 'Сумма', dtype: 'money', looks: '1 250 000 ₽', tap: EDIT, tapKind: 'edit' },
  { id: 'sum_short', label: 'Сумма коротко', dtype: 'money', looks: '1,3 млн ₽', tap: EDIT, tapKind: 'edit' },
  { id: 'in_days', label: 'Через сколько дней', dtype: 'date', looks: 'через 2 дня', tap: EDIT, tapKind: 'edit' },
  { id: 'date_full', label: 'Полная дата', dtype: 'date', looks: 'чт, 24 декабря, 19:00', tap: EDIT, tapKind: 'edit' },
  { id: 'date_short', label: 'Короткая дата', dtype: 'date', looks: '24.12', tap: EDIT, tapKind: 'edit' },
  { id: 'from_to', label: 'От и до', dtype: 'period', looks: '20 декабря — 25 декабря', tap: EDIT, tapKind: 'edit' },
  { id: 'days', label: 'Сколько дней', dtype: 'period', looks: '6 дней', tap: EDIT, tapKind: 'edit' },
  { id: 'hm', label: 'Часы и минуты', dtype: 'duration', looks: '2 ч 15 мин', tap: EDIT, tapKind: 'edit' },
  { id: 'minutes', label: 'В минутах', dtype: 'duration', looks: '135 мин', tap: EDIT, tapKind: 'edit' },
  { id: 'clock', label: 'Как на часах', dtype: 'duration', looks: '2:15', tap: EDIT, tapKind: 'edit' },
  { id: 'address', label: 'Адрес', dtype: 'place', looks: 'Гоча, Батуми', tap: 'Меню: На карте, Скопировать, Изменить', tapKind: 'menu', actions: ['map', 'copy', 'edit'] },
  { id: 'minimap', label: 'Мини-карта', dtype: 'place', looks: 'Кусочек карты с точкой, под ним адрес', tap: 'То же меню', tapKind: 'menu', actions: ['map', 'copy', 'edit'] },
  { id: 'site', label: 'Название сайта', dtype: 'link', looks: 'kinopoisk.ru', tap: 'Меню: Открыть, Скопировать, Изменить', tapKind: 'menu', actions: ['open', 'copy', 'edit'] },
  { id: 'url', label: 'Полный адрес', dtype: 'link', looks: 'https://kinopoisk.ru/film/123', tap: 'То же меню', tapKind: 'menu', actions: ['open', 'copy', 'edit'] },
  { id: 'preview', label: 'Превью сайта', dtype: 'link', looks: 'Картинка и заголовок страницы', tap: 'То же меню', tapKind: 'menu', actions: ['open', 'copy', 'edit'] },
  { id: 'person_chip', label: 'Имя с кружком', dtype: 'person', looks: 'Ⓛ Лера', tap: EDIT, tapKind: 'edit' },
  { id: 'person_name', label: 'Просто имя', dtype: 'person', looks: 'Лера', tap: EDIT, tapKind: 'edit' },
  { id: 'pill', label: 'Плашка', dtype: 'one_of', looks: 'Сериал в плашке', tap: 'Правка: список вариантов', tapKind: 'edit' },
  { id: 'option_text', label: 'Вариант текстом', dtype: 'one_of', looks: 'Сериал', tap: 'Правка: список вариантов', tapKind: 'edit' },
  { id: 'clouds', label: 'Облачка', dtype: 'many_of', looks: 'Каждый вариант в своём облачке', tap: 'Правка: список вариантов', tapKind: 'edit' },
  { id: 'commas', label: 'Через запятую', dtype: 'many_of', looks: 'драма, комедия', tap: 'Правка: список вариантов', tapKind: 'edit' },
  { id: 'checks', label: 'Список с галочками', dtype: 'checklist', looks: '1 из 3 и все пункты', tap: 'Галочка отмечает пункт, текст открывает правку', tapKind: 'edit' },
  { id: 'progress', label: 'Прогресс', dtype: 'checklist', looks: '1 из 3', tap: 'Правка: весь список', tapKind: 'edit' },
  { id: 'mini_card', label: 'Мини-карточка', dtype: 'card_link', looks: 'Обложка и название карточки', tap: 'Меню: Открыть, Изменить', tapKind: 'menu', actions: ['open_card', 'edit'] },
  { id: 'file_name', label: 'Имя файла', dtype: 'file', looks: 'договор.pdf', tap: 'Меню: Открыть, Заменить', tapKind: 'menu', actions: ['open_file', 'edit'] },
];

export function displayInfo(id: string | null | undefined): DisplayInfo | null {
  return DISPLAYS.find((d) => d.id === id) ?? null;
}

export function displayByLabel(label: string): DisplayInfo | null {
  const k = label.trim().toLowerCase().replace(/ё/g, 'е');
  return DISPLAYS.find((d) => d.label.toLowerCase().replace(/ё/g, 'е') === k) ?? null;
}

export function displaysOf(dtype: DataType): DisplayInfo[] {
  return DISPLAYS.filter((d) => d.dtype === dtype);
}

/** Вид по умолчанию: первый у типа. */
export function defaultDisplay(dtype: DataType): string {
  return displaysOf(dtype)[0].id;
}

/** Старые id видов (до этапа 2) → новые. */
export function legacyDisplay(dtype: DataType, old: string | null | undefined): string {
  const map: Record<string, Record<string, string>> = {
    string: { plain: 'line' }, text: { plain: 'paragraph', quote: 'quote' }, number: { plain: 'digits', compact: 'compact' },
    bool: { check: 'check', words: 'yesno' }, rating: { stars: 'stars', digits5: 'of5', ten: 'of10', percent: 'percent', bar: 'bar' },
    money: { plain: 'sum', compact: 'sum_short' }, date: { relative: 'in_days', full: 'date_full', short: 'date_short' },
    period: { range: 'from_to', days: 'days' }, duration: { hm: 'hm', minutes: 'minutes', clock: 'clock' }, place: { line: 'address' },
    link: { domain: 'site', full: 'url' }, person: { chip: 'person_chip', plain: 'person_name' }, one_of: { chip: 'pill', plain: 'option_text' },
    many_of: { chips: 'clouds', plain: 'commas' }, checklist: { list: 'checks', progress: 'progress' }, card_link: { row: 'mini_card' }, file: { chip: 'file_name' },
  };
  if (old && displayInfo(old)?.dtype === dtype) return old;
  return (old && map[dtype]?.[old]) || defaultDisplay(dtype);
}

// ——— Валюты ———

export const CURRENCY_SIGN: Record<string, string> = { RUB: '₽', USD: '$', EUR: '€', GEL: '₾', GBP: '£', KZT: '₸', UAH: '₴', TRY: '₺', CNY: '¥', JPY: '¥', INR: '₹', ILS: '₪', KRW: '₩', AMD: '֏', BYN: 'Br', PLN: 'zł', THB: '฿', VND: '₫' };
const SIGN_TO_CODE: [RegExp, string][] = [
  [/₽|(?<![а-яёa-z])руб(\.|л[а-я]*)?(?![а-я])|(?<![а-яёa-z])р\.(?=\s|$)/i, 'RUB'],
  [/\$|(?<![а-яёa-z])доллар[а-я]*/i, 'USD'],
  [/€|(?<![а-яёa-z])евро(?<![а-яёa-z])/i, 'EUR'],
  [/₾|(?<![а-яёa-z])лари(?<![а-яёa-z])/i, 'GEL'],
  [/£|(?<![а-яёa-z])фунт[а-я]*/i, 'GBP'],
  [/₸|(?<![а-яёa-z])тенге(?<![а-яёa-z])/i, 'KZT'],
  [/₴|(?<![а-яёa-z])грн\.?|(?<![а-яёa-z])гривн[а-я]*/i, 'UAH'],
  [/₺|(?<![а-яёa-z])лир[а-я]*/i, 'TRY'],
  [/(?<![а-яёa-z])юан[а-я]*/i, 'CNY'],
  [/(?<![а-яёa-z])иен[а-я]*/i, 'JPY'],
  [/₹|(?<![а-яёa-z])рупи[а-я]*/i, 'INR'],
  [/₪|(?<![а-яёa-z])шекел[а-я]*/i, 'ILS'],
  [/֏|(?<![а-яёa-z])драм[а-я]*/i, 'AMD'],
];
const ISO = /\b([A-Z]{3})\b/;

// ——— Строгое чтение ———

const NUM_RE = /^-?\d+(\.\d+)?$/;

export function decodeNumber(t: string): number | null {
  return NUM_RE.test(t) ? Number(t) : null;
}

export function decodeBool(t: string): boolean | null {
  return t === 'да' ? true : t === 'нет' ? false : null;
}

export function decodeRating(t: string): number | null {
  const v = decodeNumber(t);
  return v !== null && v >= 0 && v <= 1 ? v : null;
}

export function decodeMoney(t: string): Money | null {
  const m = /^(-?\d+(?:\.\d+)?)(?: ([A-Z]{3}))?$/.exec(t);
  return m ? { amount: Number(m[1]), currency: m[2] ?? null } : null;
}

function validYmd(y: number, mo: number, d: number): boolean {
  if (mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
}

/** Строгая дата: «2026-05-12» или «2026-05-12 19:00». */
export function decodeDate(t: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(t);
  if (!m || !validYmd(+m[1], +m[2], +m[3])) return null;
  if (m[4] && (+m[4] > 23 || +m[5] > 59)) return null;
  return t;
}

export function decodePeriod(t: string): Period | null {
  const i = t.indexOf('/');
  if (i < 0 || t.indexOf('/', i + 1) >= 0) return null;
  const a = t.slice(0, i);
  const b = t.slice(i + 1);
  if (!a && !b) return null;
  const from = a ? decodeDate(a) : null;
  const to = b ? decodeDate(b) : null;
  if ((a && !from) || (b && !to)) return null;
  if (from && to && to.slice(0, 10) < from.slice(0, 10)) return null;
  return { from, to };
}

/** Длительность в секундах из «H:MM:SS». */
export function decodeDuration(t: string): number | null {
  const m = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(t);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null;
}

export function decodePlace(t: string): Place | null {
  const s = t.trim();
  if (!s || s.includes('\n')) return null;
  const m = /^(.*\S)\s*\((-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)\)$/.exec(s);
  if (m) {
    const lat = Number(m[2]);
    const lon = Number(m[3]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { name: m[1], lat, lon };
  }
  return { name: s, lat: null, lon: null };
}

export function decodeLink(t: string): string | null {
  return /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(t) ? t : null;
}

export function splitList(t: string): string[] {
  return t.split(';').map((x) => x.trim()).filter(Boolean);
}

export function decodeChecklist(t: string): CheckItem[] | null {
  const lines = t.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!lines.length) return null;
  const out: CheckItem[] = [];
  for (const l of lines) {
    const m = /^- \[( |x)\] (.+)$/.exec(l.trim());
    if (!m) return null;
    out.push({ t: m[2].trim(), d: m[1] === 'x' });
  }
  return out;
}

export function decodeCardLink(t: string): string | null {
  const m = /^\[\[([^\]\n]+)\]\]$/.exec(t);
  return m ? m[1].trim() : null;
}

export function decodeFile(t: string): { name: string; path: string } | null {
  const m = /^\[([^\]\n]+)\]\(([^)\n]+)\)$/.exec(t);
  return m ? { name: m[1], path: m[2] } : null;
}

const low = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е');

/** Подходит ли текст под строгий формат типа. Пустое — не ошибка. */
export function isValid(dtype: DataType, t: string | null | undefined, ctx: Ctx = {}): boolean {
  if (t === null || t === undefined || t === '') return true;
  switch (dtype) {
    case 'string':
      return !t.includes('\n');
    case 'text':
    case 'person':
      return true;
    case 'number':
      return decodeNumber(t) !== null;
    case 'bool':
      return decodeBool(t) !== null;
    case 'rating':
      return decodeRating(t) !== null;
    case 'money':
      return decodeMoney(t) !== null;
    case 'date':
      return decodeDate(t) !== null;
    case 'period':
      return decodePeriod(t) !== null;
    case 'duration':
      return decodeDuration(t) !== null;
    case 'place':
      return decodePlace(t) !== null;
    case 'link':
      return decodeLink(t) !== null;
    case 'one_of':
      return !ctx.options?.length || ctx.options.some((o) => low(o) === low(t));
    case 'many_of':
      return !ctx.options?.length || splitList(t).every((x) => ctx.options!.some((o) => low(o) === low(x)));
    case 'checklist':
      return decodeChecklist(t) !== null;
    case 'card_link':
      return decodeCardLink(t) !== null;
    case 'file':
      return decodeFile(t) !== null;
  }
}

// ——— Строгая запись ———

export function encodeNumber(v: number): string {
  const r = Math.round(v * 1e6) / 1e6;
  return Number.isInteger(r) ? String(r) : String(r);
}

export function encodeMoney(m: Money): string {
  return m.currency ? `${encodeNumber(m.amount)} ${m.currency}` : encodeNumber(m.amount);
}

export function encodeDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function encodePlace(p: { name?: string | null; lat?: number | null; lon?: number | null }): string | null {
  const name = (p.name ?? '').replace(/\s+/g, ' ').trim();
  const hasCoords = typeof p.lat === 'number' && typeof p.lon === 'number' && isFinite(p.lat) && isFinite(p.lon) && !(p.lat === 0 && p.lon === 0);
  if (!name && !hasCoords) return null;
  const nm = name || 'Точка на карте';
  return hasCoords ? `${nm} (${round6(p.lat!)}, ${round6(p.lon!)})` : nm;
}

const round6 = (v: number) => String(Math.round(v * 1e6) / 1e6);

export function encodeChecklist(items: CheckItem[]): string | null {
  const l = items.filter((x) => x.t.trim());
  return l.length ? l.map((x) => `- [${x.d ? 'x' : ' '}] ${x.t.replace(/\s*\n\s*/g, ' ').trim()}`).join('\n') : null;
}

export function encodeList(items: string[]): string | null {
  const l = items.map((x) => x.replace(/;/g, ',').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return l.length ? l.join('; ') : null;
}

// ——— Вход: вольная запись → строгий формат ———

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'];
const MONTH_RE = '(январ[яьеи]|феврал[яьеи]|март[аеу]?|апрел[яьеи]|ма[яйе]|июн[яьеи]|июл[яьеи]|август[аеу]?|сентябр[яьеи]|октябр[яьеи]|ноябр[яьеи]|декабр[яьеи])';

function monthIndex(word: string): number {
  const w = word.toLowerCase();
  if (/^ма[яйе]$/.test(w)) return 5;
  for (let i = 0; i < MONTHS.length; i++) if (i !== 4 && w.startsWith(MONTHS[i])) return i + 1;
  return 0;
}

function ymd(y: number, mo: number, d: number, hh?: string, mm?: string): string | null {
  if (!validYmd(y, mo, d)) return null;
  let s = `${y}-${pad(mo)}-${pad(d)}`;
  if (hh !== undefined && mm !== undefined) {
    if (+hh > 23 || +mm > 59) return null;
    s += ` ${pad(+hh)}:${mm}`;
  }
  return s;
}

/** Дата целиком: «12.05.2026», «12 мая 2026», «2026-05-12», «2026-05-12T19:00», со временем. Иначе null. */
export function inputDate(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, ' ').replace(/,? в (\d)/, ' $1').replace(/\s*г(ода|\.)?(?=\s|$)/, '');
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3], m[4], m[5]);
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:,? (\d{1,2}):(\d{2}))?$/.exec(s);
  if (m) return ymd(+m[3], +m[2], +m[1], m[4], m[5]);
  m = new RegExp(`^(\\d{1,2}) ${MONTH_RE} (\\d{4})(?:,? (\\d{1,2}):(\\d{2}))?$`, 'i').exec(s);
  if (m) return ymd(+m[3], monthIndex(m[2]), +m[1], m[4], m[5]);
  return null;
}

function inputPeriod(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (decodePeriod(s)) return s;
  const both = (a: string | null, b: string | null) => {
    if (!a && !b) return null;
    if (a && b && b.slice(0, 10) < a.slice(0, 10)) return null;
    return `${a ?? ''}/${b ?? ''}`;
  };
  // «20–25 декабря 2026»
  let m = new RegExp(`^(\\d{1,2})\\s*[–—-]\\s*(\\d{1,2}) ${MONTH_RE} (\\d{4})$`, 'i').exec(s);
  if (m) return both(ymd(+m[4], monthIndex(m[3]), +m[1]), ymd(+m[4], monthIndex(m[3]), +m[2]));
  m = /^с (.+?) по (.+)$/i.exec(s);
  if (m) {
    const a = inputDate(m[1]);
    const b = inputDate(m[2]);
    return a && b ? both(a, b) : null;
  }
  m = /^с (.+)$/i.exec(s);
  if (m) {
    const a = inputDate(m[1]);
    return a ? both(a, null) : null;
  }
  m = /^до (.+)$/i.exec(s);
  if (m) {
    const b = inputDate(m[1]);
    return b ? both(null, b) : null;
  }
  const parts = s.split(/\s+[–—-]\s+|\s*\/\s*|\s*\.\.\s*|\s+по\s+/);
  if (parts.length === 2) {
    const a = inputDate(parts[0]);
    const b = inputDate(parts[1]);
    if (a && b) return both(a, b);
  }
  const one = inputDate(s);
  return one ? both(one, one) : null;
}

/** Число из текста целиком. thousands: «1.500» и «1,500» значат тысячи (для денег). */
function inputNumber(raw: string, thousands = false): number | null {
  let s = raw.trim().replace(/[\s\u00a0\u202f']/g, '');
  if (!/^-?[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const dots = (s.match(/\./g) ?? []).length;
  const commas = (s.match(/,/g) ?? []).length;
  if (dots && commas) {
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const th = dec === '.' ? ',' : '.';
    s = s.split(th).join('');
    if (s.split(dec).length > 2) return null;
    s = s.replace(dec, '.');
  } else if (dots + commas > 1) {
    const sep = dots ? '.' : ',';
    const groups = s.split(sep);
    if (groups.slice(1).some((g) => g.length !== 3)) return null;
    s = groups.join('');
  } else if (dots + commas === 1) {
    const sep = dots ? '.' : ',';
    const [a, b] = s.split(sep);
    if (thousands && b.length === 3 && a.length > 0 && a !== '0' && a !== '-0') s = a + b;
    else s = `${a}.${b}`;
  }
  const v = Number(s);
  return isFinite(v) ? v : null;
}

function inputMoney(raw: string): string | null {
  let s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return null;
  if (/^(бесплатно|free|даром|0)$/i.test(s)) return '0';
  if (/[–—]|(?<![а-яё])(от|до|примерно|около)(?![а-яё])|~|≈/i.test(s) || /\d\s*-\s*\d/.test(s)) return null;
  let cur: string | null = null;
  const iso = ISO.exec(s);
  if (iso) {
    cur = iso[1];
    s = s.replace(ISO, ' ');
  } else {
    for (const [re, code] of SIGN_TO_CODE) {
      if (re.test(s)) {
        cur = code;
        s = s.replace(re, ' ');
        break;
      }
    }
  }
  let mult = 1;
  if (/(?<![а-яё])тыс\.?(?![а-яё])|(?<![a-z])k(?![a-z])/i.test(s)) {
    mult = 1000;
    s = s.replace(/(?<![а-яё])тыс\.?(?![а-яё])|(?<![a-z])k(?![a-z])/i, ' ');
  } else if (/(?<![а-яё])млн\.?(?![а-яё])/i.test(s)) {
    mult = 1e6;
    s = s.replace(/(?<![а-яё])млн\.?(?![а-яё])/i, ' ');
  }
  s = s.trim();
  if (/[a-zа-яё]/i.test(s)) return null; // незнакомое слово: «100 крон»
  const v = inputNumber(s, true);
  if (v === null) return null;
  return encodeMoney({ amount: Math.round(v * mult * 100) / 100, currency: cur });
}

function inputRating(raw: string): string | null {
  const s = raw.trim();
  const stars = (s.match(/★/g) ?? []).length;
  if (stars && /^[★☆\s]+$/.test(s)) return encodeNumber(Math.min(1, stars / 5));
  const frac = /^(\d+(?:[.,]\d+)?)\s*(?:\/|из)\s*(\d+(?:[.,]\d+)?)$/i.exec(s);
  if (frac) {
    const a = Number(frac[1].replace(',', '.'));
    const b = Number(frac[2].replace(',', '.'));
    if (b > 0 && a <= b) return encodeNumber(Math.round((a / b) * 1000) / 1000);
    return null;
  }
  const pct = /^(\d+(?:[.,]\d+)?)\s*%$/.exec(s);
  if (pct) {
    const v = Number(pct[1].replace(',', '.'));
    return v <= 100 ? encodeNumber(Math.round(v * 10) / 1000) : null;
  }
  return decodeRating(s) !== null && s.includes('.') ? s : null;
}

function inputDuration(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (decodeDuration(s) !== null) return s;
  let m = /^(\d{1,3}):([0-5]\d)$/.exec(s);
  if (m) return encodeDuration(+m[1] * 3600 + +m[2] * 60);
  m = /^pt(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(s);
  if (m && (m[1] || m[2] || m[3])) return encodeDuration(+(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0));
  if (/месяц|год|лет/.test(s)) return null;
  const units: [RegExp, number][] = [
    [/^(нед|week|w$)/, 7 * 86400],
    [/^(д|день|дня|дней|сут|day|d$)/, 86400],
    [/^(ч|час|h)/, 3600],
    [/^(м|min)/, 60],
    [/^(с|сек|s)/, 1],
  ];
  let total = 0;
  let any = false;
  const re = /(\d+(?:[.,]\d+)?)\s*([a-zа-яё.]+)/g;
  let rest = s;
  let mm: RegExpExecArray | null;
  while ((mm = re.exec(s))) {
    const unit = units.find(([u]) => u.test(mm![2]));
    if (!unit) return null;
    total += Number(mm[1].replace(',', '.')) * unit[1];
    any = true;
    rest = rest.replace(mm[0], '');
  }
  if (!any || rest.replace(/[\s,и]+/g, '')) return null;
  return encodeDuration(total);
}

function inputLink(raw: string): string | null {
  const s = raw.trim();
  const m = /(https?:\/\/[^\s<>"']+)/i.exec(s);
  if (m) return m[1].replace(/[).,;!?]+$/, '');
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/[^\s]*)?$/i.test(s)) return `https://${s}`;
  return null;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function asText(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  if (Array.isArray(raw)) return raw.map((x) => (typeof x === 'string' ? x : isObj(x) && 't' in x ? String(x.t) : JSON.stringify(x))).join(', ');
  if (isObj(raw)) return JSON.stringify(raw);
  return '';
}

/**
 * Вход: значение от ИИ, из поля ввода или при смене типа → строгий текст.
 * null — пусто. Если не поняли, возвращаем исходный текст как есть: он останется с пометкой «не понял».
 */
export function fromInput(dtype: DataType, raw: unknown, ctx: Ctx = {}): string | null {
  if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && !raw.length)) return null;
  const understood = parseInput(dtype, raw, ctx);
  if (understood !== undefined) return understood;
  const t = asText(raw);
  return t || null;
}

/** Только понятое: строгий текст, null — пусто, undefined — не поняли. */
export function parseInput(dtype: DataType, raw: unknown, ctx: Ctx = {}): string | null | undefined {
  if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && !raw.length)) return null;
  switch (dtype) {
    case 'string': {
      const t = asText(raw).replace(/\s*\n\s*/g, ' ');
      return t || null;
    }
    case 'text': {
      const t = asText(raw);
      return t || null;
    }
    case 'number': {
      if (typeof raw === 'number') return isFinite(raw) ? encodeNumber(raw) : undefined;
      let t = asText(raw);
      if (ctx.unit) t = t.replace(new RegExp(`\\s*${ctx.unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '');
      const v = inputNumber(t);
      return v === null ? undefined : encodeNumber(v);
    }
    case 'bool': {
      if (typeof raw === 'boolean') return raw ? 'да' : 'нет';
      const t = asText(raw).toLowerCase();
      if (/^(да|yes|true|1|\+|✓|✔|\[x\]|есть|сделано|готово)$/.test(t)) return 'да';
      if (/^(нет|no|false|0|-|−|—|\[ \]|не)$/.test(t)) return 'нет';
      return undefined;
    }
    case 'rating': {
      if (typeof raw === 'number') return raw >= 0 && raw <= 1 ? encodeNumber(raw) : undefined;
      const v = inputRating(asText(raw));
      return v ?? undefined;
    }
    case 'money': {
      if (isObj(raw) && typeof raw.amount === 'number') {
        const c = typeof raw.currency === 'string' ? raw.currency.trim() : '';
        const code = /^[A-Z]{3}$/.test(c) ? c : c ? Object.entries(CURRENCY_SIGN).find(([, sign]) => sign === c)?.[0] ?? null : null;
        if (c && !code) return undefined;
        return encodeMoney({ amount: raw.amount, currency: code });
      }
      if (typeof raw === 'number') return encodeMoney({ amount: raw, currency: null });
      return inputMoney(asText(raw)) ?? undefined;
    }
    case 'date':
      return inputDate(asText(raw)) ?? undefined;
    case 'period': {
      if (isObj(raw) && ('from' in raw || 'to' in raw)) {
        const a = typeof raw.from === 'string' && raw.from ? inputDate(raw.from) : null;
        const b = typeof raw.to === 'string' && raw.to ? inputDate(raw.to) : null;
        if ((raw.from && !a) || (raw.to && !b) || (!a && !b)) return undefined;
        if (a && b && b.slice(0, 10) < a.slice(0, 10)) return undefined;
        return `${a ?? ''}/${b ?? ''}`;
      }
      return inputPeriod(asText(raw)) ?? undefined;
    }
    case 'duration':
      return inputDuration(asText(raw)) ?? undefined;
    case 'place': {
      if (isObj(raw)) {
        const name = [raw.name, raw.place_name, raw.address].filter((x) => typeof x === 'string' && x.trim()).join(', ');
        return encodePlace({ name, lat: typeof raw.lat === 'number' ? raw.lat : null, lon: typeof raw.lon === 'number' ? raw.lon : null }) ?? undefined;
      }
      const t = asText(raw).replace(/\s*\n\s*/g, ', ');
      return t ? decodePlace(t) ? t : undefined : null;
    }
    case 'link':
      return inputLink(asText(raw)) ?? undefined;
    case 'person': {
      const items = Array.isArray(raw) ? raw.map(asText) : asText(raw).split(/\s*(?:;|,|\n|\sи\s)\s*/);
      return encodeList(items);
    }
    case 'one_of': {
      const t = asText(raw).replace(/\s*\n\s*/g, ' ');
      const opt = ctx.options?.find((o) => low(o) === low(t));
      return opt ?? (t || null);
    }
    case 'many_of': {
      const whole = asText(raw).trim();
      const items = Array.isArray(raw) ? raw.map(asText) : ctx.options?.some((o) => low(o) === low(whole)) ? [whole] : whole.split(/\s*[;,\n]\s*/);
      return encodeList(items.map((x) => ctx.options?.find((o) => low(o) === low(x)) ?? x));
    }
    case 'checklist': {
      if (typeof raw === 'string' && decodeChecklist(raw.trim())) return raw.trim();
      const items: CheckItem[] = Array.isArray(raw)
        ? raw.map((x) => (typeof x === 'string' ? itemOf(x) : isObj(x) ? { t: String(x.t ?? x.text ?? ''), d: !!(x.d ?? x.done) } : { t: '', d: false }))
        : asText(raw).split(/\s*[;\n]\s*/).map(itemOf);
      return encodeChecklist(items);
    }
    case 'card_link': {
      const t = asText(raw);
      return decodeCardLink(t) ? t : t ? `[[${t.replace(/[[\]]/g, '')}]]` : null;
    }
    case 'file': {
      const t = asText(raw);
      return decodeFile(t) ? t : undefined;
    }
  }
}

function itemOf(x: string): CheckItem {
  const s = x.trim().replace(/^[-•*]\s*/, '');
  const done = /^\[(x|х|✓)\]\s*/i.test(s) || /^✓\s*/.test(s);
  return { t: s.replace(/^\[(x|х|✓| )\]\s*/i, '').replace(/^✓\s*/, '').trim(), d: done };
}

/**
 * Перенос старых значений (до этапа 2): рейтинг в процентах, деньги объектом, длительность в минутах,
 * списки массивами, даты с «T». Строки сначала проверяем строгим форматом, потом понимаем как ввод.
 */
export function fromLegacy(dtype: DataType, v: unknown, ctx: Ctx = {}): string | null {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
  switch (dtype) {
    case 'rating':
      if (typeof v === 'number') return encodeNumber(Math.max(0, Math.min(100, v)) / 100);
      break;
    case 'duration':
      if (typeof v === 'number') return encodeDuration(v * 60);
      break;
    case 'money':
      if (isObj(v) && typeof v.amount === 'number') {
        const c = typeof v.currency === 'string' ? v.currency.trim() : '';
        const code = /^[A-Z]{3}$/.test(c) ? c : Object.entries(CURRENCY_SIGN).find(([, s]) => s === c)?.[0] ?? null;
        return encodeMoney({ amount: v.amount, currency: code });
      }
      break;
    case 'date':
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return v.replace('T', ' ');
      break;
    case 'person':
    case 'many_of':
      if (typeof v === 'string' && !v.includes(';')) return fromInput(dtype, v, ctx);
      break;
  }
  if (typeof v === 'string' && isValid(dtype, v, ctx)) return v;
  return fromInput(dtype, v, ctx);
}
