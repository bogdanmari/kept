// Куда пишется папка Kept: в «Документы/Kept» (если человек разрешил доступ) или во внутреннюю папку приложения.
// Все тяжёлые операции (запись, чтение, копирование) асинхронные; синхронны только короткие вызовы
// «создать файл/папку», «удалить». Списки папок читаются редко и запоминаются.
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { withSuffix } from './format';

const KEY = 'kept_folder_uri';

/** Внутренняя папка Kept: здесь всегда лежат рабочие копии оригиналов (Saves). */
export function internalRoot(): Directory {
  const d = new Directory(Paths.document, 'Kept');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

let rootUri: string | null = null;
export function internalUri(): string {
  if (!rootUri) rootUri = internalRoot().uri.replace(/\/?$/, '/');
  return rootUri;
}

/** Путь внутри Kept («Saves/2026-12/…/photo.jpg») для файла из внутренней папки, иначе null. */
export function relOf(uri: string | null | undefined): string | null {
  if (!uri) return null;
  const root = internalUri();
  return uri.startsWith(root) ? decodeURIComponent(uri.slice(root.length)) : null;
}

export function savedFolder(): string | null {
  try {
    return SecureStore.getItem(KEY);
  } catch {
    return null;
  }
}

export function setSavedFolder(uri: string | null) {
  try {
    if (uri) SecureStore.setItem(KEY, uri);
    else void SecureStore.deleteItemAsync(KEY);
  } catch {}
}

/** Имя файла или папки из адреса (и file://, и content:// документов). */
export function nameOfUri(uri: string): string {
  const u = decodeURIComponent(uri.replace(/\/$/, ''));
  return u.split(/[/:]/).pop() ?? '';
}

export const yieldUi = (ms = 16) => new Promise<void>((r) => setTimeout(r, ms));

export type Entry = { name: string; uri: string; dir: boolean };

export class Target {
  readonly kind: 'saf' | 'internal';
  readonly id: string;
  private root: Directory;
  private dirs = new Map<string, Directory>();
  private listing = new Map<string, Map<string, Entry>>();

  constructor(root: Directory, kind: 'saf' | 'internal') {
    this.root = root;
    this.kind = kind;
    this.id = `${kind}:${root.uri}`;
  }

  /** Подключённая папка, если доступ к ней ещё есть, иначе внутренняя. */
  static current(): Target {
    const uri = savedFolder();
    if (uri) {
      try {
        const d = new Directory(uri);
        if (d.exists) return new Target(d, 'saf');
      } catch {}
    }
    return new Target(internalRoot(), 'internal');
  }

  /** Содержимое папки (по пути внутри Kept). Читается один раз и запоминается. */
  list(rel: string): Map<string, Entry> {
    const have = this.listing.get(rel);
    if (have) return have;
    const m = new Map<string, Entry>();
    const d = rel ? this.findDir(rel) : this.root;
    if (d) {
      try {
        for (const item of d.list()) {
          const name = nameOfUri(item.uri);
          if (name) m.set(name, { name, uri: item.uri, dir: item instanceof Directory });
        }
      } catch {}
    }
    this.listing.set(rel, m);
    return m;
  }

  forget(rel: string) {
    this.listing.delete(rel);
  }

  /** Папка по пути внутри Kept, без создания. */
  findDir(rel: string): Directory | null {
    if (!rel) return this.root;
    const cached = this.dirs.get(rel);
    if (cached) return cached;
    const parts = rel.split('/');
    const parent = parts.slice(0, -1).join('/');
    const e = this.list(parent).get(parts[parts.length - 1]);
    if (!e || !e.dir) return null;
    const d = new Directory(e.uri);
    this.dirs.set(rel, d);
    return d;
  }

  /** Папка по пути внутри Kept; недостающие создаются. */
  dir(rel: string): Directory {
    const found = this.findDir(rel);
    if (found) return found;
    const parts = rel.split('/');
    const parentRel = parts.slice(0, -1).join('/');
    const parent = this.dir(parentRel);
    const name = parts[parts.length - 1];
    const d = this.kind === 'internal' ? (() => {
      const x = new Directory(parent, name);
      x.create({ intermediates: true, idempotent: true });
      return x;
    })() : parent.createDirectory(name);
    this.dirs.set(rel, d);
    this.list(parentRel).set(name, { name, uri: d.uri, dir: true });
    return d;
  }

  /** Новая папка с уникальным именем («… (1)», если такая уже есть). Возвращает имя и адрес. */
  newDir(parentRel: string, name: string): { name: string; uri: string } {
    const parent = this.dir(parentRel);
    if (this.kind === 'saf') {
      const d = parent.createDirectory(name);
      const real = nameOfUri(d.uri) || name;
      this.dirs.set(`${parentRel}/${real}`, d);
      return { name: real, uri: d.uri };
    }
    for (let i = 0; i < 1000; i++) {
      const n = withSuffix(name, i);
      const d = new Directory(parent, n);
      if (!d.exists) {
        d.create({ intermediates: true, idempotent: true });
        this.dirs.set(`${parentRel}/${n}`, d);
        return { name: n, uri: d.uri };
      }
    }
    throw new Error('Не удалось создать папку');
  }

  /** Новый файл с уникальным именем в папке (по адресу папки или пути внутри Kept). */
  private newFile(parent: Directory, name: string, mime: string): File {
    if (this.kind === 'saf') return parent.createFile(name, mime);
    for (let i = 0; i < 1000; i++) {
      const f = new File(parent, withSuffix(name, i));
      if (!f.exists) {
        f.create();
        return f;
      }
    }
    throw new Error('Не удалось создать файл');
  }

  private parentOf(where: string): Directory {
    return where.includes('://') ? new Directory(where) : this.dir(where);
  }

  /**
   * Пишет текстовый файл. Старый файл (oldUri) удаляется: Android не всегда обрезает файл при перезаписи,
   * поэтому пишем заново. Внутри приложения файл с тем же именем просто перезаписывается.
   */
  async writeText(where: string, name: string, text: string, oldUri?: string | null, mime = 'text/markdown'): Promise<{ name: string; uri: string; mtime: number | null; size: number | null }> {
    const parent = this.parentOf(where);
    let f: File | null = null;
    if (oldUri) {
      if (this.kind === 'internal' && nameOfUri(oldUri) === name) f = new File(oldUri);
      else removeUri(oldUri);
    }
    if (!f) f = this.newFile(parent, name, mime);
    await f.write(text);
    const p = printOf(f.uri);
    return { name: nameOfUri(f.uri) || name, uri: f.uri, mtime: p.mtime, size: p.size };
  }

  /** Переносит файл (или все файлы папки) в другую папку Kept: копия + удаление. Возвращает, сколько файлов перенесено. */
  async moveInto(destRel: string, srcUri: string, name: string, isDir: boolean): Promise<number> {
    if (isDir) {
      let n = 0;
      for (const item of new Directory(srcUri).list()) {
        n += await this.moveInto(destRel, item.uri, nameOfUri(item.uri), item instanceof Directory);
        await yieldUi();
      }
      removeUri(srcUri);
      return n;
    }
    const out = this.newFile(this.dir(destRel), name, 'application/octet-stream');
    await out.write(await new File(srcUri).bytes());
    removeUri(srcUri);
    this.forget(destRel);
    return 1;
  }

  /** Копирует файл (например фото оригинала) в папку. Тот же файл внутри приложения не копируется. */
  async copyFile(where: string, name: string, srcUri: string, mime: string): Promise<string> {
    const parent = this.parentOf(where);
    if (this.kind === 'internal') {
      const target = new File(parent, name);
      if (target.uri === srcUri || target.exists) return target.uri;
      await new File(srcUri).copy(target);
      return target.uri;
    }
    const out = this.newFile(parent, name, mime);
    await out.write(await new File(srcUri).bytes());
    return out.uri;
  }
}

export function removeUri(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) {
      f.delete();
      return;
    }
  } catch {}
  try {
    const d = new Directory(uri);
    if (d.exists) d.delete();
  } catch {}
}

export function mtimeOf(uri: string): number | null {
  try {
    return new File(uri).modificationTime ?? null;
  } catch {
    return null;
  }
}

/** «Отпечаток» файла: время изменения и размер. Дёшево, файл не читается. */
export function printOf(uri: string): { mtime: number | null; size: number | null } {
  try {
    const f = new File(uri);
    return { mtime: f.modificationTime ?? null, size: typeof f.size === 'number' ? f.size : null };
  } catch {
    return { mtime: null, size: null };
  }
}

export function existsUri(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

export async function readText(uri: string): Promise<string> {
  return new File(uri).text();
}
