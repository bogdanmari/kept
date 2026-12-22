import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ShareIntent } from 'expo-share-intent';
import type { ChatContext } from './chat';
import type { SharedFile } from './originals';

export type Space = 'favorite' | 'calendar' | 'map' | 'gallery' | 'people' | 'checklists' | 'archive' | 'hidden' | 'trash';

export type Overlay = { k?: number; leaving?: boolean } & (
  | { name: 'card'; id: string; draft?: boolean }
  | { name: 'capture'; share?: ShareIntent | null; voice?: boolean }
  | { name: 'space'; space: Space }
  | { name: 'pickLocation'; cardId: string; field: string }
  | { name: 'settings' }
  | { name: 'help' }
  | { name: 'journal' }
  | { name: 'photo'; cardId: string }
  | { name: 'cardSetup'; typeId: string }
  | { name: 'ask' }
  | { name: 'search'; filter?: string | null }
  | { name: 'chat'; context?: ChatContext | null; focusId?: string | null; prefill?: { text?: string | null; files?: SharedFile[] } | null }
);

let seq = 0;
const withKey = (o: Overlay): Overlay => ({ ...o, k: ++seq });

type Nav = {
  stack: Overlay[];
  push: (o: Overlay) => void;
  pop: () => void;
  /** Заменяет верхний экран, если он того же вида, иначе кладёт новый. */
  replaceTop: (o: Overlay) => void;
};

const Ctx = createContext<Nav | null>(null);

export function NavProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Overlay[]>([]);
  const push = useCallback((o: Overlay) => {
    console.log('[nav] push', o.name); // видно в журнале Android (logcat), помогает ловить «зависания»
    setStack((s) => [...s, withKey(o)]);
  }, []);
    // Уходящий экран ещё ~200 мс доигрывает анимацию, потом убирается
  const pop = useCallback(() => {
    console.log('[nav] pop');
    setStack((s) => {
      const i = s.map((o) => !o.leaving).lastIndexOf(true);
      if (i < 0) return s;
      const k = s[i].k;
      setTimeout(() => setStack((cur) => cur.filter((o) => o.k !== k)), 200);
      return s.map((o, j) => (j === i ? { ...o, leaving: true } : o));
    });
  }, []);
  const replaceTop = useCallback(
    (o: Overlay) =>
      setStack((s) => (s.length && s[s.length - 1].name === o.name && !s[s.length - 1].leaving ? [...s.slice(0, -1), withKey(o)] : [...s, withKey(o)])),
    [],
  );
  const value = useMemo(() => ({ stack, push, pop, replaceTop }), [stack, push, pop, replaceTop]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNav(): Nav {
  const v = useContext(Ctx);
  if (!v) throw new Error('NavProvider missing');
  return v;
}
