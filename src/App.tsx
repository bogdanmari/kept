import * as Notifications from 'expo-notifications';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { db } from './db';
import { log } from './db/log';
import { ErrorBoundary } from './ErrorBoundary';
import { NavProvider, useNav, type Tab } from './nav';
import { processQueue } from './pipeline';
import { initNotifications } from './reminders';
import { CalendarScreen } from './screens/CalendarScreen';
import { CaptureScreen } from './screens/CaptureScreen';
import { CardScreen } from './screens/CardScreen';
import { JournalScreen } from './screens/JournalScreen';
import { MapScreen } from './screens/MapScreen';
import { SearchScreen } from './screens/SearchScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { WantScreen } from './screens/WantScreen';
import { useColors } from './theme';
import { ToastProvider } from './toast';

// Ловим ошибки вне экранов и пишем их в журнал
const g = globalThis as unknown as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } };
if (g.ErrorUtils) {
  const prev = g.ErrorUtils.getGlobalHandler();
  g.ErrorUtils.setGlobalHandler((e, fatal) => {
    try {
      log('error', `${fatal ? 'Критическая ошибка' : 'Ошибка'}: ${e instanceof Error ? e.message : String(e)}`, e);
    } catch {}
    prev(e, fatal);
  });
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'want', label: 'Хочу', icon: '✨' },
  { id: 'calendar', label: 'Календарь', icon: '📅' },
  { id: 'map', label: 'Карта', icon: '🗺️' },
  { id: 'search', label: 'Поиск', icon: '🔍' },
];

function TabBar() {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const btn = (t: (typeof TABS)[number]) => (
    <Pressable key={t.id} style={styles.tab} onPress={() => nav.setTab(t.id)}>
      <Text style={{ fontSize: 20, opacity: nav.tab === t.id ? 1 : 0.55 }}>{t.icon}</Text>
      <Text style={{ fontSize: 11, color: nav.tab === t.id ? c.accent : c.textDim, fontWeight: nav.tab === t.id ? '700' : '400' }}>{t.label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.tabbar, { backgroundColor: c.surface, borderColor: c.border, paddingBottom: insets.bottom + 6 }]}>
      {btn(TABS[0])}
      {btn(TABS[1])}
      <Pressable
        onPress={() => nav.push({ name: 'capture' })}
        onLongPress={() => nav.push({ name: 'capture', voice: true })}
        style={[styles.plus, { backgroundColor: c.accent }]}
      >
        <Text style={{ fontSize: 30, color: c.accentText, marginTop: -2 }}>+</Text>
      </Pressable>
      {btn(TABS[2])}
      {btn(TABS[3])}
    </View>
  );
}

function Shell() {
  const c = useColors();
  const nav = useNav();
  const { hasShareIntent, shareIntent, resetShareIntent, error } = useShareIntentContext();
  const stackLen = useRef(0);
  stackLen.current = nav.stack.length;

  useEffect(() => {
    if (hasShareIntent) {
      log('info', 'Получено через «Поделиться»', { type: shareIntent.type, text: shareIntent.text?.slice(0, 200), files: shareIntent.files?.map((f) => f.mimeType) });
      nav.push({ name: 'capture', share: shareIntent });
    }
  }, [hasShareIntent]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (error) log('error', 'Ошибка приёма «Поделиться»', error);
  }, [error]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stackLen.current > 0) {
        nav.pop();
        return true;
      }
      if (nav.tab !== 'want') {
        nav.setTab('want');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [nav]);

  useEffect(() => {
    const open = (r: Notifications.NotificationResponse | null) => {
      const id = r?.notification.request.content.data?.cardId;
      if (typeof id === 'string') nav.push({ name: 'card', id });
    };
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      open(last);
      void Notifications.clearLastNotificationResponseAsync?.();
    }
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const top = nav.stack[nav.stack.length - 1];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flex: 1 }}>
        {nav.tab === 'want' && <WantScreen />}
        {nav.tab === 'calendar' && <CalendarScreen />}
        {nav.tab === 'map' && <MapScreen />}
        {nav.tab === 'search' && <SearchScreen />}
      </View>
      <TabBar />
      {nav.stack.map((o, i) => (
        <View key={i} style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }, o !== top && { display: 'none' }]}>
          <ErrorBoundary>
            {o.name === 'card' && <CardScreen id={o.id} />}
            {o.name === 'capture' && <CaptureScreen share={o.share} voice={o.voice} onDone={o.share ? resetShareIntent : undefined} />}
            {o.name === 'settings' && <SettingsScreen />}
            {o.name === 'journal' && <JournalScreen />}
          </ErrorBoundary>
        </View>
      ))}
    </View>
  );
}

export default function App() {
  useEffect(() => {
    try {
      db();
      log('info', 'Приложение запущено');
    } catch (e) {
      console.warn('DB init failed', e);
    }
    initNotifications().catch((e) => log('error', 'Уведомления не настроились', e));
    void processQueue();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void processQueue();
    });
    const timer = setInterval(() => void processQueue(), 30_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);

  return (
    <ShareIntentProvider options={{ resetOnBackground: false }}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <ErrorBoundary>
            <NavProvider>
              <ToastProvider>
                <Shell />
              </ToastProvider>
            </NavProvider>
          </ErrorBoundary>
          <StatusBar style="auto" />
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ShareIntentProvider>
  );
}

const styles = StyleSheet.create({
  tabbar: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  tab: { flex: 1, alignItems: 'center', gap: 2 },
  plus: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginTop: -24, elevation: 4 },
});
