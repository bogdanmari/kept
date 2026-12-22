// Типы карточек = данные, а не код. Все наследуют базовую «Карточку» (общие поля) и добавляют свои.
import { db, notifyChange, nowIso } from './db';
import { DATA_TYPE_IDS, ensureField, getField, type DataType, type FieldDef } from './fields';
import { defaultDisplay, displayInfo, legacyDisplay } from './values';

/** Поле категории = ссылка на поле словаря (key = id поля), его подпись и вид в этой категории. Тип данных следует из вида. */
export type TypeField = { key: string; label: string; display?: string };
export type ResolvedField = FieldDef & { key: string; display: string };

/** Бывшие общие «Когда», «Где», «С кем»: теперь это обычные поля категорий. */
export const SYSTEM_FIELDS = {
  when: { id: 'when', label: 'Когда', dtype: 'date' as DataType, synonyms: ['когда', 'дата', 'время'] },
  where: { id: 'where', label: 'Где', dtype: 'place' as DataType, synonyms: ['где', 'место', 'адрес'] },
  with_whom: { id: 'with_whom', label: 'С кем', dtype: 'person' as DataType, synonyms: ['с кем', 'компания'] },
};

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

/** Запасная категория, если ИИ не назвал свою. Стартовых категорий нет: ИИ заводит их под каждого человека. */
const NOTE: CardTypeDef = { id: 'note', label: 'Заметка', plural: 'Заметки', icon: 'note', color: '#5E7A5A', parent: 'card', fields: [], hasPlace: false, builtin: false };

const PALETTE = ['#B8860B', '#2E8B8B', '#8B4C9E', '#3D7A3D', '#A0522D', '#4169A8', '#B03A5B', '#6B6B2E'];

type Row = { id: string; label: string; plural: string; icon: string; color: string; parent: string; fields: string; has_place: number; builtin: number };

let cache: CardTypeDef[] | null = null;

export function ensureNoteType(): string {
  if (!typeExists('note')) {
    db().runSync(
      `INSERT OR IGNORE INTO card_types(id, label, plural, icon, color, parent, fields, has_place, builtin, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)`,
      NOTE.id, NOTE.label, NOTE.plural, NOTE.icon, NOTE.color, 'card', '[]', 0, nowIso(),
    );
    cache = null;
  }
  return 'note';
}

export function allTypes(): CardTypeDef[] {
  if (cache) return cache;
  try {
    const rows = db().getAllSync<Row>('SELECT * FROM card_types ORDER BY builtin DESC, created_at ASC');
    cache = rows.map((r) => {
      let fields: TypeField[] = [];
      try {
        const v = JSON.parse(r.fields);
        if (Array.isArray(v)) fields = v.filter((f) => f && typeof f.key === 'string').map((f) => ({ key: f.key, label: typeof f.label === 'string' ? f.label : f.key, display: typeof f.display === 'string' ? f.display : undefined }));
      } catch {}
      return { id: r.id, label: r.label, plural: r.plural, icon: r.icon, color: r.color, parent: r.parent, fields, hasPlace: !!r.has_place, builtin: !!r.builtin };
    });
  } catch {
    cache = [NOTE];
  }
  return cache;
}

export function getType(id: string | null | undefined): CardTypeDef {
  const all = allTypes();
  return all.find((t) => t.id === id) ?? all.find((t) => t.id === 'note') ?? NOTE;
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
type NewField = { id?: string; key?: string; label?: string; dtype?: string; synonyms?: string[]; options?: string[]; unit?: string };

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
    const dtype = DATA_TYPE_IDS.includes(f.dtype as DataType) ? f.dtype : undefined;
    // Сначала существующее поле словаря (по id, названию или синониму), иначе новое
    const key = ensureField({ id: ref, label: label || ref!, dtype, synonyms: f.synonyms, options: f.options, unit: f.unit });
    if (BASE_FIELDS.includes(key) || BASE_FIELDS.includes(`props.${key}`) || fields.some((x) => x.key === key)) continue;
    const def = getField(key);
    fields.push({ key, label: def?.label ?? label, display: def ? legacyDisplay(def.dtype, def.display) : undefined });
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
  // Файлы карточек категории перепишутся: поля, их порядок и «Убранные поля» в них поменялись
  db().runSync("UPDATE vault_state SET sig = NULL WHERE key IN (SELECT 'card:' || id FROM cards WHERE type = ?) AND sig != 'broken'", typeId);
  cache = null;
  notifyChange();
}

export function addTypeField(typeId: string, label: string, dtype?: DataType, display?: string) {
  const t = getType(typeId);
  const key = ensureField({ label: label.trim(), dtype });
  if (t.fields.some((f) => f.key === key) || BASE_FIELDS.includes(`props.${key}`)) return;
  const def = getField(key);
  const d = display && displayInfo(display) ? display : def ? legacyDisplay(def.dtype, def.display) : undefined;
  updateTypeFields(typeId, [...t.fields, { key, label: def?.label ?? label.trim(), display: d }]);
}

/** Поле уже есть в категории? Если нет — добавляет (для бывших «Когда», «Где», «С кем»). */
export function ensureTypeField(typeId: string, key: keyof typeof SYSTEM_FIELDS, display?: string) {
  const t = getType(typeId);
  if (t.id !== typeId || t.fields.some((f) => f.key === key)) return;
  const sf = SYSTEM_FIELDS[key];
  const id = ensureField({ id: sf.id, label: sf.label, dtype: sf.dtype, synonyms: sf.synonyms });
  db().runSync('UPDATE card_types SET fields = ? WHERE id = ?', JSON.stringify([...t.fields, { key: id, label: sf.label, display: display ?? defaultFor(sf.dtype) }]), typeId);
  cache = null;
}

const defaultFor = (dtype: DataType) => (dtype === 'date' ? 'date_full' : defaultDisplay(dtype));

/** Вид поля в категории (меняет показ во всех карточках категории; данные не трогает, если тип тот же). */
export function setTypeFieldDisplay(typeId: string, key: string, display: string) {
  if (!displayInfo(display)) return;
  updateTypeFields(typeId, getType(typeId).fields.map((f) => (f.key === key ? { ...f, display } : f)));
}

/** Поля категории вместе с их типом данных и видом показа из словаря. */
export function typeFields(t: CardTypeDef): ResolvedField[] {
  return t.fields.map((f) => {
    const def = getField(f.key);
    const base = def ?? { id: f.key, label: f.label, dtype: 'string' as DataType, synonyms: [], options: null };
    const info = displayInfo(f.display);
    const display = info ? info.id : legacyDisplay(base.dtype, base.display);
    return { ...base, key: f.key, label: f.label || base.label, display, dtype: displayInfo(display)!.dtype };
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
