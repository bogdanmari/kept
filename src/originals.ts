import { Directory, File } from 'expo-file-system';
import { db, notifyChange, nowIso } from './db';
import { ulid } from './lib/ids';
import { log } from './db/log';
import { monthName, stampName, withSuffix } from './vault/format';
import { internalRoot } from './vault/target';

export type OriginalKind = 'link' | 'text' | 'photo' | 'audio';

export type Original = {
  id: string;
  kind: OriginalKind;
  file_path: string | null;
  mime: string | null;
  text: string | null;
  url: string | null;
  note: string | null;
  note_audio_path: string | null;
  source_app: string | null;
  meta: string | null;
  captured_at: string;
  lat: number | null;
  lon: number | null;
  dir: string | null;
};

export type SharedFile = { path: string; mimeType?: string | null; fileName?: string | null };

export type CaptureInput = {
  text?: string | null;
  url?: string | null;
  note?: string | null;
  noteAudioUri?: string | null;
  files?: SharedFile[];
  sourceApp?: string | null;
  meta?: Record<string, unknown> | null;
  coords?: { lat: number; lon: number } | null;
};

const URL_RE = /https?:\/\/[^\s<>"']+/i;

export function extractUrl(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = URL_RE.exec(text);
  return m ? m[0].replace(/[).,;!?]+$/, '') : null;
}

/** Папка сохранения внутри Kept: Saves/2026-12/«2026-12-21 10-15-03» (при совпадении « (1)»). */
export function newSaveDir(iso: string): { dir: Directory; rel: string } {
  const month = monthName(iso);
  const parent = new Directory(internalRoot(), 'Saves', month);
  parent.create({ intermediates: true, idempotent: true });
  const base = stampName(iso);
  for (let i = 0; ; i++) {
    const name = withSuffix(base, i);
    const d = new Directory(parent, name);
    if (!d.exists) {
      d.create({ intermediates: true, idempotent: true });
      return { dir: d, rel: `Saves/${month}/${name}` };
    }
  }
}

function extFrom(name: string | null | undefined, mime: string | null | undefined): string {
  const m = name ? /\.([a-z0-9]{1,5})$/i.exec(name) : null;
  if (m) return m[1].toLowerCase();
  if (!mime) return 'bin';
  const map: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif',
    'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac',
    'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/amr': 'amr', 'audio/3gpp': '3gp', 'audio/flac': 'flac',
  };
  return map[mime] ?? 'bin';
}

export function guessMime(path: string, given?: string | null): string {
  if (given && given !== 'application/octet-stream') return given;
  const ext = (/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? '').toLowerCase();
  const map: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', gif: 'image/gif',
    ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac',
    wav: 'audio/wav', amr: 'audio/amr', '3gp': 'audio/3gpp', flac: 'audio/flac',
  };
  return map[ext] ?? given ?? 'application/octet-stream';
}

function copyInto(dir: Directory, src: string, name: string): string {
  const target = new File(dir, name);
  const source = new File(src);
  source.copySync(target);
  return target.uri;
}

/** Сохраняет оригиналы (слой 1) и создаёт карточки в состоянии pending. Возвращает id карточек. */
export function saveCapture(input: CaptureInput): string[] {
  const now = nowIso();
  const note = input.note?.trim() || null;

  const files = input.files ?? [];
  const toProcess: { id: string; dir: Directory; rel: string; file?: SharedFile; kind: OriginalKind }[] = [];

  for (const f of files) {
    const mime = guessMime(f.fileName || f.path, f.mimeType);
    const kind: OriginalKind | null = mime.startsWith('image/') ? 'photo' : mime.startsWith('audio/') || mime === 'application/ogg' ? 'audio' : null;
    if (!kind) {
      log('warn', `Неизвестный тип файла: ${mime}`, f);
      continue;
    }
    const id = ulid();
    toProcess.push({ id, ...newSaveDir(now), file: f, kind });
  }

  let text = input.text?.trim() || null;
  let url = input.url?.trim() || extractUrl(text);
  if (text && url && text === url) text = null;

  if (toProcess.length === 0 && !text && !url && !note && !input.noteAudioUri) {
    throw new Error('Нечего сохранять');
  }

  if (toProcess.length === 0) {
    const id = ulid();
    toProcess.push({ id, ...newSaveDir(now), kind: url ? 'link' : 'text' });
  }

  const cardIds: string[] = [];
  const d = db();
  for (const p of toProcess) {
    let filePath: string | null = null;
    let mime: string | null = null;
    if (p.file) {
      mime = guessMime(p.file.fileName || p.file.path, p.file.mimeType);
      try {
        filePath = copyInto(p.dir, p.file.path, `${p.kind === 'photo' ? 'photo' : 'voice'}.${extFrom(p.file.fileName || p.file.path, mime)}`);
      } catch (e) {
        log('error', 'Не удалось скопировать файл оригинала', e);
        continue;
      }
    }
    let noteAudio: string | null = null;
    if (input.noteAudioUri) {
      try {
        noteAudio = copyInto(p.dir, input.noteAudioUri, 'note.m4a');
      } catch (e) {
        log('error', 'Не удалось сохранить голосовую фразу', e);
      }
    }
    const source = { text: p.file ? null : text, url: p.file ? null : url, source_app: input.sourceApp ?? null };
    d.runSync(
      `INSERT INTO originals(id, kind, file_path, mime, text, url, note, note_audio_path, source_app, meta, captured_at, lat, lon, dir)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      p.id, p.kind, filePath, mime, source.text, source.url, note, noteAudio, source.source_app,
      input.meta ? JSON.stringify(input.meta) : null, now, input.coords?.lat ?? null, input.coords?.lon ?? null, p.rel,
    );
    const cardId = ulid();
    const title = (source.text || source.url || note || (p.kind === 'photo' ? 'Фото' : p.kind === 'audio' ? 'Голосовое' : 'Запись')).slice(0, 120);
    d.runSync(
      `INSERT INTO cards(id, original_id, type, title, state, created_at, updated_at) VALUES (?,?,?,?, 'pending', ?, ?)`,
      cardId, p.id, null, title, now, now,
    );
    cardIds.push(cardId);
  }
  notifyChange();
  log('info', `Сохранено записей: ${cardIds.length}`);
  return cardIds;
}

export function getOriginal(id: string): Original | null {
  return db().getFirstSync<Original>('SELECT * FROM originals WHERE id = ?', id);
}

/** Папка сохранения (создаётся, если её ещё нет, например у карточки «вручную»). Папка Kept потом допишет её заново. */
export function saveDirOf(originalId: string): Directory {
  const o = getOriginal(originalId);
  if (o?.dir) {
    const d = new Directory(internalRoot(), ...o.dir.split('/'));
    d.create({ intermediates: true, idempotent: true });
    return d;
  }
  const { dir, rel } = newSaveDir(o?.captured_at ?? nowIso());
  db().runSync('UPDATE originals SET dir = ? WHERE id = ?', rel, originalId);
  return dir;
}

/** Сохранение изменилось (добавили фото карточки): папка Kept перепишет его. */
export function touchSave(originalId: string) {
  db().runSync("UPDATE vault_state SET sig = 'dirty' WHERE key = ?", `save:${originalId}`);
}
