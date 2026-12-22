// «Поделиться» и «Спросить внешний ИИ»: карточка простым текстом.
import { Share } from 'react-native';
import { getCard, relatedGroups, type Card } from './cards';
import { isEmptyValue, isUnclear, valueText } from './fields';
import { getOriginal } from './originals';
import { getType, typeFields } from './types';

export const STORE_URL = 'https://play.google.com/store/apps/details?id=app.kept.proto';
const FOOTER = `Сохранено в Kept\n${STORE_URL}`;

/** Карточка текстом: название, категория, описание, заполненные поля, теги. */
export function cardText(card: Card): string {
  const t = getType(card.type);
  const lines = [card.title || 'Без названия', t.label];
  if (card.summary) lines.push('', card.summary);
  const rows: string[] = [];
  for (const f of typeFields(t)) {
    const v = card.props[f.key];
    if (isEmptyValue(v)) continue;
    const text = typeof v === 'string' && isUnclear(f, v) ? v : valueText(f, v);
    rows.push(f.dtype === 'checklist' || f.dtype === 'text' ? `${f.label}:\n${text}` : `${f.label}: ${text}`);
  }
  if (rows.length) lines.push('', ...rows);
  if (card.tags.length) lines.push('', card.tags.map((x) => `#${x.replace(/\s+/g, '_')}`).join(' '));
  return lines.join('\n');
}

export async function shareCard(id: string) {
  const card = getCard(id);
  if (!card) return;
  await Share.share({ message: `${cardText(card)}\n\n${FOOTER}` }).catch(() => {});
}

export type ExternalParts = { original: boolean; related: boolean };

/** Текст для внешнего ИИ: вопрос, карточка и по желанию оригинал и связанное. */
export function externalText(id: string, parts: ExternalParts): string {
  const card = getCard(id);
  if (!card) return '';
  const out = ['Вот запись из моей личной памяти (приложение Kept). Помоги мне с ней: что стоит знать, что посоветуешь, что сделать дальше?', '', cardText(card)];
  if (parts.original) {
    const o = getOriginal(card.original_id);
    const t = o ? [o.text, o.note, o.url].filter(Boolean).join('\n') : '';
    if (t) out.push('', 'Оригинал (как я это сохранил):', t);
  }
  if (parts.related) {
    const groups = relatedGroups(card, 4, 5);
    const seen = new Set<string>();
    const rel: string[] = [];
    for (const g of groups) for (const x of g.cards) if (!seen.has(x.id)) {
      seen.add(x.id);
      rel.push(`— ${x.title || 'Без названия'} (${getType(x.type).label}${g.filter ? `, связано: ${g.name}` : ''})${x.summary ? `: ${x.summary}` : ''}`);
    }
    if (rel.length) out.push('', 'Связанные записи:', ...rel.slice(0, 15));
  }
  return out.join('\n');
}

export function relatedCount(id: string): { n: number; reasons: string } {
  const card = getCard(id);
  if (!card) return { n: 0, reasons: '' };
  const groups = relatedGroups(card, 4, 5);
  const ids = new Set(groups.flatMap((g) => g.cards.map((x) => x.id)));
  return { n: Math.min(ids.size, 15), reasons: groups.filter((g) => g.filter).map((g) => g.name).join(', ') };
}
