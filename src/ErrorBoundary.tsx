import * as Clipboard from 'expo-clipboard';
import { Component, type ReactNode } from 'react';
import { ScrollView, Text, Pressable, View } from 'react-native';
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
  }

  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    return (
      <View style={{ flex: 1, backgroundColor: '#FFF4F2', padding: 20, paddingTop: 60 }}>
        <Text style={{ fontSize: 22, fontWeight: '700', color: '#8C1D18' }}>😵 Что-то сломалось</Text>
        <Text style={{ marginTop: 8, color: '#5B2A26' }}>Сделай скриншот этого экрана или скопируй отчёт и пришли Claude.</Text>
        <ScrollView style={{ marginVertical: 16, backgroundColor: '#fff', borderRadius: 12, padding: 12 }}>
          <Text selectable style={{ fontFamily: 'monospace', fontSize: 12, color: '#222' }}>
            {e.name}: {e.message}
            {'\n\n'}
            {(e.stack ?? '').slice(0, 2500)}
          </Text>
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            style={{ flex: 1, backgroundColor: '#8C1D18', padding: 14, borderRadius: 12, alignItems: 'center' }}
            onPress={() => {
              let rows: ReturnType<typeof readLogs> = [];
              try {
                rows = readLogs(40);
              } catch {}
              void Clipboard.setStringAsync(`${e.name}: ${e.message}\n${e.stack ?? ''}\n\n${reportText(rows)}`);
            }}
          >
            <Text style={{ color: '#fff', fontWeight: '600' }}>📋 Скопировать отчёт</Text>
          </Pressable>
          <Pressable
            style={{ flex: 1, backgroundColor: '#eee', padding: 14, borderRadius: 12, alignItems: 'center' }}
            onPress={() => this.setState({ error: null })}
          >
            <Text style={{ fontWeight: '600' }}>Попробовать снова</Text>
          </Pressable>
        </View>
      </View>
    );
  }
}
