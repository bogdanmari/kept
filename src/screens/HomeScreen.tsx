import { useEffect, useMemo, useState } from 'react';
import { BackHandler, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { allCards, searchCards, typeCounts } from '../cards';
import { CardRow } from '../components/CardRow';
import { Chip, Empty, IconButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { useNav, type Space } from '../nav';
import { useColors } from '../theme';
import { allTypes } from '../types';
import { VIEWS } from '../views/configs';
import { applyView } from '../views/engine';

const SPACES: { id: Space; title: string; icon: string; hint: string }[] = [
  { id: 'want', title: 'Хочу', icon: '✨', hint: 'всё активное' },
  { id: 'calendar', title: 'Календарь', icon: '📅', hint: 'с датой' },
  { id: 'map', title: 'Карта', icon: '🗺️', hint: 'с местом' },
  { id: 'archive', title: 'Архив', icon: '🗄', hint: 'убранное' },
];

/** Главный экран: поиск → лента типов → пространства → недавние. Нижней панели нет. */
export function HomeScreen() {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [type, setType] = useState<string | null>(null);
  const [period, setPeriod] = useState<'all' | 'future' | 'past'>('all');
  const [focused, setFocused] = useState(false);

  const cards = useLive(() => allCards(true)) ?? [];

  // «Назад» на главной сначала сбрасывает выбранный тип и поиск
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.stack.length) return false;
      if (type || q || period !== 'all') {
        setType(null);
        setQ('');
        setPeriod('all');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [type, q, period, nav.stack.length]);
  const counts = useLive(() => typeCounts()) ?? new Map<string, number>();
  const types = useMemo(() => allTypes().filter((t) => (counts.get(t.id) ?? 0) > 0), [counts]);
  const searching = q.trim().length > 0 || period !== 'all';
  const results =
    useLive(() => (searching || type ? searchCards(q, { archived: false, types: type ? [type] : [], period }) : []), [q, type, period, searching]) ?? [];

  const active = cards.filter((x) => !x.archived_at);
  const spaceCount: Record<Space, number> = {
    want: active.length,
    calendar: applyView(cards, VIEWS.calendar).length,
    map: applyView(cards, VIEWS.map).length,
    archive: cards.length - active.length,
  };
  const recent = active.slice(0, 20);
  const listMode = searching || !!type;
  const data = listMode ? results : recent;

  const header = (
    <View>
      {types.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingVertical: 10 }}>
          {types.map((t) => (
            <Chip
              key={t.id}
              label={`${t.icon} ${t.plural} ${counts.get(t.id) ?? ''}`}
              color={t.color}
              active={type === t.id}
              onPress={() => setType(type === t.id ? null : t.id)}
            />
          ))}
        </ScrollView>
      ) : (
        <View style={{ height: 10 }} />
      )}
      {searching ? (
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 6 }}>
          <Chip label="Впереди" active={period === 'future'} onPress={() => setPeriod(period === 'future' ? 'all' : 'future')} />
          <Chip label="Прошло" active={period === 'past'} onPress={() => setPeriod(period === 'past' ? 'all' : 'past')} />
          {q ? <Chip label="✕ Сбросить" onPress={() => { setQ(''); setPeriod('all'); }} /> : null}
        </View>
      ) : null}
      {!listMode ? (
        <>
          <View style={styles.tiles}>
            {SPACES.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => nav.push({ name: 'space', space: s.id })}
                style={({ pressed }) => [styles.tile, { backgroundColor: pressed ? c.surfaceAlt : c.surface, borderColor: c.border }]}
              >
                <Text style={{ fontSize: 24 }}>{s.icon}</Text>
                <Text style={{ color: c.text, fontSize: 16, fontWeight: '600', marginTop: 6 }}>{s.title}</Text>
                <Text style={{ color: c.textDim, fontSize: 12 }}>
                  {spaceCount[s.id]} · {s.hint}
                </Text>
              </Pressable>
            ))}
          </View>
          {recent.length ? <SectionTitle>Недавние</SectionTitle> : null}
        </>
      ) : (
        <SectionTitle>
          {type ? allTypes().find((t) => t.id === type)?.plural : 'Найдено'} · {results.length}
        </SectionTitle>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Text style={[styles.logo, { color: c.text }]}>Kept</Text>
        <IconButton label="⚙︎" onPress={() => nav.push({ name: 'settings' })} />
      </View>
      <View style={styles.searchRow}>
        <TextInput
          value={q}
          onChangeText={setQ}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="🔍  Поиск: «грузин гоча»"
          placeholderTextColor={c.textDim}
          style={[styles.input, { flex: 1, backgroundColor: c.surface, color: c.text, borderColor: c.border }]}
          returnKeyType="search"
          autoCorrect={false}
        />
        {!focused && !q ? (
          <>
            <Pressable
              onPress={() => nav.push({ name: 'ask' })}
              style={({ pressed }) => [styles.round, { backgroundColor: c.surfaceAlt, opacity: pressed ? 0.8 : 1 }]}
            >
              <Text style={{ fontSize: 20 }}>🎙</Text>
            </Pressable>
            <Pressable
              onPress={() => nav.push({ name: 'capture' })}
              onLongPress={() => nav.push({ name: 'capture', voice: true })}
              style={({ pressed }) => [styles.round, { backgroundColor: c.accent, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={{ fontSize: 26, color: c.accentText, marginTop: -2 }}>+</Text>
            </Pressable>
          </>
        ) : null}
      </View>
      <FlatList
        data={data}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        renderItem={({ item }) => <CardRow card={item} onPress={() => nav.push({ name: 'card', id: item.id })} />}
        ListEmptyComponent={
          listMode ? (
            <Empty icon="🔍" title="Ничего не нашлось" text="Ищу по началу слов в названии, тексте оригинала и полях." />
          ) : (
            <Empty icon="🗂️" title="Пока пусто" text={'Поделись ссылкой, фото или голосовым из любого приложения и выбери Kept.\nИли выдели текст и нажми «Kept». Или «+» вверху.'} />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10, gap: 6 },
  logo: { flex: 1, fontSize: 28, fontWeight: '800' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  round: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8 },
  tile: { width: '46%', flexGrow: 1, margin: 4, padding: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
});
