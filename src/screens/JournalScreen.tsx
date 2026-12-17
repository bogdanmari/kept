import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import { useState } from 'react';
import { FlatList, Platform, Pressable, View } from 'react-native';
import { Text } from '../components/Text';
import { Button, Chip, Header, IconButton } from '../components/ui';
import { clearLogs, readLogs, type LogRow } from '../db/log';
import { useLive } from '../hooks';
import { formatDateTime } from '../lib/dates';
import { useNav } from '../nav';
import { useColors } from '../theme';
import { useToast } from '../toast';

const LEVEL: Record<string, string> = { error: 'ОШИБКА', warn: 'ВНИМАНИЕ', info: 'ИНФО', ai: 'ИИ' };

export function reportText(rows: LogRow[]): string {
  const extra = (Constants.expoConfig?.extra ?? {}) as { buildNumber?: number; commit?: string };
  const head = `Kept сборка ${extra.buildNumber} (${extra.commit}), Android ${Platform.Version}`;
  return [head, ...rows.map((r) => `[${r.created_at}] ${r.level.toUpperCase()} ${r.message}${r.details ? `\n${r.details.slice(0, 3000)}` : ''}`)].join('\n\n');
}

export function JournalScreen() {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const [onlyErrors, setOnlyErrors] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const rows = (useLive(() => readLogs(300)) ?? []).filter((r) => !onlyErrors || r.level === 'error' || r.level === 'warn');

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Журнал" left={<IconButton label="←" onPress={nav.pop} />} />
      <View style={{ paddingHorizontal: 22, gap: 10 }}>
        <Text style={{ color: c.textDim, lineHeight: 21 }}>Если что-то не так: нажми «Скопировать отчёт» и вставь его в чат с Claude, или пришли скриншот этого экрана.</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="Только ошибки" active={onlyErrors} onPress={() => setOnlyErrors(true)} />
          <Chip label="Всё, включая ответы ИИ" active={!onlyErrors} onPress={() => setOnlyErrors(false)} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            title="📋 Скопировать отчёт"
            style={{ flex: 1 }}
            onPress={async () => {
              await Clipboard.setStringAsync(reportText(rows.slice(0, 60)));
              toast({ text: 'Отчёт скопирован' });
            }}
          />
          <Button title="Очистить" kind="secondary" onPress={() => clearLogs()} />
        </View>
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 10, paddingBottom: 60 }}
        ListEmptyComponent={<Text style={{ color: c.textDim, textAlign: 'center', marginTop: 40, fontWeight: '600' }}>Ошибок нет</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => setOpen(open === item.id ? null : item.id)} style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: c.border }}>
            <Text style={{ color: item.level === 'error' ? c.danger : c.textDim, fontSize: 11, fontWeight: '700' }}>
              {LEVEL[item.level] ?? item.level} · {formatDateTime(item.created_at)}
            </Text>
            <Text style={{ color: c.text, marginTop: 2 }}>{item.message}</Text>
            {open === item.id && item.details ? (
              <Text selectable style={{ color: c.textDim, fontFamily: 'monospace', fontSize: 11, marginTop: 4 }}>
                {item.details}
              </Text>
            ) : null}
          </Pressable>
        )}
      />
    </View>
  );
}
