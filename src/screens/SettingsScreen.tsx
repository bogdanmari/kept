import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { Icon, type IconName } from '../components/Icon';
import { Header, IconButton } from '../components/ui';
import { errorMessage, log } from '../db/log';
import { openKeptFolder, pickFolder, savedFolder } from '../folder';
import { VaultIssues } from '../components/VaultIssues';
import { useVaultProgress } from '../vault/issues';
import { rebuildFromFolder, vaultBusy } from '../vault/sync';
import { exportBackup, importBackup, wipeAll } from '../vault/backup';
import * as Sharing from 'expo-sharing';
import { File } from 'expo-file-system';
import { generateTestData, testOldFolder } from '../dev';
import { migrateIfNeeded } from '../vault/migrate';
import { setMeta } from '../db';
import { useNav } from '../nav';
import { processQueue } from '../pipeline';
import { checkApiKey, DEFAULT_MODEL, hasBuiltInKey, loadSettings, MODEL_OPTIONS, notificationsOn, saveSettings, setNotificationsOn } from '../settings';
import { setThemeMode, useColors, useThemeMode, type ThemeMode } from '../theme';
import { useToast } from '../toast';
import { ensurePermission } from '../reminders';

const MODEL_LABELS: Record<string, string> = {
  'gemini-flash-lite-latest': 'Быстрая',
  'gemini-flash-latest': 'Умнее',
  'gemini-pro-latest': 'Самая умная',
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginTop: 28 }}>
      <Text style={{ color: c.textDim, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 10 }}>{title}</Text>
      {children}
    </View>
  );
}

function Seg<T extends string>({ items, value, onChange }: { items: [T, string][]; value: T; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <View style={[styles.seg, { backgroundColor: c.surface }]}>
      {items.map(([v, label]) => (
        <Pressable key={v} onPress={() => onChange(v)} style={[styles.segItem, value === v && { backgroundColor: c.text }]}>
          <Text style={{ color: value === v ? c.bg : c.text, fontWeight: '700', fontSize: 14 }} numberOfLines={1}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function Line({ icon, title, sub, right, onPress, onLongPress }: { icon: IconName; title: string; sub?: string; right?: ReactNode; onPress?: () => void; onLongPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable disabled={!onPress && !onLongPress} onPress={onPress} onLongPress={onLongPress} delayLongPress={1200} style={({ pressed }) => [styles.line, { borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon} size={20} color={c.text} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>{title}</Text>
        {sub ? <Text style={{ color: c.textDim, fontSize: 13, marginTop: 1 }}>{sub}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron" size={17} color={c.textDim} /> : null)}
    </Pressable>
  );
}

function Toggle({ on }: { on: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.track, { backgroundColor: on ? c.lime : c.surfaceAlt, borderColor: on ? c.text : c.surfaceAlt }]}>
      <View style={[styles.knob, { backgroundColor: on ? c.text : c.bg, alignSelf: on ? 'flex-end' : 'flex-start' }]} />
    </View>
  );
}

export function SettingsScreen() {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const themeMode = useThemeMode();
  const [key, setKey] = useState('');
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [notify, setNotify] = useState(notificationsOn());
  const [folderBusy, setFolderBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null);
  const progress = useVaultProgress();
  const [, bump] = useState(0);

  useEffect(() => {
    void loadSettings().then((s) => {
      setKey(s.apiKey);
      setModel(s.model);
    });
  }, []);

  const extra = (Constants.expoConfig?.extra ?? {}) as { buildNumber?: number; commit?: string };

  const save = async (k: string, m: string) => {
    await saveSettings(k, m);
    void processQueue();
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Настройки" left={<IconButton icon="back" onPress={nav.pop} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Section title="ИИ">
          <Text style={{ color: c.text, fontSize: 15, lineHeight: 21 }}>
            {hasBuiltInKey() && !key ? 'Сейчас работает ключ, встроенный в сборку. Можно вставить свой.' : 'Ключ Gemini API. Он хранится только на этом телефоне.'}
          </Text>
          <View style={[styles.keyBox, { backgroundColor: c.surface }]}>
            <TextInput
              value={key}
              onChangeText={(v) => {
                setKey(v);
                setCheck(null);
              }}
              onEndEditing={() => void save(key, model)}
              placeholder={hasBuiltInKey() ? 'встроенный ключ' : 'Вставь ключ'}
              placeholderTextColor={c.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={{ flex: 1, color: c.text, fontSize: 16, paddingVertical: 12 }}
            />
            <Pressable
              onPress={async () => {
                setChecking(true);
                await save(key, model);
                const err = await checkApiKey(key, model);
                setCheck(err ? { ok: false, text: err } : { ok: true, text: 'Ключ работает' });
                setChecking(false);
              }}
              style={({ pressed }) => [styles.checkBtn, { backgroundColor: c.text, opacity: pressed || checking ? 0.7 : 1 }]}
            >
              <Text style={{ color: c.bg, fontWeight: '700', fontSize: 14 }}>{checking ? 'Проверяю…' : 'Проверить'}</Text>
            </Pressable>
          </View>
          {check ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
              <Icon name={check.ok ? 'check' : 'alert'} size={16} color={check.ok ? c.text : c.danger} />
              <Text style={{ color: check.ok ? c.text : c.danger, fontWeight: '600' }}>{check.text}</Text>
            </View>
          ) : null}
          <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '700', marginTop: 16, marginBottom: 8 }}>Модель Gemini</Text>
          <Seg
            items={MODEL_OPTIONS.map((m) => [m, MODEL_LABELS[m] ?? m] as [string, string])}
            value={model}
            onChange={(m) => {
              setModel(m);
              void save(key, m);
            }}
          />
          <View style={[styles.warn, { borderColor: c.border }]}>
            <Icon name="alert" size={17} color={c.text} />
            <Text style={{ color: c.textDim, fontSize: 13, lineHeight: 19, flex: 1 }}>
              На бесплатном ключе Google может использовать то, что ты отправляешь, для обучения своих моделей. Для личного и важного лучше платный ключ.
            </Text>
          </View>
        </Section>

        <Section title="Оформление">
          <Seg
            items={[
              ['light', 'Светлая'],
              ['dark', 'Тёмная'],
              ['system', 'Как в системе'],
            ] as [ThemeMode, string][]}
            value={themeMode}
            onChange={setThemeMode}
          />
        </Section>

        <Section title="Данные">
          <Line
            icon="project"
            title={savedFolder() ? 'Открыть папку Kept' : 'Подключить папку Kept'}
            sub={savedFolder() ? 'Документы/Kept: сохранения, карточки, чат и настройки. Обновляется сама.' : 'Сейчас всё лежит внутри приложения. Разреши «Документы», чтобы файлы были на виду и пережили переустановку.'}
            onPress={async () => {
              if (folderBusy) return;
              setFolderBusy(true);
              try {
                if (savedFolder()) await openKeptFolder();
                else await pickFolder();
              } catch (e) {
                log('error', 'Папка Kept не открылась', e);
                toast({ text: `Не получилось: ${errorMessage(e)}` });
              } finally {
                setFolderBusy(false);
                bump((n) => n + 1);
              }
            }}
          />
          <Line
            icon="refresh"
            title={progress ? `${progress.text}${progress.total ? ` ${progress.done} из ${progress.total}` : ''}` : 'Собрать заново из папки'}
            sub="Если правил файлы в папке руками или переставил приложение"
            onPress={() => {
              if (vaultBusy()) return;
              Alert.alert('Собрать заново из папки?', 'Kept перечитает все файлы папки. То, что в приложении, заменится тем, что лежит в папке.', [
                { text: 'Отмена', style: 'cancel' },
                {
                  text: 'Собрать',
                  onPress: async () => {
                    try {
                      const r = await rebuildFromFolder();
                      toast({ text: `Готово: карточек ${r.cards}${r.broken ? `, повреждённых файлов ${r.broken}` : ''}` });
                    } catch (e) {
                      toast({ text: `Не получилось: ${errorMessage(e)}` });
                    }
                  },
                },
              ]);
            }}
          />
          <Line
            icon="upload"
            title={backupBusy === 'export' ? 'Собираю архив…' : 'Сохранить бэкап'}
            sub="Архив всей папки Kept: отправь себе в облако или в Telegram"
            onPress={async () => {
              if (backupBusy) return;
              setBackupBusy('export');
              try {
                const uri = await exportBackup();
                await Sharing.shareAsync(uri, { mimeType: 'application/zip', dialogTitle: 'Бэкап Kept' });
              } catch (e) {
                log('error', 'Бэкап не собрался', e);
                toast({ text: `Не получилось: ${errorMessage(e)}` });
              } finally {
                setBackupBusy(null);
              }
            }}
          />
          <Line
            icon="download"
            title={backupBusy === 'import' ? 'Добавляю из бэкапа…' : 'Добавить из бэкапа'}
            sub="Выбери zip-архив. Что уже есть, Kept пропустит, ничего не заменит"
            onPress={async () => {
              if (backupBusy) return;
              try {
                const picked = await File.pickFileAsync({ mimeTypes: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream', '*/*'] } as never);
                const p = picked as unknown as { canceled?: boolean; result?: File | File[] } | File | File[];
                const file = Array.isArray(p) ? p[0] : p instanceof File ? p : p.canceled ? null : Array.isArray(p.result) ? p.result[0] : p.result ?? null;
                if (!file) return;
                setBackupBusy('import');
                const r = await importBackup(file.uri);
                toast({ text: `Добавлено карточек: ${r.cards}${r.skipped ? `, уже были: ${r.skipped}` : ''}` });
              } catch (e) {
                if (/cancel/i.test(errorMessage(e))) return;
                log('error', 'Бэкап не добавился', e);
                toast({ text: `Не получилось: ${errorMessage(e)}` });
              } finally {
                setBackupBusy(null);
              }
            }}
          />
          <Line
            icon="trash"
            title="Удалить всё"
            sub="Карточки, сохранения и чат. Настройки останутся"
            onPress={() =>
              Alert.alert('Удалить всё?', 'Сотрутся все карточки, сохранения и чат — в приложении и в папке Kept. Вернуть можно только из бэкапа.', [
                { text: 'Отмена', style: 'cancel' },
                {
                  text: 'Удалить всё',
                  style: 'destructive',
                  onPress: () =>
                    Alert.alert('Точно?', 'Это нельзя отменить.', [
                      { text: 'Нет', style: 'cancel' },
                      { text: 'Да, удалить', style: 'destructive', onPress: () => void wipeAll().then(() => toast({ text: 'Всё удалено' })) },
                    ]),
                },
              ])
            }
          />
          <VaultIssues />
        </Section>

        <Section title="Уведомления">
          <Line
            icon="bell"
            title="Уведомления"
            sub="Карточка готова и напоминания"
            right={<Toggle on={notify} />}
            onPress={async () => {
              const on = !notify;
              if (on) await ensurePermission();
              else await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
              setNotificationsOn(on);
              setNotify(on);
            }}
          />
        </Section>

        <Section title="О приложении">
          <Line icon="question" title="Помощь" sub="Как устроен Kept и где взять ключ" onPress={() => nav.push({ name: 'help' })} />
          <Line icon="journal" title="Журнал ошибок" sub="Если что-то сломалось" onPress={() => nav.push({ name: 'journal' })} />
          <Line
            icon="spark"
            title="Версия"
            sub={`Kept · сборка ${extra.buildNumber ?? '?'}${extra.commit ? ` · ${extra.commit}` : ''}`}
            onLongPress={() =>
              Alert.alert('Тестовые данные', 'Добавить 300 тестовых карточек? Это для проверки скорости.', [
                { text: 'Отмена', style: 'cancel' },
                {
                  text: 'Старый формат',
                  onPress: () =>
                    void generateTestData(300, true)
                      .then(() => setMeta('data_format', '1'))
                      .then(() => migrateIfNeeded())
                      .then(() => testOldFolder())
                      .then(() => toast({ text: 'Добавлено 300 карточек и перенесено' })),
                },
                { text: 'Добавить', onPress: () => void generateTestData(300).then((n) => toast({ text: `Добавлено ${n} тестовых карточек` })) },
              ])
            }
          />
        </Section>
      </ScrollView>
    </View>
  );
}

/** «Помощь»: пока заглушка. */
export function HelpScreen() {
  const c = useColors();
  const nav = useNav();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Помощь" left={<IconButton icon="back" onPress={nav.pop} />} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40, gap: 12 }}>
        <View style={[styles.helpIcon, { backgroundColor: c.lime, borderColor: c.text }]}>
          <Icon name="book" size={30} color={c.limeText} />
        </View>
        <Text style={{ color: c.text, fontSize: 24, fontWeight: '900', letterSpacing: -0.8 }}>Скоро</Text>
        <Text style={{ color: c.textDim, fontSize: 15, lineHeight: 21, textAlign: 'center' }}>
          Здесь будет простая инструкция: как Kept разбирает сохранённое, как с ним говорить и как получить свой ключ ИИ.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  seg: { flexDirection: 'row', borderRadius: 22, padding: 4, gap: 4 },
  segItem: { flex: 1, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  keyBox: { flexDirection: 'row', alignItems: 'center', borderRadius: 18, paddingLeft: 14, paddingRight: 6, marginTop: 12, gap: 8 },
  checkBtn: { height: 40, borderRadius: 20, paddingHorizontal: 14, justifyContent: 'center' },
  warn: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 16, padding: 12, marginTop: 16 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderBottomWidth: 1 },
  track: { width: 46, height: 28, borderRadius: 14, borderWidth: 1.5, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10 },
  helpIcon: { width: 72, height: 72, borderRadius: 36, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
