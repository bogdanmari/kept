// Навык «Вопрос к своей памяти»: отвечает только по сохранённым карточкам.
import type { Card } from '../cards';
import { getType } from '../types';
import type { Skill } from './skill';

const str = (description: string) => ({ type: 'string', description });

export const ASK: Skill = {
  id: 'ask',
  version: 1,
  name: 'Вопрос к памяти',
  prompt: `Ты отвечаешь на вопрос человека о том, что он сохранил в приложении личной памяти Kept.
Отвечай ТОЛЬКО по списку карточек ниже. Ничего не придумывай и не советуй того, чего нет в карточках.
Если подходящих карточек нет, так и скажи коротко («Про это ничего не сохранено»).
Если вопрос голосом, сначала расшифруй его в question.
answer: 1–3 коротких предложения на русском, по-дружески, без markdown. Упоминай названия карточек.
card_ids: id карточек, на которые опирается ответ, самые подходящие первыми (до 6).
Учитывай предыдущие вопросы и ответы этого разговора, если они есть: уточняющий вопрос относится к ним.`,
  schema: {
    type: 'object',
    properties: {
      question: str('Вопрос человека (расшифровка, если голосом)'),
      answer: str('Короткий ответ'),
      card_ids: { type: 'array', items: { type: 'string' }, maxItems: 6 },
    },
    required: ['question', 'answer', 'card_ids'],
  },
  examples: [
    {
      input: 'Вопрос: какой фильм посмотреть?\nКарточки:\n[c1] Фильм/сериал: Сёгун — сериал, посоветовали; с кем: жена\n[c2] Место: Сакартвело — ресторан',
      output: { question: 'Какой фильм посмотреть?', answer: 'Из сохранённого есть сериал «Сёгун», его советовали посмотреть с женой.', card_ids: ['c1'] },
    },
  ],
};

/** Короткая строка о карточке для ИИ. */
export function cardLine(c: Card): string {
  const t = getType(c.type);
  const bits = [
    c.summary,
    c.date_start ? `дата: ${c.date_start}` : null,
    c.place_name ? `место: ${c.place_name}` : null,
    c.props.city ? `город: ${String(c.props.city)}` : null,
    c.with_whom ? `с кем: ${c.with_whom}` : null,
    c.tags.length ? `теги: ${c.tags.join(', ')}` : null,
    c.archived_at ? 'в архиве' : null,
  ].filter(Boolean);
  return `[${c.id}] ${t.label}: ${c.title ?? 'без названия'} — ${bits.join('; ')}`;
}
