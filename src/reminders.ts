import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { db, notifyChange } from './db';
import { log } from './db/log';
import { ulid } from './lib/ids';
import { hasTime, parseLocal } from './lib/dates';
import { getCard } from './cards';
import { notificationsOn } from './settings';

export const CHANNEL = 'reminders';

export type Reminder = { id: string; card_id: string; fire_at: string; notification_id: string | null; auto: number; done: number };

export async function initNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Напоминания',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
}

export async function ensurePermission(): Promise<boolean> {
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  const r = await Notifications.requestPermissionsAsync();
  return r.granted;
}

export function remindersFor(cardId: string): Reminder[] {
  return db().getAllSync<Reminder>('SELECT * FROM reminders WHERE card_id = ? ORDER BY fire_at', cardId);
}

async function schedule(cardId: string, at: Date, auto: boolean) {
  const card = getCard(cardId);
  if (!card || at.getTime() <= Date.now() + 30_000) return;
  let nid: string | null = null;
  try {
    // Выключены в настройках: напоминание запоминаем, но не ставим
    if (notificationsOn()) nid = await Notifications.scheduleNotificationAsync({
      content: {
        title: card.title ?? 'Kept',
        body: [card.summary, card.place_name, card.with_whom ? `с кем: ${card.with_whom}` : null].filter(Boolean).join(' · ') || 'Напоминание',
        data: { cardId },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
    });
  } catch (e) {
    log('error', 'Не удалось поставить напоминание', e);
  }
  db().runSync(
    'INSERT INTO reminders(id, card_id, fire_at, notification_id, auto, done) VALUES (?,?,?,?,?,0)',
    ulid(), cardId, at.toISOString(), nid, auto ? 1 : 0,
  );
}

async function cancel(r: Reminder) {
  if (r.notification_id) {
    try {
      await Notifications.cancelScheduledNotificationAsync(r.notification_id);
    } catch {}
  }
  db().runSync('DELETE FROM reminders WHERE id = ?', r.id);
}

/** Напоминания по умолчанию: накануне в 19:00 и за 2 часа до события со временем. */
export async function syncAutoReminders(cardId: string) {
  const card = getCard(cardId);
  for (const r of remindersFor(cardId).filter((r) => r.auto)) await cancel(r);
  if (!card || card.archived_at || !card.date_start) {
    notifyChange();
    return;
  }
  const d = parseLocal(card.date_start);
  if (!d) return;
  const eve = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 19, 0);
  await schedule(cardId, eve, true);
  if (hasTime(card.date_start)) await schedule(cardId, new Date(d.getTime() - 2 * 3600_000), true);
  notifyChange();
}

export async function addReminder(cardId: string, at: Date) {
  await ensurePermission();
  await schedule(cardId, at, false);
  notifyChange();
}

export async function removeReminder(id: string) {
  const r = db().getFirstSync<Reminder>('SELECT * FROM reminders WHERE id = ?', id);
  if (r) await cancel(r);
  notifyChange();
}

export async function cancelAllFor(cardId: string) {
  for (const r of remindersFor(cardId)) await cancel(r);
}

/** Напоминание из файла карточки (пересборка из папки): будущее ставим, прошедшее просто запоминаем. */
export async function restoreReminder(cardId: string, at: Date, auto: boolean, done: boolean) {
  if (!done && at.getTime() > Date.now() + 30_000) {
    await schedule(cardId, at, auto);
    return;
  }
  db().runSync(
    'INSERT INTO reminders(id, card_id, fire_at, notification_id, auto, done) VALUES (?,?,?,?,?,?)',
    ulid(), cardId, at.toISOString(), null, auto ? 1 : 0, done ? 1 : 0,
  );
}
