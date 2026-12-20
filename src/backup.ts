import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { db, notifyChange } from './db';
import { log } from './db/log';
import { reindex } from './cards';
import { addReminder, syncAutoReminders } from './reminders';
import { invalidateTypes } from './types';

/**
 * Резервная копия: zip с data.json (все таблицы) и папкой originals/ (файлы оригиналов).
 * Пути к файлам внутри JSON хранятся с меткой {{DOC}} вместо папки приложения,
 * чтобы при импорте подставить новую папку.
 */
const TABLES = ['card_types', 'fields', 'originals', 'ai_results', 'cards', 'enrichments', 'corrections', 'reminders'] as const;
const IMPORT_TABLES = TABLES.filter((t) => t !== 'reminders');
const DOC_MARK = '{{DOC}}';

function docRoot(): string {
  const u = Paths.document.uri;
  return u.endsWith('/') ? u : u + '/';
}

function collectFiles(dir: Directory, prefix: string, out: Zippable) {
  if (!dir.exists) return;
  for (const item of dir.list()) {
    const name = item.uri.replace(/\/$/, '').split('/').pop() ?? '';
    if (item instanceof Directory) collectFiles(item, `${prefix}${name}/`, out);
    else {
      try {
        out[`${prefix}${name}`] = [(item as File).bytesSync(), { level: 0 }];
      } catch (e) {
        log('warn', `Файл не попал в копию: ${name}`, e);
      }
    }
  }
}

export async function exportBackup(): Promise<{ cards: number; files: number }> {
  const d = db();
  const data: Record<string, unknown[]> = {};
  for (const t of TABLES) data[t] = d.getAllSync(`SELECT * FROM ${t}`);
  const json = JSON.stringify({ app: 'kept', version: 1, exported_at: new Date().toISOString(), tables: data }).split(docRoot()).join(DOC_MARK);
  const zip: Zippable = { 'data.json': strToU8(json) };
  const files: Zippable = {};
  collectFiles(new Directory(Paths.document, 'originals'), 'originals/', files);
  collectFiles(new Directory(Paths.document, 'card-photos'), 'card-photos/', files);
  Object.assign(zip, files);
  const bytes = zipSync(zip, { level: 6 });
  const stamp = new Date().toISOString().slice(0, 10);
  const out = new File(Paths.cache, `kept-backup-${stamp}.zip`);
  if (out.exists) out.delete();
  out.create();
  out.writeSync(bytes);
  log('info', `Экспорт: ${data.cards.length} карточек, ${Object.keys(files).length} файлов, ${Math.round(bytes.length / 1024)} КБ`);
  await Sharing.shareAsync(out.uri, { mimeType: 'application/zip', dialogTitle: 'Сохранить копию Kept' });
  return { cards: data.cards.length, files: Object.keys(files).length };
}

/** Импорт добавляет недостающее и не трогает то, что уже есть в приложении. */
export async function importBackup(): Promise<{ cards: number; files: number } | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['application/zip', 'application/octet-stream', '*/*'] });
  if (picked.canceled || !picked.result) return null;
  const entries = unzipSync(await picked.result.bytes());
  const raw = entries['data.json'];
  if (!raw) throw new Error('Это не копия Kept: нет data.json');
  const parsed = JSON.parse(strFromU8(raw).split(DOC_MARK).join(docRoot())) as { app?: string; tables?: Record<string, Record<string, unknown>[]> };
  if (parsed.app !== 'kept' || !parsed.tables) throw new Error('Это не копия Kept');

  let fileCount = 0;
  for (const [path, bytes] of Object.entries(entries)) {
    if (!(path.startsWith('originals/') || path.startsWith('card-photos/')) || path.endsWith('/')) continue;
    const parts = path.split('/');
    const name = parts.pop()!;
    const dir = new Directory(Paths.document, ...parts);
    dir.create({ intermediates: true, idempotent: true });
    const f = new File(dir, name);
    if (f.exists) continue;
    f.create();
    f.writeSync(bytes);
    fileCount++;
  }

  const d = db();
  const newCards: string[] = [];
  d.withTransactionSync(() => {
    for (const t of IMPORT_TABLES) {
      const rows = parsed.tables![t] ?? [];
      const cols = new Set(d.getAllSync<{ name: string }>(`PRAGMA table_info(${t})`).map((c) => c.name));
      for (const row of rows) {
        const keys = Object.keys(row).filter((k) => cols.has(k));
        if (!keys.length) continue;
        const res = d.runSync(
          `INSERT OR IGNORE INTO ${t}(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
          ...keys.map((k) => row[k] as string | number | null),
        );
        if (t === 'cards' && res.changes) newCards.push(String(row.id));
      }
    }
  });
  invalidateTypes();
  const cards = newCards.length;
  for (const id of newCards) {
    try {
      reindex(id);
    } catch (e) {
      log('warn', 'Индекс поиска не обновлён', e);
    }
  }
  // Уведомления ставим заново: автоматические по датам, ручные — если ещё в будущем
  const reminders = (parsed.tables.reminders ?? []) as { card_id: string; fire_at: string; auto: number; done: number }[];
  const imported = new Set(newCards);
  for (const id of newCards) await syncAutoReminders(id);
  for (const r of reminders) {
    if (imported.has(r.card_id) && !r.auto && !r.done && new Date(r.fire_at).getTime() > Date.now()) {
      await addReminder(r.card_id, new Date(r.fire_at));
    }
  }
  notifyChange();
  log('info', `Импорт: ${cards} новых карточек, ${fileCount} файлов`);
  return { cards, files: fileCount };
}
