import { db, nowIso } from './index';

export type LogLevel = 'info' | 'warn' | 'error' | 'ai';

export function log(level: LogLevel, message: string, details?: unknown) {
  let d: string | null = null;
  if (details !== undefined) {
    if (details instanceof Error) d = `${details.name}: ${details.message}\n${details.stack ?? ''}`;
    else if (typeof details === 'string') d = details;
    else {
      try {
        d = JSON.stringify(details, null, 2);
      } catch {
        d = String(details);
      }
    }
    if (d && d.length > 20000) d = d.slice(0, 20000) + '\n…(обрезано)';
  }
  try {
    db().runSync('INSERT INTO logs(level, message, details, created_at) VALUES (?,?,?,?)', level, message, d, nowIso());
    db().runSync('DELETE FROM logs WHERE id < (SELECT MAX(id) - 1000 FROM logs)');
  } catch (e) {
    console.warn('log failed', e);
  }
  if (level === 'error') console.warn(message, d);
}

export type LogRow = { id: number; level: LogLevel; message: string; details: string | null; created_at: string };

export function readLogs(limit = 300): LogRow[] {
  return db().getAllSync<LogRow>('SELECT * FROM logs ORDER BY id DESC LIMIT ?', limit);
}

export function clearLogs() {
  db().runSync('DELETE FROM logs');
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
