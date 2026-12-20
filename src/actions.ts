import { Alert } from 'react-native';
import { archiveCards, deleteCards, restoreCards, snapshotCards } from './cards';
import { cancelAllFor, syncAutoReminders } from './reminders';
import type { useToast } from './toast';

type ShowToast = ReturnType<typeof useToast>;

const word = (n: number) => {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return 'карточка';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'карточки';
  return 'карточек';
};

/** В архив (или обратно) сразу, с плашкой «Отменить» на 5 секунд. */
export function archiveWithUndo(ids: string[], toast: ShowToast, archived = true, title?: string | null) {
  if (!ids.length) return;
  archiveCards(ids, archived);
  for (const id of ids) void (archived ? cancelAllFor(id) : syncAutoReminders(id));
  const what = ids.length === 1 && title ? `«${title}»` : `${ids.length} ${word(ids.length)}`;
  toast({
    text: archived ? `${what} в архиве` : `${what}: вернул из архива`,
    undo: {
      run: () => {
        archiveCards(ids, !archived);
        for (const id of ids) void (archived ? syncAutoReminders(id) : cancelAllFor(id));
      },
    },
  });
}

/** Удаление: сначала один вопрос на всю пачку, потом карточки пропадают сразу,
 * а 5 секунд их можно вернуть из снимка. */
export function deleteWithUndo(ids: string[], toast: ShowToast, title?: string | null, onDone?: () => void) {
  if (!ids.length) return;
  const one = ids.length === 1;
  Alert.alert(
    one ? 'Удалить карточку?' : `Удалить ${ids.length} ${word(ids.length)}?`,
    `${one && title ? `«${title}» пропадёт из Kept.` : 'Карточки пропадут из Kept.'} Оригиналы останутся в папке, по ним можно собрать карточки заново.`,
    [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: () => {
          const snap = snapshotCards(ids);
          for (const id of ids) void cancelAllFor(id);
          deleteCards(ids);
          onDone?.();
          toast({
            text: one && title ? `«${title}» удалена` : `Удалено: ${ids.length} ${word(ids.length)}`,
            undo: {
              run: () => {
                restoreCards(snap);
                for (const id of ids) void syncAutoReminders(id);
              },
            },
          });
        },
      },
    ],
  );
}
