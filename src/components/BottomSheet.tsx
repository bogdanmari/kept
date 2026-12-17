import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useColors } from '../theme';

/** Панель снизу, как в Google Maps: компактно → потянуть вверх = на весь экран → вниз = закрыть. */
export function BottomSheet({
  compact,
  full,
  onClose,
  compactHeight = 210,
}: {
  compact: ReactNode;
  full: ReactNode;
  onClose: () => void;
  compactHeight?: number;
}) {
  const c = useColors();
  const { height } = useWindowDimensions();
  const fullH = Math.round(height * 0.88);
  const [expanded, setExpanded] = useState(false);
  const h = useRef(new Animated.Value(0)).current;
  const base = useRef(compactHeight);

  const animateTo = (to: number, done?: () => void) =>
    Animated.spring(h, { toValue: to, useNativeDriver: false, bounciness: 0, speed: 18 }).start(() => done?.());

  useEffect(() => {
    animateTo(compactHeight);
    base.current = compactHeight;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
        onPanResponderMove: (_, g) => h.setValue(Math.max(60, Math.min(fullH, base.current - g.dy))),
        onPanResponderRelease: (_, g) => {
          const cur = base.current - g.dy;
          if (g.vy > 1.2 || cur < compactHeight * 0.6) {
            animateTo(0, onClose);
            return;
          }
          const goFull = g.vy < -0.6 || cur > (compactHeight + fullH) / 2;
          if (Math.abs(g.dy) < 4) {
            // нажатие на ручку переключает
            const next = base.current === fullH ? compactHeight : fullH;
            base.current = next;
            setExpanded(next === fullH);
            animateTo(next);
            return;
          }
          base.current = goFull ? fullH : compactHeight;
          setExpanded(goFull);
          animateTo(base.current);
        },
      }),
    [fullH, compactHeight], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <Animated.View style={[styles.sheet, { height: h, backgroundColor: c.surface, borderColor: c.border }]}>
      <View {...pan.panHandlers} style={styles.handleArea}>
        <View style={[styles.handle, { backgroundColor: c.border }]} />
      </View>
      <View style={{ flex: 1 }}>{expanded ? full : compact}</View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: StyleSheet.hairlineWidth, elevation: 12, overflow: 'hidden' },
  handleArea: { height: 28, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 44, height: 5, borderRadius: 3 },
});
