// Навык «Вопрос к своей памяти»: отвечает только по сохранённым карточкам.
import type { Card } from '../cards';
import { getType } from '../types';
import type { Skill } from './skill';

const str = (description: string) => ({ type: 'string', description });

export const ASK: Skill = {
  id: 'ask',
  version: 2,
  name: 'Вопрос или команда к памяти',
  prompt: `Ты отвечаешь на вопрос человека о том, что он сохранил в приложении личной памяти Kept.
Отвечай ТОЛЬКО по списку карточек ниже. Ничего не придумывай и не советуй того, чего нет в карточках.
Если подходящих карточек нет, так и скажи коротко («Про это ничего не сохранено»).
Если вопрос голосом, сначала расшифруй его в question.
answer: 1–3 коротких предложения на русском, по-дружески, без markdown. Упоминай названия карточек.
card_ids: id карточек, на которые опирается ответ, самые подходящие первыми (до 6).
Учитывай предыдущие вопросы и ответы этого разговора, если они есть: уточняющий вопрос относится к ним.

КОМАНДЫ. Если человек просит что-то сделать с карточками, заполни action, а сам ничего не делай: приложение покажет, что будет сделано, и спросит «да».
- «удали …» → kind delete; «в архив / убери / посмотрел / сходил» → archive; «верни из архива» → unarchive.
- «поменяй / поставь / перенеси …» → kind edit, changes: поле и новое значение. Поля: title, summary, date_start, date_end, with_whom, place_name, address, tags (через запятую), type (id типа).
  Даты в формате YYYY-MM-DD или YYYY-MM-DDTHH:mm, считай от сегодняшней даты из контекста.
- «создай тип / категорию …» → kind create_type, type_label (ед. число) и type_plural.
- Найти, показать, спросить — это не команда: kind none, просто ответ с card_ids.
action.card_ids: ровно те карточки, к которым применить команду (только id из списка). Если непонятно, какие, kind none и уточни в answer.
action.summary: что будет сделано, одной фразой («Удалю 2 карточки: …»). В answer то же коротко.`,
  schema: {
    type: 'object',
    properties: {
      intent: { type: 'string', enum: ['ask', 'save'], description: 'ask — вопрос или команда; save — просто запомнить (только когда это просят решить)' },
      question: str('Вопрос человека (расшифровка, если голосом)'),
      answer: str('Короткий ответ'),
      card_ids: { type: 'array', items: { type: 'string' }, maxItems: 6 },
      action: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['none', 'archive', 'unarchive', 'delete', 'edit', 'create_type'] },
          card_ids: { type: 'array', items: { type: 'string' }, maxItems: 50 },
          changes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                field: { type: 'string', enum: ['title', 'summary', 'date_start', 'date_end', 'with_whom', 'place_name', 'address', 'tags', 'type'] },
                value: str('Новое значение; пустая строка = очистить'),
              },
              required: ['field', 'value'],
            },
          },
          type_label: str('Название нового типа, ед. число'),
          type_plural: str('Название нового типа, мн. число'),
          summary: str('Что будет сделано, одной фразой'),
        },
        required: ['kind'],
      },
    },
    required: ['question', 'answer', 'card_ids', 'action'],
  },
  examples: [
    {
      input: 'Вопрос: какой фильм посмотреть?\nКарточки:\n[c1] Фильм/сериал: Сёгун — сериал, посоветовали; с кем: жена\n[c2] Место: Сакартвело — ресторан',
      output: { question: 'Какой фильм посмотреть?', answer: 'Из сохранённого есть сериал «Сёгун», его советовали посмотреть с женой.', card_ids: ['c1'], action: { kind: 'none' } },
    },
    {
      input: 'Вопрос: сериал сёгун посмотрели, убери его\nКарточки:\n[c1] Фильм/сериал: Сёгун — сериал\n[c2] Место: Сакартвело — ресторан',
      output: {
        question: 'Сериал «Сёгун» посмотрели, убери его',
        answer: 'Уберу «Сёгун» в архив.',
        card_ids: ['c1'],
        action: { kind: 'archive', card_ids: ['c1'], summary: 'Убрать в архив: «Сёгун»' },
      },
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
