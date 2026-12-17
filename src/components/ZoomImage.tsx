import { useMemo, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, type GestureResponderEvent } from 'react-native';

/** Картинка с приближением двумя пальцами, перетаскиванием и двойным касанием. */
export function ZoomImage({ uri }: { uri: string }) {
  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const st = useRef({ scale: 1, x: 0, y: 0, startDist: 0, startScale: 1, startX: 0, startY: 0, lastTap: 0 }).current;

  const dist = (e: GestureResponderEvent) => {
    const [a, b] = e.nativeEvent.touches;
    return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
  };
  const apply = () => {
    scale.setValue(st.scale);
    tx.setValue(st.x);
    ty.setValue(st.y);
  };
  const reset = () => {
    st.scale = 1;
    st.x = 0;
    st.y = 0;
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, useNativeDriver: true }),
      Animated.spring(tx, { toValue: 0, useNativeDriver: true }),
      Animated.spring(ty, { toValue: 0, useNativeDriver: true }),
    ]).start();
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          st.startScale = st.scale;
          st.startX = st.x;
          st.startY = st.y;
          st.startDist = e.nativeEvent.touches.length >= 2 ? dist(e) : 0;
        },
        onPanResponderMove: (e, g) => {
          if (e.nativeEvent.touches.length >= 2) {
            const d = dist(e);
            if (!st.startDist) {
              st.startDist = d;
              st.startScale = st.scale;
              return;
            }
            st.scale = Math.min(5, Math.max(1, (st.startScale * d) / st.startDist));
          } else if (st.scale > 1) {
            st.x = st.startX + g.dx;
            st.y = st.startY + g.dy;
          }
          apply();
        },
        onPanResponderRelease: (_e, g) => {
          const tap = Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6;
          if (tap) {
            const now = Date.now();
            if (now - st.lastTap < 300) {
              if (st.scale > 1) reset();
              else {
                st.scale = 2.5;
                apply();
              }
              st.lastTap = 0;
            } else st.lastTap = now;
          }
          if (st.scale <= 1.02) reset();
          st.startDist = 0;
        },
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <Animated.Image
      {...responder.panHandlers}
      source={{ uri }}
      resizeMode="contain"
      style={[StyleSheet.absoluteFill, { transform: [{ translateX: tx }, { translateY: ty }, { scale }] }]}
    />
  );
}
