// Папка Kept/Import: человек кидает туда файлы, Kept при открытии разбирает их как обычные сохранения
// (фото, голосовые, тексты), а zip-архив — как бэкап. Разобранные файлы из Import уходят.
import { File, Paths } from 'expo-file-system';
import { Alert } from 'react-native';
import { db } from '../db';
import { log } from '../db/log';
import { guessMime, saveCapture } from '../originals';
import { processQueue } from '../pipeline';
import { importBackup } from './backup';
import { parseCard } from './format';
import { clearIssue, setIssue } from './issues';
import { importCard } from './sync';
import { removeUri, Target, yieldUi, type Entry } from './target';

let running = false;

/** Все файлы Import, включая вложенные папки. */
function filesIn(t: Target, rel: string, out: (Entry & { rel: string })[] = []) {
  t.forget(rel);
  for (const e of t.list(rel).values()) {
    if (e.name.startsWith('.')) continue;
    if (e.dir) filesIn(t, `${rel}/${e.name}`, out);
    else out.push({ ...e, rel: `${rel}/${e.name}` });
  }
  return out;
}

export async function processImport(): Promise<void> {
  if (running) return;
  const t = Target.current();
  if (t.kind !== 'saf' || !t.findDir('Import')) return;
  running = true;
  let saved = 0;
  const bad: (Entry & { rel: string })[] = [];
  try {
    const files = filesIn(t, 'Import');
    if (!files.length) return;
    for (const f of files) {
      const ext = (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] ?? '').toLowerCase();
      const mime = guessMime(f.name);
      try {
        if (ext === 'zip') {
          const r = await importBackup(f.uri);
          saved += r.cards;
        } else if (mime.startsWith('image/') || mime.startsWith('audio/')) {
          // Копия во временную папку: файл из «Документов» Kept забирает себе, а оригинал из Import убирает
          const tmp = new File(Paths.cache, `import-${Date.now()}-${f.name}`);
          await tmp.write(await new File(f.uri).bytes());
          try {
            saveCapture({ files: [{ path: tmp.uri, mimeType: mime, fileName: f.name }], sourceApp: 'import' });
          } finally {
            try {
              tmp.delete();
            } catch {}
          }
          saved++;
        } else if (ext === 'md' || ext === 'txt' || ext === 'markdown') {
          const text = await new File(f.uri).text();
          let asCard = false;
          if (ext === 'md') {
            // Файл карточки Kept (например, перенесённый из другой папки) — берём как карточку
            try {
              const cf = parseCard(text, f.name);
              if (cf.id && !db().getFirstSync('SELECT id FROM cards WHERE id = ?', cf.id)) {
                await importCard(cf, () => null);
                asCard = true;
              } else if (cf.id) asCard = true; // такая карточка уже есть
            } catch {}
          }
          if (!asCard && text.trim()) saveCapture({ text, sourceApp: 'import' });
          saved++;
        } else {
          bad.push(f);
          continue;
        }
        removeUri(f.uri);
      } catch (e) {
        log('warn', `Не разобран файл из Import: ${f.rel}`, e);
        bad.push(f);
      }
      await yieldUi(30);
    }
    // Пустые папки внутри Import тоже убираем
    for (const e of t.list('Import').values()) if (e.dir) removeUri(e.uri);
    t.forget('Import');
    if (saved) {
      setIssue({ id: 'import-done', title: 'Импорт', text: `Kept забрал из папки Import: ${saved}. Записи разбираются.`, dismissable: true });
      void processQueue();
    }
    if (bad.length) {
      const names = bad.slice(0, 3).map((f) => `«${f.name}»`).join(', ') + (bad.length > 3 ? ` и ещё ${bad.length - 3}` : '');
      setIssue({
        id: 'import-bad',
        title: 'Не получилось импортировать',
        text: `${names}: Kept пока не умеет такие файлы. Понимает фото, голосовые, тексты (.md, .txt) и бэкап (.zip).`,
        actions: [
          {
            label: 'Удалить',
            danger: true,
            run: () =>
              Alert.alert('Удалить из Import?', names, [
                { text: 'Отмена', style: 'cancel' },
                {
                  text: 'Удалить',
                  style: 'destructive',
                  onPress: () => {
                    for (const f of bad) removeUri(f.uri);
                    clearIssue('import-bad');
                  },
                },
              ]),
          },
        ],
      });
    } else clearIssue('import-bad');
    console.log(`[vault] import saved=${saved} bad=${bad.length}`);
  } finally {
    running = false;
  }
}
