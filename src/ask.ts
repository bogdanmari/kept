import { File } from 'expo-file-system';
import { ASK, cardLine } from './ai/ask';
import type { AiPart } from './ai/provider';
import { allCards, getCard, searchCards, type Card } from './cards';
import { log } from './db/log';
import { todayContext } from './lib/dates';
import { provider } from './pipeline';
import { allTypes } from './types';

export type QA = { question: string; answer: string; cardIds: string[] };

const MAX_CARDS = 300;

/** Вопрос к своим карточкам: один запрос к ИИ. Голос + короткий список карточек. */
export async function askMemory(input: { audioUri?: string | null; text?: string | null }, history: QA[]): Promise<QA & { cards: Card[] }> {
  let cards = allCards(true).sort((a, b) => Number(!!a.archived_at) - Number(!!b.archived_at));
  if (cards.length > MAX_CARDS && input.text) {
    const found = searchCards(input.text, { archived: null, types: [], period: 'all' });
    const seen = new Set(found.map((c) => c.id));
    cards = [...found, ...cards.filter((c) => !seen.has(c.id))];
  }
  cards = cards.slice(0, MAX_CARDS);
  const lines = [
    history.length ? `Разговор до этого:\n${history.map((h) => `— ${h.question}\n— ${h.answer}`).join('\n')}` : null,
    input.text ? `Вопрос: ${input.text}` : 'Вопрос задан голосом, аудио ниже.',
    `Карточки (${cards.length}):\n${cards.map(cardLine).join('\n') || '(пока ничего не сохранено)'}`,
  ].filter(Boolean);
  const parts: AiPart[] = [{ kind: 'text', text: lines.join('\n\n') }];
  if (input.audioUri) parts.push({ kind: 'media', mime: 'audio/mp4', base64: await new File(input.audioUri).base64(), label: 'question' });
  const p = await provider();
  const r = await p.classify({ parts, context: todayContext(), types: allTypes() }, ASK);
  const j = r.json as { question?: string; answer?: string; card_ids?: string[] };
  const ids = (Array.isArray(j.card_ids) ? j.card_ids : []).filter((id) => typeof id === 'string');
  const found = ids.map((id) => getCard(id)).filter((c): c is Card => !!c);
  log('ai', `Вопрос: ${j.question ?? input.text ?? ''}`, { answer: j.answer, ids, model: r.model });
  return { question: j.question || input.text || '…', answer: j.answer || 'Не получилось ответить.', cardIds: found.map((c) => c.id), cards: found };
}
