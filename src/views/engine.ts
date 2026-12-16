import type { Card } from '../cards';
import type { Filter, ViewConfig } from './configs';

export function getField(c: Card, field: string): unknown {
  if (field.startsWith('props.')) return c.props[field.slice(6)];
  return (c as unknown as Record<string, unknown>)[field];
}

const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

export function matches(c: Card, f: Filter): boolean {
  const v = getField(c, f.field);
  switch (f.op) {
    case 'eq':
      return v === f.value;
    case 'in':
      return f.value.includes(v);
    case 'exists':
      return !empty(v);
    case 'missing':
      return empty(v);
    case 'between': {
      if (typeof v !== 'string') return false;
      if (f.from && v < f.from) return false;
      if (f.to && v > f.to) return false;
      return true;
    }
  }
}

export function applyView(cards: Card[], view: ViewConfig, extra: Filter[] = []): Card[] {
  const filters = [...view.filter, ...extra];
  const out = cards.filter((c) => filters.every((f) => matches(c, f)));
  out.sort((a, b) => {
    for (const s of view.sort) {
      const av = getField(a, s.field) as string | number | null;
      const bv = getField(b, s.field) as string | number | null;
      if (av === bv) continue;
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      const r = av < bv ? -1 : 1;
      return s.dir === 'asc' ? r : -r;
    }
    return 0;
  });
  return out;
}

export function groupBy(cards: Card[], field: string): { key: string; items: Card[] }[] {
  const m = new Map<string, Card[]>();
  for (const c of cards) {
    const k = String(getField(c, field) ?? '');
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(c);
  }
  return [...m.entries()].map(([key, items]) => ({ key, items }));
}
