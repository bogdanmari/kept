import { registerRootComponent } from 'expo';
import 'react-native-gesture-handler';

// Любая необработанная ошибка JS сначала попадает в журнал телефона (logcat), потом — обычному обработчику
const g = globalThis as unknown as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } };
if (g.ErrorUtils) {
  const prev = g.ErrorUtils.getGlobalHandler();
  g.ErrorUtils.setGlobalHandler((e, fatal) => {
    console.error('[fatal]', fatal ? 'FATAL' : 'error', e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e));
    prev(e, fatal);
  });
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const App = require('./src/App').default;

registerRootComponent(App);
