import { memo, useMemo } from 'react';
import { FlatList, Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { allCards, type Card } from '../../cards';
import { subtitleOf } from '../../components/CardRow';
import { Icon, typeIconName } from '../../components/Icon';
import { Text } from '../../components/Text';
import { Empty, IconButton } from '../../components/ui';
import { useLive } from '../../hooks';
import { useNav } from '../../nav';
import { typeMeta, useColors } from '../../theme';
import { VIEWS } from '../../views/configs';
import { applyView } from '../../views/engine';
import { CalendarScreen } from '../CalendarScreen';
import { cardsWord } from './shared';

/** Закреплённое пространство: свой экран справа от главной. */
export function Pinned({ space, onBack }: { space: 'want' | 'calendar'; onBack: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const cards = useLive(() => allCards(false)) ?? [];
  const items = useMemo(() => applyView(cards, space === 'want' ? VIEWS.want : VIEWS.calendar), [cards, space]);
  const title = space === 'want' ? 'Хочу' : 'Календарь';
  const sub = `${space === 'want' ? 'Всё, что хочется' : 'Всё с датой'} · ${items.length} ${cardsWord(items.length)}`;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 6 }}>
      <View style={{ paddingLeft: 8 }}>
        <IconButton icon="back" onPress={onBack} />
      </View>
      <View style={styles.ph}>
        <Text style={[styles.caption, { color: c.textDim }]}>Закреплённое пространство</Text>
        <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.caption, { color: c.textDim }]}>{sub}</Text>
      </View>
      {space === 'want' ? <CoverGrid cards={items} /> : <CalendarScreen embedded bare />}
    </View>
  );
}

function CoverGrid({ cards }: { cards: Card[] }) {
  const nav = useNav();
  return (
    <FlatList
      data={cards}
      keyExtractor={(x) => x.id}
      numColumns={2}
      columnWrapperStyle={{ gap: 12 }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 150, gap: 14 }}
      initialNumToRender={8}
      windowSize={7}
      renderItem={({ item }) => <Cover card={item} onPress={() => nav.push({ name: 'card', id: item.id })} />}
      ListEmptyComponent={<Empty icon="spark" title="Пока пусто" />}
    />
  );
}

const Cover = memo(function Cover({ card, onPress }: { card: Card; onPress: () => void }) {
  const c = useColors();
  const img = typeof card.props.image === 'string' ? card.props.image : null;
  const m = typeMeta(card.type);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [{ flex: 1, maxWidth: '50%' }, pressed && { opacity: 0.75 }]}>
      <View style={[styles.cover, { backgroundColor: c.surface }]}>
        {img ? (
          <>
            <Image source={{ uri: img }} style={StyleSheet.absoluteFill} />
            <Svg style={StyleSheet.absoluteFill}>
              <Defs>
                <LinearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0.45" stopColor="#000" stopOpacity={0} />
                  <Stop offset="1" stopColor="#000" stopOpacity={0.65} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#g)" />
            </Svg>
            <View />
          </>
        ) : (
          <Icon name={typeIconName(m)} size={22} color={c.text} />
        )}
        <Text style={[styles.coverTitle, { color: img ? '#fff' : c.text }]} numberOfLines={3}>
          {card.title || 'Без названия'}
        </Text>
      </View>
      <Text style={{ fontSize: 12.5, color: c.textDim, marginTop: 4 }} numberOfLines={1}>
        {subtitleOf(card) || m.label}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  ph: { paddingHorizontal: 20, paddingTop: 4 },
  caption: { fontSize: 13, fontWeight: '600' },
  title: { fontSize: 40, lineHeight: 44, fontWeight: '900', letterSpacing: -2, marginTop: 2 },
  cover: { aspectRatio: 2 / 3, borderRadius: 16, overflow: 'hidden', padding: 10, justifyContent: 'space-between' },
  coverTitle: { fontSize: 14, fontWeight: '800', lineHeight: 17 },
});
