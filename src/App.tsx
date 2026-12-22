import * as Notifications from 'expo-notifications';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { folderAsked, pickFolder, setFolderAsked } from './folder';
import { startMirror } from './vault/mirror';
import { ensureInternal, folderCardCount, rebuildFromFolder, scanFolder } from './vault/sync';
import { convertOldFolder, migrateIfNeeded } from './vault/migrate';
import { Target } from './vault/target';
import { Alert, AppState, BackHandler, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { db, freshDb } from './db';
import { extractUrl } from './originals';
import { log } from './db/log';
import { ErrorBoundary } from './ErrorBoundary';
import { OverlayFrame } from './components/OverlayFrame';
import { NavProvider, useNav } from './nav';
import { processQueue, watchNetwork } from './pipeline';
import { seedFields } from './fields';
import { currentCoords } from './location';
import { ensurePermission, initNotifications } from './reminders';
import { initReadyChannel } from './notify';
import { AskScreen } from './screens/AskScreen';
import { ChatScreen } from './screens/ChatScreen';
import { PhotoScreen } from './screens/PhotoScreen';
import { ArchiveScreen } from './screens/ArchiveScreen';
import { CalendarScreen } from './screens/CalendarScreen';
import { CaptureScreen } from './screens/CaptureScreen';
import { CardScreen } from './screens/CardScreen';
import { CardSetupScreen } from './screens/CardSetupScreen';
import { HomeScreen } from './screens/HomeScreen';
import { JournalScreen } from './screens/JournalScreen';
import { LocationPickerScreen } from './screens/LocationPickerScreen';
import { MapScreen } from './screens/MapScreen';
import { HelpScreen, SettingsScreen } from './screens/SettingsScreen';
import { SearchScreen } from './screens/SearchScreen';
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

function Shell() {
  const c = useColors();
  const nav = useNav();
  const { hasShareIntent, shareIntent, resetShareIntent, error } = useShareIntentContext();
  const stackLen = useRef(0);
  stackLen.current = nav.stack.filter((o) => !o.leaving).length;

  // Каждое новое «Поделиться» открывает окно сохранения. Данные сразу копируем в экран и сбрасываем,
  // иначе следующее «Поделиться» (особенно после кнопки «назад») не замечалось.
  useEffect(() => {
    if (!hasShareIntent) return;
    const si = shareIntent;
    log('info', 'Получено через «Поделиться»', { type: si.type, text: si.text?.slice(0, 200), webUrl: si.webUrl, files: si.files?.map((f) => f.mimeType) });
    // «Поделиться» открывает общий чат: содержимое уже в строке ввода, можно дописать пару слов
    const files = (si.files ?? []).map((f) => ({ path: f.path, mimeType: f.mimeType, fileName: f.fileName }));
    const url = si.webUrl || extractUrl(si.text);
    const text = [si.text && si.text !== url ? si.text : null, url && !(si.text ?? '').includes(url) ? url : null].filter(Boolean).join('\n') || url || '';
    nav.replaceTop({ name: 'chat', prefill: { text, files } });
    resetShareIntent();
  }, [hasShareIntent, shareIntent]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (error) log('error', 'Ошибка приёма «Поделиться»', error);
  }, [error]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stackLen.current > 0) {
        nav.pop();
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


  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <HomeScreen />
      {nav.stack.map((o, i) => (
        <OverlayFrame
          key={o.k ?? i}
          bg={o.name === 'ask' ? 'transparent' : o.name === 'photo' ? '#000' : c.bg}
          mode={o.name === 'ask' || o.name === 'photo' ? 'fade' : 'slide'}
          leaving={o.leaving}
          hidden={i < nav.stack.length - 3}
        >
          <ErrorBoundary>
            {o.name === 'card' && <CardScreen id={o.id} draft={o.draft} />}
            {o.name === 'capture' && <CaptureScreen share={o.share} voice={o.voice} />}
            {o.name === 'space' && o.space === 'calendar' && <CalendarScreen />}
            {o.name === 'space' && o.space === 'map' && <MapScreen />}
            {o.name === 'space' && o.space === 'archive' && <ArchiveScreen />}
            {o.name === 'pickLocation' && <LocationPickerScreen cardId={o.cardId} field={o.field} />}
            {o.name === 'settings' && <SettingsScreen />}
            {o.name === 'search' && <SearchScreen filter={o.filter} />}
            {o.name === 'help' && <HelpScreen />}
            {o.name === 'journal' && <JournalScreen />}
            {o.name === 'photo' && <PhotoScreen cardId={o.cardId} />}
            {o.name === 'cardSetup' && <CardSetupScreen typeId={o.typeId} />}
            {o.name === 'ask' && <AskScreen />}
            {o.name === 'chat' && <ChatScreen context={o.context} focusId={o.focusId} prefill={o.prefill} onClose={nav.pop} />}
          </ErrorBoundary>
        </OverlayFrame>
      ))}
    </View>
  );
}

/** Первый запуск: один раз просим доступ к «Документам», чтобы файлы Kept лежали на виду и пережили переустановку. */
function askFolderOnce() {
  if (folderAsked()) return;
  Alert.alert(
    'Где хранить файлы',
    'Kept положит оригиналы и карточки в папку «Документы/Kept»: её видно в файлах телефона, и она останется, даже если удалить приложение. Сейчас откроется выбор папки: просто нажми «Использовать эту папку».',
    [
      { text: 'Позже', style: 'cancel', onPress: () => void setFolderAsked() },
      { text: 'Разрешить', onPress: () => void pickFolder() },
    ],
  );
}

/** Папка Kept при запуске: новая база собирается из папки, иначе подхватываем правки, сделанные в файлах. */
async function startVault() {
  ensureInternal();
  try {
    if (freshDb && folderCardCount(Target.current()) > 0) {
      await convertOldFolder();
      await rebuildFromFolder();
      await migrateIfNeeded();
    } else {
      await migrateIfNeeded();
      await scanFolder(true);
    }
  } catch (e) {
    log('warn', 'Папка Kept не прочиталась при запуске', e);
  }
}

export default function App() {
  useEffect(() => {
    try {
      db();
      if (freshDb) seedFields();
      log('info', 'Приложение запущено');
    } catch (e) {
      console.warn('DB init failed', e);
    }
    initNotifications()
      .then(initReadyChannel)
      .catch((e) => log('error', 'Уведомления не настроились', e));
    void processQueue();
    const stopMirror = startMirror();
    void startVault();
    const unwatch = watchNetwork();
    // Геолокация: разрешение спрашиваем один раз при первом запуске
    // Разрешения спрашиваем по очереди: сначала уведомления, потом геолокация
    setTimeout(() => {
      void ensurePermission()
        .catch(() => false)
        .then(() => currentCoords())
        .catch(() => null)
        .then(() => askFolderOnce());
    }, 1200);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        void processQueue();
        void scanFolder();
      }
    });
    const timer = setInterval(() => void processQueue(), 30_000);
    return () => {
      sub.remove();
      stopMirror();
      unwatch();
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

