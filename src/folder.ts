// Папка «Документы/Kept», которую видно в файловом менеджере телефона.
// Внутреннюю папку приложения Android прячет от всех и стирает при удалении приложения. Поэтому при первом
// запуске человек один раз разрешает доступ к «Документам», Kept создаёт там папку Kept и сам кладёт туда
// копии оригиналов и карточки в читаемом виде после каждого сохранения.
import { Directory, File, Paths } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as SecureStore from 'expo-secure-store';
import { db } from './db';
import { log } from './db/log';

const KEY = 'kept_folder_uri';
const ASKED = 'kept_folder_asked';
/** Системный выбор папки сразу открывается в «Документах». */
const DOCUMENTS_URI = 'content://com.android.externalstorage.documents/document/primary%3ADocuments';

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
  const docUri = treeUri.includes('/document/') ? treeUri : m ? `${treeUri.replace(/\/tree\/.*/, '')}/tree/${m[1]}/document/${m[1]}` : treeUri;
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: docUri, type: 'vnd.android.document/directory', flags: 1 });
  } catch {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: docUri, flags: 1 });
  }
}

function nameOf(uri: string): string {
  return decodeURIComponent(uri.replace(/\/$/, '')).split(/[/:]/).pop() ?? '';
}

function openSaved(): Directory | null {
  const uri = savedFolder();
  if (!uri) return null;
  try {
    const dir = new Directory(uri);
    dir.list();
    return dir;
  } catch {
    return null;
  }
}

export function folderAsked(): boolean {
  try {
    return !!SecureStore.getItem(ASKED) || !!savedFolder();
  } catch {
    return true;
  }
}

export function setFolderAsked() {
  try {
    SecureStore.setItem(ASKED, '1');
  } catch {}
}

/** Один раз: системный выбор открывается в «Документах», внутри выбранной папки создаётся «Kept». */
export async function setupFolder(): Promise<Directory | null> {
  try {
    SecureStore.setItem(ASKED, '1');
  } catch {}
  const picked = await Directory.pickDirectoryAsync(DOCUMENTS_URI);
  const dir = nameOf(picked.uri).toLowerCase() === 'kept' ? picked : child(picked, 'Kept');
  try {
    SecureStore.setItem(KEY, dir.uri);
  } catch {}
  syncFolder(dir);
  return dir;
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** После сохранения: через пару секунд докладываем новое в папку, если она подключена. */
export function syncFolderSoon() {
  if (!savedFolder()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const dir = openSaved();
    if (!dir) return;
    try {
      syncFolder(dir);
    } catch (e) {
      log('warn', 'Папка Kept не обновилась', e);
    }
  }, 3000);
}

/** «Открыть папку приложения»: папка уже подключена при первом запуске, просто обновляем и открываем. */
export async function openKeptFolder(): Promise<{ added: number; picked: boolean }> {
  let dir = openSaved();
  let picked = false;
  if (!dir) {
    dir = await setupFolder();
    picked = true;
  }
  if (!dir) return { added: 0, picked };
  const added = syncFolder(dir);
  try {
    await openInFiles(dir.uri);
  } catch (e) {
    log('warn', 'Не открылся файловый менеджер', e);
  }
  return { added, picked };
}
