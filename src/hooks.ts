import { useEffect, useState, useCallback } from 'react';
import { onChange } from './db';
import { log } from './db/log';

/** Перечитывает данные при любом изменении базы. */
export function useLive<T>(read: () => T, deps: unknown[] = []): T {
  const fn = useCallback(read, deps); // eslint-disable-line react-hooks/exhaustive-deps
  const [v, setV] = useState<T>(() => safe(fn));
  useEffect(() => {
    setV(safe(fn));
    return onChange(() => setV(safe(fn)));
  }, [fn]);
  return v;
}

function safe<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    log('error', 'Ошибка чтения данных', e);
    return undefined as T;
  }
}
