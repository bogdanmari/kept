// Навык — это инструкция для ИИ, а не код. Хранится как данные.
import { typeFields, type CardTypeDef } from '../types';
import { DATA_TYPES, describeFields } from '../fields';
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
    type: str('id категории из списка или из new_types'),
    title: str('Короткое название'),
    summary: str('Одна строка: что это'),
    confidence: num('Уверенность 0..1'),
    date_start: str('YYYY-MM-DD или YYYY-MM-DDTHH:mm'),
    date_end: str('YYYY-MM-DD или YYYY-MM-DDTHH:mm'),
    expires_at: str('До какой даты это актуально (акция, бронь, выставка), YYYY-MM-DD'),
    with_whom: str('С кем'),
    tags: { type: 'array', items: { type: 'string' }, maxItems: 4 },
    place_name: str('Название места или площадки'),
    address: str('Адрес'),
    city: str('Город'),
    lat: num('Широта, только если есть во входе'),
    lon: num('Долгота, только если есть во входе'),
    entity_kind: { type: 'string', enum: ['film', 'series', 'book', 'article', 'place', 'event', 'product', 'recipe', 'person', 'other'], description: 'Что это за объект в мире (для поиска во внешних базах)' },
    fields: {
      type: 'array',
      description: 'ОБЯЗАТЕЛЬНО: значения полей категории, которые есть во входе (оценка, кто советовал, ингредиенты, цена, время…). key = id поля, value = значение строкой',
      items: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' } }, required: ['key', 'value'] },
    },
    search_query: str('Строка для поиска объекта во внешней базе'),
    clarify: str('Обычно пусто. Только если совсем непонятно, что это: один короткий вопрос до 10 слов'),
  },
  required: ['type', 'title', 'summary', 'confidence', 'entity_kind', 'fields'],
};

const DTYPE_ENUM = ['string', 'text', 'number', 'bool', 'rating', 'money', 'date', 'period', 'duration', 'place', 'link', 'person', 'one_of', 'many_of', 'checklist', 'card_link', 'file'];

const SCHEMA = {
  type: 'object',
  properties: {
    transcript: str('Расшифровка голоса, если во входе был звук'),
    new_types: {
      type: 'array',
      description: 'Новые категории, только если ни одна существующая не подходит',
      maxItems: 2,
      items: {
        type: 'object',
        properties: {
          id: str('латиницей, например product'),
          label: str('Категория в единственном числе, например «Покупка»'),
          plural: str('Во множественном числе, например «Покупки»'),
          icon: iconSchema(),
          has_place: { type: 'boolean', description: 'У таких объектов обычно есть адрес' },
          fields: {
            type: 'array',
            maxItems: 6,
            description: 'Поля категории. Сначала бери поля из словаря (только id). Новое поле — только если в словаре нет подходящего по смыслу.',
            items: {
              type: 'object',
              properties: {
                id: str('id поля из словаря или новый id латиницей'),
                label: str('название по-русски (для нового поля)'),
                dtype: { type: 'string', enum: DTYPE_ENUM, description: 'тип данных (для нового поля)' },
                options: { type: 'array', items: { type: 'string' }, description: 'варианты для one_of / many_of' },
                unit: str('единица измерения для числа'),
              },
              required: ['id'],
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

const PROMPT = `Ты «Разборщик» в личном приложении памяти Kept. Человек сохранил что-то (ссылку, текст, скриншот, фото или голосовое), иногда с короткой фразой от себя. Твоя задача: понять, что это, и вернуть карточки строго по JSON-схеме.

У каждой карточки есть общие поля: title, summary, date_start, date_end, expires_at, with_whom, tags, place_name, address, city, lat, lon. Остальные значения клади в fields: key = id поля из словаря полей, value = значение строкой.

Правила:
1. Пиши на русском. Названия фильмов и книг давай так, как они известны по-русски, если известны; иначе как в оригинале.
2. Обычно одно сохранение = одна карточка. Несколько карточек (до 3) делай, только если во входе явно несколько разных объектов: например, фильм и сеанс в кино, или ресторан и встреча там в пятницу. Простой список дел или продуктов — одна карточка с полем-чек-листом. Но отдельная вещь со своим смыслом (книга, фильм, место) — своя карточка.
3. Категорию выбирай из списка существующих категорий ниже. Новую заводи в new_types, только если ни одна не подходит по смыслу. Категории делай ШИРОКИМИ и понятными: «Места», а не «Грузинские рестораны»; «Фильмы», а не «Фильмы про космос»; «Покупки», а не «Кофемолки». Не создавай категорию, похожую на существующую.
4. Поля категории бери из словаря полей по смыслу (синонимы подскажут). Новое поле заводи, только если в словаре точно нет подходящего, и сразу укажи его тип данных. Общие поля (дата, место, с кем, теги) в категорию не добавляй — они есть у всех.
5. Значения пиши так, как подсказывает тип данных поля: оценка всегда со шкалой «4/5» или «8/10», деньги с валютой «6 490 ₽», дата «2026-05-12» или «2026-05-12 19:00», длительность «2 ч 15 мин», чек-лист — пункты через «;», несколько из списка и люди — через «;». Заполняй только то, что есть во входе или очевидно; не выдумывай.
6. title: короткое название объекта (не «Ссылка на ресторан», а «Сакартвело»). summary: одна строка, что это и почему сохранено.
7. Фраза пользователя важнее всего. «в пятницу с Аней» значит date_start = ближайшая пятница, with_whom = «Аня». «посоветовал Гоча» → поле recommended_by.
8. Даты: YYYY-MM-DD или YYYY-MM-DDTHH:mm, в местном времени пользователя, относительные даты считай от текущей даты из контекста. Если даты нет, не выдумывай. expires_at — только если у вещи есть срок (акция до, бронь, выставка до).
9. Если на картинке афиша, читай с неё название, площадку, дату и время.
10. Для голосового сначала расшифруй речь в transcript, затем заполняй карточки по смыслу.
11. Для мест и событий заполни place_name, address и city, если они известны или очевидны. Если город не назван, но есть местоположение пользователя из контекста, считай, что речь о его городе. Координаты lat/lon только если они явно есть во входе.
12. tags: до 4 коротких тегов в нижнем регистре.
13. entity_kind: что это в мире (фильм, сериал, книга, место…). search_query: строка для поиска во внешней базе (фильм: оригинальное название и год; книга: название и автор; место: название и город).
14. confidence от 0 до 1. Если информации совсем мало, верни лучшую догадку с низкой уверенностью и короткий вопрос в clarify (до 10 слов). В остальных случаях clarify не заполняй.
15. Никогда не делай две карточки про одну и ту же вещь.
16. Главное — перенести смысл в поля. Всё, что человек сказал про вещь (оценка, кто советовал, цена, состав, время, срок), должно оказаться в fields или общих полях, а не только в summary. Если заводишь новую категорию, сразу заполни её поля в карточке.`;

export const ARCHIVIST: Skill = {
  id: 'archivist',
  version: 3,
  name: 'Разборщик',
  prompt: PROMPT,
  schema: SCHEMA,
  examples: [
    {
      input: 'Существующие категории: place (Места; поля: category, cuisine, my_rating)\nСсылка: https://maps.app.goo.gl/abc\nЗаголовок страницы: Сакартвело · Тбилиси, ул. Леселидзе 5 · 4,6 ★\nФраза пользователя: в пятницу с Аней',
      output: { cards: [{ type: 'place', entity_kind: 'place', title: 'Сакартвело', summary: 'Грузинский ресторан, сходить с Аней', confidence: 0.9, date_start: '<ближайшая пятница>', with_whom: 'Аня', place_name: 'Сакартвело', address: 'ул. Леселидзе 5', city: 'Тбилиси', tags: ['грузинская кухня'], fields: [{ key: 'category', value: 'ресторан' }, { key: 'cuisine', value: 'грузинская' }, { key: 'rating', value: '4.6/5' }], search_query: 'Сакартвело Тбилиси Леселидзе 5' }] },
    },
    {
      input: 'Существующие категории: (пока нет)\nГолосовое: «Посоветовал Гоча сериал Сёгун, посмотреть с женой»',
      output: {
        transcript: 'Посоветовал Гоча сериал Сёгун, посмотреть с женой',
        new_types: [{ id: 'film', label: 'Фильм', plural: 'Фильмы', icon: 'film', has_place: false, fields: [{ id: 'film_kind' }, { id: 'year' }, { id: 'genre' }, { id: 'recommended_by' }, { id: 'my_rating' }] }],
        cards: [{ type: 'film', entity_kind: 'series', title: 'Сёгун', summary: 'Сериал, посоветовал Гоча, посмотреть с женой', confidence: 0.95, with_whom: 'жена', tags: ['история', 'япония'], fields: [{ key: 'film_kind', value: 'Сериал' }, { key: 'year', value: '2024' }, { key: 'recommended_by', value: 'Гоча' }], search_query: 'Shōgun 2024' }],
      },
    },
    {
      input: 'Существующие категории: film (Фильмы)\nГолосовое: «надо купить бананов, молоко и хлеб»',
      output: {
        transcript: 'Надо купить бананов, молоко и хлеб',
        new_types: [{ id: 'shopping', label: 'Покупка', plural: 'Покупки', icon: 'product', has_place: false, fields: [{ id: 'ingredients', label: 'Что купить' }, { id: 'price' }, { id: 'shop' }] }],
        cards: [{ type: 'shopping', entity_kind: 'other', title: 'Купить', summary: 'Список покупок', confidence: 0.85, tags: ['покупки'], fields: [{ key: 'ingredients', value: 'бананы; молоко; хлеб' }] }],
      },
    },
    {
      input: 'Существующие категории: shopping (Покупки; поля: ingredients, price, shop)\nСсылка: https://www.ozon.ru/product/kofemolka-123\nЗаголовок страницы: Кофемолка Timemore C3, 6 490 ₽, скидка до 25 декабря',
      output: { cards: [{ type: 'shopping', entity_kind: 'product', title: 'Кофемолка Timemore C3', summary: 'Ручная кофемолка, хочу купить', confidence: 0.9, expires_at: '<25 декабря этого года>', tags: ['кофе'], fields: [{ key: 'price', value: '6 490 ₽' }, { key: 'shop', value: 'Ozon' }] }] },
    },
  ],
};

export function describeTypes(types: CardTypeDef[]): string {
  if (!types.length) return '(пока ни одной: заведи подходящую в new_types)';
  return types
    .map((t) => {
      const fs = typeFields(t);
      const f = fs.length ? fs.map((x) => `${x.key} (${x.label}, ${DATA_TYPES[x.dtype].label}${x.options?.length ? ': ' + x.options.join('|') : ''})`).join(', ') : 'только общие поля';
      return `- ${t.id}: ${t.plural}. Поля: ${f}`;
    })
    .join('\n');
}

export function renderSkillPrompt(skill: Skill, context: string, types: CardTypeDef[]): string {
  if (skill.id === 'transcribe') return skill.prompt;
  const ex = skill.examples
    .map((e, i) => `Пример ${i + 1}.\nВход:\n${e.input}\nОтвет:\n${JSON.stringify(e.output)}`)
    .join('\n\n');
  return `${skill.prompt}\n\nСуществующие категории:\n${describeTypes(types)}\n\nСловарь полей (id: название, тип данных; синонимы):\n${describeFields()}\n\n${context}\n\n${ex}`;
}
