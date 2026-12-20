import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { Icon, type IconName } from '../components/Icon';
import { Header, IconButton } from '../components/ui';
import { errorMessage, log } from '../db/log';
import { openKeptFolder, savedFolder } from '../folder';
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

function Line({ icon, title, sub, right, onPress }: { icon: IconName; title: string; sub?: string; right?: ReactNode; onPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.line, { borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 }]}>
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
            title={folderBusy ? 'Обновляю папку…' : 'Открыть папку приложения'}
            sub={savedFolder() ? 'Оригиналы и карточки в обычной папке телефона' : 'Сначала выбери, где её держать, например «Документы/Kept»'}
            onPress={async () => {
              if (folderBusy) return;
              setFolderBusy(true);
              try {
                const r = await openKeptFolder();
                if (r.added) toast({ text: `В папку добавлено файлов: ${r.added}` });
              } catch (e) {
                log('error', 'Папка Kept не открылась', e);
                toast({ text: `Не получилось: ${errorMessage(e)}` });
              } finally {
                setFolderBusy(false);
              }
            }}
          />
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
          <Line icon="spark" title="Версия" sub={`Kept · сборка ${extra.buildNumber ?? '?'}${extra.commit ? ` · ${extra.commit}` : ''}`} />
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
