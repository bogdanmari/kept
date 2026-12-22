// Перенос на формат этапа 2 (один раз): строгие значения полей, карточки с разделами, категории файлами.
// Перед переносом — автоматический бэкап в Kept/Backups, после — сверка: сколько карточек и непустых значений.
import { db, getMeta, notifyChange, setMeta } from '../db';
import { errorMessage, log } from '../db/log';
import { assembleCard, parseCard as parseCardRow, type CardRow } from '../cards';
import { isEmptyValue } from '../fields';
import { allTypes, getType, invalidateTypes, typeFields } from '../types';
import { fromLegacy } from '../values';
import { exportBackup } from './backup';
import { DATA_FORMAT, parseCard } from './format';
import { setIssue, setProgress } from './issues';
import { cardText, dropState, getState, mirrorIdle, pauseMirror } from './mirror';
import { importCard } from './sync';
import { relOf, removeUri, Target, yieldUi } from './target';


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
    // 2. Категории: вид каждого поля записываем в саму категорию
    for (const t of allTypes()) {
      const fields = typeFields(t).map((f) => ({ key: f.key, label: f.label, display: f.display }));
      d.runSync('UPDATE card_types SET fields = ? WHERE id = ?', JSON.stringify(fields), t.id);
    }
    invalidateTypes();
    // 3. Карточки: собираем в новом виде и кладём обратно ровно так, как прочитали бы из файла
    const ids = d.getAllSync<{ id: string }>('SELECT id FROM cards').map((x) => x.id);
    let failed = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      try {
        assembleCard(id);
        const row = d.getFirstSync<CardRow>('SELECT * FROM cards WHERE id = ?', id);
        if (!row) continue;
        const own = parseCardRow(row);
        // Пути файлов в файле карточки — от корня папки; обратно — те же, что были
        const paths = new Map<string, string>();
        for (const v of Object.values(own.props)) if (typeof v === 'string' && relOf(v)) paths.set(relOf(v)!, v);
        const cf = parseCard(cardText(row));
        cf.id = id;
        // Старые значения строкой («1,234.50 $», «2026-05-12T19:00», «Аня, Настя») — в строгий формат, если понятно
        for (const f of own.type ? typeFields(getType(own.type)) : []) {
          const v = cf.props[f.label];
          if (typeof v !== 'string') continue;
          const strict = fromLegacy(f.dtype, v, { options: f.options, unit: f.unit });
          if (strict) cf.props[f.label] = strict;
        }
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
