import { memo, useRef } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { Text } from './Text';
import { Icon, typeIconName } from './Icon';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { deleteCard, type Card } from '../cards';
import { archiveWithUndo, deleteForever, moveToTrash, restoreFromTrash } from '../actions';
import { formatDate, parseLocal } from '../lib/dates';
import { retryCard } from '../pipeline';
import { cancelAllFor } from '../reminders';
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

const MONTHS = ['ЯНВ', 'ФЕВ', 'МАР', 'АПР', 'МАЙ', 'ИЮН', 'ИЮЛ', 'АВГ', 'СЕН', 'ОКТ', 'НОЯ', 'ДЕК'];

/** Мини-карта для мест без фото. */
function MapThumb({ size, ink, paper, road }: { size: number; ink: string; paper: string; road: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Rect width={48} height={48} fill={paper} />
      <Path d="M-2 30 C10 26 18 34 30 28 S46 22 52 24" stroke={road} strokeWidth={5} fill="none" />
      <Path d="M14 -2 L22 50" stroke={road} strokeWidth={3} />
      <Path d="M24 12a7 7 0 0 1 7 7c0 5-7 12-7 12s-7-7-7-12a7 7 0 0 1 7-7z" fill={ink} />
      <Circle cx={24} cy={19} r={2.6} fill={road} />
    </Svg>
  );
}

/** Обложка карточки: фото, если есть; иначе знак по типу (карта, дата, волна голоса, иконка). */
export function Thumb({ card, size = 48 }: { card: Card; size?: number }) {
  const c = useColors();
  const m = typeMeta(card.type);
  const img = typeof card.props.image === 'string' ? card.props.image : null;
  const box = { width: size, height: size, borderRadius: size * 0.27, backgroundColor: c.surface, overflow: 'hidden' as const, alignItems: 'center' as const, justifyContent: 'center' as const };
  if (img) return <Image source={{ uri: img }} resizeMethod="resize" fadeDuration={0} style={box} />;
  if (card.state === 'pending' && !card.type) {
    return (
      <View style={box}>
        <Icon name="dots" size={size * 0.5} stroke={3} color={c.textDim} />
      </View>
    );
  }
  const d = card.date_start ? parseLocal(card.date_start) : null;
  if (d && !['film', 'book', 'note'].includes(card.type ?? '')) {
    return (
      <View style={box}>
        <Text style={{ fontSize: size * 0.19, fontWeight: '700', color: c.textDim, lineHeight: size * 0.22 }}>{MONTHS[d.getMonth()]}</Text>
        <Text style={{ fontSize: size * 0.4, fontWeight: '800', color: c.text, lineHeight: size * 0.44, letterSpacing: -1 }}>{d.getDate()}</Text>
      </View>
    );
  }
  if (m.hasPlace && (card.lat !== null || card.place_name)) {
    return (
      <View style={box}>
        <MapThumb size={size} ink={c.text} road={c.bg} paper={c.dark ? '#1C1D1B' : '#EEF0EC'} />
      </View>
    );
  }
  const o = card.type === 'note' && card.props.transcript ? 'wave' : typeIconName(m);
  return (
    <View style={box}>
      <Icon name={o} size={size * 0.42} color={c.text} />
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

/** Строка карточки в стиле «Журнал»: обложка, крупное название, тонкая линия снизу.
 * Свайп справа налево открывает сбоку две кнопки: «В архив» (или «Вернуть») и «Удалить». */
export const CardRow = memo(function CardRow({ card, onPress, swipe = true, onLongPress, selecting, selected }: {
  card: Card;
  onPress: () => void;
  swipe?: boolean;
  /** Долгое нажатие включает выбор нескольких карточек. */
  onLongPress?: () => void;
  selecting?: boolean;
  selected?: boolean;
}) {
  const c = useColors();
  const toast = useToast();
  // Смахивание — обычная горизонтальная прокрутка строки (нативная, не мешает нажатиям и прокрутке списка)
  const scroller = useRef<ScrollViewInstance>(null);
  const x = useRef(0);
  const close = () => scroller.current?.scrollTo({ x: 0, animated: true });
  const failed = card.state === 'error' || (card.state === 'pending' && !!card.error);
  const m = typeMeta(card.type);

  const retry = () => {
    retryCard(card.id);
    toast({ text: 'Пробую ещё раз' });
  };
  const tapRow = () => {
    // Открытую строку нажатие сначала закрывает
    if (x.current > 4) close();
    else onPress();
  };
  const swipeMode = swipe && !selecting;

  const content = (
    <>
      {selecting ? (
        <View style={[styles.check, selected ? { backgroundColor: c.text, borderColor: c.text } : { borderColor: c.line }]}>
          {selected ? <Icon name="check" size={14} stroke={3} color={c.lime} /> : null}
        </View>
      ) : null}
      <Thumb card={card} />
      <View style={[styles.body, { borderBottomColor: c.border }]}>
        <View style={{ flex: 1 }}>
          <View style={{ alignSelf: 'flex-start', maxWidth: '100%' }}>
            <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
              {card.title || 'Без названия'}
            </Text>
          </View>
          <View style={styles.sub}>
            {card.state === 'pending' && !card.error ? (
              <Text style={{ color: c.textDim, fontSize: 12.5 }}>ИИ разбирает…</Text>
            ) : failed ? (
              <Text style={{ color: c.danger, fontSize: 12.5 }} numberOfLines={1}>
                {card.state === 'pending' ? 'ждёт сети или лимита ИИ' : 'не удалось разобрать'}
              </Text>
            ) : (
              <>
                <Icon name={typeIconName(m)} size={13} color={c.text} />
                <Text style={{ color: c.textDim, fontSize: 12.5, flex: 1 }} numberOfLines={1}>
                  {subtitleOf(card) || m.label}
                </Text>
              </>
            )}
          </View>
        </View>
        {failed ? (
          <Pressable hitSlop={10} onPress={retry} style={[styles.retry, { borderColor: c.line }]}>
            <Icon name="refresh" size={17} />
          </Pressable>
        ) : null}
      </View>
    </>
  );
  const row = (
    <Pressable
      onPress={tapRow}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed || selected ? c.surface : c.bg }]}
    >
      {content}
    </Pressable>
  );
  if (!swipeMode) return row;
  const archived = !!card.archived_at;
  const trashed = !!card.trashed_at;
  return (
    <SwipeRow scroller={scroller} x={x}
      actions={
        <View style={styles.actions}>
          <Pressable
            style={[styles.action, { backgroundColor: c.surface }]}
            onPress={() => {
              close();
              if (trashed) restoreFromTrash([card.id], toast);
              else archiveWithUndo([card.id], toast, !archived, card.title);
            }}
          >
            <Icon name={archived || trashed ? 'undo' : 'archive'} size={20} />
            <Text style={[styles.actionText, { color: c.text }]}>{archived || trashed ? 'Вернуть' : 'В архив'}</Text>
          </Pressable>
          <Pressable
            style={[styles.action, { backgroundColor: c.text }]}
            onPress={() => {
              close();
              if (trashed) deleteForever([card.id], toast);
              else moveToTrash([card.id], toast, card.title);
            }}
          >
            <Icon name="trash" size={20} color={c.bg} />
            <Text style={[styles.actionText, { color: c.bg }]}>{trashed ? 'Навсегда' : 'Удалить'}</Text>
          </Pressable>
        </View>
      }
    >
      {row}
    </SwipeRow>
  );
});

export const ROW_HEIGHT = 70;
const ACTIONS_W = 176;

/** Смахивание строки влево открывает «В архив» и «Удалить». Это горизонтальная прокрутка с защёлкой:
 * нажатия по строке и вертикальная прокрутка списка работают как обычно. */
function SwipeRow({ scroller, x, actions, children }: { scroller: React.RefObject<ScrollViewInstance | null>; x: React.MutableRefObject<number>; actions: React.ReactNode; children: React.ReactNode }) {
  const { width } = useWindowDimensions();
  return (
    <ScrollView
      ref={scroller}
      horizontal
      nestedScrollEnabled
      showsHorizontalScrollIndicator={false}
      bounces={false}
      overScrollMode="never"
      snapToOffsets={[0, ACTIONS_W]}
      snapToEnd={false}
      decelerationRate="fast"
      disableIntervalMomentum
      scrollEventThrottle={32}
      onScroll={(e) => (x.current = e.nativeEvent.contentOffset.x)}
      style={{ height: ROW_HEIGHT }}
    >
      <View style={{ width }}>{children}</View>
      {actions}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingLeft: 20, height: ROW_HEIGHT },
  body: { flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', paddingRight: 20, borderBottomWidth: 1, gap: 10 },
  title: { fontSize: 16, fontWeight: '700', letterSpacing: -0.16, lineHeight: 21 },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  retry: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', width: ACTIONS_W, height: ROW_HEIGHT },
  action: { width: 88, alignItems: 'center', justifyContent: 'center', gap: 4 },
  actionText: { fontSize: 12, fontWeight: '700' },
});
