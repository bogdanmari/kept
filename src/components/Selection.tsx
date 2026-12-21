import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { archiveWithUndo, deleteForever, moveToTrash, restoreFromTrash } from '../actions';
import { useColors } from '../theme';
import { useToast } from '../toast';
import { Icon } from './Icon';
import { Text } from './Text';
import { IconButton } from './ui';

export type Selection = {
  on: boolean;
  ids: Set<string>;
  start: (id: string) => void;
  toggle: (id: string) => void;
  all: () => void;
  clear: () => void;
};

/** Выбор нескольких карточек: долгое нажатие включает, дальше нажатия отмечают. */
export function useSelection(visibleIds: string[]): Selection {
  const [ids, setIds] = useState<Set<string> | null>(null);
  const clear = useCallback(() => setIds(null), []);
  const start = useCallback((id: string) => setIds(new Set([id])), []);
  const toggle = useCallback(
    (id: string) =>
      setIds((s) => {
        const n = new Set(s ?? []);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n.size ? n : null;
      }),
    [],
  );
  // Список берём через ref: новый массив на каждой отрисовке не должен менять сам выбор
  const visible = useRef(visibleIds);
  visible.current = visibleIds;
  const key = visibleIds.join(',');
  const all = useCallback(() => setIds(new Set(visible.current)), []);
  // Карточки, которых больше нет в списке (удалили, перенесли), из выбора убираются
  useEffect(() => {
    setIds((s) => {
      if (!s) return s;
      const vis = new Set(visible.current);
      const n = new Set([...s].filter((x) => vis.has(x)));
      return n.size === s.size ? s : n.size ? n : null;
    });
  }, [key]);
  // Системная «назад» сначала выключает выбор
  useEffect(() => {
    if (!ids) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setIds(null);
      return true;
    });
    return () => sub.remove();
  }, [ids]);
  return useMemo(() => ({ on: !!ids, ids: ids ?? new Set(), start, toggle, all, clear }), [ids, start, toggle, all, clear]);
}

/** Шапка режима выбора: «× Выбрано N» и «Все». */
export function SelectionHeader({ sel, topInset = 0 }: { sel: Selection; topInset?: number }) {
  const c = useColors();
  return (
    <View style={[styles.head, { paddingTop: topInset + 8 }]}>
      <IconButton icon="close" onPress={sel.clear} />
      <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
        Выбрано {sel.ids.size}
      </Text>
      <Pressable onPress={sel.all} hitSlop={12}>
        <Text style={{ fontSize: 15, fontWeight: '700', color: c.text }}>Все</Text>
      </Pressable>
    </View>
  );
}

/** Нижняя панель выбора: «В архив» (в архиве «Вернуть») и «Удалить». */
export function SelectionBar({ sel, archived, trash }: { sel: Selection; archived?: boolean; trash?: boolean }) {
  const c = useColors();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const ids = [...sel.ids];
  return (
    <View style={[styles.bar, { bottom: insets.bottom + 12, backgroundColor: c.dark ? '#1C1D1B' : '#111' }]}>
      <Pressable
        onPress={() => {
          if (trash) restoreFromTrash(ids, toast);
          else archiveWithUndo(ids, toast, !archived);
          sel.clear();
        }}
        style={({ pressed }) => [styles.btn, { backgroundColor: 'rgba(255,255,255,0.1)', opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon name={archived || trash ? 'undo' : 'archive'} size={18} color="#fff" />
        <Text style={styles.btnText}>{archived || trash ? 'Вернуть' : 'В архив'}</Text>
      </Pressable>
      <Pressable
        onPress={() => (trash ? deleteForever(ids, toast, sel.clear) : moveToTrash(ids, toast, null, sel.clear))}
        style={({ pressed }) => [styles.btn, { backgroundColor: c.danger, opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon name="trash" size={18} color="#fff" />
        <Text style={styles.btnText}>{trash ? 'Навсегда' : 'Удалить'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 20 },
  title: { flex: 1, fontSize: 26, fontWeight: '800', letterSpacing: -1 },
  bar: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', gap: 8, padding: 8, borderRadius: 30, elevation: 10 },
  btn: { flex: 1, height: 48, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
