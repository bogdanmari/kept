import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ShareIntent } from 'expo-share-intent';

export type Space = 'want' | 'calendar' | 'map' | 'archive';

export type Overlay =
  | { name: 'card'; id: string }
  | { name: 'capture'; share?: ShareIntent | null; voice?: boolean }
  | { name: 'space'; space: Space }
  | { name: 'pickLocation'; cardId: string }
  | { name: 'settings' }
  | { name: 'journal' };

type Nav = {
  stack: Overlay[];
  push: (o: Overlay) => void;
  pop: () => void;
};

const Ctx = createContext<Nav | null>(null);

export function NavProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Overlay[]>([]);
  const push = useCallback((o: Overlay) => setStack((s) => [...s, o]), []);
  const pop = useCallback(() => setStack((s) => (s.length ? s.slice(0, -1) : s)), []);
  const value = useMemo(() => ({ stack, push, pop }), [stack, push, pop]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNav(): Nav {
  const v = useContext(Ctx);
  if (!v) throw new Error('NavProvider missing');
  return v;
}
