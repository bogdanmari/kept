import { Alert } from 'react-native';
import { archiveCards, deleteCards, trashCards } from './cards';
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

/** «Удалить» = в корзину. Без вопроса и без «Отменить»: из корзины карточку можно вернуть. */
export function moveToTrash(ids: string[], toast: ShowToast, title?: string | null, onDone?: () => void) {
  if (!ids.length) return;
  trashCards(ids, true);
  for (const id of ids) void cancelAllFor(id);
  onDone?.();
  toast({ text: ids.length === 1 && title ? `«${title}» в корзине` : `В корзине: ${ids.length} ${word(ids.length)}` });
}

export function restoreFromTrash(ids: string[], toast: ShowToast, onDone?: () => void) {
  if (!ids.length) return;
  trashCards(ids, false);
  for (const id of ids) void syncAutoReminders(id);
  onDone?.();
  toast({ text: ids.length === 1 ? 'Карточка вернулась' : `Вернулось: ${ids.length} ${word(ids.length)}` });
}

/** Из корзины навсегда: один вопрос на всю пачку. Файлы карточек уходят из папки, сохранения остаются. */
export function deleteForever(ids: string[], toast: ShowToast, onDone?: () => void) {
  if (!ids.length) return;
  const one = ids.length === 1;
  Alert.alert(one ? 'Удалить навсегда?' : `Удалить навсегда ${ids.length} ${word(ids.length)}?`, 'Вернуть уже не получится. Оригиналы останутся в папке Saves.', [
    { text: 'Отмена', style: 'cancel' },
    {
      text: 'Удалить',
      style: 'destructive',
      onPress: () => {
        for (const id of ids) void cancelAllFor(id);
        deleteCards(ids);
        onDone?.();
        toast({ text: one ? 'Удалено навсегда' : `Удалено навсегда: ${ids.length}` });
      },
    },
  ]);
}
