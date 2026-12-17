import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { allCards } from '../cards';
import { CardRow } from '../components/CardRow';
import { Empty, Header, IconButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { formatDate, MONTHS, toLocalDate, WEEKDAY_HEADERS } from '../lib/dates';
import { useNav } from '../nav';
import { typeMeta, useColors } from '../theme';
import { VIEWS } from '../views/configs';
import { applyView } from '../views/engine';

export function CalendarScreen() {
  const c = useColors();
  const nav = useNav();
  const cards = useLive(() => allCards(false)) ?? [];
  const today = toLocalDate(new Date());
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selected, setSelected] = useState(today);
  const [gridW, setGridW] = useState(0);
  const cellW = gridW ? Math.floor(gridW / 7) : 0;

  const dated = useMemo(() => applyView(cards, VIEWS.calendar), [cards]);
  const byDay = useMemo(() => {
    const m = new Map<string, typeof dated>();
    for (const x of dated) {
      const k = (x.date_start ?? '').slice(0, 10);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(x);
    }
    return m;
  }, [dated]);

  const cells = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const out: (string | null)[] = Array(offset).fill(null);
    for (let d = 1; d <= days; d++) out.push(toLocalDate(new Date(month.getFullYear(), month.getMonth(), d)));
    while (out.length % 7) out.push(null);
    return out;
  }, [month]);

  const dayCards = byDay.get(selected) ?? [];
  const upcoming = dated.filter((x) => (x.date_start ?? '') >= today).slice(0, 20);
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Календарь" left={<IconButton label="←" onPress={nav.pop} />} />
      <View style={[styles.monthBar]}>
        <IconButton label="‹" onPress={() => shift(-1)} size={28} />
        <Pressable
          onPress={() => {
            const d = new Date();
            setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
            setSelected(today);
          }}
        >
          <Text style={{ fontSize: 18, fontWeight: '600', color: c.text }}>
            {MONTHS[month.getMonth()]} {month.getFullYear()}
          </Text>
        </Pressable>
        <IconButton label="›" onPress={() => shift(1)} size={28} />
      </View>
      <View style={styles.grid} onLayout={(e) => setGridW(e.nativeEvent.layout.width - 16)}>
        {cellW > 0 && WEEKDAY_HEADERS.map((w) => (
          <Text key={w} style={[styles.wd, { color: c.textDim, width: cellW }]}>
            {w}
          </Text>
        ))}
        {cellW > 0 && cells.map((d, i) => {
          if (!d) return <View key={`e${i}`} style={[styles.cell, { width: cellW }]} />;
          const items = byDay.get(d) ?? [];
          const isSel = d === selected;
          const isToday = d === today;
          return (
            <Pressable key={d} style={[styles.cell, { width: cellW }]} onPress={() => setSelected(d)}>
              <View style={[styles.dayCircle, isSel && { backgroundColor: c.accent }, !isSel && isToday && { borderWidth: 1, borderColor: c.accent }]}>
                <Text style={{ color: isSel ? c.accentText : c.text, fontWeight: isToday ? '700' : '400' }}>{+d.slice(8)}</Text>
              </View>
              <View style={styles.dots}>
                {items.slice(0, 3).map((x) => (
                  <View key={x.id} style={[styles.dot, { backgroundColor: typeMeta(x.type).color }]} />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>
      <FlatList
        data={dayCards}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingBottom: 120 }}
        ListHeaderComponent={<SectionTitle>{formatDate(selected)}</SectionTitle>}
        renderItem={({ item }) => <CardRow card={item} onPress={() => nav.push({ name: 'card', id: item.id })} />}
        ListEmptyComponent={
          upcoming.length ? (
            <View>
              <Text style={{ color: c.textDim, marginHorizontal: 16, marginBottom: 8 }}>В этот день ничего. Ближайшее:</Text>
              {upcoming.slice(0, 5).map((item) => (
                <CardRow key={item.id} card={item} onPress={() => nav.push({ name: 'card', id: item.id })} />
              ))}
            </View>
          ) : (
            <Empty icon="📅" title="Нет карточек с датами" text="Добавь фразу вроде «в пятницу» при сохранении, и карточка появится здесь." />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, minHeight: 20 },
  wd: { textAlign: 'center', fontSize: 12, marginBottom: 4 },
  cell: { alignItems: 'center', height: 46 },
  dayCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 2, height: 6, marginTop: 1 },
  dot: { width: 5, height: 5, borderRadius: 3 },
});
