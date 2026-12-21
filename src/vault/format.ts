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

// ——— Карточка ———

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
  props: Record<string, unknown>;
};

export type FieldLine = { label: string; text: string };

/** Карточка → текст файла. lines — поля категории уже в читаемом виде (для текста под шапкой). */
export function renderCard(c: CardFile, lines: FieldLine[] = []): string {
  const head = renderFront([
    ['id', c.id],
    ['title', c.title],
    ['type', c.type],
    ['category', c.type_label ?? null],
    ['summary', c.summary],
    ['date_start', c.date_start],
    ['date_end', c.date_end],
    ['with_whom', c.with_whom],
    ['place_name', c.place_name],
    ['address', c.address],
    ['lat', c.lat],
    ['lon', c.lon],
    ['tags', c.tags],
    ['favorite', c.favorite || null],
    ['hidden', c.hidden || null],
    ['expires_at', c.expires_at],
    ['archived_at', c.archived_at],
    ['trashed_at', c.trashed_at ?? null],
    ['reminders', c.reminders],
    ['fields', c.props],
    ['entity_ref', c.entity_ref],
    ['confidence', c.confidence],
    ['save', c.save],
    ['slot', c.slot || null],
    ['state', c.state && c.state !== 'ready' ? c.state : null],
    ['created', c.created],
    ['updated', c.updated],
  ]);
  const body: string[] = [`# ${c.title || 'Без названия'}`, ''];
  if (c.type_label) body.push(`*${c.type_label}*`, '');
  if (c.summary) body.push(c.summary, '');
  const facts: FieldLine[] = [
    c.date_start ? { label: 'Когда', text: c.date_end ? `${c.date_start} — ${c.date_end}` : c.date_start } : null,
    c.with_whom ? { label: 'С кем', text: c.with_whom } : null,
    c.place_name || c.address ? { label: 'Где', text: [c.place_name, c.address].filter(Boolean).join(', ') } : null,
    ...lines,
    c.tags.length ? { label: 'Теги', text: c.tags.map((t) => `#${t.replace(/\s+/g, '_')}`).join(' ') } : null,
  ].filter((x): x is FieldLine => !!x && !!x.text);
  for (const f of facts) body.push(`- **${f.label}:** ${f.text.replace(/\n+/g, ' ')}`);
  if (facts.length) body.push('');
  if (c.save) body.push(`Оригинал: [${c.save}](../${encodeURI(c.save)}/text.md)`, '');
  body.push('<!-- Kept читает только шапку между «---». Текст выше собирается сам. -->');
  return head + '\n' + body.join('\n') + '\n';
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null);
const bool = (v: unknown): boolean => v === true || v === 'true' || v === 'да' || v === 1;

/** Текст файла → карточка. Бросает FormatError, если файл не похож на карточку. */
export function parseCard(text: string, fileName?: string): CardFile {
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
  };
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
