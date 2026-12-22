// Тестовые данные для проверки на большом объёме (долгое нажатие на «Версия» в настройках).
// Карточки создаются так же, как при чтении из папки, и потом пишутся в папку обычным путём.
import { db, notifyChange, nowIso } from './db';
import { ulid } from './lib/ids';
import { assembleCard } from './cards';
import { createType } from './types';
import { yieldUi } from './vault/target';
import { monthName, stampName } from './vault/format';
import { internalRoot } from './vault/target';
import { Directory } from 'expo-file-system';

const PLACES = ['Сакартвело', 'Барбарестан', 'Фабрика', 'Кафе Линии', 'Шавi Лома', 'Ресторан Мадам', 'Пекарня Пури', 'Музей ковров'];
const FILMS = ['Сёгун', 'Дюна', 'Интерстеллар', 'Однажды в Голливуде', 'Белый лотос', 'Оппенгеймер', 'Аркейн', 'Медведь'];
const BOOKS = ['Мастер и Маргарита', 'Хлеб с ветчиной', 'Сто лет одиночества', 'Дюна', 'Норвежский лес', 'Шантарам'];
const PEOPLE = ['Лера', 'Гоча', 'Аня', 'Настя', 'Влад', 'жена'];
const TAGS = ['кофе', 'выходные', 'подарок', 'работа', 'грузия', 'кино', 'чтение', 'идея'];

const pick = <T,>(a: T[], i: number) => a[i % a.length];

/** crooked: значения «как в старых сборках» и кривые (оценка 80, длительность в минутах, «1,234.50 $», «от 500», «12.05.2026»). */
export async function generateTestData(n = 300, crooked = false): Promise<number> {
  const types = {
    place: createType({ id: 'place', label: 'Место', plural: 'Места', icon: 'place', hasPlace: true, fields: [{ id: 'cuisine', label: 'Кухня', dtype: 'many_of' }, { id: 'my_rating', label: 'Моя оценка', dtype: 'rating' }, { id: 'price', label: 'Цена', dtype: 'money' }] }),
    film: createType({ id: 'film', label: 'Фильм', plural: 'Фильмы', icon: 'film', fields: [{ id: 'director', label: 'Режиссёр', dtype: 'person' }, { id: 'year', label: 'Год', dtype: 'number' }, { id: 'recommended_by', label: 'Кто советовал', dtype: 'person' }, { id: 'watched', label: 'Посмотрел', dtype: 'date' }, { id: 'duration', label: 'Длительность', dtype: 'duration' }] }),
    book: createType({ id: 'book', label: 'Книга', plural: 'Книги', icon: 'book', fields: [{ id: 'author', label: 'Автор', dtype: 'person' }, { id: 'pages', label: 'Страниц', dtype: 'number' }] }),
    shopping: createType({ id: 'shopping', label: 'Покупка', plural: 'Покупки', icon: 'product', fields: [{ id: 'ingredients', label: 'Что купить', dtype: 'checklist' }, { id: 'shop', label: 'Магазин', dtype: 'string' }] }),
    note: createType({ id: 'note', label: 'Заметка', plural: 'Заметки', icon: 'note' }),
  };
  const d = db();
  const base = Date.now() - n * 3 * 3600_000;
  for (let i = 0; i < n; i++) {
    const at = new Date(base + i * 3 * 3600_000).toISOString();
    const kind = i % 5;
    const oid = ulid(new Date(at).getTime());
    const id = ulid(new Date(at).getTime());
    let card: Record<string, unknown>;
    let text: string;
    if (kind === 0) {
      const name = `${pick(PLACES, i)} ${i}`;
      text = `${name}, сходить с ${pick(PEOPLE, i)}`;
      card = { type: types.place, title: name, summary: 'Ресторан, сходить', with_whom: pick(PEOPLE, i), place_name: name, address: `ул. Руставели ${i % 40}`, lat: 41.69 + (i % 17) * 0.004, lon: 44.8 + (i % 13) * 0.005, tags: [pick(TAGS, i)], date_start: i % 3 === 0 ? new Date(Date.now() + (i % 30) * 86400_000).toISOString().slice(0, 10) : null, props: { cuisine: crooked && i % 2 ? 'грузинская, европейская' : ['грузинская'], my_rating: crooked && i % 7 === 0 ? '4' : (i % 5) * 20 + 20, price: crooked ? pick(['1,234.50 $', 'от 500', '6 490 ₽', { amount: 30 + i, currency: 'GEL' }, '5 тыс. ₽'], i) : { amount: 30 + i, currency: 'GEL' } } };
    } else if (kind === 1) {
      const name = `${pick(FILMS, i)} ${i}`;
      text = `Посмотреть ${name}`;
      card = { type: types.film, title: name, summary: 'Посмотреть', tags: ['кино'], props: { director: 'Режиссёр', year: 1990 + (i % 35), recommended_by: crooked ? `${pick(PEOPLE, i + 1)}, ${pick(PEOPLE, i + 2)}` : pick(PEOPLE, i + 1), ...(crooked ? { watched: pick(['12.05.2026', '2026-05-12T19:00', '31.02.2026', 'вчера'], i), duration: pick([135, '2 ч 15 мин', 90], i) } : {}) } };
    } else if (kind === 2) {
      const name = `${pick(BOOKS, i)} ${i}`;
      text = `Прочитать ${name}`;
      card = { type: types.book, title: name, summary: 'Прочитать', tags: ['чтение'], props: { author: 'Автор', pages: 200 + i } };
    } else if (kind === 3) {
      text = 'Купить молоко, хлеб, бананы';
      card = { type: types.shopping, title: `Купить ${i}`, summary: 'Список покупок', props: { ingredients: [{ t: 'молоко', d: i % 2 === 0 }, { t: 'хлеб', d: false }, { t: 'бананы', d: false }], shop: 'Гудвилл' } };
    } else {
      text = `Мысль номер ${i}: длинная заметка про то, что хочется не забыть. `.repeat(1 + (i % 4));
      card = { type: types.note, title: `Заметка ${i}`, summary: text.slice(0, 80), tags: [pick(TAGS, i)], favorite: i % 11 === 0, archived_at: i % 9 === 0 ? at : null } as Record<string, unknown>;
    }
    const rel = `Saves/${monthName(at)}/${stampName(at)}`;
    try {
      new Directory(internalRoot(), ...rel.split('/')).create({ intermediates: true, idempotent: true });
    } catch {}
    d.runSync(`INSERT INTO originals(id, kind, text, source_app, captured_at, dir) VALUES (?, 'text', ?, 'test', ?, ?)`, oid, text, at, rel);
    d.runSync(`INSERT INTO cards(id, original_id, type, title, state, created_at, updated_at) VALUES (?,?,?,?, 'ready', ?, ?)`, id, oid, card.type as string, card.title as string, at, at);
    d.runSync(
      'INSERT INTO ai_results(id, card_id, original_id, skill_id, skill_version, model, raw_json, created_at) VALUES (?,?,?,?,?,?,?,?)',
      ulid(), id, oid, 'test', 1, 'test', JSON.stringify({ folder: true, slot: 0, card }), nowIso(),
    );
    assembleCard(id);
    if (i % 3 === 0) {
      d.runSync(
        'INSERT INTO chat(id, created_at, text, files, kind, card_ids) VALUES (?,?,?,?,?,?)',
        ulid(new Date(at).getTime()), at, text, '[]', 'save', JSON.stringify([id]),
      );
    }
    if (i % 25 === 24) await yieldUi(1);
  }
  notifyChange();
  return n;
}
