import * as Clipboard from 'expo-clipboard';
import { Component, type ReactNode } from 'react';
import { ScrollView, Pressable, View } from 'react-native';
import { Text } from './components/Text';
import { log, readLogs } from './db/log';
import { reportText } from './screens/JournalScreen';

type State = { error: Error | null };

/** Экран отчёта об ошибке: вместо белого экрана показывает, что сломалось, и даёт скопировать отчёт. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    log('error', `Экран упал: ${error.message}`, `${error.stack ?? ''}\n${info.componentStack ?? ''}`);
    console.error('[screen crash]', error.message);
  }

  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    return (
      <View style={{ flex: 1, backgroundColor: '#FFFFFF', padding: 22, paddingTop: 60 }}>
        <Text style={{ fontSize: 34, fontWeight: '900', letterSpacing: -1.2, color: '#0A0A0A' }}>Что-то сломалось</Text>
        <Text style={{ marginTop: 8, color: '#868686' }}>Сделай скриншот этого экрана или скопируй отчёт и пришли Claude.</Text>
        <ScrollView style={{ marginVertical: 16, backgroundColor: '#F3F3F1', borderRadius: 18, padding: 14 }}>
          <Text selectable style={{ fontFamily: 'monospace', fontSize: 12, color: '#222' }}>
            {e.name}: {e.message}
            {'\n\n'}
            {(e.stack ?? '').slice(0, 2500)}
          </Text>
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            style={{ flex: 1, backgroundColor: '#0A0A0A', padding: 15, borderRadius: 26, alignItems: 'center' }}
            onPress={() => {
              let rows: ReturnType<typeof readLogs> = [];
              try {
                rows = readLogs(40);
              } catch {}
              void Clipboard.setStringAsync(`${e.name}: ${e.message}\n${e.stack ?? ''}\n\n${reportText(rows)}`);
            }}
          >
            <Text style={{ color: '#fff', fontWeight: '700' }}>Скопировать отчёт</Text>
          </Pressable>
          <Pressable
            style={{ flex: 1, borderWidth: 1.5, borderColor: '#0A0A0A', padding: 14, borderRadius: 26, alignItems: 'center' }}
            onPress={() => this.setState({ error: null })}
          >
            <Text style={{ fontWeight: '700' }}>Попробовать снова</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}
