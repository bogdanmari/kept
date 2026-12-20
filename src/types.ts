// Типы карточек = данные, а не код. Все наследуют базовую «Карточку» (общие поля) и добавляют свои.
import { db, notifyChange, nowIso } from './db';
import { DATA_TYPE_IDS, ensureField, getField, type DataType, type FieldDef } from './fields';

export type FieldKind = 'text' | 'longtext' | 'number' | 'enum';
/** Поле категории = ссылка на поле словаря (key = id поля). kind/options остались от старых сборок. */
export type TypeField = { key: string; label: string; kind: FieldKind; options?: { value: string; label: string }[]; dtype?: DataType };
export type ResolvedField = FieldDef & { key: string };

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

/** Стартовых категорий больше нет: ИИ заводит их сам под каждого человека. Остаётся только запасная «Заметка». */
export function ensureNoteType(): string {
  if (!typeExists('note')) {
    const t = BUILTIN[4];
    db().runSync(
      `INSERT OR IGNORE INTO card_types(id, label, plural, icon, color, parent, fields, has_place, builtin, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)`,
      t.id, t.label, t.plural, 'note', '#5E7A5A', 'card', JSON.stringify(t.fields), 0, nowIso(),
    );
    cache = null;
  }
  return 'note';
}

/** Старые стартовые категории (только для старых сборок, новым людям не создаются). */
export function legacySeedTypes() {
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
type NewField = { id?: string; key?: string; label?: string; kind?: string; dtype?: string; synonyms?: string[]; options?: string[]; unit?: string };

export function createType(input: { id?: string; label: string; plural?: string; icon?: string; fields?: NewField[]; hasPlace?: boolean }): string {
  const norm = (x?: string) => (x ?? '').trim().toLowerCase();
  const same = allTypes().find((t) => [norm(t.label), norm(t.plural)].some((v) => v && (v === norm(input.label) || v === norm(input.plural))));
  if (same) return same.id;
  let id = slugify(input.id || input.label);
  if (typeExists(id)) return id;
  if (id === 'card') id = 'card_2';
  const fields: TypeField[] = [];
  for (const f of input.fields ?? []) {
    const label = (f.label || '').trim();
    const ref = f.id || f.key;
    if (!label && !ref) continue;
    const legacy = f.kind === 'number' ? 'number' : f.kind === 'longtext' ? 'text' : undefined;
    const dtype = DATA_TYPE_IDS.includes(f.dtype as DataType) ? f.dtype : legacy;
    // Сначала существующее поле словаря (по id, названию или синониму), иначе новое
    const key = ensureField({ id: ref, label: label || ref!, dtype, synonyms: f.synonyms, options: f.options, unit: f.unit });
    if (BASE_FIELDS.includes(key) || BASE_FIELDS.includes(`props.${key}`) || fields.some((x) => x.key === key)) continue;
    const def = getField(key);
    fields.push({ key, label: def?.label ?? label, kind: 'text', dtype: def?.dtype });
    if (fields.length >= 8) break;
  }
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

export function addTypeField(typeId: string, label: string, dtype?: DataType) {
  const t = getType(typeId);
  const key = ensureField({ label: label.trim(), dtype });
  if (t.fields.some((f) => f.key === key) || BASE_FIELDS.includes(`props.${key}`)) return;
  const def = getField(key);
  updateTypeFields(typeId, [...t.fields, { key, label: def?.label ?? label.trim(), kind: 'text', dtype: def?.dtype }]);
}

const LEGACY_DTYPE: Record<FieldKind, DataType> = { text: 'string', longtext: 'text', number: 'number', enum: 'one_of' };

/** Поля категории вместе с их типом данных и видом показа из словаря. */
export function typeFields(t: CardTypeDef): ResolvedField[] {
  return t.fields.map((f) => {
    const def = getField(f.key);
    if (def) return { ...def, key: f.key, label: f.label || def.label };
    return {
      key: f.key,
      id: f.key,
      label: f.label,
      dtype: f.dtype ?? LEGACY_DTYPE[f.kind] ?? 'string',
      synonyms: [],
      options: f.options?.map((o) => o.label) ?? null,
    };
  });
}

export function renameTypeField(typeId: string, key: string, label: string) {
  const t = getType(typeId);
  updateTypeFields(typeId, t.fields.map((f) => (f.key === key ? { ...f, label: label.trim() } : f)));
}

export function moveTypeField(typeId: string, key: string, to: number) {
  const fields = [...getType(typeId).fields];
  const from = fields.findIndex((f) => f.key === key);
  if (from < 0) return;
  const [f] = fields.splice(from, 1);
  fields.splice(Math.max(0, Math.min(fields.length, to)), 0, f);
  updateTypeFields(typeId, fields);
}

export function removeTypeField(typeId: string, key: string) {
  const t = getType(typeId);
  updateTypeFields(typeId, t.fields.filter((f) => f.key !== key));
}

export function invalidateTypes() {
  cache = null;
}

/** Удаляет категорию, если в ней нет карточек. */
export function deleteType(typeId: string): boolean {
  const t = allTypes().find((x) => x.id === typeId);
  if (!t) return false;
  const n = db().getFirstSync<{ n: number }>('SELECT COUNT(*) n FROM cards WHERE type = ?', typeId)?.n ?? 0;
  if (n > 0) return false;
  db().runSync('DELETE FROM card_types WHERE id = ?', typeId);
  cache = null;
  notifyChange();
  return true;
}
