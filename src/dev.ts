// Тестовые данные для проверки на большом объёме (долгое нажатие на «Версия» в настройках).
// Карточки создаются так же, как при чтении из папки, и потом пишутся в папку обычным путём.
import { db, notifyChange, nowIso } from './db';
import { ulid } from './lib/ids';
import { assembleCard } from './cards';
import { createType } from './types';
import { encodeChecklist, encodeNumber, encodePlace } from './values';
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
    place: createType({ id: 'place', label: 'Место', plural: 'Места', icon: 'place', hasPlace: true, fields: [{ id: 'cuisine', label: 'Кухня', dtype: 'many_of' }, { id: 'my_rating', label: 'Моя оценка', dtype: 'rating' }, { id: 'price', label: 'Цена', dtype: 'money' }, ...(crooked ? [] : [{ id: 'when', label: 'Когда', dtype: 'date' as const }, { id: 'where', label: 'Где', dtype: 'place' as const }, { id: 'with_whom', label: 'С кем', dtype: 'person' as const }])] }),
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
    let old: Record<string, unknown> | null = null;
    let text: string;
    if (kind === 0) {
      const name = `${pick(PLACES, i)} ${i}`;
      text = `${name}, сходить с ${pick(PEOPLE, i)}`;
      const lat = 41.69 + (i % 17) * 0.004;
      const lon = 44.8 + (i % 13) * 0.005;
      const when = i % 3 === 0 ? new Date(Date.now() + (i % 30) * 86400_000).toISOString().slice(0, 10) : null;
      if (crooked) {
        // Как хранили старые сборки: «Когда/Где/С кем» отдельными колонками, оценка в процентах, деньги объектом
        card = { type: types.place, title: name, summary: 'Ресторан, сходить', tags: [pick(TAGS, i)], props: { cuisine: i % 2 ? 'грузинская, европейская' : ['грузинская'], my_rating: i % 7 === 0 ? '4' : (i % 5) * 20 + 20, price: pick(['1,234.50 $', 'от 500', '6 490 ₽', { amount: 30 + i, currency: 'GEL' }, '5 тыс. ₽'], i) } };
        old = { with_whom: pick(PEOPLE, i), place_name: name, address: `ул. Руставели ${i % 40}`, lat, lon, date_start: when };
      } else {
        card = { type: types.place, title: name, summary: 'Ресторан, сходить', tags: [pick(TAGS, i)], props: { cuisine: 'грузинская', my_rating: encodeNumber(((i % 5) * 20 + 20) / 100), price: `${30 + i} GEL`, with_whom: pick(PEOPLE, i), where: encodePlace({ name: `${name}, ул. Руставели ${i % 40}`, lat, lon }), ...(when ? { when } : {}) } };
      }
    } else if (kind === 1) {
      const name = `${pick(FILMS, i)} ${i}`;
      text = `Посмотреть ${name}`;
      card = { type: types.film, title: name, summary: 'Посмотреть', tags: ['кино'], props: { director: 'Режиссёр', year: crooked ? 1990 + (i % 35) : String(1990 + (i % 35)), recommended_by: crooked ? `${pick(PEOPLE, i + 1)}, ${pick(PEOPLE, i + 2)}` : pick(PEOPLE, i + 1), ...(crooked ? { watched: pick(['12.05.2026', '2026-05-12T19:00', '31.02.2026', 'вчера'], i), duration: pick([135, '2 ч 15 мин', 90], i) } : {}) } };
    } else if (kind === 2) {
      const name = `${pick(BOOKS, i)} ${i}`;
      text = `Прочитать ${name}`;
      card = { type: types.book, title: name, summary: 'Прочитать', tags: ['чтение'], props: { author: 'Автор', pages: crooked ? 200 + i : String(200 + i) } };
    } else if (kind === 3) {
      text = 'Купить молоко, хлеб, бананы';
      card = { type: types.shopping, title: `Купить ${i}`, summary: 'Список покупок', props: { ingredients: crooked ? [{ t: 'молоко', d: i % 2 === 0 }, { t: 'хлеб', d: false }, { t: 'бананы', d: false }] : encodeChecklist([{ t: 'молоко', d: i % 2 === 0 }, { t: 'хлеб', d: false }, { t: 'бананы', d: false }]), shop: 'Гудвилл' } };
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
    if (old) {
      // Строка базы как у старой сборки (для проверки переноса)
      d.runSync(
        'UPDATE cards SET props = ?, date_start = ?, place_name = ?, address = ?, lat = ?, lon = ?, with_whom = ? WHERE id = ?',
        JSON.stringify(card.props), (old.date_start as string | null) ?? null, old.place_name as string, old.address as string, old.lat as number, old.lon as number, old.with_whom as string, id,
      );
    }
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

/** Проверка переноса старой папки: маленькая папка старого формата во временном месте → convertOldFolder → текст в лог. */
export async function testOldFolder(): Promise<void> {
  const { Paths, File } = await import('expo-file-system');
  const { convertOldFolder } = await import('./vault/migrate');
  const { Target, readText } = await import('./vault/target');
  const root = new Directory(Paths.cache, 'old-folder-test');
  try {
    if (root.exists) root.delete();
  } catch {}
  root.create({ intermediates: true, idempotent: true });
  const put = (rel: string, text: string) => {
    const parts = rel.split('/');
    const dir = new Directory(root, ...parts.slice(0, -1));
    dir.create({ intermediates: true, idempotent: true });
    const f = new File(dir, parts[parts.length - 1]);
    if (!f.exists) f.create();
    f.write(text);
  };
  put('Settings/categories.json', JSON.stringify({ version: 1, categories: [{ id: 'film', label: 'Фильм', plural: 'Фильмы', icon: 'film', fields: [{ key: 'year', label: 'Год' }, { key: 'my_rating', label: 'Моя оценка', display: 'digits5' }, { key: 'length', label: 'Длительность', display: 'hm' }] }] }));
  put('Settings/fields.json', JSON.stringify({ version: 1, fields: [{ id: 'year', label: 'Год', dtype: 'number' }, { id: 'my_rating', label: 'Моя оценка', dtype: 'rating', display: 'stars' }, { id: 'length', label: 'Длительность', dtype: 'duration' }, { id: 'price', label: 'Цена', dtype: 'money' }] }));
  put('Cards/Старая карточка.md', '---\nid: 01OLDCARD00000000000000000\ntitle: Старая карточка\ntype: film\ncategory: Фильм\nsummary: Из старой папки\ndate_start: 2026-05-12T19:00\nwith_whom: Аня, Гоча\nplace_name: Кинотеатр Амирани\ntags: ["кино"]\nfavorite: true\nfields:\n  year: 1999\n  my_rating: 80\n  length: 135\n  price: {"amount": 12, "currency": "GEL"}\n  image: Saves/2026-05/x/photo.jpg\ncreated: 2026-05-01T10:00:00.000Z\nupdated: 2026-05-01T10:00:00.000Z\n---\n\n# Старая карточка\n');
  const t = new Target(root, 'internal');
  const n = await convertOldFolder(t);
  const show = async (rel: string) => {
    const f = new File(root, ...rel.split('/'));
    console.log(`[vault] old-folder ${rel} exists=${f.exists}`);
    if (f.exists) for (const l of (await readText(f.uri)).split('\n')) if (l.trim()) console.log(`[vault] old-folder | ${l}`);
  };
  console.log(`[vault] old-folder converted=${n}`);
  await show('Cards/Старая карточка.md');
  await show('Settings/categories/Фильм.md');
  await show('Settings/categories.json');
}
