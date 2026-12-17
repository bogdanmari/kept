import { useRef } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { archiveCard, deleteCard, type Card } from '../cards';
import { formatDate } from '../lib/dates';
import { retryCard } from '../pipeline';
import { cancelAllFor, syncAutoReminders } from '../reminders';
import { typeMeta, useColors } from '../theme';
import { useToast } from '../toast';

export function subtitleOf(card: Card): string {
  const parts: string[] = [];
  if (card.date_start) parts.push(formatDate(card.date_start));
  if (card.props.year) parts.push(String(card.props.year));
  if (card.props.author) parts.push(String(card.props.author));
  const place = card.place_name && card.place_name !== card.title ? card.place_name : card.props.city;
  if (place) parts.push(String(place));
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

export function confirmDelete(card: Card, onDone?: () => void) {
  Alert.alert('Удалить карточку?', `«${card.title ?? 'Без названия'}» пропадёт. Оригинал останется в папке приложения.`, [
    { text: 'Отмена', style: 'cancel' },
    {
      text: 'Удалить',
      style: 'destructive',
      onPress: () => {
        void cancelAllFor(card.id).then(() => {
          deleteCard(card.id);
          onDone?.();
        });
      },
    },
  ]);
}

/** Строка карточки. Свайп справа налево открывает сбоку две кнопки: «В архив» (или «Вернуть») и «Удалить». */
export function CardRow({ card, onPress, swipe = true }: { card: Card; onPress: () => void; swipe?: boolean }) {
  const c = useColors();
  const toast = useToast();
  const ref = useRef<SwipeableMethods>(null);
  const failed = card.state === 'error' || (card.state === 'pending' && !!card.error);

  const row = (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.surfaceAlt : c.surface, borderColor: c.border }]}>
      <Thumb card={card} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
          {card.title || 'Без названия'}
        </Text>
        {card.state === 'pending' && !card.error ? (
          <Text style={{ color: c.warn, fontSize: 13 }}>⏳ обрабатывается…</Text>
        ) : failed ? (
          <Text style={{ color: c.danger, fontSize: 13 }} numberOfLines={1}>
            {card.state === 'pending' ? 'ждёт сети или лимита ИИ' : 'не удалось разобрать'}
          </Text>
        ) : (
          <Text style={{ color: c.textDim, fontSize: 13 }} numberOfLines={1}>
            {subtitleOf(card)}
          </Text>
        )}
      </View>
      {failed ? (
        <Pressable
          hitSlop={10}
          onPress={() => {
            retryCard(card.id);
            toast({ text: 'Пробую ещё раз' });
          }}
          style={[styles.retry, { backgroundColor: c.surfaceAlt }]}
        >
          <Text style={{ fontSize: 18, color: c.text }}>↻</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
  if (!swipe) return <View style={styles.wrap}>{row}</View>;
  const archived = !!card.archived_at;
  return (
    <View style={styles.wrap}>
      <ReanimatedSwipeable
        ref={ref}
        friction={1.5}
        rightThreshold={40}
        overshootRight={false}
        renderRightActions={() => (
          <View style={styles.actions}>
            <Pressable
              style={[styles.action, { backgroundColor: c.accent }]}
              onPress={() => {
                ref.current?.close();
                if (archived) {
                  archiveCard(card.id, false);
                  void syncAutoReminders(card.id);
                  toast({ text: 'Вернул из архива' });
                } else {
                  archiveCard(card.id);
                  void cancelAllFor(card.id);
                  toast({ text: `«${card.title}» в архиве`, action: { label: 'Вернуть', run: () => archiveCard(card.id, false) } });
                }
              }}
            >
              <Text style={{ fontSize: 18 }}>{archived ? '↩︎' : '🗄'}</Text>
              <Text style={[styles.actionText, { color: c.accentText }]}>{archived ? 'Вернуть' : 'В архив'}</Text>
            </Pressable>
            <Pressable
              style={[styles.action, { backgroundColor: c.danger }]}
              onPress={() => {
                ref.current?.close();
                confirmDelete(card);
              }}
            >
              <Text style={{ fontSize: 18 }}>🗑</Text>
              <Text style={[styles.actionText, { color: '#fff' }]}>Удалить</Text>
            </Pressable>
          </View>
        )}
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
  retry: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: 6, paddingLeft: 8 },
  action: { width: 76, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2 },
  actionText: { fontSize: 12, fontWeight: '600' },
});
