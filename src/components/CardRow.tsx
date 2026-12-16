import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { Card } from '../cards';
import { formatDate } from '../lib/dates';
import { typeMeta, useColors } from '../theme';

export function subtitleOf(card: Card): string {
  const parts: string[] = [];
  if (card.date_start) parts.push(formatDate(card.date_start));
  if (card.type === 'film' && card.props.year) parts.push(String(card.props.year));
  if (card.type === 'book' && card.props.author) parts.push(String(card.props.author));
  if ((card.type === 'place' || card.type === 'event') && (card.place_name || card.props.city)) {
    const p = card.place_name && card.place_name !== card.title ? card.place_name : card.props.city;
    if (p) parts.push(String(p));
  }
  if (card.with_whom) parts.push(`с ${card.with_whom}`);
  if (!parts.length && card.summary) parts.push(card.summary);
  return parts.join(' · ');
}

export function Thumb({ card, size = 48 }: { card: Card; size?: number }) {
  const c = useColors();
  const m = typeMeta(card.type);
  const img = typeof card.props.image === 'string' ? card.props.image : null;
  if (img) return <Image source={{ uri: img }} style={{ width: size, height: size, borderRadius: 10, backgroundColor: c.surfaceAlt }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: 10, backgroundColor: m.color + '22', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: size * 0.45 }}>{card.state === 'pending' && !card.type ? '⏳' : m.icon}</Text>
    </View>
  );
}

export function CardRow({ card, onPress, onArchive }: { card: Card; onPress: () => void; onArchive?: () => void }) {
  const c = useColors();
  const row = (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.surfaceAlt : c.surface, borderColor: c.border }]}>
      <Thumb card={card} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
          {card.title || 'Без названия'}
        </Text>
        {card.state === 'pending' ? (
          <Text style={{ color: c.warn, fontSize: 13 }}>⏳ обрабатывается…{card.error ? ' (ждёт сети или лимита)' : ''}</Text>
        ) : card.state === 'error' ? (
          <Text style={{ color: c.danger, fontSize: 13 }} numberOfLines={1}>
            ⚠️ не удалось разобрать, открой чтобы повторить
          </Text>
        ) : (
          <Text style={{ color: c.textDim, fontSize: 13 }} numberOfLines={1}>
            {subtitleOf(card)}
          </Text>
        )}
      </View>
    </Pressable>
  );
  if (!onArchive) return <View style={styles.wrap}>{row}</View>;
  return (
    <View style={styles.wrap}>
      <ReanimatedSwipeable
        friction={1.5}
        leftThreshold={90}
        overshootLeft={false}
        renderLeftActions={() => (
          <View style={[styles.action, { backgroundColor: c.accent }]}>
            <Text style={{ color: c.accentText, fontWeight: '600' }}>🗄 В архив</Text>
          </View>
        )}
        onSwipeableOpen={() => onArchive()}
      >
        {row}
      </ReanimatedSwipeable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginHorizontal: 12, marginVertical: 4 },
  row: { flexDirection: 'row', gap: 12, padding: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '600', marginBottom: 2 },
  action: { flex: 1, borderRadius: 14, justifyContent: 'center', paddingLeft: 20 },
});
