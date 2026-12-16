import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ShareIntent } from 'expo-share-intent';

export type Tab = 'want' | 'calendar' | 'map' | 'search';

export type Overlay =
  | { name: 'card'; id: string }
  | { name: 'capture'; share?: ShareIntent | null; voice?: boolean }
  | { name: 'settings' }
  | { name: 'journal' };

type Nav = {
  tab: Tab;
  setTab: (t: Tab) => void;
  stack: Overlay[];
  push: (o: Overlay) => void;
  pop: () => boolean;
  replaceTop: (o: Overlay) => void;
};

const Ctx = createContext<Nav | null>(null);

export function NavProvider({ children }: { children: ReactNode }) {
  const [tab, setTab] = useState<Tab>('want');
  const [stack, setStack] = useState<Overlay[]>([]);
  const push = useCallback((o: Overlay) => setStack((s) => [...s, o]), []);
  const pop = useCallback(() => {
    let popped = false;
    setStack((s) => {
      if (!s.length) return s;
      popped = true;
      return s.slice(0, -1);
    });
    return popped;
  }, []);
  const replaceTop = useCallback((o: Overlay) => setStack((s) => [...s.slice(0, -1), o]), []);
  const value = useMemo(() => ({ tab, setTab, stack, push, pop, replaceTop }), [tab, stack, push, pop, replaceTop]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNav(): Nav {
  const v = useContext(Ctx);
  if (!v) throw new Error('NavProvider missing');
  return v;
}
