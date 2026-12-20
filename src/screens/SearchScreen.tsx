import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { searchCards, typeCounts } from '../cards';
import { sendChat } from '../chat';
import { CardRow, ROW_HEIGHT } from '../components/CardRow';
import { Icon, typeIconName } from '../components/Icon';
import { SelectionBar, SelectionHeader, useSelection } from '../components/Selection';
import { Text, TextInput } from '../components/Text';
import { Chip, Empty, IconButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { useColors } from '../theme';
import { allTypes } from '../types';

/** Поиск по всем карточкам: поле сразу в фокусе, под ним фильтры.
 * filter — значение, на которое нажали в карточке (человек, тег, жанр): оно стоит плашкой в строке поиска. */
export function SearchView({ onClose, filter: initialFilter }: { onClose: () => void; filter?: string | null }) {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<string | null>(initialFilter ?? null);
  const [period, setPeriod] = useState<'all' | 'future' | 'past'>('all');
  const [type, setType] = useState<string | null>(null);
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [fade]);

  const counts = useLive(() => typeCounts()) ?? new Map<string, number>();
  const types = useMemo(
    () => allTypes().filter((t) => (counts.get(t.id) ?? 0) > 0).sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)),
    [counts],
  );
  const query = [filter, q].filter(Boolean).join(' ');
  const active = query.trim().length > 0 || period !== 'all' || !!type;
  const results = useLive(() => (active ? searchCards(query, { archived: false, types: type ? [type] : [], period }) : []), [query, period, type, active]) ?? [];
  const ids = useMemo(() => results.map((x) => x.id), [results]);
  const sel = useSelection(ids);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, paddingTop: sel.on ? 0 : insets.top, opacity: fade }]}>
      {sel.on ? (
        <SelectionHeader sel={sel} topInset={insets.top} />
      ) : (
        <View style={[styles.searchPill, { backgroundColor: c.surface }]}>
          <Pressable onPress={onClose} hitSlop={8}>
            <Icon name={filter ? 'back' : 'search'} size={19} color={c.textDim} />
          </Pressable>
          {filter ? (
            <View style={[styles.filter, { backgroundColor: c.text }]}>
              <View style={[styles.avatar, { backgroundColor: c.lime }]}>
                <Text style={{ color: c.limeText, fontSize: 11, fontWeight: '800' }}>{filter.charAt(0).toUpperCase()}</Text>
              </View>
              <Text style={{ color: c.bg, fontSize: 14, fontWeight: '700', maxWidth: 140 }} numberOfLines={1}>
                {filter}
              </Text>
            </View>
          ) : null}
          <TextInput
            value={q}
            onChangeText={setQ}
            autoFocus={!filter}
            placeholder={filter ? 'Дописать слово' : 'Что ищем?'}
            placeholderTextColor={c.textDim}
            style={{ flex: 1, fontSize: 16, color: c.text, paddingVertical: 8 }}
            returnKeyType="search"
            autoCorrect={false}
          />
          {q || filter ? (
            <IconButton
              icon="close"
              size={16}
              onPress={() => {
                if (q) setQ('');
                else setFilter(null);
              }}
            />
          ) : null}
        </View>
      )}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.filters}>
          <Chip label="Впереди" active={period === 'future'} onPress={() => setPeriod(period === 'future' ? 'all' : 'future')} />
          <Chip label="Прошло" active={period === 'past'} onPress={() => setPeriod(period === 'past' ? 'all' : 'past')} />
          {types.map((t) => (
            <Chip key={t.id} icon={typeIconName(t)} label={t.plural} active={type === t.id} onPress={() => setType(type === t.id ? null : t.id)} />
          ))}
        </ScrollView>
      </View>
      {active ? <SectionTitle>{filter && !q ? `${filter} · ${results.length}` : `Найдено · ${results.length}`}</SectionTitle> : null}
      <FlatList
        data={results}
        extraData={sel}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={12}
        contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
        getItemLayout={(_, i) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * i, index: i })}
        windowSize={11}
        maxToRenderPerBatch={16}
        ListFooterComponent={
          query.trim() && !sel.on ? (
            <Pressable
              onPress={() => {
                void sendChat({ text: query.trim(), forceAsk: true });
                nav.push({ name: 'chat' });
              }}
              style={({ pressed }) => [styles.askRow, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}
            >
              <Icon name="chat" size={18} color={c.text} />
              <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '600' }} numberOfLines={2}>
                Спросить Kept: «{query.trim()}»
              </Text>
              <Icon name="arrow" size={16} stroke={2.4} color={c.text} />
            </Pressable>
          ) : undefined
        }
        renderItem={({ item }) => (
          <CardRow
            card={item}
            selecting={sel.on}
            selected={sel.ids.has(item.id)}
            onLongPress={() => (sel.on ? sel.toggle(item.id) : sel.start(item.id))}
            onPress={() => (sel.on ? sel.toggle(item.id) : nav.push({ name: 'card', id: item.id }))}
          />
        )}
        ListEmptyComponent={
          active ? (
            <Empty icon="search" title="Ничего не нашлось" text="Ищу по началу слов в названии, тексте оригинала и полях." />
          ) : (
            <Text style={{ color: c.textDim, fontSize: 15, paddingHorizontal: 22, paddingTop: 18, lineHeight: 21 }}>
              Начни печатать: название, место, человека или слово из заметки. А чтобы спросить своими словами, нажми «Спросить Kept» под результатами.
            </Text>
          )
        }
      />
      {sel.on ? <SelectionBar sel={sel} /> : null}
    </Animated.View>
  );
}

/** Поиск поверх любого экрана (из карточки: нажал на человека или тег). */
export function SearchScreen({ filter }: { filter?: string | null }) {
  const nav = useNav();
  return <SearchView filter={filter} onClose={nav.pop} />;
}

const styles = StyleSheet.create({
  searchPill: { height: 50, borderRadius: 25, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 6, marginHorizontal: 16, marginTop: 8 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, borderRadius: 16, paddingLeft: 4, paddingRight: 12 },
  avatar: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  filters: { gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: 18 },
});
