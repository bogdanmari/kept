// Даты храним как локальные строки: 'YYYY-MM-DD' или 'YYYY-MM-DDTHH:mm'.

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const WD_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

const pad = (n: number) => String(n).padStart(2, '0');

export function toLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function toLocalDateTime(d: Date): string {
  return `${toLocalDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseLocal(s: string | null | undefined): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0);
  return isNaN(d.getTime()) ? null : d;
}

export function hasTime(s: string | null | undefined): boolean {
  return !!s && /T\d{2}:\d{2}/.test(s);
}

export function normalizeDate(s: unknown): string | null {
  if (typeof s !== 'string' || !s.trim()) return null;
  const d = parseLocal(s.trim());
  if (!d) return null;
  return hasTime(s) ? toLocalDateTime(d) : toLocalDate(d);
}

export function formatDate(s: string | null | undefined, withWeekday = true): string {
  const d = parseLocal(s);
  if (!d) return '';
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  let day: string;
  if (toLocalDate(d) === toLocalDate(today)) day = 'сегодня';
  else if (toLocalDate(d) === toLocalDate(tomorrow)) day = 'завтра';
  else {
    day = `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
    if (d.getFullYear() !== today.getFullYear()) day += ` ${d.getFullYear()}`;
    if (withWeekday) day += `, ${WD_SHORT[d.getDay()]}`;
  }
  if (hasTime(s)) day += ` в ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return day;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function todayContext(): string {
  const d = new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const offs = `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  return `Сейчас ${toLocalDateTime(d).replace('T', ' ')}, ${WEEKDAYS[d.getDay()]}. Часовой пояс ${tz} (UTC${offs}).`;
}

export const WEEKDAY_HEADERS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
