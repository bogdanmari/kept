import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addCorrection, allCards, expiredCards, type Card } from '../cards';
import { archiveWithUndo } from '../actions';
import { useToast } from '../toast';
import { CardRow } from '../components/CardRow';
import { Text } from '../components/Text';
import { Empty, Logo } from '../components/ui';
import { useLive } from '../hooks';
import { parseLocal, toLocalDate } from '../lib/dates';
import { currentCoords, type Coords } from '../location';
import { useNav } from '../nav';
import { useColors } from '../theme';

const NEAR_KM = 2;

function km(a: Coords, b: Coords): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Псевдослучайный, но одинаковый весь день выбор «вспомни». */
function dailyPick<T extends { id: string }>(items: T[], n: number): T[] {
  const seed = toLocalDate(new Date());
  const score = (id: string) => {
    let h = 0;
    for (const ch of seed + id) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return h;
  };
  return [...items].sort((a, b) => score(a.id) - score(b.id)).slice(0, n);
}

function todayLine(): string {
  const s = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** «Лента»: что впереди, что вспомнить, что рядом и что было в этот день. */
export function TodayScreen() {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const cards = useLive(() => allCards(false)) ?? [];
  const expired = useLive(() => expiredCards()) ?? [];
  const [here, setHere] = useState<Coords | null>(null);
  useEffect(() => {
    void currentCoords({ ask: false }).then(setHere);
  }, []);

  const sections = useMemo(() => {
    const now = new Date();
    const today = toLocalDate(now);
    const in14 = toLocalDate(new Date(now.getTime() + 14 * 86400_000));
    const upcoming = cards
      .filter((x) => x.date_start && x.date_start.slice(0, 10) >= today && x.date_start.slice(0, 10) <= in14)
      .sort((a, b) => (a.date_start! < b.date_start! ? -1 : 1))
      .slice(0, 5);
    const md = today.slice(5);
    const yearAgo = cards
      .filter((x) => {
        const created = x.created_at ? toLocalDate(new Date(x.created_at)) : '';
        const d = (x.date_start ?? '').slice(0, 10);
        return (created.slice(5) === md && created.slice(0, 4) < today.slice(0, 4)) || (d.slice(5) === md && d.slice(0, 4) < today.slice(0, 4));
      })
      .slice(0, 5);
    const near = here
      ? cards
          .filter((x) => x.lat != null && x.lon != null && km(here, { lat: x.lat, lon: x.lon }) <= NEAR_KM)
          .sort((a, b) => km(here, { lat: a.lat!, lon: a.lon! }) - km(here, { lat: b.lat!, lon: b.lon! }))
          .slice(0, 5)
      : [];
    const shown = new Set([...upcoming, ...yearAgo, ...near].map((x) => x.id));
    const weekAgo = Date.now() - 7 * 86400_000;
    const remember = dailyPick(
      cards.filter((x) => x.state === 'ready' && !shown.has(x.id) && (parseLocal(x.created_at)?.getTime() ?? 0) < weekAgo),
      3,
    );
    return [
      { title: 'Ближайшее', hint: 'на две недели вперёд', items: upcoming },
      { title: 'Рядом', hint: `в пределах ${NEAR_KM} км`, items: near },
      { title: 'В этот день', hint: 'в прошлые годы', items: yearAgo },
      { title: 'Вспомни', hint: 'сохранено давно', items: remember },
    ].filter((s) => s.items.length);
  }, [cards, here]);

  const open = (x: Card) => nav.push({ name: 'card', id: x.id });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8 }}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: c.text }]}>Лента</Text>
        <Logo size={17} dim ring={false} />
      </View>
      <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600', paddingHorizontal: 20, marginTop: 2 }}>{todayLine()}</Text>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 70 }}>
        {expired.length ? (
          <View>
            <View style={styles.label}>
              <Text style={{ color: c.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 }}>Срок вышел</Text>
              <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600' }}>убрать в архив?</Text>
            </View>
            {expired.slice(0, 5).map((x) => (
              <View key={x.id}>
                <CardRow card={x} swipe={false} onPress={() => open(x)} />
                <View style={styles.actions}>
                  <Pressable onPress={() => archiveWithUndo([x.id], toast, true, x.title)} style={[styles.act, { backgroundColor: c.text }]}>
                    <Text style={{ color: c.bg, fontWeight: '700', fontSize: 13 }}>В архив</Text>
                  </Pressable>
                  <Pressable onPress={() => addCorrection(x.id, 'expires_at', null)} style={[styles.act, { borderWidth: 1, borderColor: c.border }]}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: 13 }}>Оставить</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {sections.length || expired.length ? (
          sections.map((s) => (
            <View key={s.title}>
              <View style={styles.label}>
                <Text style={{ color: c.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.3 }}>{s.title}</Text>
                <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600' }}>{s.hint}</Text>
              </View>
              {s.items.map((x) => (
                <CardRow key={x.id} card={x} swipe={false} onPress={() => open(x)} />
              ))}
            </View>
          ))
        ) : (
          <Empty icon="today" title="В ленте пока тихо" text="Здесь появятся ближайшие события, места рядом и то, что ты сохранял давно." />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 18, minHeight: 44 },
  title: { flex: 1, fontSize: 26, fontWeight: '800', letterSpacing: -1 },
  actions: { flexDirection: 'row', gap: 8, paddingLeft: 80, paddingBottom: 10, marginTop: -4 },
  act: { height: 32, borderRadius: 16, paddingHorizontal: 14, justifyContent: 'center' },
  label: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 22, paddingBottom: 6 },
});
