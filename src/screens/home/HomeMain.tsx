import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { allCards, searchCards, typeCounts, type Card } from '../../cards';
import { CardRow, ROW_HEIGHT } from '../../components/CardRow';
import { Icon, typeIconName, type IconName } from '../../components/Icon';
import { Text, TextInput } from '../../components/Text';
import { Chip, Empty, IconButton, Logo, SectionTitle } from '../../components/ui';
import { useLive } from '../../hooks';
import { useNav } from '../../nav';
import { sendChat } from '../../chat';
import { useColors } from '../../theme';
import { allTypes } from '../../types';
import { VIEWS } from '../../views/configs';
import { applyView } from '../../views/engine';
import { SPACES, type Ex } from './shared';

const RECENT = 8;
const TOP_TYPES = 5;
/** Кнопка «Все» под недавними, с отступом. */
const MORE_H = 62;
/** Место под нижней плашкой голоса и точками экранов. */
const BAR_H = 52;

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
  // Главная не прокручивается: недавних столько, сколько целых строк влезает над нижней плашкой
  const [areaH, setAreaH] = useState(0);
  const fit = Math.max(1, Math.min(RECENT, Math.floor((areaH - MORE_H) / ROW_HEIGHT)));
  const recent = cards.slice(0, areaH ? fit : 0);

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

  const expand = (e: Ex, key: keyof typeof secY.current) => onExpand(e, Math.max(0, secY.current[key]));
  const openCard = useCallback((id: string) => nav.push({ name: 'card', id }), [nav]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <Text style={[styles.date, { color: c.textDim }]}>{todayLine()}</Text>
      <View style={styles.hd}>
        <View style={{ paddingLeft: 14, paddingTop: 6 }}>
          <Logo size={52} />
        </View>
        <View style={{ flexDirection: 'row', gap: 2, paddingRight: 12 }}>
          <IconButton icon="search" size={19} onPress={() => onSearch(true)} />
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

      <View style={{ flex: 1 }} onLayout={(e) => (secY.current.recent = e.nativeEvent.layout.y)}>
        {cards.length ? <Label title="Недавнее" /> : null}
        <View style={{ flex: 1, marginBottom: insets.bottom + BAR_H }} onLayout={(e) => setAreaH(e.nativeEvent.layout.height)}>
          {cards.length ? (
            <>
              {recent.map((item) => (
                <CardRow key={item.id} card={item} swipe={false} onPress={() => openCard(item.id)} />
              ))}
              <Pressable
                onPress={() => expand({ kind: 'recent' }, 'recent')}
                style={({ pressed }) => [styles.more, { borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={{ fontSize: 15, fontWeight: '700', color: c.text }}>Все</Text>
                <Text style={{ fontSize: 14, fontWeight: '600', color: c.textDim }}>{cards.length}</Text>
                <Icon name="arrow" size={16} stroke={2.4} color={c.text} />
              </Pressable>
            </>
          ) : (
            <Empty
              icon="spark"
              title="Пока пусто"
              text={'Поделись ссылкой, фото или голосовым из любого приложения и выбери Kept. Или свайпни влево и напиши в чат.'}
            />
          )}
        </View>
      </View>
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
        {q ? <IconButton icon="close" size={16} onPress={() => setQ('')} /> : null}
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
      {active ? <SectionTitle>Найдено · {results.length}</SectionTitle> : null}
      <FlatList
        data={results}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={12}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        getItemLayout={(_, i) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * i, index: i })}
        windowSize={11}
        maxToRenderPerBatch={16}
        ListFooterComponent={
          q.trim() ? (
            <Pressable
              onPress={() => {
                void sendChat({ text: q.trim(), forceAsk: true });
                nav.push({ name: 'chat' });
              }}
              style={({ pressed }) => [styles.askRow, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}
            >
              <Icon name="chat" size={18} color={c.text} />
              <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '600' }} numberOfLines={2}>
                Спросить Kept: «{q.trim()}»
              </Text>
              <Icon name="arrow" size={16} stroke={2.4} color={c.text} />
            </Pressable>
          ) : undefined
        }
        renderItem={({ item }) => <CardRow card={item} onPress={() => nav.push({ name: 'card', id: item.id })} />}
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
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  searchPill: { height: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 6 },
  searchLive: { marginHorizontal: 16, marginTop: 8 },
  date: { fontSize: 13, fontWeight: '600', paddingHorizontal: 20, paddingTop: 8 },
  hd: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 2 },
  label: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 },
  ribbon: { gap: 8, paddingHorizontal: 20 },
  chip: { height: 36, borderRadius: 18, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 11, paddingRight: 13 },
  sq: { width: 108, height: 108, borderRadius: 22, padding: 12, justifyContent: 'space-between' },
  sqMore: { width: 84, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 4 },
  sqNum: { fontSize: 30, fontWeight: '800', letterSpacing: -1.5, lineHeight: 32 },
  filters: { gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  askRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 14, padding: 14, borderRadius: 18 },
  searchMic: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 25, borderWidth: 1.5, marginHorizontal: 20, marginTop: 12 },
});
