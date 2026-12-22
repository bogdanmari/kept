// Формат файлов папки Kept. Только чистые функции: текст ⇄ данные, без доступа к диску.
//
// Карточка (Cards/<название>.md) и сохранение (Saves/…/text.md) — Markdown с шапкой между «---».
// В шапке строки «ключ: значение». Строки пишутся как есть, всё остальное (числа, списки, да/нет) — в JSON.
// Вложенный блок «fields:» — поля карточки, по одному на строку с отступом.
// Шапка главная: Kept читает только её. Текст ниже собирается заново при каждой записи, чтобы файл было удобно читать.

export class FormatError extends Error {}

/** Значение в шапке: строки как есть, остальное JSON. */
export function encodeValue(v: unknown): string {
  if (typeof v === 'string') {
    const plain = v.length > 0 && !/[\n\r]/.test(v) && v === v.trim() && !/^[[{"]/.test(v) && !looksLikeJsonScalar(v) && !v.startsWith('#');
    return plain ? v : JSON.stringify(v);
  }
  return JSON.stringify(v ?? null);
}

function looksLikeJsonScalar(s: string): boolean {
  if (s === 'true' || s === 'false' || s === 'null') return true;
  return /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s);
}

export function decodeValue(raw: string): unknown {
  const t = raw.trim();
  if (t === '') return null;
  if (/^[[{"]/.test(t) || looksLikeJsonScalar(t)) {
    try {
      return JSON.parse(t);
    } catch {
      return t;
    }
  }
  return t;
}

export type FrontDoc = { head: Record<string, unknown>; body: string };

/** Разбирает шапку и текст. Без шапки — FormatError. */
export function parseFront(text: string): FrontDoc {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!src.startsWith('---\n')) throw new FormatError('нет шапки «---» в начале файла');
  const end = src.indexOf('\n---', 3);
  if (end < 0) throw new FormatError('шапка не закрыта строкой «---»');
  const lines = src.slice(4, end).split('\n');
  const after = src.slice(end + 4);
  const body = after.replace(/^\n\n?/, '');
  const head: Record<string, unknown> = {};
  let block: Record<string, unknown> | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indented = /^\s+/.test(line);
    const m = /^\s*([^:\s][^:]*?)\s*:(.*)$/.exec(line);
    if (!m) throw new FormatError(`непонятная строка ${i + 2}: «${line.slice(0, 40)}»`);
    const key = m[1].trim();
    const rest = m[2];
    if (indented && block) {
      block[key] = decodeValue(rest);
      continue;
    }
    if (!rest.trim()) {
      block = {};
      head[key] = block;
      continue;
    }
    block = null;
    head[key] = decodeValue(rest);
  }
  return { head, body };
}

/** Шапка из пар ключ-значение; пустые значения не пишутся. Объект становится вложенным блоком. */
export function renderFront(head: [string, unknown][]): string {
  const out: string[] = ['---'];
  for (const [k, v] of head) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const entries = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== null && x !== undefined && x !== '');
      if (!entries.length) continue;
      out.push(`${k}:`);
      for (const [kk, vv] of entries) out.push(`  ${kk}: ${encodeValue(vv)}`);
      continue;
    }
    out.push(`${k}: ${encodeValue(v)}`);
  }
  out.push('---');
  return out.join('\n') + '\n';
}

// ——— Имена файлов и папок ———

const pad = (n: number) => String(n).padStart(2, '0');

/** «2026-12-21 10-15-03» по местному времени. */
export function stampName(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Без даты';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

/** «2026-12» по местному времени. */
export function monthName(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Без даты';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** Имя файла из названия: без запрещённых знаков, не длиннее 80 символов. */
export function safeName(title: string | null | undefined, fallback = 'Без названия'): string {
  const t = (title ?? '')
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  const cut = t.length > 80 ? t.slice(0, 80).replace(/\s+\S*$/, '') || t.slice(0, 80) : t;
  return cut || fallback;
}

/** «Имя.md» → «Имя (1).md», «Имя (2).md»… */
export function withSuffix(name: string, n: number): string {
  if (n <= 0) return name;
  const m = /^(.*?)(\.[a-z0-9]{1,5})?$/i.exec(name)!;
  return `${m[1]} (${n})${m[2] ?? ''}`;
}

/** Версия формата файлов: 2 — карточки с разделами, категории файлами, строгие значения (этап 2). */
export const DATA_FORMAT = 2;

// ——— Карточка ———
//
// Файл карточки (этап 2) — обычный Markdown без шапки, это единственная копия данных:
//   # Название
//   ## Основное            — Описание, Теги
//   ## <Категория>         — все поля категории, пустые тоже («- Режиссёр:»)
//   ## Напоминания         — «- 2026-12-24 19:00», сделанные с «(сделано)»
//   ## Оригинал            — ссылка на папку сохранения
//   ## Служебное           — id, категория, избранное, архив, даты…
//   ## Убранные поля       — значения полей, которые убрали из категории (ничего не теряется)
// Значение поля: «- Подпись: значение»; многострочное — со следующих строк с отступом в два пробела.
// Незнакомые разделы Kept не трогает и пишет обратно как были.

export type CardFile = {
  id: string | null;
  title: string;
  type: string | null;
  type_label?: string | null;
  summary: string | null;
  save: string | null;
  slot: number;
  date_start: string | null;
  date_end: string | null;
  with_whom: string | null;
  place_name: string | null;
  address: string | null;
  lat: number | null;
  lon: number | null;
  tags: string[];
  favorite: boolean;
  hidden: boolean;
  expires_at: string | null;
  archived_at: string | null;
  trashed_at?: string | null;
  entity_ref: string | null;
  confidence: number | null;
  reminders: { at: string; done?: boolean; auto?: boolean }[];
  state: string | null;
  created: string | null;
  updated: string | null;
  /** Значения полей. byLabel: ключи — подписи полей из файла (новый формат), иначе id полей (старый). */
  props: Record<string, unknown>;
  byLabel?: boolean;
  /** Убранные поля: подпись → значение. */
  removed?: Record<string, string>;
  /** Незнакомые разделы файла, как были. */
  extra?: string | null;
};

export type FieldLine = { label: string; text: string | null };

export const SECTION = { main: 'Основное', reminders: 'Напоминания', links: 'Связи', original: 'Оригинал', service: 'Служебное', removed: 'Убранные поля' };
const KNOWN = new Set(Object.values(SECTION).map((x) => x.toLowerCase()));

/** Служебные значения карточки (не поля категории) и их подписи в «Служебном». */
export const SERVICE_PROPS: Record<string, string> = {
  image: 'Обложка',
  city: 'Город',
  transcript: 'Расшифровка',
  clarify: 'Уточнить',
  entity_kind: 'Что это',
  link_title: 'Заголовок ссылки',
  search_query: 'Запрос для поиска',
  osm_id: 'Точка OSM',
};

function fieldLine(label: string, value: string | null | undefined): string[] {
  const v = value ?? '';
  if (!v.includes('\n')) return [v ? `- ${label}: ${v}` : `- ${label}:`];
  return [`- ${label}:`, ...v.split('\n').map((l) => (l ? `  ${l}` : ''))];
}

const yes = (b: boolean) => (b ? 'да' : null);

/**
 * Карточка → текст файла. fields — поля категории по порядку, со значениями строгим текстом;
 * service — служебные значения, которые не поля категории (обложка, город…).
 */
export function renderCard(c: CardFile, fields: FieldLine[], service: Record<string, unknown> = {}): string {
  const out: string[] = [`# ${(c.title || 'Без названия').replace(/\n+/g, ' ')}`, ''];
  out.push(`## ${SECTION.main}`, ...fieldLine('Описание', c.summary), ...fieldLine('Теги', c.tags.length ? c.tags.map((t) => t.replace(/;/g, ',')).join('; ') : null), '');
  if (c.type_label) {
    out.push(`## ${c.type_label}`);
    for (const f of fields) out.push(...fieldLine(f.label, f.text));
    out.push('');
  }
  if (c.reminders.length) {
    out.push(`## ${SECTION.reminders}`);
    for (const r of c.reminders) out.push(`- ${r.at.replace('T', ' ').slice(0, 16)}${r.done ? ' (сделано)' : ''}${r.auto ? ' (само)' : ''}`);
    out.push('');
  }
  if (c.save) out.push(`## ${SECTION.original}`, `[${c.save}](../${encodeURI(c.save)}/text.md)`, '');
  const sv: [string, string | null][] = [
    ['id', c.id],
    ['Категория', c.type_label ?? null],
    ['Избранное', yes(c.favorite)],
    ['Скрытая', yes(c.hidden)],
    ['Актуально до', c.expires_at],
    ['В архиве с', c.archived_at],
    ['В корзине с', c.trashed_at ?? null],
  ];
  for (const [k, v] of Object.entries(service)) {
    if (v === null || v === undefined || v === '') continue;
    const label = SERVICE_PROPS[k] ?? `props.${k}`;
    sv.push([label, typeof v === 'string' ? v : JSON.stringify(v)]);
  }
  sv.push(
    ['Объект', c.entity_ref],
    ['Уверенность', c.confidence !== null && c.confidence !== undefined ? String(c.confidence) : null],
    ['Номер в сохранении', c.slot ? String(c.slot) : null],
    ['Состояние', c.state === 'pending' ? 'разбирается' : c.state === 'error' ? 'ошибка' : null],
    ['Сохранено', c.created],
    ['Изменено', c.updated],
  );
  out.push(`## ${SECTION.service}`);
  for (const [k, v] of sv) if (v) out.push(...fieldLine(k, v));
  out.push('');
  const removed = Object.entries(c.removed ?? {}).filter(([, v]) => v);
  if (removed.length) {
    out.push(`## ${SECTION.removed}`);
    for (const [k, v] of removed) out.push(...fieldLine(k, v));
    out.push('');
  }
  if (c.extra?.trim()) out.push(c.extra.trim(), '');
  return out.join('\n');
}

type Section = { title: string; lines: string[] };

/** Строки «- Подпись: значение» раздела. Значение многострочное, если следующие строки с отступом. */
export function parseFieldLines(lines: string[]): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  let cur: { label: string; parts: string[]; first: string } | null = null;
  const flush = () => {
    if (!cur) return;
    while (cur.parts.length && !cur.parts[cur.parts.length - 1].trim()) cur.parts.pop();
    const value = cur.parts.length ? [cur.first, ...cur.parts].filter((x, i) => i > 0 || x).join('\n') : cur.first;
    out.push({ label: cur.label, value: value.trim() ? value.replace(/\s+$/, '') : '' });
    cur = null;
  };
  for (const raw of lines) {
    const m = /^[-*]\s+([^:]+?)\s*:(?:\s(.*)|)$/.exec(raw);
    if (m && !/^\s/.test(raw)) {
      flush();
      cur = { label: m[1].trim(), parts: [], first: (m[2] ?? '').trim() };
      continue;
    }
    if (cur && (/^( {2}|\t)/.test(raw) || !raw.trim())) {
      cur.parts.push(raw.replace(/^( {2}|\t)/, ''));
      continue;
    }
    flush();
  }
  flush();
  return out;
}

/** Текст файла → карточка. Бросает FormatError, если файл не похож на карточку Kept. */
export function parseCard(text: string, fileName?: string): CardFile {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (src.startsWith('---\n')) return parseLegacyCard(src, fileName);
  const lines = src.split('\n');
  let title: string | null = null;
  const pre: string[] = [];
  const sections: Section[] = [];
  let cur: Section | null = null;
  for (const l of lines) {
    const h1 = /^#\s+(.+?)\s*$/.exec(l);
    const h2 = /^##\s+(.+?)\s*$/.exec(l);
    if (h1 && title === null && !sections.length) {
      title = h1[1];
      continue;
    }
    if (h2) {
      cur = { title: h2[1], lines: [] };
      sections.push(cur);
      continue;
    }
    if (cur) cur.lines.push(l);
    else if (l.trim()) pre.push(l);
  }
  const byTitle = (t: string) => sections.find((x) => x.title.toLowerCase() === t.toLowerCase());
  const service = byTitle(SECTION.service);
  if (!service && !byTitle(SECTION.main)) throw new FormatError('нет разделов «## Основное» и «## Служебное»');
  const sv = new Map(parseFieldLines(service?.lines ?? []).map((x) => [x.label.toLowerCase(), x.value]));
  const get = (k: string) => sv.get(k.toLowerCase())?.trim() || null;
  const category = get('Категория');
  const catSection = (category && byTitle(category)) || sections.find((x) => !KNOWN.has(x.title.toLowerCase())) || null;
  const main = new Map(parseFieldLines(byTitle(SECTION.main)?.lines ?? []).map((x) => [x.label.toLowerCase(), x.value]));
  const props: Record<string, unknown> = {};
  if (catSection) for (const f of parseFieldLines(catSection.lines)) if (f.value) props[f.label] = f.value;
  const removed: Record<string, string> = {};
  for (const f of parseFieldLines(byTitle(SECTION.removed)?.lines ?? [])) if (f.value) removed[f.label] = f.value;
  // Служебные значения (обложка, город…) — обратно в props под своими ключами
  for (const [key, label] of Object.entries(SERVICE_PROPS)) {
    const v = get(label);
    if (v) props[`@${key}`] = v;
  }
  for (const [k, v] of sv) {
    if (!k.startsWith('props.') || !v) continue;
    let val: unknown = v;
    try {
      if (/^[[{]/.test(v)) val = JSON.parse(v);
    } catch {}
    props[`@${k.slice(6)}`] = val;
  }
  const reminders: CardFile['reminders'] = [];
  for (const l of byTitle(SECTION.reminders)?.lines ?? []) {
    const m = /^[-*]\s+(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?)(.*)$/.exec(l.trim());
    if (!m) continue;
    const at = m[1].replace(' ', 'T');
    if (isNaN(new Date(at).getTime())) continue;
    reminders.push({ at: at.length === 10 ? `${at}T09:00` : at, done: /сделано/i.test(m[2]), auto: /само/i.test(m[2]) });
  }
  const orig = byTitle(SECTION.original)?.lines.join('\n') ?? '';
  const save = /\[([^\]]*Saves\/[^\]]+)\]/.exec(orig)?.[1] ?? (/(Saves\/\d{4}-\d{2}\/[^\n)]+?)(?:\/text\.md)?\)/.exec(decodeURIComponentSafe(orig))?.[1] ?? null);
  const extraSecs = sections.filter((x) => x !== catSection && !KNOWN.has(x.title.toLowerCase()));
  const extra = [pre.join('\n'), ...extraSecs.map((x) => [`## ${x.title}`, ...x.lines].join('\n').trimEnd())].filter((x) => x.trim()).join('\n\n') || null;
  const t = (title ?? (fileName ? fileName.replace(/\.md$/i, '') : '')).trim();
  if (!t) throw new FormatError('нет названия «# …»');
  const tags = (main.get('теги') ?? '').split(';').map((x) => x.trim().replace(/^#/, '')).filter(Boolean);
  const isoOrNull = (v: string | null) => (v && !isNaN(new Date(v).getTime()) ? v : null);
  return {
    id: get('id'),
    title: t,
    type: null,
    type_label: category ?? catSection?.title ?? null,
    summary: main.get('описание')?.trim() || null,
    save,
    slot: Math.max(0, Math.round(Number(get('Номер в сохранении') ?? 0) || 0)),
    date_start: null,
    date_end: null,
    with_whom: null,
    place_name: null,
    address: null,
    lat: null,
    lon: null,
    tags,
    favorite: get('Избранное') === 'да',
    hidden: get('Скрытая') === 'да',
    expires_at: get('Актуально до'),
    archived_at: isoOrNull(get('В архиве с')),
    trashed_at: isoOrNull(get('В корзине с')),
    entity_ref: get('Объект'),
    confidence: get('Уверенность') !== null && isFinite(Number(get('Уверенность'))) ? Number(get('Уверенность')) : null,
    reminders,
    state: get('Состояние') === 'разбирается' ? 'pending' : null,
    created: get('Сохранено'),
    updated: get('Изменено'),
    props,
    byLabel: true,
    removed,
    extra,
  };
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null);
const bool = (v: unknown): boolean => v === true || v === 'true' || v === 'да' || v === 1;

/** Старый формат (до этапа 2): шапка «---». Читается, чтобы перенести старую папку. */
function parseLegacyCard(text: string, fileName?: string): CardFile {
  const { head } = parseFront(text);
  const props = head.fields && typeof head.fields === 'object' && !Array.isArray(head.fields) ? (head.fields as Record<string, unknown>) : {};
  const title = str(head.title) ?? (fileName ? fileName.replace(/\.md$/i, '') : null);
  if (!title) throw new FormatError('нет названия (title)');
  const tags = Array.isArray(head.tags) ? head.tags.map(str).filter((x): x is string => !!x) : typeof head.tags === 'string' ? head.tags.split(',').map((x) => x.trim()).filter(Boolean) : [];
  const reminders = Array.isArray(head.reminders)
    ? (head.reminders as unknown[])
        .map((r) => (typeof r === 'string' ? { at: r } : r && typeof r === 'object' ? (r as { at?: unknown; done?: unknown; auto?: unknown }) : null))
        .filter((r): r is { at: string; done?: unknown; auto?: unknown } => !!r && typeof r.at === 'string' && !isNaN(new Date(r.at).getTime()))
        .map((r) => ({ at: r.at, done: bool(r.done), auto: r.auto === undefined ? false : bool(r.auto) }))
    : [];
  return {
    id: str(head.id),
    title,
    type: str(head.type),
    type_label: str(head.category),
    summary: str(head.summary),
    save: str(head.save),
    slot: Math.max(0, Math.round(num(head.slot) ?? 0)),
    date_start: str(head.date_start),
    date_end: str(head.date_end),
    with_whom: str(head.with_whom),
    place_name: str(head.place_name),
    address: str(head.address),
    lat: num(head.lat),
    lon: num(head.lon),
    tags,
    favorite: bool(head.favorite),
    hidden: bool(head.hidden),
    expires_at: str(head.expires_at),
    archived_at: str(head.archived_at),
    trashed_at: str(head.trashed_at),
    entity_ref: str(head.entity_ref),
    confidence: num(head.confidence),
    reminders,
    state: str(head.state),
    created: str(head.created),
    updated: str(head.updated),
    props,
    byLabel: false,
    removed: {},
    extra: null,
  };
}


// ——— Категория: Settings/categories/<Название>.md ———
// В файле категории у поля указан только вид («Моя оценка: Звёзды»); тип данных следует из вида.

export type CategoryFile = { id: string | null; label: string; plural: string | null; icon: string | null; color: string | null; fields: { label: string; display: string }[] };

export function renderCategory(c: CategoryFile, about: string): string {
  const out = [`# ${c.label}`, '', about, '', '## Поля'];
  for (const f of c.fields) out.push(`- ${f.label}: ${f.display}`);
  out.push('', `## ${SECTION.service}`);
  for (const [k, v] of [['id', c.id], ['Во множественном', c.plural], ['Иконка', c.icon], ['Цвет', c.color]] as const) if (v) out.push(`- ${k}: ${v}`);
  return out.join('\n') + '\n';
}

export function parseCategory(text: string, fileName?: string): CategoryFile {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const title = /^#\s+(.+?)\s*$/m.exec(src)?.[1] ?? fileName?.replace(/\.md$/i, '') ?? '';
  if (!title.trim()) throw new FormatError('нет названия «# …»');
  const sec = (name: string) => {
    const m = new RegExp(`^##\\s+${name}\\s*$`, 'mi').exec(src);
    if (!m) return [] as string[];
    const rest = src.slice(m.index + m[0].length).split('\n');
    const end = rest.findIndex((l, i) => i > 0 && /^##\s/.test(l));
    return rest.slice(1, end < 0 ? undefined : end);
  };
  if (!/^##\s+Поля\s*$/mi.test(src)) throw new FormatError('нет раздела «## Поля»');
  const fields = parseFieldLines(sec('Поля')).map((f) => ({ label: f.label, display: f.value.trim() }));
  const seen = new Set<string>();
  for (const f of fields) {
    if (!f.display) throw new FormatError(`у поля «${f.label}» не указан вид`);
    const k = f.label.toLowerCase();
    if (seen.has(k)) throw new FormatError(`поле «${f.label}» указано дважды`);
    seen.add(k);
  }
  const sv = new Map(parseFieldLines(sec(SECTION.service)).map((x) => [x.label.toLowerCase(), x.value.trim()]));
  return { id: sv.get('id') || null, label: title.trim(), plural: sv.get('во множественном') || null, icon: sv.get('иконка') || null, color: sv.get('цвет') || null, fields };
}

// ——— Сохранение (оригинал) ———

export type SaveFile = {
  id: string;
  kind: string;
  captured_at: string;
  url: string | null;
  note: string | null;
  source_app: string | null;
  lat: number | null;
  lon: number | null;
  file: string | null;
  mime: string | null;
  note_audio: string | null;
  meta: unknown;
  text: string | null;
};

export function renderSave(s: SaveFile): string {
  const head = renderFront([
    ['id', s.id],
    ['kind', s.kind],
    ['captured_at', s.captured_at],
    ['url', s.url],
    ['note', s.note],
    ['file', s.file],
    ['mime', s.mime],
    ['note_audio', s.note_audio],
    ['source_app', s.source_app],
    ['lat', s.lat],
    ['lon', s.lon],
    ['meta', s.meta ? JSON.stringify(s.meta) : null],
  ]);
  return head + (s.text ? '\n' + s.text + (s.text.endsWith('\n') ? '' : '\n') : '');
}

export function parseSave(text: string): SaveFile {
  const { head, body } = parseFront(text);
  const id = str(head.id);
  if (!id) throw new FormatError('нет id сохранения');
  let meta: unknown = null;
  if (typeof head.meta === 'string') {
    try {
      meta = JSON.parse(head.meta);
    } catch {}
  } else if (head.meta && typeof head.meta === 'object') meta = head.meta;
  const kind = str(head.kind);
  return {
    id,
    kind: kind && ['link', 'text', 'photo', 'audio'].includes(kind) ? kind : 'text',
    captured_at: str(head.captured_at) ?? new Date().toISOString(),
    url: str(head.url),
    note: str(head.note),
    source_app: str(head.source_app),
    lat: num(head.lat),
    lon: num(head.lon),
    file: str(head.file),
    mime: str(head.mime),
    note_audio: str(head.note_audio),
    meta,
    text: body.replace(/\n+$/, '') || null,
  };
}

// ——— Чат: один файл на месяц, в приложении — одна лента ———

export type ChatRow = Record<string, unknown> & { id: string; created_at: string; text: string | null; kind: string; answer: string | null };

const MONTHS_RU = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];

function chatTime(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Строки чата (старые сверху) → файл месяца. Под каждым сообщением служебная строка, по ней чат собирается обратно. */
export function renderChat(month: string, rows: ChatRow[], reply: (r: ChatRow) => string | null): string {
  const [y, m] = month.split('-');
  const out: string[] = [`# Чат Kept · ${MONTHS_RU[Number(m) - 1] ?? m} ${y}`, ''];
  for (const r of rows) {
    out.push(`### ${chatTime(r.created_at)} · Я`);
    out.push(r.text ? r.text : '(голосовое или вложение)');
    const k = reply(r);
    if (k) out.push('', `**Kept:** ${k.replace(/\n+/g, ' ')}`);
    // «--» внутри HTML-комментария запрещено: экранируем
    out.push(`<!-- kept ${JSON.stringify(r).replace(/--/g, '-\\u002d')} -->`, '');
  }
  return out.join('\n');
}

export function parseChat(text: string): ChatRow[] {
  const rows: ChatRow[] = [];
  const re = /<!-- kept (\{.*?\}) -->/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    try {
      const r = JSON.parse(m[1]);
      if (r && typeof r.id === 'string' && typeof r.created_at === 'string') rows.push(r);
    } catch {}
  }
  return rows;
}

/** Встроенная инструкция агента в файле: заголовок «# Имя», пустая строка, текст. */
export function renderAgent(title: string, prompt: string): string {
  return `# ${title}\n\n${prompt.trim()}\n`;
}

export function parseAgent(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^#[^\n]*\n+/, '').trim();
}
