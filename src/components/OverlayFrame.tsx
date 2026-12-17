import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';

/** Плавный вход и выход экрана: сдвиг справа (или снизу для панелей). Всё на нативном потоке. */
export function OverlayFrame({ children, leaving, hidden, mode = 'slide', bg }: { children: ReactNode; leaving?: boolean; hidden?: boolean; mode?: 'slide' | 'fade'; bg: string }) {
  const { width } = useWindowDimensions();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 230, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v]);
  useEffect(() => {
    if (leaving) Animated.timing(v, { toValue: 0, duration: 190, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start();
  }, [leaving, v]);
  const style =
    mode === 'fade'
      ? { opacity: v }
      : { opacity: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [width * 0.35, 0] }) }] };
  return (
    <Animated.View pointerEvents={leaving ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, { backgroundColor: bg }, style, hidden && { display: 'none' }]}>
      {children}
    </Animated.View>
  );
}
