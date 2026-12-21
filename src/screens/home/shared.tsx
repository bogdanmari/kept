import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '../../components/Icon';
import { Text } from '../../components/Text';
import { useColors } from '../../theme';
import type { Space } from '../../nav';
import { allCards, favoriteCards, hiddenCards, trashedCards, type Card } from '../../cards';
import { db } from '../../db';
import { VIEWS } from '../../views/configs';
import { applyView } from '../../views/engine';
import { getType, typeFields } from '../../types';
import { isEmptyValue } from '../../fields';

/** Раздел, который «Все» разворачивает на месте. */
export type Ex = { kind: 'cats' } | { kind: 'type'; id: string } | { kind: 'space'; id: Space } | { kind: 'recent' } | { kind: 'template'; id: string };

/** Пространства и служебные списки. На главной лентой квадратов: Карта, Календарь, Галерея, Люди, Чек‑листы;
 * Избранное живёт в ленте категорий, Архив и Скрытое — в «Служебном» у всех категорий. */
export const SPACES: { id: Space; title: string; icon: IconName }[] = [
  { id: 'map', title: 'Карта', icon: 'map' },
  { id: 'calendar', title: 'Календарь', icon: 'cal' },
  { id: 'gallery', title: 'Галерея', icon: 'gallery' },
  { id: 'people', title: 'Люди', icon: 'people' },
  { id: 'checklists', title: 'Чек‑листы', icon: 'checklist' },
  { id: 'favorite', title: 'Избранное', icon: 'star' },
  { id: 'archive', title: 'Архив', icon: 'archive' },
  { id: 'hidden', title: 'Скрытое', icon: 'eyeoff' },
  { id: 'trash', title: 'Корзина', icon: 'trash' },
];
export const HOME_SPACES: Space[] = ['map', 'calendar', 'gallery', 'people', 'checklists'];
/** Пространства, которые пока заглушки: квадрат есть, внутри «Скоро». */
export const SOON_SPACES: Space[] = ['gallery', 'people', 'checklists'];

/** Есть ли в карточке заполненный чек‑лист (поле категории с типом данных «Чек‑лист»). */
function hasChecklist(card: Card): boolean {
  return typeFields(getType(card.type)).some((f) => f.dtype === 'checklist' && !isEmptyValue(card.props[f.key]));
}

/** Сколько карточек в каждом пространстве. */
export function spaceCounts(): Record<Space, number> {
  const active = allCards(false);
  const one = (sql: string) => db().getFirstSync<{ n: number }>(sql)?.n ?? 0;
  return {
    favorite: one('SELECT COUNT(*) n FROM cards WHERE favorite = 1 AND archived_at IS NULL AND trashed_at IS NULL'),
    calendar: applyView(active, VIEWS.calendar).length,
    map: applyView(active, VIEWS.map).length,
    gallery: active.filter((x) => typeof x.props.image === 'string').length,
    people: new Set(active.flatMap((x) => (x.with_whom ? x.with_whom.split(/,|\sи\s/).map((n) => n.trim().toLowerCase()).filter(Boolean) : []))).size,
    checklists: active.filter((x) => hasChecklist(x)).length,
    archive: one('SELECT COUNT(*) n FROM cards WHERE archived_at IS NOT NULL AND trashed_at IS NULL'),
    trash: one('SELECT COUNT(*) n FROM cards WHERE trashed_at IS NOT NULL'),
    hidden: one('SELECT COUNT(*) n FROM cards WHERE hidden = 1 AND trashed_at IS NULL'),
  };
}

/** Карточки пространства (для чата с контекстом и списков). */
export function spaceCards(id: Space): Card[] {
  if (id === 'favorite') return favoriteCards();
  if (id === 'hidden') return hiddenCards();
  if (id === 'trash') return trashedCards();
  if (id === 'archive') return allCards(true).filter((x) => x.archived_at);
  const active = allCards(false);
  if (id === 'gallery') return active.filter((x) => typeof x.props.image === 'string');
  if (id === 'people') return active.filter((x) => !!x.with_whom);
  if (id === 'checklists') return active.filter((x) => hasChecklist(x));
  return applyView(active, id === 'calendar' ? VIEWS.calendar : VIEWS.map);
}

export function cardsWord(n: number): string {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return 'карточка';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'карточки';
  return 'карточек';
}

/** Плитка в развёрнутом разделе: иконка сверху, название и число снизу. */
export function Tile({ icon, title, sub, onPress, dashed, muted }: { icon: IconName; title: string; sub: string; onPress: () => void; dashed?: boolean; muted?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        dashed ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.border } : muted ? { borderWidth: 1, borderColor: c.border } : { backgroundColor: c.surface },
        pressed && { opacity: 0.6 },
      ]}
    >
      <Icon name={icon} size={20} color={dashed || muted ? c.textDim : c.text} />
      <View>
        <Text style={{ fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: muted ? c.textDim : c.text }} numberOfLines={1}>
          {title}
        </Text>
        <Text style={{ fontSize: 13, color: c.textDim }} numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, height: 104, borderRadius: 20, padding: 14, justifyContent: 'space-between' },
});
