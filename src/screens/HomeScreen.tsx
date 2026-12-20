import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Icon } from '../components/Icon';
import { Text } from '../components/Text';
import { useNav } from '../nav';
import { useColors } from '../theme';
import { Expanded } from './home/Expanded';
import { HomeMain } from './home/HomeMain';
import type { Ex } from './home/shared';
import { Pinned } from './home/Pinned';

/** Закреплённые пространства: каждое свой экран справа от главной. */
const PINNED = ['want', 'calendar'] as const;

/** Главный экран: главная + закреплённые пространства свайпом вбок, внизу плашка голоса. */
export function HomeScreen() {
  const c = useColors();
  const nav = useNav();
  const { width } = useWindowDimensions();
  const pager = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState(false);
  const [ribbon, setRibbon] = useState(false);
  const [ex, setEx] = useState<{ stack: Ex[]; fromY: number; closing: boolean } | null>(null);

  const toHome = () => {
    pager.current?.scrollTo({ x: 0, animated: true });
    setPage(0);
  };

  const back = () => {
    if (!ex) return;
    if (ex.stack.length > 1) setEx({ ...ex, stack: ex.stack.slice(0, -1) });
    else setEx({ ...ex, closing: true });
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.stack.some((o) => !o.leaving)) return false;
      if (ex) {
        back();
        return true;
      }
      if (search) {
        setSearch(false);
        return true;
      }
      if (page > 0) {
        toHome();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={!ex && !search && !ribbon}
        keyboardShouldPersistTaps="handled"
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        <View style={{ width }}>
          <HomeMain searching={search} onSearch={setSearch} onRibbonTouch={setRibbon} onExpand={(e, y) => setEx({ stack: [e], fromY: y, closing: false })} />
        </View>
        {PINNED.map((s) => (
          <View key={s} style={{ width }}>
            <Pinned space={s} onBack={toHome} />
          </View>
        ))}
      </ScrollView>
      {ex ? (
        <Expanded
          stack={ex.stack}
          fromY={ex.fromY}
          closing={ex.closing}
          onBack={back}
          onPush={(e) => setEx({ ...ex, stack: [...ex.stack, e] })}
          onClosed={() => setEx(null)}
        />
      ) : null}
      {!ex && !search ? <BottomBar pages={1 + PINNED.length} page={page} /> : null}
    </View>
  );
}

/** Низ экрана: широкая плашка «Скажи или спроси…» с микрофоном, рядом маленький «+», над ними точки экранов. */
function BottomBar({ pages, page }: { pages: number; page: number }) {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const bottom = insets.bottom + 14;
  return (
    <>
      <View pointerEvents="none" style={[styles.fade, { height: bottom + 130 }]}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="f" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={c.bg} stopOpacity={0} />
              <Stop offset="0.6" stopColor={c.bg} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#f)" />
        </Svg>
      </View>
      {pages > 1 ? (
        <View pointerEvents="none" style={[styles.dots, { bottom: page > 0 ? insets.bottom + 18 + 29 : bottom + 56 + 14 }]}>
          {Array.from({ length: pages }, (_, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: c.text, opacity: i === page ? 1 : 0.25 }, i === page && { width: 18 }]} />
          ))}
        </View>
      ) : null}
      {page > 0 ? (
        <Pressable
          onPress={() => nav.push({ name: 'ask' })}
          style={({ pressed }) => [styles.fab, { bottom: insets.bottom + 18, backgroundColor: c.lime, opacity: pressed ? 0.8 : 1 }]}
        >
          <Icon name="mic" size={26} stroke={2.2} color={c.limeText} />
        </Pressable>
      ) : (
      <View style={[styles.bar, { bottom }]}>
        <Pressable
          onPress={() => nav.push({ name: 'ask' })}
          style={({ pressed }) => [
            styles.say,
            { backgroundColor: c.pill, borderColor: c.pillBorder, opacity: pressed ? 0.85 : 1 },
            c.dark && { elevation: 0, shadowOpacity: 0 },
          ]}
        >
          <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c.pillText }} numberOfLines={1}>
            Скажи или спроси…
          </Text>
          <View style={[styles.mic, { backgroundColor: c.lime }]}>
            <Icon name="mic" size={20} color={c.limeText} />
          </View>
        </Pressable>
        <Pressable
          onPress={() => nav.push({ name: 'capture' })}
          onLongPress={() => nav.push({ name: 'capture', voice: true })}
          style={({ pressed }) => [styles.plus, { backgroundColor: c.bg, borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}
        >
          <Icon name="plus" size={26} stroke={2.6} color={c.text} />
        </Pressable>
      </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dots: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  bar: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  say: {
    flex: 1,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 18,
    paddingRight: 7,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
  },
  mic: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  fab: { position: 'absolute', right: 18, width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', elevation: 8, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
  plus: { width: 56, height: 56, borderRadius: 28, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
