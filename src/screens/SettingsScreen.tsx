import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { exportBackup, importBackup } from '../backup';
import { Button, Chip, Header, IconButton, SectionTitle } from '../components/ui';
import { db } from '../db';
import { errorMessage, log } from '../db/log';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { pendingCount, rebuildAll, processQueue } from '../pipeline';
import { DEFAULT_MODEL, hasBuiltInKey, loadSettings, MODEL_OPTIONS, saveSettings } from '../settings';
import { setThemeMode, useColors, useThemeMode, type ThemeMode } from '../theme';
import { useToast } from '../toast';

export function SettingsScreen() {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const themeMode = useThemeMode();
  const [key, setKey] = useState('');
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const stats = useLive(() => ({
    total: db().getFirstSync<{ n: number }>('SELECT COUNT(*) n FROM cards')?.n ?? 0,
    archived: db().getFirstSync<{ n: number }>('SELECT COUNT(*) n FROM cards WHERE archived_at IS NOT NULL')?.n ?? 0,
    errors: db().getFirstSync<{ n: number }>("SELECT COUNT(*) n FROM cards WHERE state = 'error'")?.n ?? 0,
    pending: pendingCount(),
  }));

  useEffect(() => {
    void loadSettings().then((s) => {
      setKey(s.apiKey);
      setModel(s.model);
    });
  }, []);

  const extra = (Constants.expoConfig?.extra ?? {}) as { buildNumber?: number; commit?: string };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Настройки" left={<IconButton label="←" onPress={nav.pop} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <SectionTitle flush>Оформление</SectionTitle>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {([['light', 'Светлая'], ['dark', 'Тёмная'], ['system', 'Как в системе']] as [ThemeMode, string][]).map(([m, label]) => (
            <Chip key={m} label={label} active={themeMode === m} onPress={() => setThemeMode(m)} />
          ))}
        </View>
        <SectionTitle flush>ИИ (Gemini)</SectionTitle>
        <Text style={{ color: c.textDim, marginBottom: 10, lineHeight: 21 }}>
          {hasBuiltInKey() ? 'Ключ уже встроен в сборку. Поле ниже нужно, только чтобы заменить его.' : 'Вставь ключ Gemini API. Он хранится только на телефоне.'}
        </Text>
        <TextInput
          value={key}
          onChangeText={setKey}
          placeholder={hasBuiltInKey() ? 'встроенный ключ' : 'Ключ API'}
          placeholderTextColor={c.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          style={[styles.input, { color: c.text, borderColor: c.line }]}
        />
        <Text style={{ color: c.textDim, marginTop: 16, marginBottom: 8, fontSize: 12, fontWeight: '700' }}>Модель</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {MODEL_OPTIONS.map((m) => (
            <Chip key={m} label={m} active={model === m} onPress={() => setModel(m)} />
          ))}
        </View>
        <Button
          title="Сохранить"
          style={{ marginTop: 12 }}
          onPress={async () => {
            await saveSettings(key, model);
            toast({ text: 'Настройки сохранены' });
            void processQueue();
          }}
        />

        <SectionTitle flush>Карточки</SectionTitle>
        <View style={[styles.stats, { borderTopColor: c.line, borderBottomColor: c.border }]}>
          {[
            ['Всего', stats?.total ?? 0],
            ['В архиве', stats?.archived ?? 0],
            ['В очереди', stats?.pending ?? 0],
            ['С ошибкой', stats?.errors ?? 0],
          ].map(([label, n], i) => (
            <View key={String(label)} style={[{ flex: 1, paddingVertical: 10 }, i > 0 && { borderLeftWidth: 1, borderLeftColor: c.border, paddingLeft: 10 }]}>
              <Text style={{ color: c.text, fontSize: 26, fontWeight: '800', letterSpacing: -1 }}>{n}</Text>
              <Text style={{ color: c.textDim, fontSize: 12, fontWeight: '600' }} numberOfLines={1}>
                {label}
              </Text>
            </View>
          ))}
        </View>
        <Button
          title="Пересобрать все карточки"
          icon="refresh"
          kind="secondary"
          style={{ marginTop: 10 }}
          onPress={() =>
            Alert.alert('Пересобрать карточки?', 'ИИ заново разберёт все оригиналы. Твои правки сохранятся. Это расходует лимит бесплатного Gemini.', [
              { text: 'Отмена', style: 'cancel' },
              { text: 'Пересобрать', onPress: () => toast({ text: `В очереди: ${rebuildAll()}` }) },
            ])
          }
        />

        <SectionTitle flush>Копия данных</SectionTitle>
        <Text style={{ color: c.textDim, marginBottom: 10, lineHeight: 21 }}>
          Обычное обновление приложения данные не стирает. Копия нужна на всякий случай: все карточки, правки и оригиналы в одном zip-файле. Его можно сохранить в «Файлы», на Google Диск или отправить себе.
        </Text>
        <Button
          title="⬆️ Сохранить копию"
          kind="secondary"
          loading={busy === 'export'}
          onPress={async () => {
            setBusy('export');
            try {
              const r = await exportBackup();
              toast({ text: `Копия готова: ${r.cards} карточек, ${r.files} файлов` });
            } catch (e) {
              log('error', 'Экспорт не удался', e);
              toast({ text: `Не получилось: ${errorMessage(e)}` });
            } finally {
              setBusy(null);
            }
          }}
        />
        <Button
          title="⬇️ Загрузить копию"
          kind="secondary"
          style={{ marginTop: 10 }}
          loading={busy === 'import'}
          onPress={async () => {
            setBusy('import');
            try {
              const r = await importBackup();
              if (r) toast({ text: `Загружено: ${r.cards} новых карточек` });
            } catch (e) {
              log('error', 'Импорт не удался', e);
              toast({ text: `Не получилось: ${errorMessage(e)}` });
            } finally {
              setBusy(null);
            }
          }}
        />

        <SectionTitle flush>Если что-то сломалось</SectionTitle>
        <Button title="📋 Журнал ошибок" kind="secondary" onPress={() => nav.push({ name: 'journal' })} />

        <Text style={{ color: c.textDim, marginTop: 36, textAlign: 'center', fontSize: 12, fontWeight: '600' }}>
          Kept · сборка {extra.buildNumber ?? '?'} · {extra.commit ?? ''}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderBottomWidth: 2, paddingHorizontal: 0, paddingVertical: 10, fontSize: 17 },
  stats: { flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1 },
});
