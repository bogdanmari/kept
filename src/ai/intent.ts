// Слой разбора намерений: отделяет указания человека («создай категорию…», «положи в…», «напомни…»)
// от того, что он сохраняет. Указания выполняет код, содержимое уходит Архивариусу.
import type { Skill } from './skill';
import { iconSchema } from './icons';

const str = (description: string) => ({ type: 'string', description });

const SCHEMA = {
  type: 'object',
  properties: {
    transcript: str('Расшифровка голоса, если во входе был звук'),
    commands: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['create_type', 'use_type', 'remind', 'no_card'],
            description: 'create_type: завести новый тип/категорию; use_type: положить в существующий тип; remind: напомнить в момент remind_at; no_card: карточку не создавать',
          },
          type_id: str('Для use_type: id существующего типа'),
          type_label: str('Для create_type: название в единственном числе («Проект»)'),
          type_plural: str('Для create_type: во множественном числе («Проекты»)'),
          icon: iconSchema('Для create_type: '),
          has_place: { type: 'boolean', description: 'Для create_type: у таких объектов обычно есть адрес' },
          fields: {
            type: 'array',
            maxItems: 6,
            description: 'Для create_type: поля типа, если человек их назвал или они очевидны',
            items: {
              type: 'object',
              properties: { key: str('латиницей'), label: str('по-русски'), kind: { type: 'string', enum: ['text', 'number', 'longtext'] } },
              required: ['key', 'label', 'kind'],
            },
          },
          remind_at: str('Для remind: YYYY-MM-DDTHH:mm в местном времени'),
        },
        required: ['action'],
      },
    },
    content: str('Что человек сохраняет, без текста указаний. Пусто, если сохранять нечего'),
  },
  required: ['commands', 'content'],
};

const PROMPT = `Ты разбираешь слова человека в приложении личной памяти Kept перед тем, как запись превратится в карточку.
В словах бывает две вещи:
1) Содержимое: то, что человек хочет запомнить («Kept — приложение для заметок», «посоветовали сериал Сёгун»).
2) Указания приложению: «создай (заведи, сделай) категорию/тип/раздел X», «положи (добавь, запиши) в X», «напомни завтра в 10», «не создавай карточку», «просто создай категорию».

Верни:
- commands: только явные указания. Если указаний нет, пустой массив. Не придумывай указаний: «хочу сходить в кино» это содержимое, а не указание.
- «Создай категорию X» → create_type. Если такой тип уже есть в списке существующих, вместо этого use_type с его id.
- «Положи в X» / «это в X» → use_type, если X есть среди существующих типов (сравнивай по смыслу и множественному числу), иначе create_type.
- «Напомни …» → remind с remind_at, относительные даты считай от текущей даты из контекста. Если время не названо, 10:00.
- Если, кроме указаний, сохранять нечего (например, только «создай категорию Проекты»), content пустой и добавь no_card.
- content: содержимое своими словами человека, без указаний.
- Для голосового сначала расшифруй речь в transcript.`;

export const INTENT: Skill = {
  id: 'intent',
  version: 1,
  name: 'Разбор указаний',
  prompt: PROMPT,
  schema: SCHEMA,
  examples: [
    {
      input: 'Слова человека: Создай новую категорию Проекты. Kept — приложение для личной памяти, делаю прототип на Android',
      output: { commands: [{ action: 'create_type', type_label: 'Проект', type_plural: 'Проекты', icon: 'project', has_place: false, fields: [{ key: 'status', label: 'Статус', kind: 'text' }] }], content: 'Kept — приложение для личной памяти, делаю прототип на Android' },
    },
    {
      input: 'Слова человека: создай категорию рецепты',
      output: { commands: [{ action: 'create_type', type_label: 'Рецепт', type_plural: 'Рецепты', icon: 'recipe', has_place: false, fields: [{ key: 'ingredients', label: 'Ингредиенты', kind: 'longtext' }] }, { action: 'no_card' }], content: '' },
    },
    {
      input: 'Слова человека: посоветовали сериал Сёгун, посмотреть с женой',
      output: { commands: [], content: 'посоветовали сериал Сёгун, посмотреть с женой' },
    },
    {
      input: 'Слова человека: в фильмы: Дюна, напомни в субботу',
      output: { commands: [{ action: 'use_type', type_id: 'film' }, { action: 'remind', remind_at: '<ближайшая суббота>T10:00' }], content: 'Дюна' },
    },
  ],
};

/** Похоже ли на указание: чтобы не тратить запрос на каждый текст. Голос проверяем всегда. */
export const COMMAND_HINT =
  /(созда|завед|заводи|добав|полож|запиш|перенес|категори|раздел|папк|(^|[\s,.:;])тип|напомн|карточк)/i;
