import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { allCards, searchCards, typeCounts, type Card } from '../../cards';
import { CardRow } from '../../components/CardRow';
import { Icon, typeIconName, type IconName } from '../../components/Icon';
import { Text, TextInput } from '../../components/Text';
import { Chip, Empty, IconButton, Logo, SectionTitle } from '../../components/ui';
import { useLive } from '../../hooks';
import { useNav } from '../../nav';
import { useColors } from '../../theme';
import { allTypes } from '../../types';
import { VIEWS } from '../../views/configs';
import { applyView } from '../../views/engine';
import { SPACES, type Ex } from './shared';

const RECENT = 8;
const TOP_TYPES = 5;
/** Высота спрятанной строки поиска над логотипом. */
const SEARCH_H = 64;

function todayLine(): string {
  const s = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Чип ленты категорий: иконка, название и тусклое число. */
function RibbonChip({ icon, label, count, all, onPress }: { icon?: IconName; label: string; count?: number; all?: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        all ? { backgroundColor: c.text, borderColor: c.text } : { borderColor: c.border },
        pressed && { opacity: 0.6 },
      ]}
    >
      {icon ? <Icon name={icon} size={14} color={all ? c.bg : c.text} /> : null}
      <Text style={{ fontSize: 14, fontWeight: '600', color: all ? c.bg : c.text }}>{label}</Text>
      {count != null ? <Text style={{ fontSize: 13, fontWeight: '600', color: c.textDim }}>{count}</Text> : null}
      {all ? <Icon name="arrow" size={15} stroke={2.4} color={c.bg} /> : null}
    </Pressable>
  );
}

function Label({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const c = useColors();
  return (
    <View style={styles.label}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: c.textDim }}>{title}</Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={12}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: c.text }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Главная: спрятанный поиск, логотип, ленты категорий и пространств, недавнее. */
export function HomeMain({ searching, onSearch, onExpand, onRibbonTouch }: {
  searching: boolean;
  onSearch: (v: boolean) => void;
  onExpand: (e: Ex, y: number) => void;
  /** Пока палец на ленте, свайп экранов выключен, чтобы лента листалась сама. */
  onRibbonTouch: (active: boolean) => void;
}) {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const list = useRef<FlatList<Card>>(null);
  const scrollY = useRef(SEARCH_H);
  const secY = useRef({ cats: 0, spaces: 0, recent: 0 });

  const everything = useLive(() => allCards(true)) ?? [];
  const cards = useMemo(() => everything.filter((x) => !x.archived_at), [everything]);
  const counts = useLive(() => typeCounts()) ?? new Map<string, number>();
  const types = useMemo(
    () =>
      allTypes()
        .filter((t) => (counts.get(t.id) ?? 0) > 0)
        .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)),
    [counts],
  );
  const spaceCount = useMemo(
    () => ({
      want: cards.length,
      calendar: applyView(cards, VIEWS.calendar).length,
      map: applyView(cards, VIEWS.map).length,
      archive: everything.length - cards.length,
    }),
    [cards, everything],
  );
  const recent = cards.slice(0, RECENT);

  const hideSearch = useCallback((animated = true) => list.current?.scrollToOffset({ offset: SEARCH_H, animated }), []);
  useEffect(() => {
    const t = setTimeout(() => hideSearch(false), 0);
    return () => clearTimeout(t);
  }, [hideSearch]);

  // Потянул вниз: показывается строка поиска (открывается только нажатием). Наполовину — доводим до конца в ближайшую сторону.
  const onDragEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    if (y > 0 && y < SEARCH_H) list.current?.scrollToOffset({ offset: y < SEARCH_H / 2 ? 0 : SEARCH_H, animated: true });
  };
  const ribbonProps = {
    horizontal: true,
    nestedScrollEnabled: true,
    showsHorizontalScrollIndicator: false,
    contentContainerStyle: styles.ribbon,
    onTouchStart: () => onRibbonTouch(true),
    onTouchEnd: () => onRibbonTouch(false),
    onTouchCancel: () => onRibbonTouch(false),
    onScrollEndDrag: () => onRibbonTouch(false),
  } as const;

  const expand = (e: Ex, key: keyof typeof secY.current) => onExpand(e, Math.max(0, insets.top + secY.current[key] - scrollY.current));
  const openCard = useCallback((id: string) => nav.push({ name: 'card', id }), [nav]);

  const header = (
    <View>
      <Pressable onPress={() => onSearch(true)} style={[styles.searchRow]}>
        <View style={[styles.searchPill, { backgroundColor: c.surface }]}>
          <Icon name="search" size={19} color={c.textDim} />
          <Text style={{ color: c.textDim, fontSize: 16 }}>Найти в Kept</Text>
        </View>
      </Pressable>
      <View style={styles.pull}>
        <View style={[styles.pullBar, { backgroundColor: c.border }]} />
      </View>
      <Text style={[styles.date, { color: c.textDim }]}>{todayLine()}</Text>
      <View style={styles.hd}>
        <View style={{ paddingLeft: 14 }}>
          <Logo size={56} />
        </View>
        <View style={{ flexDirection: 'row', gap: 2, paddingRight: 8 }}>
          <IconButton icon="search" size={20} onPress={() => onSearch(true)} />
          <IconButton icon="gear" size={20} onPress={() => nav.push({ name: 'settings' })} />
        </View>
      </View>

      {types.length ? (
        <View onLayout={(e) => (secY.current.cats = e.nativeEvent.layout.y)}>
          <Label title="Категории" />
          <ScrollView {...ribbonProps}>
            {types.slice(0, TOP_TYPES).map((t) => (
              <RibbonChip key={t.id} icon={typeIconName(t)} label={t.plural} count={counts.get(t.id)} onPress={() => expand({ kind: 'type', id: t.id }, 'cats')} />
            ))}
            <RibbonChip label="Все" all onPress={() => expand({ kind: 'cats' }, 'cats')} />
          </ScrollView>
        </View>
      ) : null}

      <View onLayout={(e) => (secY.current.spaces = e.nativeEvent.layout.y)}>
        <Label title="Пространства" />
        <ScrollView {...ribbonProps}>
          {SPACES.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => expand({ kind: 'space', id: s.id }, 'spaces')}
              style={({ pressed }) => [styles.sq, { backgroundColor: c.surface }, pressed && { opacity: 0.6 }]}
            >
              <Icon name={s.icon} size={20} color={c.text} />
              <View>
                <Text style={[styles.sqNum, { color: c.text }]}>{spaceCount[s.id]}</Text>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: c.textDim, marginTop: 2 }}>{s.title}</Text>
              </View>
            </Pressable>
          ))}
          <Pressable
            onPress={() => expand({ kind: 'spaces' }, 'spaces')}
            style={({ pressed }) => [styles.sq, styles.sqMore, { borderColor: c.border }, pressed && { opacity: 0.6 }]}
          >
            <Icon name="grid" size={20} color={c.text} />
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.text }}>Все</Text>
          </Pressable>
        </ScrollView>
      </View>

      {recent.length ? (
        <View onLayout={(e) => (secY.current.recent = e.nativeEvent.layout.y)}>
          <Label title="Недавнее" />
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <FlatList
        ref={list}
        data={recent}
        keyExtractor={(x) => x.id}
        contentOffset={{ x: 0, y: SEARCH_H }}
        onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={32}
        onScrollEndDrag={onDragEnd}
        ListHeaderComponent={header}
        contentContainerStyle={{ minHeight: height + SEARCH_H, paddingBottom: insets.bottom + 150 }}
        renderItem={({ item }) => <CardRow card={item} swipe={false} onPress={() => openCard(item.id)} />}
        ListFooterComponent={
          cards.length ? (
            <Pressable
              onPress={() => expand({ kind: 'recent' }, 'recent')}
              style={({ pressed }) => [styles.more, { borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={{ fontSize: 15, fontWeight: '700', color: c.text }}>Все</Text>
              <Text style={{ fontSize: 14, fontWeight: '600', color: c.textDim }}>{cards.length}</Text>
              <Icon name="arrow" size={16} stroke={2.4} color={c.text} />
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          <Empty
            icon="spark"
            title="Пока пусто"
            text={'Поделись ссылкой, фото или голосовым из любого приложения и выбери Kept.\nИли выдели текст и нажми «Kept». Или «+» внизу.'}
          />
        }
      />
      {searching ? <SearchView onClose={() => onSearch(false)} /> : null}
    </View>
  );
}

/** Поиск по всем карточкам: поле сразу в фокусе, под ним фильтры. */
function SearchView({ onClose }: { onClose: () => void }) {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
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
  const active = q.trim().length > 0 || period !== 'all' || !!type;
  const results = useLive(() => (active ? searchCards(q, { archived: false, types: type ? [type] : [], period }) : []), [q, period, type, active]) ?? [];

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, paddingTop: insets.top, opacity: fade }]}>
      <View style={[styles.searchPill, styles.searchLive, { backgroundColor: c.surface }]}>
        <Icon name="search" size={19} color={c.textDim} />
        <TextInput
          value={q}
          onChangeText={setQ}
          autoFocus
          placeholder="Что ищем?"
          placeholderTextColor={c.textDim}
          style={{ flex: 1, fontSize: 16, color: c.text, paddingVertical: 8 }}
          returnKeyType="search"
          autoCorrect={false}
        />
        <IconButton icon="close" size={18} onPress={() => (q ? setQ('') : onClose())} />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.filters}>
          <Chip label="Впереди" active={period === 'future'} onPress={() => setPeriod(period === 'future' ? 'all' : 'future')} />
          <Chip label="Прошло" active={period === 'past'} onPress={() => setPeriod(period === 'past' ? 'all' : 'past')} />
          {types.map((t) => (
            <Chip key={t.id} icon={typeIconName(t)} label={t.plural} active={type === t.id} onPress={() => setType(type === t.id ? null : t.id)} />
          ))}
        </ScrollView>
      </View>
      <FlatList
        data={results}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={12}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={active ? <SectionTitle>Найдено · {results.length}</SectionTitle> : undefined}
        renderItem={({ item }) => <CardRow card={item} onPress={() => nav.push({ name: 'card', id: item.id })} />}
        ListEmptyComponent={
          active ? (
            <Empty icon="search" title="Ничего не нашлось" text="Ищу по началу слов в названии, тексте оригинала и полях." />
          ) : (
            <Text style={{ color: c.textDim, fontSize: 15, paddingHorizontal: 22, paddingTop: 18, lineHeight: 21 }}>
              Начни печатать: название, место, человека или слово из заметки. Спросить своими словами можно голосом внизу главной.
            </Text>
          )
        }
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  searchRow: { height: SEARCH_H, justifyContent: 'center', paddingHorizontal: 16 },
  searchPill: { height: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 6 },
  searchLive: { marginHorizontal: 16, marginTop: 8 },
  pull: { alignItems: 'center', paddingTop: 2 },
  pullBar: { width: 34, height: 4, borderRadius: 2 },
  date: { fontSize: 13, fontWeight: '600', paddingHorizontal: 20, paddingTop: 8 },
  hd: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 2 },
  label: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 20, paddingTop: 22, paddingBottom: 10 },
  ribbon: { gap: 8, paddingHorizontal: 20 },
  chip: { height: 36, borderRadius: 18, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 11, paddingRight: 13 },
  sq: { width: 108, height: 108, borderRadius: 22, padding: 12, justifyContent: 'space-between' },
  sqMore: { width: 84, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 4 },
  sqNum: { fontSize: 30, fontWeight: '800', letterSpacing: -1.5, lineHeight: 32 },
  filters: { gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 25, borderWidth: 1.5, marginHorizontal: 20, marginTop: 18 },
});
