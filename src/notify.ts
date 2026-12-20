import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import { getCard, type Card } from './cards';
import { log } from './db/log';
import { formatDate } from './lib/dates';
import { typeMeta } from './theme';
import { notificationsOn } from './settings';

/** Уведомления «карточка готова» и «разобрать не удалось». */
export const READY_CHANNEL = 'ready';

let openCardId: string | null = null;
/** Какую карточку человек сейчас смотрит: о ней уведомление не нужно. */
export function setOpenCard(id: string | null) {
  openCardId = id;
}

export async function initReadyChannel() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(READY_CHANNEL, {
      name: 'Карточка готова',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
}

function line(c: Card): string {
  const m = typeMeta(c.type);
  const parts = [m.label.toLowerCase(), c.date_start ? formatDate(c.date_start) : null, c.place_name].filter(Boolean);
  return `${c.title ?? 'Без названия'}: ${parts.join(', ')}`;
}

async function show(title: string, body: string, cardId: string) {
  try {
    if (!notificationsOn()) return;
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data: { cardId } },
      trigger: Platform.OS === 'android' ? { channelId: READY_CHANNEL } : null,
    });
  } catch (e) {
    log('warn', 'Уведомление не показано', e);
  }
}

export async function notifyReady(cardIds: string[]) {
  const cards = cardIds.map(getCard).filter((c): c is Card => !!c);
  if (!cards.length) return;
  if (AppState.currentState === 'active' && cards.some((c) => c.id === openCardId)) return;
  const title = cards.length > 1 ? `Готово: ${cards.length} карточки` : 'Карточка готова';
  await show(title, cards.map(line).join('\n'), cards[0].id);
}

export async function notifyFailed(cardId: string, reason: string) {
  if (AppState.currentState === 'active' && cardId === openCardId) return;
  const c = getCard(cardId);
  await show('Не удалось разобрать', `${c?.title ?? 'Запись'}: ${reason}. Нажми, чтобы открыть и повторить.`, cardId);
}

export async function notifyInfo(title: string, body: string) {
  try {
    if (!notificationsOn()) return;
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    await Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: Platform.OS === 'android' ? { channelId: READY_CHANNEL } : null,
    });
  } catch (e) {
    log('warn', 'Уведомление не показано', e);
  }
}
