// Действия над полями категории из «Настроить карточку»: смена типа данных (3 разрешённые группы), похожие и убранные поля.
import { assembleCard } from './cards';
import { db, notifyChange, nowIso } from './db';
import { allFields, getField, valueText, type DataType, type FieldDef } from './fields';
import { ulid } from './lib/ids';
import { getType, typeFields, updateTypeFields, type ResolvedField } from './types';
import { decodeDate, decodeNumber, defaultDisplay, encodeDuration, encodeMoney, encodeNumber, fromInput, isValid, TYPES } from './values';

/** Вопрос, который задаём один раз на всё поле (Число → Рейтинг / Деньги / Длительность). */
export type Question = { title: string; options: { label: string; value: string }[] };

export type Conversion = { to: DataType; group: 'lossless' | 'question' | 'recognize'; question?: Question };

const RECOGNIZE: DataType[] = ['date', 'place', 'person', 'link', 'number', 'money', 'checklist'];

/** Куда можно сменить тип поля в MVP. С потерями (Период → Дата, Несколько → Один, Деньги → Число) не предлагаем. */
export function conversionsFor(from: DataType): Conversion[] {
  const out: Conversion[] = [];
  if (from !== 'text') out.push({ to: 'text', group: 'lossless' });
  if (from === 'date') out.push({ to: 'period', group: 'lossless' });
  if (from === 'one_of') out.push({ to: 'many_of', group: 'lossless' });
  if (from === 'number') {
    out.push({ to: 'rating', group: 'question', question: { title: 'Из скольки оценка?', options: [{ label: 'Из 5', value: '5' }, { label: 'Из 10', value: '10' }, { label: 'Из 100', value: '100' }] } });
    out.push({ to: 'money', group: 'question', question: { title: 'В какой валюте?', options: ['RUB', 'USD', 'EUR', 'GEL'].map((x) => ({ label: x, value: x })).concat([{ label: 'Не знаю', value: '' }]) } });
    out.push({ to: 'duration', group: 'question', question: { title: 'Это минуты или часы?', options: [{ label: 'Минуты', value: 'min' }, { label: 'Часы', value: 'h' }] } });
  }
  if (from === 'text' || from === 'string') for (const t of RECOGNIZE) if (t !== from) out.push({ to: t, group: 'recognize' });
  return out;
}

export const typeLabel = (t: DataType) => TYPES[t].label;

/** Одно значение в новый тип. null — не понял (значение остаётся как было и показывается с пометкой). */
export function convertValue(f: ResolvedField, v: string, conv: Conversion, answer: string | null): string | null {
  const ctx = { options: f.options, unit: f.unit };
  switch (conv.group) {
    case 'lossless':
      if (conv.to === 'text') return f.dtype === 'checklist' || f.dtype === 'string' ? v : valueText(f, v);
      if (conv.to === 'period') return decodeDate(v) ? `${v}/` : null;
      if (conv.to === 'many_of') return v;
      return null;
    case 'question': {
      const n = decodeNumber(v);
      if (n === null) return null;
      if (conv.to === 'rating') {
        const scale = Number(answer) || 5;
        return encodeNumber(Math.max(0, Math.min(1, n / scale)));
      }
      if (conv.to === 'money') return encodeMoney({ amount: n, currency: answer || null });
      if (conv.to === 'duration') return encodeDuration(Math.round(n * (answer === 'h' ? 3600 : 60)));
      return null;
    }
    case 'recognize': {
      const out = fromInput(conv.to, v, ctx);
      return out !== null && isValid(conv.to, out, ctx) ? out : null;
    }
  }
}

export type ConvertResult = { total: number; done: number; unclear: number; undo: () => void };

/** Меняет тип поля во всей категории: вид поля → вид нового типа, значения переводятся. Возвращает итог и «Отменить». */
export function convertField(typeId: string, key: string, conv: Conversion, answer: string | null): ConvertResult {
  const t = getType(typeId);
  const f = typeFields(t).find((x) => x.key === key);
  if (!f) throw new Error('Поле не найдено');
  const d = db();
  const rows = d.getAllSync<{ id: string; props: string | null }>('SELECT id, props FROM cards WHERE type = ?', typeId);
  const before: [string, string][] = [];
  let done = 0;
  let unclear = 0;
  const now = nowIso();
  d.withTransactionSync(() => {
    for (const r of rows) {
      let props: Record<string, unknown> = {};
      try {
        props = JSON.parse(r.props || '{}') ?? {};
      } catch {}
      const v = props[key];
      if (typeof v !== 'string' || !v.trim()) continue;
      const out = convertValue(f, v, conv, answer);
      if (out === null) {
        unclear++;
        continue;
      }
      before.push([r.id, v]);
      if (out !== v) d.runSync('INSERT INTO corrections(id, card_id, field, value, created_at) VALUES (?,?,?,?,?)', ulid(), r.id, `props.${key}`, JSON.stringify(out), now);
      done++;
    }
  });
  const prevDisplay = f.display;
  updateTypeFields(typeId, t.fields.map((x) => (x.key === key ? { ...x, display: defaultDisplay(conv.to) } : x)));
  for (const [id] of before) assembleCard(id);
  notifyChange();
  const undo = () => {
    const at = nowIso();
    d.withTransactionSync(() => {
      for (const [id, v] of before) d.runSync('INSERT INTO corrections(id, card_id, field, value, created_at) VALUES (?,?,?,?,?)', ulid(), id, `props.${key}`, JSON.stringify(v), at);
    });
    updateTypeFields(typeId, getType(typeId).fields.map((x) => (x.key === key ? { ...x, display: prevDisplay } : x)));
    for (const [id] of before) assembleCard(id);
    notifyChange();
  };
  return { total: done + unclear, done, unclear, undo };
}

const low = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е');

/** Похожие поля, которые уже есть в словаре (по названию и синонимам). */
export function similarFields(q: string, exclude: string[]): FieldDef[] {
  const k = low(q);
  if (k.length < 2) return [];
  return allFields()
    .filter((f) => !exclude.includes(f.id))
    .filter((f) => [f.label, ...f.synonyms].some((w) => low(w).includes(k) || (low(w).length > 2 && k.includes(low(w)))))
    .slice(0, 5);
}

/** Поля, которые убрали из категории, но значения у карточек остались: их можно вернуть. */
export function removedFields(typeId: string): { key: string; label: string; count: number }[] {
  const t = getType(typeId);
  const inCat = new Set(t.fields.map((f) => f.key));
  const counts = new Map<string, number>();
  for (const r of db().getAllSync<{ props: string | null }>('SELECT props FROM cards WHERE type = ?', typeId)) {
    try {
      for (const [k, v] of Object.entries(JSON.parse(r.props || '{}') as Record<string, unknown>)) {
        if (inCat.has(k) || k.startsWith('__') || v === null || v === '' || !getField(k)) continue;
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
    } catch {}
  }
  return [...counts.entries()].map(([key, count]) => ({ key, label: getField(key)!.label, count })).sort((a, b) => b.count - a.count);
}
