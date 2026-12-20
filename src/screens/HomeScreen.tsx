import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../components/Icon';
import { useNav } from '../nav';
import { useColors } from '../theme';
import { ChatScreen } from './ChatScreen';
import { Expanded } from './home/Expanded';
import { HomeMain } from './home/HomeMain';
import type { Ex } from './home/shared';
import { TodayScreen } from './TodayScreen';
import { useKeyboardOpen } from '../keyboard';

/** Слева чат, в центре главная, справа «Лента». */
const PAGES: { id: 'chat' | 'home' | 'today'; icon: IconName | 'dot' }[] = [
  { id: 'chat', icon: 'chat' },
  { id: 'home', icon: 'dot' },
  { id: 'today', icon: 'today' },
];
const HOME = 1;

export function HomeScreen() {
  const c = useColors();
  const nav = useNav();
  const { width } = useWindowDimensions();
  const pager = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(HOME);
  const [search, setSearch] = useState(false);
  const [ribbon, setRibbon] = useState(false);
  const kbOpen = useKeyboardOpen();
  const [ex, setEx] = useState<{ stack: Ex[]; fromY: number; closing: boolean } | null>(null);

  const go = (i: number, animated = true) => {
    pager.current?.scrollTo({ x: i * width, animated });
    setPage(i);
  };
  // Открываемся на главной; при повороте экрана держим текущую страницу
  useEffect(() => {
    const t = setTimeout(() => go(page, false), 0);
    return () => clearTimeout(t);
  }, [width]); // eslint-disable-line react-hooks/exhaustive-deps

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
      if (page !== HOME) {
        go(HOME);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={!ex && !search && !ribbon}
        keyboardShouldPersistTaps="handled"
        contentOffset={{ x: HOME * width, y: 0 }}
        scrollEventThrottle={32}
        onScroll={(e) => {
          // Страница меняется, как только перелистнули больше половины, — значки внизу сразу знают, где мы
          const p = Math.round(e.nativeEvent.contentOffset.x / width);
          if (p !== page) setPage(p);
        }}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        <View style={{ width }}>
          <ChatScreen active={page === 0} />
        </View>
        <View style={{ width }}>
          <HomeMain searching={search} onSearch={setSearch} onRibbonTouch={setRibbon} onExpand={(e, y) => setEx({ stack: [e], fromY: y, closing: false })} />
        </View>
        <View style={{ width }}>
          <TodayScreen />
        </View>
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
      {!ex && !search && !kbOpen && page !== 0 ? <Pager page={page} /> : null}
    </View>
  );
}

/** Подсказка внизу: полупрозрачные значки экранов, текущий ярче. Не нажимаются, только показывают, куда листать. */
function Pager({ page }: { page: number }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="none" style={[styles.pager, { bottom: insets.bottom + 14, backgroundColor: c.bg }]}>
      {PAGES.map((p, i) => (
        <View key={p.id} style={{ opacity: i === page ? 0.9 : 0.3 }}>
          {p.icon === 'dot' ? <View style={[styles.dot, { backgroundColor: c.text }]} /> : <Icon name={p.icon} size={17} color={c.text} />}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pager: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 14, height: 30, borderRadius: 15 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
