import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from './theme';

/** Плашка снизу. С `undo` она живёт 5 секунд, показывает обратный отсчёт и кнопку «Отменить»;
 * `onTimeout` срабатывает, если отменить не успели (или плашку сменила другая). */
type Toast = {
  text: string;
  action?: { label: string; run: () => void };
  undo?: { run: () => void; onTimeout?: () => void; seconds?: number };
};
const Ctx = createContext<(t: Toast) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(Toast & { id: number }) | null>(null);
  const [left, setLeft] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const current = useRef<Toast | null>(null);
  const seq = useRef(0);
  const c = useColors();
  const insets = useSafeAreaInsets();

  const finish = useCallback((undone: boolean) => {
    const t = current.current;
    current.current = null;
    if (timer.current) clearTimeout(timer.current);
    if (tick.current) clearInterval(tick.current);
    if (t?.undo && !undone) t.undo.onTimeout?.();
  }, []);

  const show = useCallback(
    (t: Toast) => {
      finish(false);
      current.current = t;
      const secs = t.undo ? t.undo.seconds ?? 5 : 4;
      setLeft(secs);
      setToast({ ...t, id: ++seq.current });
      if (t.undo) tick.current = setInterval(() => setLeft((v) => Math.max(1, v - 1)), 1000);
      timer.current = setTimeout(() => {
        finish(false);
        setToast(null);
      }, secs * 1000);
    },
    [finish],
  );
  useEffect(() => () => finish(false), [finish]);

  return (
    <Ctx.Provider value={show}>
      {children}
      {toast ? (
        <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 90 }]}>
          <View style={[styles.toast, { backgroundColor: c.text }]}>
            {toast.undo ? (
              <View style={[styles.count, { borderColor: c.lime }]}>
                <Text style={{ color: c.bg, fontSize: 13, fontWeight: '800' }}>{left}</Text>
              </View>
            ) : null}
            <Text style={{ color: c.bg, flex: 1, fontWeight: '600' }} numberOfLines={2}>
              {toast.text}
            </Text>
            {toast.undo ? (
              <Pressable
                onPress={() => {
                  const run = toast.undo!.run;
                  finish(true);
                  setToast(null);
                  run();
                }}
                hitSlop={10}
              >
                <Text style={{ color: c.lime, fontWeight: '800' }}>Отменить</Text>
              </Pressable>
            ) : toast.action ? (
              <Pressable
                onPress={() => {
                  toast.action!.run();
                  finish(true);
                  setToast(null);
                }}
                hitSlop={10}
              >
                <Text style={{ color: c.lime, fontWeight: '800' }}>{toast.action.label}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 26, paddingHorizontal: 18, paddingVertical: 14, elevation: 6 },
  count: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
