import { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { allCards, searchCards, typeCounts, type Card } from '../cards';
import { CardRow } from '../components/CardRow';
import { Icon, typeIconName } from '../components/Icon';
import { Button, Chip, Empty, IconButton, RoundButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { parseLocal } from '../lib/dates';
import { useNav, type Space } from '../nav';
import { useColors } from '../theme';
import { allTypes } from '../types';
import { VIEWS } from '../views/configs';
import { applyView } from '../views/engine';

const SPACES: { id: Space; title: string }[] = [
  { id: 'want', title: 'Хочу' },
  { id: 'calendar', title: 'Календарь' },
  { id: 'map', title: 'Карта' },
  { id: 'archive', title: 'Архив' },
];
const RECENT = 10;

function todayLine(): string {
  const s = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Главный экран «Журнал»: большой логотип, поиск одной линией, пространства крупными цифрами, недавнее списком. */
export function HomeScreen() {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [type, setType] = useState<string | null>(null);
  const [period, setPeriod] = useState<'all' | 'future' | 'past'>('all');
  const [focused, setFocused] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const cards = useLive(() => allCards(true)) ?? [];

  // «Назад» на главной сначала сбрасывает выбранный тип, поиск и «все карточки»
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.stack.some((o) => !o.leaving)) return false;
      if (type || q || period !== 'all' || showAll) {
        setType(null);
        setQ('');
        setPeriod('all');
        setShowAll(false);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [type, q, period, showAll, nav.stack.length]);

  const counts = useLive(() => typeCounts()) ?? new Map<string, number>();
  const types = useMemo(() => allTypes().filter((t) => (counts.get(t.id) ?? 0) > 0), [counts]);
  const searching = q.trim().length > 0 || period !== 'all';
  const results =
    useLive(() => (searching || type ? searchCards(q, { archived: false, types: type ? [type] : [], period }) : []), [q, type, period, searching]) ?? [];

  const active = useMemo(() => cards.filter((x) => !x.archived_at), [cards]);
  const spaceCount = useMemo<Record<Space, number>>(
    () => ({
      want: active.length,
      calendar: applyView(cards, VIEWS.calendar).length,
      map: applyView(cards, VIEWS.map).length,
      archive: cards.length - active.length,
    }),
    [cards, active],
  );
  const recent = active.slice(0, RECENT);
  // Лаймом отмечаем ближайшее событие среди недавних
  const hotId = useMemo(() => {
    const now = Date.now() - 3 * 3600_000;
    let best: { id: string; t: number } | null = null;
    for (const x of recent) {
      const t = parseLocal(x.date_start)?.getTime();
      if (t && t >= now && (!best || t < best.t)) best = { id: x.id, t };
    }
    return best?.id ?? null;
  }, [recent]);

  const listMode = searching || !!type || showAll;
  const data: Card[] = searching || type ? results : showAll ? active : recent;
  const openCard = useCallback((id: string) => nav.push({ name: 'card', id }), [nav]);

  const header = (
    <View>
      {types.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.types}>
          {types.map((t) => (
            <Chip
              key={t.id}
              icon={typeIconName(t)}
              label={`${t.plural} ${counts.get(t.id) ?? ''}`}
              active={type === t.id}
              onPress={() => {
                setShowAll(false);
                setType(type === t.id ? null : t.id);
              }}
            />
          ))}
        </ScrollView>
      ) : (
        <View style={{ height: 14 }} />
      )}
      {searching ? (
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 22, paddingBottom: 6 }}>
          <Chip label="Впереди" active={period === 'future'} onPress={() => setPeriod(period === 'future' ? 'all' : 'future')} />
          <Chip label="Прошло" active={period === 'past'} onPress={() => setPeriod(period === 'past' ? 'all' : 'past')} />
          {q || period !== 'all' ? (
            <Chip
              label="Сбросить"
              icon="close"
              onPress={() => {
                setQ('');
                setPeriod('all');
              }}
            />
          ) : null}
        </View>
      ) : null}
      {!listMode ? (
        <>
          <View style={[styles.spaces, { borderTopColor: c.line, borderBottomColor: c.border }]}>
            {SPACES.map((s, i) => (
              <Pressable
                key={s.id}
                onPress={() => nav.push({ name: 'space', space: s.id })}
                style={({ pressed }) => [styles.space, i > 0 && { borderLeftWidth: 1, borderLeftColor: c.border, paddingLeft: 10 }, pressed && { opacity: 0.55 }]}
              >
                <Text style={[styles.spaceNum, { color: c.text }]}>{spaceCount[s.id]}</Text>
                <Text style={[styles.spaceLabel, { color: c.textDim }]} numberOfLines={1}>
                  {s.title}
                </Text>
              </Pressable>
            ))}
          </View>
          {recent.length ? (
            <SectionTitle action={`Все ${active.length} →`} onAction={() => setShowAll(true)}>
              Недавнее
            </SectionTitle>
          ) : null}
        </>
      ) : (
        <SectionTitle
          action={showAll && !searching && !type ? 'Свернуть' : undefined}
          onAction={() => setShowAll(false)}
        >
          {type ? allTypes().find((t) => t.id === type)?.plural : showAll && !searching ? 'Все карточки' : 'Найдено'} · {data.length}
        </SectionTitle>
      )}
    </View>
  );

  const footer =
    !listMode && active.length > RECENT ? (
      <Button title={`Все карточки`} icon="arrow" kind="secondary" style={{ marginHorizontal: 22, marginTop: 18 }} onPress={() => setShowAll(true)} />
    ) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ paddingTop: insets.top + 4 }}>
        <View style={styles.top}>
          <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600' }}>{todayLine()}</Text>
          <IconButton icon="gear" size={20} color={c.textDim} onPress={() => nav.push({ name: 'settings' })} />
        </View>
        {!focused && !q ? (
          <View style={styles.logoRow}>
            <Text style={[styles.logo, { color: c.text }]}>Kept</Text>
            <View style={[styles.logoDot, { backgroundColor: c.lime, borderColor: c.text }]} />
          </View>
        ) : null}
        <View style={styles.searchRow}>
          <View style={[styles.search, { borderBottomColor: c.line }]}>
            <Icon name="search" size={19} color={c.textDim} />
            <TextInput
              value={q}
              onChangeText={setQ}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="Что ищем?"
              placeholderTextColor={c.textDim}
              style={[styles.input, { color: c.text }]}
              returnKeyType="search"
              autoCorrect={false}
            />
            {q ? <IconButton icon="close" size={18} onPress={() => setQ('')} /> : null}
          </View>
          {!focused && !q ? (
            <>
              <RoundButton icon="mic" onPress={() => nav.push({ name: 'ask' })} />
              <RoundButton
                icon="plus"
                filled
                onPress={() => nav.push({ name: 'capture' })}
                onLongPress={() => nav.push({ name: 'capture', voice: true })}
              />
            </>
          ) : null}
        </View>
      </View>
      <FlatList
        data={data}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={9}
        renderItem={({ item }) => <CardRow card={item} hot={!listMode && item.id === hotId} onPress={() => openCard(item.id)} />}
        ListEmptyComponent={
          listMode ? (
            <Empty icon="search" title="Ничего не нашлось" text="Ищу по началу слов в названии, тексте оригинала и полях." />
          ) : (
            <Empty
              icon="spark"
              title="Пока пусто"
              text={'Поделись ссылкой, фото или голосовым из любого приложения и выбери Kept.\nИли выдели текст и нажми «Kept». Или «+» вверху.'}
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 22, paddingRight: 10 },
  logoRow: { flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 16, marginTop: -4 },
  logo: { fontSize: 76, fontWeight: '900', letterSpacing: -5.6, lineHeight: 76, includeFontPadding: false },
  logoDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, marginLeft: 6, marginBottom: 14 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingTop: 16 },
  search: { flex: 1, height: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 2 },
  input: { flex: 1, fontSize: 17, paddingVertical: 8 },
  types: { gap: 8, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 4 },
  spaces: { flexDirection: 'row', marginHorizontal: 22, marginTop: 14, borderTopWidth: 1, borderBottomWidth: 1 },
  space: { flex: 1, paddingVertical: 12, gap: 2 },
  spaceNum: { fontSize: 28, fontWeight: '800', letterSpacing: -1.2, lineHeight: 32 },
  spaceLabel: { fontSize: 12, fontWeight: '600' },
});
