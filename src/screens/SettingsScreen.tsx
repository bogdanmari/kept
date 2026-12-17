import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { exportBackup, importBackup } from '../backup';
import { Button, Chip, Header, IconButton, SectionTitle } from '../components/ui';
import { db } from '../db';
import { errorMessage, log } from '../db/log';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { pendingCount, rebuildAll, processQueue } from '../pipeline';
import { DEFAULT_MODEL, hasBuiltInKey, loadSettings, MODEL_OPTIONS, saveSettings } from '../settings';
import { useColors } from '../theme';
import { useToast } from '../toast';

export function SettingsScreen() {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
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
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <SectionTitle>ИИ (Gemini)</SectionTitle>
        <Text style={{ color: c.textDim, marginBottom: 8 }}>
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
          style={[styles.input, { color: c.text, borderColor: c.border, backgroundColor: c.surface }]}
        />
        <Text style={{ color: c.textDim, marginTop: 12, marginBottom: 6 }}>Модель</Text>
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

        <SectionTitle>Карточки</SectionTitle>
        <Text style={{ color: c.text }}>
          Всего {stats?.total ?? 0} · в архиве {stats?.archived ?? 0} · в очереди {stats?.pending ?? 0} · с ошибкой {stats?.errors ?? 0}
        </Text>
        <Button
          title="Пересобрать все карточки"
          kind="secondary"
          style={{ marginTop: 10 }}
          onPress={() =>
            Alert.alert('Пересобрать карточки?', 'ИИ заново разберёт все оригиналы. Твои правки сохранятся. Это расходует лимит бесплатного Gemini.', [
              { text: 'Отмена', style: 'cancel' },
              { text: 'Пересобрать', onPress: () => toast({ text: `В очереди: ${rebuildAll()}` }) },
            ])
          }
        />

        <SectionTitle>Копия данных</SectionTitle>
        <Text style={{ color: c.textDim, marginBottom: 8 }}>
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

        <SectionTitle>Если что-то сломалось</SectionTitle>
        <Button title="📋 Журнал ошибок" kind="secondary" onPress={() => nav.push({ name: 'journal' })} />

        <Text style={{ color: c.textDim, marginTop: 30, textAlign: 'center', fontSize: 12 }}>
          Kept · сборка {extra.buildNumber ?? '?'} · {extra.commit ?? ''}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
});
