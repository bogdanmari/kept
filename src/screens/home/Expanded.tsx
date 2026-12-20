import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { allCards, searchCards, typeCounts, type Card } from '../../cards';
import { CardRow } from '../../components/CardRow';
import { Icon, typeIconName } from '../../components/Icon';
import { TextInput } from '../../components/Text';
import { Text } from '../../components/Text';
import { Empty, IconButton, Logo } from '../../components/ui';
import { useLive } from '../../hooks';
import { useNav, type Space } from '../../nav';
import { useColors } from '../../theme';
import { allTypes, getType } from '../../types';
import { VIEWS } from '../../views/configs';
import { applyView } from '../../views/engine';
import { ArchiveScreen } from '../ArchiveScreen';
import { CalendarScreen } from '../CalendarScreen';
import { MapScreen } from '../MapScreen';
import { WantScreen } from '../WantScreen';
import { cardsWord, SPACES, Tile, type Ex } from './shared';

function titleOf(ex: Ex): string {
  if (ex.kind === 'cats') return 'Категории';
  if (ex.kind === 'spaces') return 'Пространства';
  if (ex.kind === 'recent') return 'Все карточки';
  if (ex.kind === 'space') return SPACES.find((s) => s.id === ex.id)?.title ?? '';
  return getType(ex.id).plural;
}

function placeholderOf(ex: Ex): string {
  if (ex.kind === 'cats') return 'Найти категорию';
  if (ex.kind === 'spaces') return 'Найти пространство';
  return 'Найти карточку';
}

/** Раздел, развёрнутый на месте: растёт от своего места на главной до полного экрана. */
export function Expanded({ stack, fromY, closing, onBack, onPush, onClosed }: {
  stack: Ex[];
  fromY: number;
  closing: boolean;
  onBack: () => void;
  onPush: (e: Ex) => void;
  onClosed: () => void;
}) {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const ex = stack[stack.length - 1];
  const p = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(p, { toValue: 1, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [p]);
  useEffect(() => {
    if (!closing) return;
    Animated.timing(p, { toValue: 0, duration: 230, easing: Easing.in(Easing.cubic), useNativeDriver: false }).start(() => onClosed());
  }, [closing]); // eslint-disable-line react-hooks/exhaustive-deps

  const top = p.interpolate({ inputRange: [0, 1], outputRange: [fromY, 0] });
  const radius = p.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  const opacity = p.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 0, 1] });
  const shift = p.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });

  return (
    <Animated.View
      pointerEvents={closing ? 'none' : 'auto'}
      style={[styles.panel, { top, backgroundColor: c.bg, borderTopLeftRadius: radius, borderTopRightRadius: radius }]}
    >
      <Animated.View style={{ flex: 1, opacity, transform: [{ translateY: shift }] }}>
        <View style={[styles.head, { paddingTop: insets.top + 8 }]}>
          <IconButton icon="back" onPress={onBack} />
          <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
            {titleOf(ex)}
          </Text>
          <Logo size={17} dim ring={false} />
        </View>
        <Body key={stack.length + ex.kind + (ex.kind === 'type' || ex.kind === 'space' ? ex.id : '')} ex={ex} onPush={onPush} />
      </Animated.View>
      {ex.kind === 'space' && ex.id === 'map' ? null : (
      <Pressable
        onPress={() => nav.push({ name: 'ask' })}
        style={({ pressed }) => [styles.fab, { bottom: insets.bottom + 24, backgroundColor: c.lime, opacity: pressed ? 0.8 : 1 }]}
      >
        <Icon name="mic" size={26} stroke={2.2} color={c.limeText} />
      </Pressable>
      )}
    </Animated.View>
  );
}

function Body({ ex, onPush }: { ex: Ex; onPush: (e: Ex) => void }) {
  const c = useColors();
  const nav = useNav();
  const [q, setQ] = useState('');
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [fade]);

  const search = (
    <View style={[styles.search, { backgroundColor: c.surface }]}>
      <Icon name="search" size={19} color={c.textDim} />
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder={placeholderOf(ex)}
        placeholderTextColor={c.textDim}
        style={{ flex: 1, fontSize: 15, color: c.text, paddingVertical: 8 }}
        autoCorrect={false}
        returnKeyType="search"
      />
      {q ? <IconButton icon="close" size={16} onPress={() => setQ('')} /> : null}
    </View>
  );

  if (ex.kind === 'space') {
    return (
      <Animated.View style={{ flex: 1, opacity: fade }}>
        {ex.id === 'want' ? <WantScreen bare /> : ex.id === 'calendar' ? <CalendarScreen bare /> : ex.id === 'map' ? <MapScreen bare /> : <ArchiveScreen bare />}
      </Animated.View>
    );
  }

  return (
    <Animated.View style={{ flex: 1, opacity: fade }}>
      {search}
      {ex.kind === 'cats' ? (
        <Categories q={q} onOpen={(id) => onPush({ kind: 'type', id })} />
      ) : ex.kind === 'spaces' ? (
        <Spaces q={q} onOpen={(id) => onPush({ kind: 'space', id })} />
      ) : (
        <Cards q={q} type={ex.kind === 'type' ? ex.id : null} onOpen={(id) => nav.push({ name: 'card', id })} />
      )}
    </Animated.View>
  );
}

const norm = (s: string) => s.trim().toLowerCase();

function Grid({ items }: { items: React.ReactNode[] }) {
  const rows: React.ReactNode[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return (
    <FlatList
      data={rows}
      keyExtractor={(_, i) => String(i)}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ padding: 16, paddingBottom: 130, gap: 10 }}
      renderItem={({ item }) => (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {item}
          {item.length < 2 ? <View style={{ flex: 1 }} /> : null}
        </View>
      )}
    />
  );
}

function Categories({ q, onOpen }: { q: string; onOpen: (id: string) => void }) {
  const nav = useNav();
  const counts = useLive(() => typeCounts()) ?? new Map<string, number>();
  const types = useMemo(
    () =>
      allTypes()
        .filter((t) => (counts.get(t.id) ?? 0) > 0 || (!t.builtin && t.id !== 'card'))
        .filter((t) => !q.trim() || norm(t.plural).includes(norm(q)) || norm(t.label).includes(norm(q)))
        .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)),
    [counts, q],
  );
  const items = types.map((t) => {
    const n = counts.get(t.id) ?? 0;
    return <Tile key={t.id} icon={typeIconName(t)} title={t.plural} sub={`${n} ${cardsWord(n)}`} onPress={() => onOpen(t.id)} />;
  });
  items.push(<Tile key="new" dashed icon="plus" title="Новая" sub="или скажи голосом" onPress={() => nav.push({ name: 'ask' })} />);
  return <Grid items={items} />;
}

function Spaces({ q, onOpen }: { q: string; onOpen: (id: Space) => void }) {
  const cards = useLive(() => allCards(true)) ?? [];
  const count = useMemo(() => {
    const active = cards.filter((x) => !x.archived_at);
    return {
      want: active.length,
      calendar: applyView(cards, VIEWS.calendar).length,
      map: applyView(cards, VIEWS.map).length,
      archive: cards.length - active.length,
    };
  }, [cards]);
  const items = SPACES.filter((s) => !q.trim() || norm(s.title).includes(norm(q))).map((s) => (
    <Tile key={s.id} icon={s.icon} title={s.title} sub={`${count[s.id]} ${cardsWord(count[s.id])}`} onPress={() => onOpen(s.id)} />
  ));
  return <Grid items={items} />;
}

function Cards({ q, type, onOpen }: { q: string; type: string | null; onOpen: (id: string) => void }) {
  const c = useColors();
  const all = useLive(() => allCards(false)) ?? [];
  const found = useLive(() => (q.trim() ? searchCards(q, { archived: false, types: type ? [type] : [], period: 'all' }) : null), [q, type]);
  const data: Card[] = found ?? (type ? all.filter((x) => x.type === type) : all);
  return (
    <FlatList
      data={data}
      keyExtractor={(x) => x.id}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={12}
      maxToRenderPerBatch={10}
      windowSize={9}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 130 }}
      renderItem={({ item }) => <CardRow card={item} onPress={() => onOpen(item.id)} />}
      ListEmptyComponent={q.trim() ? <Empty icon="search" title="Ничего не нашлось" /> : <Empty icon="spark" title="Пока пусто" />}
      ListFooterComponent={
        data.length ? (
          <Text style={{ textAlign: 'center', color: c.textDim, marginTop: 16, fontSize: 12 }}>Смахни карточку влево: «В архив» или «Удалить»</Text>
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 18 },
  title: { flex: 1, fontSize: 26, fontWeight: '800', letterSpacing: -1 },
  search: { marginHorizontal: 16, marginTop: 12, height: 46, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 6 },
  fab: { position: 'absolute', right: 18, width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', elevation: 8, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
});
