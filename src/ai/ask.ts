// Навык «Вопрос к своей памяти»: отвечает только по сохранённым карточкам.
import type { Card } from '../cards';
import { getType, typeFields } from '../types';
import { isEmptyValue, valueText } from '../fields';
import type { Skill } from './skill';

const str = (description: string) => ({ type: 'string', description });

export const ASK: Skill = {
  id: 'ask',
  version: 3,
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
- «поменяй / поставь / перенеси / оцени …» → kind edit, changes: поле и новое значение. Поля: title, summary, when (когда: дата «2026-05-12» или «2026-05-12 19:00»), where (где: место), with_whom (с кем: люди через «;»), expires_at, tags (через запятую), type (id категории), favorite (да/нет — избранное), hidden (да/нет — скрыть), а также любое поле из словаря полей по его id (например my_rating «4/5», price «500 ₽», checklist «пункт; пункт»).
  Даты в формате YYYY-MM-DD или YYYY-MM-DDTHH:mm, считай от сегодняшней даты из контекста.
- «напомни …» → kind remind, remind_at (YYYY-MM-DDTHH:mm; если время не названо — 10:00, «вечером» — 19:00) и card_ids, к каким карточкам. Если карточка не ясна из вопроса и контекста, kind none и уточни.
- «покажи оценку цифрами / звёздами», «цену коротко» → kind set_display: field_id (id поля из словаря) и display (id вида: рейтинг stars, of5, of10, percent, bar; дата in_days, date_full, date_short; период from_to, days; длительность hm, minutes, clock; чек-лист checks, progress; деньги sum, sum_short; число digits, compact, year; да/нет check, yesno; человек person_chip, person_name; список pill, option_text / clouds, commas; ссылка site, url, preview; место address, minimap; строка line, phone; текст paragraph, quote). Меняется в категории карточек из card_ids.
- «добавь поле / добавь оценку / пусть у фильмов будет режиссёр» → kind add_field. Сначала поищи подходящее поле в словаре по названию и синонимам: нашлось — field_id; нет — field_label (название с большой буквы) и dtype (string, text, number, bool, rating, money, date, period, duration, place, link, person, one_of, many_of, checklist). Куда: type_id категории или card_ids карточек (поле добавится их категориям). Если человек сразу назвал значение («добавь оценку 4 из 5»), положи его в value.
- «создай тип / категорию …» → kind create_type, type_label (ед. число) и type_plural.
- Найти, показать, спросить — это не команда: kind none, просто ответ с card_ids.
СКРЫТЫЕ карточки (помечены «скрыто») не упоминай и не показывай, если человек явно не спросил про скрытое.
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
          kind: { type: 'string', enum: ['none', 'archive', 'unarchive', 'delete', 'edit', 'create_type', 'remind', 'set_display', 'add_field'] },
          card_ids: { type: 'array', items: { type: 'string' }, maxItems: 50 },
          changes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                field: str('Общее поле (title, summary, when, where, with_whom, expires_at, tags, type, favorite, hidden) или id поля словаря'),
                value: str('Новое значение; пустая строка = очистить'),
              },
              required: ['field', 'value'],
            },
          },
          remind_at: str('Когда напомнить, YYYY-MM-DDTHH:mm'),
          field_id: str('id поля для set_display'),
          display: str('вариант показа для set_display'),
          field_label: str('add_field: название нового поля'),
          dtype: str('add_field: тип данных нового поля'),
          type_id: str('add_field: id категории'),
          value: str('add_field: значение для card_ids, если названо'),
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
    ...typeFields(t)
      .filter((f) => !isEmptyValue(c.props[f.key]))
      .slice(0, 6)
      .map((f) => `${f.label.toLowerCase()}: ${valueText({ ...f, display: f.dtype === 'date' ? 'date_full' : f.dtype === 'rating' ? 'of5' : f.display }, c.props[f.key])}`),
    c.favorite ? 'в избранном' : null,
    c.expires_at ? `актуально до: ${c.expires_at}` : null,
    c.archived_at ? 'в архиве' : null,
    c.hidden ? 'скрыто' : null,
  ].filter(Boolean);
  return `[${c.id}] ${t.label}: ${c.title ?? 'без названия'} — ${bits.join('; ')}`;
}
