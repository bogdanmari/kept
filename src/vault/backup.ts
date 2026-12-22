// Бэкап = zip-архив папки Kept. Импорт бэкапа только добавляет: что уже есть (по id), пропускается.
// «Удалить всё» стирает карточки, сохранения и чат (настройки и агенты остаются).
import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { unzipSync, Zip, ZipPassThrough } from 'fflate';
import { db, notifyChange, nowIso } from '../db';
import { log } from '../db/log';
import { invalidateFields } from '../fields';
import { allTypes, invalidateTypes } from '../types';
import { parseCard, parseCategory, parseChat, parseSave, withSuffix } from './format';
import { mirrorIdle, pauseMirror, scheduleMirror } from './mirror';
import { applyCategory, importCard, importChatRows } from './sync';
import { internalRoot, nameOfUri, Target, yieldUi } from './target';

// ——— Экспорт ———

/** Собирает архив папки Kept во временный файл. Возвращает его адрес. */
export async function exportBackup(onProgress?: (n: number) => void): Promise<string> {
  await mirrorIdle();
  const t = Target.current();
  const started = Date.now();
  const day = nowIso().slice(0, 10);
  const out = new File(Paths.cache, `Kept-${day}.zip`);
  if (out.exists) out.delete();
  out.create();
  const handle = out.open();
  const chunks: Uint8Array[] = [];
  let failed: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failed = err;
    else chunks.push(chunk);
  });
  const flush = async () => {
    while (chunks.length) await handle.writeBytes(chunks.shift()!);
  };
  let n = 0;
  const walk = async (dir: Directory, rel: string) => {
    for (const item of dir.list()) {
      const name = nameOfUri(item.uri);
      if (!name || name.startsWith('.')) continue;
      const path = rel ? `${rel}/${name}` : name;
      if (item instanceof Directory) {
        if (path === 'Import' || path === 'Backups') continue;
        await walk(item, path);
        continue;
      }
      const entry = new ZipPassThrough(`Kept/${path}`);
      zip.add(entry);
      entry.push(await new File(item.uri).bytes(), true);
      await flush();
      n++;
      onProgress?.(n);
      if (n % 5 === 0) await yieldUi(8);
    }
  };
  try {
    const root = t.findDir('');
    if (!root) throw new Error('Папка Kept не найдена');
    await walk(root, '');
    zip.end();
    await flush();
    if (failed) throw failed;
  } finally {
    handle.close();
  }
  log('info', `Бэкап собран: файлов ${n}`);
  console.log(`[vault] backup files=${n} in ${Date.now() - started} ms size=${out.size}`);
  return out.uri;
}

// ——— Импорт ———

export type ImportResult = { cards: number; saves: number; skipped: number };

/** Добавляет данные из архива. Что уже есть, не трогает. */
export async function importBackup(zipUri: string): Promise<ImportResult> {
  const raw = unzipSync(await new File(zipUri).bytes());
  // Пути внутри архива: «Kept/Cards/…» или сразу «Cards/…»
  const files = new Map<string, Uint8Array>();
  for (const [p, bytes] of Object.entries(raw)) {
    if (p.endsWith('/')) continue;
    const i = p.search(/(^|\/)(Cards|Saves|Chat|Settings)\//);
    if (i < 0) continue;
    files.set(p.slice(p[i] === '/' ? i + 1 : i), bytes);
  }
  const text = (b: Uint8Array) => new TextDecoder().decode(b);
  const d = db();
  const res: ImportResult = { cards: 0, saves: 0, skipped: 0 };

  // Категории и поля: только новые
  const addSettings = (name: string, list: string, insert: (x: Record<string, unknown>) => void) => {
    const b = files.get(`Settings/${name}`);
    if (!b) return;
    try {
      const j = JSON.parse(text(b));
      for (const x of Array.isArray(j?.[list]) ? j[list] : []) if (x && typeof x.id === 'string' && typeof x.label === 'string') insert(x);
    } catch (e) {
      log('warn', `Бэкап: не прочитан ${name}`, e);
    }
  };
  addSettings('fields.json', 'fields', (f) =>
    d.runSync(
      'INSERT OR IGNORE INTO fields(id, label, dtype, synonyms, hint, options, unit, display, builtin, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)',
      f.id as string, f.label as string, typeof f.dtype === 'string' ? f.dtype : 'string', JSON.stringify(Array.isArray(f.synonyms) ? f.synonyms : []),
      typeof f.hint === 'string' ? f.hint : null, Array.isArray(f.options) ? JSON.stringify(f.options) : null, typeof f.unit === 'string' ? f.unit : null,
      typeof f.display === 'string' ? f.display : null, nowIso(),
    ),
  );
  addSettings('categories.json', 'categories', (c) =>
    d.runSync(
      `INSERT OR IGNORE INTO card_types(id, label, plural, icon, color, parent, fields, has_place, builtin, created_at) VALUES (?,?,?,?,?,'card',?,?,0,?)`,
      c.id as string, c.label as string, typeof c.plural === 'string' ? c.plural : (c.label as string), typeof c.icon === 'string' ? c.icon : 'tag',
      typeof c.color === 'string' ? c.color : '#5E7A5A', JSON.stringify(Array.isArray(c.fields) ? c.fields : []), c.has_place ? 1 : 0, nowIso(),
    ),
  );
  invalidateTypes();
  invalidateFields();
  for (const [p, b] of files) {
    const m = /^Settings\/categories\/([^/]+\.md)$/i.exec(p);
    if (!m || m[1] === 'Основа.md') continue;
    try {
      const cf = parseCategory(text(b), m[1]);
      const k = cf.label.trim().toLowerCase();
      if (!allTypes().some((t) => t.label.toLowerCase() === k || t.plural.toLowerCase() === k)) applyCategory(cf, null);
    } catch (e) {
      log('warn', `Бэкап: категория не прочитана ${m[1]}`, e);
    }
  }

  // Сохранения: папка за папкой
  const saveDirs = new Map<string, Map<string, Uint8Array>>();
  for (const [p, b] of files) {
    const m = /^(Saves\/[^/]+\/[^/]+)\/([^/]+)$/.exec(p);
    if (!m) continue;
    if (!saveDirs.has(m[1])) saveDirs.set(m[1], new Map());
    saveDirs.get(m[1])!.set(m[2], b);
  }
  const moved = new Map<string, string>(); // путь в архиве → путь у нас
  for (const [rel, inside] of saveDirs) {
    const md = inside.get('text.md');
    if (!md) continue;
    try {
      const s = parseSave(text(md));
      const have = d.getFirstSync<{ dir: string | null }>('SELECT dir FROM originals WHERE id = ?', s.id);
      if (have) {
        if (have.dir) moved.set(rel, have.dir);
        res.skipped++;
        continue;
      }
      const parts = rel.split('/');
      const parent = new Directory(internalRoot(), parts[0], parts[1]);
      parent.create({ intermediates: true, idempotent: true });
      let name = parts[2];
      for (let i = 0; new Directory(parent, withSuffix(parts[2], i)).exists; i++) name = withSuffix(parts[2], i + 1);
      const dir = new Directory(parent, name);
      dir.create({ intermediates: true, idempotent: true });
      const newRel = `${parts[0]}/${parts[1]}/${name}`;
      const uris = new Map<string, string>();
      for (const [n, b] of inside) {
        const f = new File(dir, n);
        await f.write(b);
        uris.set(n, f.uri);
      }
      d.runSync(
        `INSERT INTO originals(id, kind, file_path, mime, text, url, note, note_audio_path, source_app, meta, captured_at, lat, lon, dir)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        s.id, s.kind, s.file ? uris.get(s.file) ?? null : null, s.mime, s.text, s.url, s.note, s.note_audio ? uris.get(s.note_audio) ?? null : null,
        s.source_app, s.meta ? JSON.stringify(s.meta) : null, s.captured_at, s.lat, s.lon, newRel,
      );
      moved.set(rel, newRel);
      res.saves++;
    } catch (e) {
      log('warn', `Бэкап: сохранение не прочитано ${rel}`, e);
    }
    await yieldUi(8);
  }

  // Карточки
  const resolve = (p: string) => {
    const m = /^(Saves\/[^/]+\/[^/]+)\/(.+)$/.exec(p);
    const dir = m ? moved.get(m[1]) : null;
    return m && dir ? new File(internalRoot(), ...dir.split('/'), m[2]).uri : null;
  };
  let i = 0;
  for (const [p, b] of files) {
    if (!/^Cards\/[^/]+\.md$/i.test(p)) continue;
    try {
      const cf = parseCard(text(b), p.slice(6));
      if (cf.id && d.getFirstSync('SELECT id FROM cards WHERE id = ?', cf.id)) {
        res.skipped++;
        continue;
      }
      if (cf.save) cf.save = moved.get(cf.save) ?? cf.save;
      await importCard(cf, resolve);
      res.cards++;
    } catch (e) {
      log('warn', `Бэкап: карточка не прочитана ${p}`, e);
    }
    if (++i % 5 === 0) await yieldUi(8);
  }

  // Чат: только новые сообщения
  for (const [p, b] of files) {
    if (!/^Chat\/\d{4}-\d{2}\.md$/.test(p)) continue;
    try {
      importChatRows(parseChat(text(b)), true);
    } catch (e) {
      log('warn', `Бэкап: чат не прочитан ${p}`, e);
    }
  }
  log('info', `Бэкап добавлен: карточек ${res.cards}, сохранений ${res.saves}, уже было ${res.skipped}`);
  notifyChange();
  scheduleMirror(500);
  return res;
}

// ——— Удалить всё ———

/** Стирает карточки, сохранения и чат — в приложении и в папке Kept. Настройки и агенты остаются. */
export async function wipeAll(): Promise<void> {
  pauseMirror(true);
  await mirrorIdle();
  try {
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    const d = db();
    d.withTransactionSync(() => {
      for (const table of ['cards', 'originals', 'ai_results', 'corrections', 'enrichments', 'reminders', 'cards_fts', 'chat']) d.runSync(`DELETE FROM ${table}`);
      d.runSync("DELETE FROM vault_state WHERE key LIKE 'card:%' OR key LIKE 'save:%' OR key LIKE 'chat:%'");
    });
    const t = Target.current();
    for (const name of ['Cards', 'Saves', 'Chat']) {
      try {
        t.findDir(name)?.delete();
      } catch (e) {
        log('warn', `Не удалена папка ${name}`, e);
      }
    }
    try {
      const saves = new Directory(internalRoot(), 'Saves');
      if (saves.exists) saves.delete();
      saves.create({ intermediates: true, idempotent: true });
    } catch {}
    log('info', 'Удалено всё: карточки, сохранения, чат');
  } finally {
    pauseMirror(false);
    notifyChange();
  }
}
