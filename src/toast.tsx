import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from './theme';

type Toast = { text: string; action?: { label: string; run: () => void } };
const Ctx = createContext<(t: Toast) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const c = useColors();
  const insets = useSafeAreaInsets();
  const show = useCallback((t: Toast) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(t);
    timer.current = setTimeout(() => setToast(null), 4000);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      {toast ? (
        <View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + 90 }]}>
          <View style={[styles.toast, { backgroundColor: c.text }]}>
            <Text style={{ color: c.bg, flex: 1 }}>{toast.text}</Text>
            {toast.action ? (
              <Pressable
                onPress={() => {
                  toast.action!.run();
                  setToast(null);
                }}
                hitSlop={10}
              >
                <Text style={{ color: c.accent, fontWeight: '700' }}>{toast.action.label}</Text>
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
  wrap: { position: 'absolute', left: 12, right: 12 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, elevation: 6 },
});
