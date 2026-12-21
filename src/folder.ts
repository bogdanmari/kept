// Папка «Документы/Kept», которую видно в файловом менеджере телефона.
// Внутреннюю папку приложения Android прячет и стирает при удалении приложения, поэтому при первом запуске
// человек один раз разрешает доступ к «Документам». Kept создаёт там папку Kept и держит в ней все данные:
// Saves (оригиналы), Cards (карточки), Chat, Settings. Запись идёт понемногу в фоне (src/vault/mirror.ts).
import { Directory } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import * as SecureStore from 'expo-secure-store';
import { log } from './db/log';
import { db } from './db';
import { nameOfUri, savedFolder, setSavedFolder, Target } from './vault/target';
import { runMirror, scheduleMirror } from './vault/mirror';
import { folderCardCount, rebuildFromFolder } from './vault/sync';
import { Alert } from 'react-native';

export { savedFolder };

const ASKED = 'kept_folder_asked';
/** Системный выбор папки сразу открывается в «Документах». */
const DOCUMENTS_URI = 'content://com.android.externalstorage.documents/document/primary%3ADocuments';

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

function findChild(dir: Directory, name: string): Directory | null {
  try {
    for (const item of dir.list()) if (item instanceof Directory && nameOfUri(item.uri) === name) return item;
  } catch {}
  return null;
}

/**
 * Один раз: системный выбор открывается в «Документах», внутри выбранной папки создаётся «Kept».
 * Возвращает, сколько карточек уже лежит в выбранной папке (тогда стоит предложить восстановить из неё).
 */
export async function connectFolder(): Promise<{ existingCards: number; appCards: number }> {
  setFolderAsked();
  const picked = await Directory.pickDirectoryAsync(DOCUMENTS_URI);
  const dir = nameOfUri(picked.uri).toLowerCase() === 'kept' ? picked : findChild(picked, 'Kept') ?? picked.createDirectory('Kept');
  setSavedFolder(dir.uri);
  const existingCards = folderCardCount(new Target(dir, 'saf'));
  const appCards = db().getFirstSync<{ n: number }>('SELECT COUNT(*) n FROM cards')?.n ?? 0;
  if (!existingCards) scheduleMirror(500);
  return { existingCards, appCards };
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

/** «Открыть папку»: дописываем, что не успели, и открываем. */
export async function openKeptFolder(): Promise<void> {
  const t = Target.current();
  if (t.kind !== 'saf') throw new Error('Папка не подключена');
  void runMirror();
  try {
    await openInFiles(savedFolder()!);
  } catch (e) {
    log('warn', 'Не открылся файловый менеджер', e);
    throw e;
  }
}

/** Подключение папки. Если в ней уже есть карточки Kept — собираем приложение из неё (папка главная). */
export async function pickFolder(): Promise<void> {
  try {
    const r = await connectFolder();
    if (!r.existingCards) return;
    if (!r.appCards) {
      await rebuildFromFolder();
      return;
    }
    Alert.alert(
      'В папке уже есть Kept',
      `Там ${r.existingCards} карточек. Взять всё из папки? То, что сейчас в приложении, заменится тем, что в папке.`,
      [
        { text: 'Не подключать', style: 'cancel', onPress: () => setSavedFolder(null) },
        { text: 'Взять из папки', onPress: () => void rebuildFromFolder().catch((e) => log('error', 'Не собралось из папки', e)) },
      ],
    );
  } catch (e) {
    log('warn', 'Папка Kept не подключена', e);
  }
}

