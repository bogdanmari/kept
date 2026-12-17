// Навык — это инструкция для ИИ, а не код. Хранится как данные.
import type { CardTypeDef } from '../types';
import { iconSchema } from './icons';

export type Skill = {
  id: string;
  version: number;
  name: string;
  prompt: string;
  schema: Record<string, unknown>;
  examples: { input: string; output: Record<string, unknown> }[];
};

const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'number', description });

const CARD_SCHEMA = {
  type: 'object',
  properties: {
    type: str('id типа из списка типов или из new_types'),
    title: str('Короткое название'),
    summary: str('Одна строка: что это'),
    confidence: num('Уверенность 0..1'),
    date_start: str('YYYY-MM-DD или YYYY-MM-DDTHH:mm'),
    date_end: str('YYYY-MM-DD или YYYY-MM-DDTHH:mm'),
    with_whom: str('С кем'),
    tags: { type: 'array', items: { type: 'string' }, maxItems: 3 },
    place_name: str('Название места или площадки'),
    address: str('Адрес'),
    city: str('Город'),
    lat: num('Широта, только если есть во входе'),
    lon: num('Долгота, только если есть во входе'),
    fields: {
      type: 'array',
      description: 'Значения полей типа (ключи из описания типа)',
      items: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' } }, required: ['key', 'value'] },
    },
    search_query: str('Строка для поиска объекта во внешней базе'),
    clarify: str('Короткий вопрос пользователю, если информации мало'),
  },
  required: ['type', 'title', 'summary', 'confidence'],
};

const SCHEMA = {
  type: 'object',
  properties: {
    transcript: str('Расшифровка голоса, если во входе был звук'),
    new_types: {
      type: 'array',
      description: 'Новые типы, только если ни один существующий не подходит',
      maxItems: 2,
      items: {
        type: 'object',
        properties: {
          id: str('латиницей, например product'),
          label: str('Название типа в единственном числе, например «Товар»'),
          plural: str('Во множественном числе, например «Товары»'),
          icon: iconSchema(),
          has_place: { type: 'boolean', description: 'У таких объектов обычно есть адрес' },
          fields: {
            type: 'array',
            maxItems: 6,
            items: {
              type: 'object',
              properties: { key: str('латиницей'), label: str('по-русски'), kind: { type: 'string', enum: ['text', 'number', 'longtext'] } },
              required: ['key', 'label', 'kind'],
            },
          },
        },
        required: ['id', 'label', 'plural', 'icon', 'fields'],
      },
    },
    cards: { type: 'array', minItems: 1, maxItems: 3, items: CARD_SCHEMA },
  },
  required: ['cards'],
};

const PROMPT = `Ты «Архивариус» в личном приложении памяти Kept. Человек сохранил что-то (ссылку, текст, скриншот, фото или голосовое), иногда с короткой фразой от себя. Твоя задача: понять, что это, и вернуть карточки строго по JSON-схеме.

Все карточки наследуют базовую «Карточку» с общими полями: title, summary, date_start, date_end, with_whom, tags, place_name, address, city, lat, lon. Тип добавляет свои поля, их значения клади в fields как пары key/value.

Правила:
1. Пиши на русском. Названия фильмов и книг давай так, как они известны по-русски, если известны; иначе как в оригинале.
2. Обычно одно сохранение = одна карточка. Несколько карточек (до 3) делай, только если во входе явно несколько разных объектов: например, фильм и конкретный сеанс в кино (film + event), или ресторан и встреча там в пятницу. Не дроби одну вещь на части.
3. Тип выбирай из списка существующих типов ниже. Новый тип заводи в new_types, только если ни один не подходит по смыслу (например «Товар» для вещи, которую хотят купить, «Рецепт»). Не создавай тип, похожий на существующий. Новый тип: 2–6 полей, без общих полей базовой карточки.
4. title: короткое название объекта (не «Ссылка на ресторан», а «Сакартвело»). summary: одна строка, что это и почему сохранено.
5. Фраза пользователя важнее всего. «в пятницу с Аней» значит date_start = ближайшая пятница, with_whom = «Аня».
6. Даты: date_start в формате YYYY-MM-DD или YYYY-MM-DDTHH:mm, в местном времени пользователя. Относительные даты («завтра», «в пятницу», «на выходных» = ближайшая суббота) считай от текущей даты из контекста. Если даты нет, не выдумывай.
7. Если на картинке афиша, читай с неё название, площадку, дату и время.
8. Для голосового сначала расшифруй речь в transcript, затем заполняй карточки по смыслу.
9. Для мест и событий заполни place_name, address и city, если они известны или очевидны. Если город не назван, но есть местоположение пользователя из контекста, считай, что речь о его городе. Координаты lat/lon только если они явно есть во входе.
10. tags: до 3 коротких тегов в нижнем регистре.
11. search_query: строка для поиска объекта во внешней базе (фильм: оригинальное название и год; книга: название и автор; место: название и город).
12. confidence от 0 до 1. Если информации совсем мало, верни лучшую догадку с низкой уверенностью и короткий вопрос в clarify.`;

export const ARCHIVIST: Skill = {
  id: 'archivist',
  version: 2,
  name: 'Архивариус',
  prompt: PROMPT,
  schema: SCHEMA,
  examples: [
    {
      input: 'Ссылка: https://maps.app.goo.gl/abc\nЗаголовок страницы: Сакартвело · Тбилиси, ул. Леселидзе 5\nФраза пользователя: в пятницу с Аней',
      output: { cards: [{ type: 'place', title: 'Сакартвело', summary: 'Грузинский ресторан, сходить с Аней', confidence: 0.9, date_start: '<ближайшая пятница>', with_whom: 'Аня', place_name: 'Сакартвело', address: 'ул. Леселидзе 5', city: 'Тбилиси', tags: ['грузинская кухня'], fields: [{ key: 'category', value: 'ресторан' }], search_query: 'Сакартвело Тбилиси Леселидзе 5' }] },
    },
    {
      input: 'Голосовое: «Посоветовали сериал Сёгун, посмотреть с женой»',
      output: { transcript: 'Посоветовали сериал Сёгун, посмотреть с женой', cards: [{ type: 'film', title: 'Сёгун', summary: 'Сериал, посоветовали, посмотреть с женой', confidence: 0.95, with_whom: 'жена', tags: ['история', 'япония'], fields: [{ key: 'film_kind', value: 'series' }, { key: 'year', value: '2024' }], search_query: 'Shōgun 2024' }] },
    },
    {
      input: 'Картинка: скриншот «Дюна: Часть третья — сеанс в Amirani, суббота 19:30»\nФраза пользователя: с Гочей',
      output: { cards: [
        { type: 'film', title: 'Дюна: Часть третья', summary: 'Фильм, идём в кино с Гочей', confidence: 0.9, with_whom: 'Гоча', fields: [{ key: 'film_kind', value: 'film' }], search_query: 'Dune Part Three' },
        { type: 'event', title: 'Дюна в Amirani', summary: 'Сеанс в кино с Гочей', confidence: 0.85, date_start: '<ближайшая суббота>T19:30', with_whom: 'Гоча', place_name: 'Amirani', city: 'Тбилиси', tags: ['кино'] },
      ] },
    },
    {
      input: 'Ссылка: https://www.ozon.ru/product/kofemolka-123\nЗаголовок страницы: Кофемолка Timemore C3, 6 490 ₽',
      output: { new_types: [{ id: 'product', label: 'Товар', plural: 'Товары', icon: 'product', has_place: false, fields: [{ key: 'price', label: 'Цена', kind: 'text' }, { key: 'shop', label: 'Магазин', kind: 'text' }] }], cards: [{ type: 'product', title: 'Кофемолка Timemore C3', summary: 'Ручная кофемолка, хочу купить', confidence: 0.9, tags: ['кофе'], fields: [{ key: 'price', value: '6 490 ₽' }, { key: 'shop', value: 'Ozon' }] }] },
    },
  ],
};

export function describeTypes(types: CardTypeDef[]): string {
  return types
    .map((t) => {
      const f = t.fields.length ? t.fields.map((x) => `${x.key} (${x.label}${x.options ? ': ' + x.options.map((o) => o.value).join('|') : ''})`).join(', ') : 'нет своих полей';
      return `- ${t.id}: ${t.label}. Поля: ${f}`;
    })
    .join('\n');
}

export function renderSkillPrompt(skill: Skill, context: string, types: CardTypeDef[]): string {
  const ex = skill.examples
    .map((e, i) => `Пример ${i + 1}.\nВход:\n${e.input}\nОтвет:\n${JSON.stringify(e.output)}`)
    .join('\n\n');
  return `${skill.prompt}\n\nСуществующие типы:\n${describeTypes(types)}\n\n${context}\n\n${ex}`;
}
