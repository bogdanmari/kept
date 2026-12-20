// Типы карточек = данные, а не код. Все наследуют базовую «Карточку» (общие поля) и добавляют свои.
import { db, notifyChange, nowIso } from './db';

export type FieldKind = 'text' | 'longtext' | 'number' | 'enum';
export type TypeField = { key: string; label: string; kind: FieldKind; options?: { value: string; label: string }[] };

export type CardTypeDef = {
  id: string;
  label: string;
  plural: string;
  icon: string;
  color: string;
  parent: string; // всегда 'card' (2 уровня)
  fields: TypeField[];
  hasPlace: boolean;
  builtin: boolean;
};

/** Базовая «Карточка»: поля, которые есть у всех типов. Лежат в отдельных колонках. */
export const BASE_FIELDS = ['title', 'summary', 'date_start', 'date_end', 'with_whom', 'place_name', 'address', 'props.city', 'lat', 'lon', 'tags', 'props.image'];

const BUILTIN: CardTypeDef[] = [
  {
    id: 'place', label: 'Место', plural: 'Места', icon: '📍', color: '#D9643A', parent: 'card', hasPlace: true, builtin: true,
    fields: [{ key: 'category', label: 'Категория', kind: 'text' }],
  },
  {
    id: 'film', label: 'Фильм/сериал', plural: 'Фильмы', icon: '🎬', color: '#6C4BD1', parent: 'card', hasPlace: false, builtin: true,
    fields: [
      { key: 'year', label: 'Год', kind: 'number' },
      { key: 'film_kind', label: 'Вид', kind: 'enum', options: [{ value: 'film', label: 'Фильм' }, { value: 'series', label: 'Сериал' }] },
    ],
  },
  {
    id: 'book', label: 'Книга/статья', plural: 'Книги и статьи', icon: '📖', color: '#2F7FB8', parent: 'card', hasPlace: false, builtin: true,
    fields: [
      { key: 'author', label: 'Автор', kind: 'text' },
      { key: 'book_kind', label: 'Вид', kind: 'enum', options: [{ value: 'book', label: 'Книга' }, { value: 'article', label: 'Статья' }] },
      { key: 'source_site', label: 'Сайт', kind: 'text' },
    ],
  },
  {
    id: 'event', label: 'Событие', plural: 'События', icon: '🎟️', color: '#C23B6B', parent: 'card', hasPlace: true, builtin: true,
    fields: [{ key: 'price', label: 'Цена', kind: 'text' }],
  },
  {
    id: 'note', label: 'Заметка', plural: 'Заметки', icon: '📝', color: '#5E7A5A', parent: 'card', hasPlace: false, builtin: true,
    fields: [{ key: 'note_text', label: 'Текст', kind: 'longtext' }],
  },
];

const PALETTE = ['#B8860B', '#2E8B8B', '#8B4C9E', '#3D7A3D', '#A0522D', '#4169A8', '#B03A5B', '#6B6B2E'];

type Row = { id: string; label: string; plural: string; icon: string; color: string; parent: string; fields: string; has_place: number; builtin: number };

let cache: CardTypeDef[] | null = null;

export function seedTypes() {
  const d = db();
  for (const t of BUILTIN) {
    d.runSync(
      `INSERT OR IGNORE INTO card_types(id, label, plural, icon, color, parent, fields, has_place, builtin, created_at) VALUES (?,?,?,?,?,?,?,?,1,?)`,
      t.id, t.label, t.plural, t.icon, t.color, t.parent, JSON.stringify(t.fields), t.hasPlace ? 1 : 0, nowIso(),
    );
  }
  cache = null;
}

export function allTypes(): CardTypeDef[] {
  if (cache) return cache;
  try {
    const rows = db().getAllSync<Row>('SELECT * FROM card_types ORDER BY builtin DESC, created_at ASC');
    cache = rows.map((r) => {
      let fields: TypeField[] = [];
      try {
        fields = JSON.parse(r.fields);
      } catch {}
      return { id: r.id, label: r.label, plural: r.plural, icon: r.icon, color: r.color, parent: r.parent, fields, hasPlace: !!r.has_place, builtin: !!r.builtin };
    });
  } catch {
    cache = BUILTIN;
  }
  return cache;
}

export function getType(id: string | null | undefined): CardTypeDef {
  const all = allTypes();
  return all.find((t) => t.id === id) ?? all.find((t) => t.id === 'note') ?? BUILTIN[4];
}

export function typeExists(id: string) {
  return allTypes().some((t) => t.id === id);
}

export function slugify(s: string): string {
  const map: Record<string, string> = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ы:'y',э:'e',ю:'yu',я:'ya' };
  const out = s.toLowerCase().split('').map((ch) => map[ch] ?? ch).join('').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return out.slice(0, 30) || 'x';
}

/** Новый тип, который предложил ИИ (или человек). Возвращает id. */
export function createType(input: { id?: string; label: string; plural?: string; icon?: string; fields?: Partial<TypeField>[]; hasPlace?: boolean }): string {
  const norm = (x?: string) => (x ?? '').trim().toLowerCase();
  const same = allTypes().find((t) => [norm(t.label), norm(t.plural)].some((v) => v && (v === norm(input.label) || v === norm(input.plural))));
  if (same) return same.id;
  let id = slugify(input.id || input.label);
  if (typeExists(id)) return id;
  if (id === 'card') id = 'card_2';
  const fields: TypeField[] = (input.fields ?? [])
    .filter((f) => f.label || f.key)
    .map((f): TypeField => ({ key: slugify(f.key || f.label || 'field'), label: (f.label || f.key || '').trim(), kind: f.kind === 'number' || f.kind === 'longtext' ? f.kind : 'text' }))
    .filter((f) => !BASE_FIELDS.includes(f.key) && !BASE_FIELDS.includes(`props.${f.key}`))
    .slice(0, 8);
  const color = PALETTE[allTypes().length % PALETTE.length];
  db().runSync(
    `INSERT OR IGNORE INTO card_types(id, label, plural, icon, color, parent, fields, has_place, builtin, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)`,
    id, input.label.trim(), (input.plural || input.label).trim(), input.icon?.trim() || 'tag', color, 'card', JSON.stringify(fields), input.hasPlace ? 1 : 0, nowIso(),
  );
  cache = null;
  notifyChange();
  return id;
}

/** Правка структуры типа применяется ко всем карточкам этого типа. Значения полей у карточек остаются свои. */
export function updateTypeFields(typeId: string, fields: TypeField[]) {
  db().runSync('UPDATE card_types SET fields = ? WHERE id = ?', JSON.stringify(fields), typeId);
  cache = null;
  notifyChange();
}

export function addTypeField(typeId: string, label: string, kind: FieldKind = 'text') {
  const t = getType(typeId);
  let key = slugify(label);
  while (t.fields.some((f) => f.key === key) || BASE_FIELDS.includes(`props.${key}`)) key += '_2';
  updateTypeFields(typeId, [...t.fields, { key, label: label.trim(), kind }]);
}

export function renameTypeField(typeId: string, key: string, label: string) {
  const t = getType(typeId);
  updateTypeFields(typeId, t.fields.map((f) => (f.key === key ? { ...f, label: label.trim() } : f)));
}

export function removeTypeField(typeId: string, key: string) {
  const t = getType(typeId);
  updateTypeFields(typeId, t.fields.filter((f) => f.key !== key));
}

export function invalidateTypes() {
  cache = null;
}

/** Удаляет свою (не встроенную) категорию, если в ней нет карточек. */
export function deleteType(typeId: string): boolean {
  const t = allTypes().find((x) => x.id === typeId);
  if (!t || t.builtin) return false;
  const n = db().getFirstSync<{ n: number }>('SELECT COUNT(*) n FROM cards WHERE type = ?', typeId)?.n ?? 0;
  if (n > 0) return false;
  db().runSync('DELETE FROM card_types WHERE id = ? AND builtin = 0', typeId);
  cache = null;
  notifyChange();
  return true;
}
