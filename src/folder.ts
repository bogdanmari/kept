// Папка Kept, которую видно в файловом менеджере телефона.
// Внутренняя папка приложения Android прячет от всех, поэтому человек один раз выбирает обычную папку
// (например «Документы/Kept»), и Kept складывает туда копии оригиналов и карточки в читаемом виде.
import { Directory, File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as SecureStore from 'expo-secure-store';
import { db } from './db';
import { log } from './db/log';

const KEY = 'kept_folder_uri';

export function savedFolder(): string | null {
  try {
    return SecureStore.getItem(KEY);
  } catch {
    return null;
  }
}

function listNames(dir: Directory): Set<string> {
  try {
    return new Set(dir.list().map((x) => decodeURIComponent(x.uri.replace(/\/$/, '').split(/%2F|\//).pop() ?? '')));
  } catch {
    return new Set();
  }
}

function child(dir: Directory, name: string): Directory {
  for (const item of dir.list()) {
    if (item instanceof Directory && decodeURIComponent(item.uri).replace(/\/$/, '').endsWith(`/${name}`)) return item;
  }
  return dir.createDirectory(name);
}

function copyTree(src: Directory, dst: Directory, counter: { n: number }) {
  if (!src.exists) return;
  const have = listNames(dst);
  for (const item of src.list()) {
    const name = decodeURIComponent(item.uri.replace(/\/$/, '').split('/').pop() ?? '');
    if (!name) continue;
    if (item instanceof Directory) copyTree(item, child(dst, name), counter);
    else if (!have.has(name)) {
      try {
        const f = item as File;
        const out = dst.createFile(name, null);
        out.write(f.bytesSync());
        counter.n++;
      } catch (e) {
        log('warn', `Файл не скопирован в папку Kept: ${name}`, e);
      }
    }
  }
}

/** Копирует новые оригиналы и пишет карточки в kept-cards.json. Возвращает, сколько файлов добавлено. */
export function syncFolder(dir: Directory): number {
  const counter = { n: 0 };
  copyTree(new Directory(Paths.document, 'originals'), child(dir, 'originals'), counter);
  copyTree(new Directory(Paths.document, 'card-photos'), child(dir, 'card-photos'), counter);
  const d = db();
  const data = {
    app: 'kept',
    exported_at: new Date().toISOString(),
    cards: d.getAllSync('SELECT * FROM cards'),
    card_types: d.getAllSync('SELECT * FROM card_types'),
    fields: d.getAllSync('SELECT * FROM fields'),
  };
  try {
    for (const item of dir.list()) {
      if (!(item instanceof Directory) && decodeURIComponent(item.uri).endsWith('kept-cards.json')) (item as File).delete();
    }
    dir.createFile('kept-cards.json', 'application/json').write(JSON.stringify(data, null, 1));
  } catch (e) {
    log('warn', 'Карточки не записаны в папку Kept', e);
  }
  return counter.n;
}

/** Открывает папку в файловом менеджере. */
async function openInFiles(treeUri: string) {
  const m = /\/tree\/([^/]+)/.exec(treeUri);
  const docUri = m ? `${treeUri.replace(/\/tree\/.*/, '')}/tree/${m[1]}/document/${m[1]}` : treeUri;
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: docUri, type: 'vnd.android.document/directory', flags: 1 });
  } catch {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: docUri, flags: 1 });
  }
}

/** «Открыть папку приложения»: при первом нажатии выбрать папку, потом обновить её и открыть. */
export async function openKeptFolder(): Promise<{ added: number; picked: boolean }> {
  let uri = savedFolder();
  let picked = false;
  let dir: Directory | null = null;
  if (uri) {
    try {
      dir = new Directory(uri);
      dir.list();
    } catch {
      dir = null;
    }
  }
  if (!dir) {
    dir = await Directory.pickDirectoryAsync();
    uri = dir.uri;
    picked = true;
    try {
      SecureStore.setItem(KEY, uri);
    } catch {}
  }
  const added = syncFolder(dir);
  try {
    await openInFiles(uri!);
  } catch (e) {
    log('warn', 'Не открылся файловый менеджер', e);
  }
  return { added, picked };
}
