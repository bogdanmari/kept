// Перенос со старого формата (до этапа 2) — ОДИН раз. Всё, что знает о старом формате, живёт только здесь:
// когда перенос у всех прошёл, файл удаляется целиком вместе с вызовами в App.tsx.
//  • migrateIfNeeded — старая база: «Когда/Где/С кем» колонками, оценка в процентах, деньги объектом,
//    списки массивами, старые id видов. Перед переносом бэкап в Kept/Backups, после — сверка.
//  • convertOldFolder — новая установка со старой папкой: карточки с шапкой «---» и categories.json
//    переписываются в новый формат прямо в папке, до пересборки базы.
import { db, getMeta, notifyChange, setMeta } from '../db';
import { errorMessage, log } from '../db/log';
import { parseCard as parseCardRow, type CardRow } from '../cards';
import { isEmptyValue } from '../fields';
import { allTypes, ensureTypeField, getType, invalidateTypes, typeFields } from '../types';
import { CURRENCY_SIGN, displayInfo, defaultDisplay, encodeDuration, encodeList, encodeMoney, encodeNumber, encodePlace, fromInput, isValid, type Ctx, type DataType } from '../values';
import { exportBackup } from './backup';
import { DATA_FORMAT, parseCard, parseFront, renderCard, renderCategory, safeName, SERVICE_PROPS, type CardFile } from './format';
import { setIssue, setProgress } from './issues';
import { cardText, dropState, getState, mirrorIdle, pauseMirror } from './mirror';
import { importCard } from './sync';
import { readText, relOf, removeUri, Target, yieldUi } from './target';

// ——— Старые значения → строгие ———

/** Старые id видов → новые. */
function oldDisplay(dtype: DataType, old: unknown): string {
  const map: Record<string, Record<string, string>> = {
    string: { plain: 'line' }, text: { plain: 'paragraph', quote: 'quote' }, number: { plain: 'digits', compact: 'compact' },
    bool: { check: 'check', words: 'yesno' }, rating: { stars: 'stars', digits5: 'of5', ten: 'of10', percent: 'percent', bar: 'bar' },
    money: { plain: 'sum', compact: 'sum_short' }, date: { relative: 'in_days', full: 'date_full', short: 'date_short' },
    period: { range: 'from_to', days: 'days' }, duration: { hm: 'hm', minutes: 'minutes', clock: 'clock' }, place: { line: 'address' },
    link: { domain: 'site', full: 'url' }, person: { chip: 'person_chip', plain: 'person_name' }, one_of: { chip: 'pill', plain: 'option_text' },
    many_of: { chips: 'clouds', plain: 'commas' }, checklist: { list: 'checks', progress: 'progress' }, card_link: { row: 'mini_card' }, file: { chip: 'file_name' },
  };
  const o = typeof old === 'string' ? old : null;
  if (o && displayInfo(o)?.dtype === dtype) return o;
  return (o && map[dtype]?.[o]) || (dtype === 'date' ? 'date_full' : defaultDisplay(dtype));
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Старое значение поля → строгий текст. Непонятное оставляем текстом как было (в карточке будет с пометкой). */
function oldValue(dtype: DataType, v: unknown, ctx: Ctx = {}): string | null {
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
        const code = /^[A-Z]{3}$/.test(c) ? c : Object.entries(CURRENCY_SIGN).find(([, x]) => x === c)?.[0] ?? null;
        return encodeMoney({ amount: v.amount, currency: code });
      }
      break;
    case 'date':
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return v.slice(0, 16).replace('T', ' ');
      break;
    case 'person':
    case 'many_of':
      if (typeof v === 'string' && !v.includes(';')) return fromInput(dtype, v, ctx) ?? v;
      break;
  }
  if (typeof v === 'string' && isValid(dtype, v, ctx)) return v;
  return fromInput(dtype, v, ctx) ?? (typeof v === 'string' ? v : JSON.stringify(v));
}

type OldTop = { date_start?: unknown; date_end?: unknown; place_name?: unknown; address?: unknown; lat?: unknown; lon?: unknown; with_whom?: unknown };
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const num = (v: unknown): number | null => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() && isFinite(+v) ? +v : null);

/** Старые «Когда/Где/С кем» отдельными колонками → значения полей when / where / with_whom (строго). */
function oldTop(o: OldTop, periodWanted: boolean): { when?: string; where?: string; with_whom?: string; period?: boolean } {
  const out: { when?: string; where?: string; with_whom?: string; period?: boolean } = {};
  const a = str(o.date_start) ? oldValue('date', str(o.date_start)) : null;
  const b = str(o.date_end) ? oldValue('date', str(o.date_end)) : null;
  if (a || b) {
    out.period = !!b && b !== a;
    out.when = out.period || periodWanted ? `${a ?? ''}/${b ?? a ?? ''}` : a!;
  }
  const lat = num(o.lat);
  const lon = num(o.lon);
  const pn = str(o.place_name);
  const ad = str(o.address);
  if (pn || ad || (lat !== null && lon !== null)) {
    const v = encodePlace({ name: [pn, ad && ad !== pn ? ad : null].filter(Boolean).join(', ') || 'Точка', lat, lon });
    if (v) out.where = v;
  }
  const ww = str(o.with_whom);
  if (ww) out.with_whom = encodeList(ww.split(/\s*[;,]\s*/).filter(Boolean)) ?? undefined;
  return out;
}

type Counts = { cards: number; values: number };

/** Карточки и непустые значения. old: колонки старой сборки (Когда/Где/С кем ещё отдельно). */
function count(old: boolean): Counts {
  const rows = db().getAllSync<{ summary: string | null; tags: string | null; props: string | null; date_start: string | null; place_name: string | null; lat: number | null; with_whom: string | null }>(
    'SELECT summary, tags, props, date_start, place_name, lat, with_whom FROM cards',
  );
  let values = 0;
  for (const r of rows) {
    if (r.summary?.trim()) values++;
    try {
      values += (JSON.parse(r.tags || '[]') as unknown[]).length;
    } catch {}
    let props: Record<string, unknown> = {};
    try {
      props = JSON.parse(r.props || '{}') ?? {};
    } catch {}
    for (const [k, v] of Object.entries(props)) if (!k.startsWith('__') && !isEmptyValue(v)) values++;
    if (old) {
      if (r.date_start && props.when === undefined) values++;
      if ((r.place_name || r.lat != null) && props.where === undefined) values++;
      if (r.with_whom?.trim() && props.with_whom === undefined) values++;
    }
  }
  return { cards: rows.length, values };
}

export function needsMigration(): boolean {
  return Number(getMeta('data_format') ?? 0) < DATA_FORMAT;
}

/** Запускается при старте до проверки папки. Пустая база просто получает отметку формата. */
export async function migrateIfNeeded(): Promise<void> {
  if (!needsMigration()) return;
  const d = db();
  const total = d.getFirstSync<{ n: number }>('SELECT COUNT(*) n FROM cards')?.n ?? 0;
  if (!total) {
    setMeta('data_format', String(DATA_FORMAT));
    return;
  }
  const started = Date.now();
  await mirrorIdle();
  const before = count(true);
  setProgress({ text: 'Переношу карточки в новый формат…', done: 0, total });
  // 1. Бэкап папки как есть
  let backup: string | null = null;
  try {
    const t = Target.current();
    const zip = await exportBackup();
    const name = `До переноса ${new Date().toISOString().slice(0, 10)}.zip`;
    await t.copyFile('Backups', name, zip, 'application/zip');
    removeUri(zip);
    backup = `Backups/${name}`;
  } catch (e) {
    log('warn', 'Бэкап перед переносом не сделан', e);
  }
  pauseMirror(true);
  try {
    // 2. Виды: старые id → новые, в словаре и в каждой категории (вид поля теперь живёт в категории)
    const dict = new Map(d.getAllSync<{ id: string; dtype: DataType; display: string | null }>('SELECT id, dtype, display FROM fields').map((f) => [f.id, f]));
    for (const f of dict.values()) if (f.display) d.runSync('UPDATE fields SET display = ? WHERE id = ?', oldDisplay(f.dtype, f.display), f.id);
    for (const t of allTypes()) {
      const fields = t.fields.map((f) => {
        const def = dict.get(f.key);
        const dtype = def?.dtype ?? 'string';
        return { key: f.key, label: f.label, display: oldDisplay(dtype, f.display ?? def?.display) };
      });
      d.runSync('UPDATE card_types SET fields = ? WHERE id = ?', JSON.stringify(fields), t.id);
    }
    invalidateTypes();
    // 3. Карточки: строгие значения из старой строки базы, потом — ровно так, как прочитали бы из файла
    const ids = d.getAllSync<{ id: string }>('SELECT id FROM cards').map((x) => x.id);
    let failed = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      try {
        const row = d.getFirstSync<CardRow>('SELECT * FROM cards WHERE id = ?', id);
        if (!row) continue;
        const own = parseCardRow(row);
        const props: Record<string, unknown> = { ...own.props };
        if (own.type) {
          const wantPeriod = typeFields(getType(own.type)).find((x) => x.key === 'when')?.dtype === 'period';
          const top = oldTop(row as unknown as OldTop, wantPeriod);
          if (top.when && isEmptyValue(props.when)) {
            ensureTypeField(own.type, 'when', top.period ? 'from_to' : undefined);
            props.when = top.when;
          }
          if (top.where && isEmptyValue(props.where)) {
            ensureTypeField(own.type, 'where');
            props.where = top.where;
          }
          if (top.with_whom && isEmptyValue(props.with_whom)) {
            ensureTypeField(own.type, 'with_whom');
            props.with_whom = top.with_whom;
          }
          for (const f of typeFields(getType(own.type))) {
            const v = props[f.key];
            if (isEmptyValue(v)) continue;
            props[f.key] = oldValue(f.dtype, v, { options: f.options, unit: f.unit });
          }
        }
        // Пути файлов в файле карточки — от корня папки; обратно — те же, что были
        const paths = new Map<string, string>();
        for (const v of Object.values(props)) if (typeof v === 'string' && relOf(v)) paths.set(relOf(v)!, v);
        const cf = parseCard(cardText({ ...row, props: JSON.stringify(props) }));
        cf.id = id;
        await importCard(cf, (rel) => paths.get(rel) ?? null);
      } catch (e) {
        failed++;
        log('warn', `Карточка ${id} не перенесена`, errorMessage(e));
      }
      if (i % 5 === 4) {
        setProgress({ text: 'Переношу карточки в новый формат…', done: i + 1, total: ids.length });
        await yieldUi(8);
      }
    }
    // 4. Старый categories.json больше не нужен; карточки зеркало перепишет в новом формате
    const old = getState('settings:categories');
    if (old?.uri) removeUri(old.uri);
    dropState('settings:categories');
    d.runSync("UPDATE vault_state SET sig = NULL WHERE key LIKE 'card:%' OR key = 'settings:fields'");
    // 5. Сверка
    const after = count(false);
    const ok = after.cards === before.cards && after.values >= before.values && !failed;
    const msg = `Перенос: карточек ${before.cards} → ${after.cards}, значений ${before.values} → ${after.values}, ошибок ${failed}, ${Date.now() - started} мс, бэкап ${backup ?? 'нет'}`;
    log(ok ? 'info' : 'warn', msg);
    console.log(`[vault] migrate ok=${ok} cards=${before.cards}->${after.cards} values=${before.values}->${after.values} failed=${failed} ms=${Date.now() - started}`);
    if (!ok) {
      setIssue({
        id: 'migrate',
        title: 'Перенос карточек: что-то не сошлось',
        text: `Было карточек ${before.cards}, значений ${before.values}; стало ${after.cards} и ${after.values}.${backup ? ` Копия всего, что было до переноса, лежит в папке Kept/${backup}.` : ''}`,
        dismissable: true,
      });
    }
    setMeta('data_format', String(DATA_FORMAT));
  } finally {
    setProgress(null);
    pauseMirror(false);
    notifyChange();
  }
}

// ——— Старая папка при новой установке ———

type OldCat = { id: string; label: string; plural?: string; icon?: string; color?: string; fields: { key: string; label: string; display?: string }[] };
type OldDef = { id: string; label: string; dtype: DataType; options?: string[]; unit?: string; display?: string };
const SYS: Record<string, { label: string; dtype: DataType }> = { when: { label: 'Когда', dtype: 'date' }, where: { label: 'Где', dtype: 'place' }, with_whom: { label: 'С кем', dtype: 'person' } };
const lowName = (x: unknown) => (typeof x === 'string' ? x : '').trim().toLowerCase().replace(/ё/g, 'е');

function oldReminders(v: unknown): CardFile['reminders'] {
  if (!Array.isArray(v)) return [];
  const yes = (x: unknown) => x === true || x === 'true' || x === 'да' || x === 1;
  return v
    .map((r) => (typeof r === 'string' ? { at: r } : isObj(r) ? (r as { at?: unknown; done?: unknown; auto?: unknown }) : null))
    .filter((r): r is { at: string; done?: unknown; auto?: unknown } => !!r && typeof r.at === 'string' && !isNaN(new Date(r.at).getTime()))
    .map((r) => ({ at: r.at, done: yes(r.done), auto: yes(r.auto) }));
}

/**
 * Новая установка, а в папке Kept — файлы старого формата (есть Settings/categories.json): переписывает
 * категории в Settings/categories/*.md, словарь полей — с новыми видами, карточки с шапкой «---» — в новый
 * формат. Вызывается до пересборки базы. Возвращает, сколько карточек переписано (null — папка не старая).
 */
export async function convertOldFolder(t: Target = Target.current()): Promise<number | null> {
  const settings = t.list('Settings');
  const ce = settings.get('categories.json');
  if (!ce || ce.dir) return null;
  const started = Date.now();
  let cats: OldCat[] = [];
  try {
    const j = JSON.parse(await readText(ce.uri));
    cats = (Array.isArray(j?.categories) ? j.categories : []).filter((c: OldCat) => c && typeof c.id === 'string' && typeof c.label === 'string');
    for (const c of cats) c.fields = (Array.isArray(c.fields) ? c.fields : []).filter((f) => f && typeof f.key === 'string').map((f) => ({ ...f, label: typeof f.label === 'string' ? f.label : f.key }));
  } catch (e) {
    log('warn', 'Старый categories.json не прочитан', errorMessage(e));
  }
  // Словарь полей: типы данных; виды — в новые id
  const dict = new Map<string, OldDef>();
  const fe = settings.get('fields.json');
  if (fe && !fe.dir) {
    try {
      const j = JSON.parse(await readText(fe.uri));
      const list = (Array.isArray(j?.fields) ? j.fields : []).filter((f: OldDef) => f && typeof f.id === 'string' && typeof f.label === 'string');
      for (const f of list) {
        dict.set(f.id, f);
        if (f.display) f.display = oldDisplay(f.dtype, f.display);
      }
      await t.writeText('Settings', 'fields.json', JSON.stringify({ ...j, version: 2, fields: list }, null, 2), fe.uri, 'application/json');
    } catch (e) {
      log('warn', 'Старый fields.json не прочитан', errorMessage(e));
    }
  }
  const defOf = (key: string): { dtype: DataType; options?: string[]; unit?: string; display?: string } => dict.get(key) ?? SYS[key] ?? { dtype: 'string' };

  // Карточки: читаем все, заодно узнаём, каким категориям нужны «Когда/Где/С кем»
  type Old = { name: string; uri: string; head: Record<string, unknown>; cat: OldCat | null };
  const olds: Old[] = [];
  const needs = new Map<string, Set<string>>();
  const periods = new Set<string>();
  for (const e of t.list('Cards').values()) {
    if (e.dir || !/\.md$/i.test(e.name)) continue;
    try {
      const raw = await readText(e.uri);
      if (!raw.replace(/^\uFEFF/, '').startsWith('---')) continue;
      const head = parseFront(raw).head;
      const cat = cats.find((c) => c.id === str(head.type)) ?? cats.find((c) => lowName(c.label) === lowName(head.category)) ?? null;
      olds.push({ name: e.name, uri: e.uri, head, cat });
      if (cat) {
        const top = oldTop(head as OldTop, false);
        const n = needs.get(cat.id) ?? new Set<string>();
        for (const k of ['when', 'where', 'with_whom'] as const) if (top[k]) n.add(k);
        if (top.period) periods.add(cat.id);
        needs.set(cat.id, n);
      }
    } catch (err) {
      log('warn', `Старая карточка не прочитана: ${e.name}`, errorMessage(err));
    }
    await yieldUi(4);
  }
  // Категории файлами
  for (const c of cats) {
    for (const k of needs.get(c.id) ?? []) if (!c.fields.some((f) => f.key === k)) c.fields.push({ key: k, label: SYS[k].label, display: k === 'when' && periods.has(c.id) ? 'from_to' : undefined });
    const fields = c.fields.map((f) => {
      const def = defOf(f.key);
      const dtype = f.key === 'when' && f.display === 'from_to' ? 'period' : def.dtype;
      const id = oldDisplay(dtype, f.display ?? def.display);
      return { label: f.label, display: displayInfo(id)?.label ?? id };
    });
    const text = renderCategory({ id: c.id, label: c.label, plural: c.plural ?? null, icon: c.icon ?? null, color: c.color ?? null, fields }, 'Категория карточек. Здесь поля и вид каждого поля для всех карточек этой категории.');
    await t.writeText('Settings/categories', `${safeName(c.label)}.md`, text);
  }
  // Карточки — в новый формат, на место старых файлов
  let done = 0;
  for (const o of olds) {
    try {
      const h = o.head;
      const props = isObj(h.fields) ? h.fields : {};
      const vals: Record<string, unknown> = { ...props };
      const top = oldTop(h as OldTop, !!o.cat && periods.has(o.cat.id));
      const removed: Record<string, string> = {};
      for (const k of ['when', 'where', 'with_whom'] as const) {
        if (!top[k]) continue;
        if (o.cat && isEmptyValue(vals[k])) vals[k] = top[k];
        else if (!o.cat) removed[SYS[k].label] = top[k]!;
      }
      const fields = o.cat?.fields ?? [];
      const lines = fields.map((f) => {
        const def = defOf(f.key);
        const dtype = f.key === 'when' && typeof vals.when === 'string' && vals.when.includes('/') ? 'period' : def.dtype;
        return { label: f.label, text: isEmptyValue(vals[f.key]) ? null : oldValue(dtype, vals[f.key], { options: def.options, unit: def.unit }) };
      });
      const service: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(props)) {
        if (fields.some((f) => f.key === k) || isEmptyValue(v)) continue;
        const def = k in SERVICE_PROPS ? null : dict.get(k);
        if (def) removed[def.label] = oldValue(def.dtype, v, def) ?? '';
        else service[k] = v;
      }
      const tags = Array.isArray(h.tags) ? h.tags.map(str).filter((x): x is string => !!x) : typeof h.tags === 'string' ? h.tags.split(',').map((x) => x.trim()).filter(Boolean) : [];
      const cf: CardFile = {
        id: str(h.id),
        title: str(h.title) ?? o.name.replace(/\.md$/i, ''),
        type: null,
        type_label: o.cat?.label ?? str(h.category),
        summary: str(h.summary),
        save: str(h.save),
        slot: Math.max(0, Math.round(num(h.slot) ?? 0)),
        tags,
        favorite: h.favorite === true || h.favorite === 'true',
        hidden: h.hidden === true || h.hidden === 'true',
        expires_at: str(h.expires_at),
        archived_at: str(h.archived_at),
        trashed_at: str(h.trashed_at),
        entity_ref: str(h.entity_ref),
        confidence: num(h.confidence),
        reminders: oldReminders(h.reminders),
        state: str(h.state),
        created: str(h.created),
        updated: str(h.updated),
        props: {},
        removed,
        extra: null,
      };
      await t.writeText('Cards', o.name, renderCard(cf, lines, service), o.uri);
      done++;
    } catch (err) {
      log('warn', `Старая карточка не переписана: ${o.name}`, errorMessage(err));
    }
    await yieldUi(4);
  }
  removeUri(ce.uri);
  t.forget('Cards');
  t.forget('Settings');
  log('info', `Старая папка переписана: карточек ${done} из ${olds.length}, категорий ${cats.length}`);
  console.log(`[vault] convert-folder cards=${done}/${olds.length} cats=${cats.length} ms=${Date.now() - started}`);
  return done;
}
