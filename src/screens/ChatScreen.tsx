import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { memo, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { runAction } from '../ask';
import { getCard } from '../cards';
import { chatMessages, messageCards, redoAsQuestion, redoAsSave, retryChat, sendChat, setActionResult, type ChatContext, type ChatMessage } from '../chat';
import { CardRow } from '../components/CardRow';
import { Icon } from '../components/Icon';
import { Text, TextInput } from '../components/Text';
import { IconButton, Logo } from '../components/ui';
import { errorMessage, log } from '../db/log';
import { useLive } from '../hooks';
import type { SharedFile } from '../originals';
import { useNav } from '../nav';
import { typeMeta, useColors } from '../theme';
import { transcribe } from '../ai/transcribe';

const WAVE_BARS = 28;

const EXAMPLES = [
  { icon: 'film' as const, text: 'Посмотреть «Сёгун», посоветовал Гоча' },
  { icon: 'question' as const, text: 'Куда мы хотели сходить?' },
  { icon: 'bell' as const, text: 'Напомни завтра в 10 купить подарок' },
  { icon: 'tag' as const, text: 'Создай категорию Рецепты' },
];

/** Общий чат Kept: сохранить, найти, изменить, создать — всё в одной строке. */
export function ChatScreen({
  context: initialContext,
  active = true,
  onClose,
  focusId,
  prefill,
}: {
  context?: ChatContext | null;
  active?: boolean;
  onClose?: () => void;
  focusId?: string | null;
  prefill?: { text?: string | null; files?: SharedFile[] } | null;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const messages = useLive(() => chatMessages()) ?? [];
  const [context, setContext] = useState<ChatContext | null>(initialContext ?? null);
  const [seed, setSeed] = useState<{ text: string; files: SharedFile[]; n: number } | null>(
    prefill ? { text: prefill.text ?? '', files: prefill.files ?? [], n: 1 } : null,
  );
  const list = useRef<FlatList<ChatMessage>>(null);
  const [flash, setFlash] = useState<string | null>(focusId ?? null);

  // Из карточки «Оригинал»: прокручиваем к сообщению и подсвечиваем его
  useEffect(() => {
    if (!focusId || !messages.length) return;
    const i = messages.findIndex((m) => m.id === focusId);
    if (i < 0) return;
    const t = setTimeout(() => list.current?.scrollToIndex({ index: i, animated: true, viewPosition: 0.4 }), 250);
    const t2 = setTimeout(() => setFlash(null), 2600);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [focusId, messages.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.head, { paddingTop: insets.top + 8 }]}>
        {onClose ? <IconButton icon="back" onPress={onClose} /> : <View style={{ width: 12 }} />}
        <Text style={[styles.title, { color: c.text }]}>Чат</Text>
        <Logo size={17} dim ring={false} />
      </View>
      <FlatList
        ref={list}
        data={messages}
        inverted
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onScrollToIndexFailed={(e) => setTimeout(() => list.current?.scrollToIndex({ index: e.index, animated: true, viewPosition: 0.4 }), 300)}
        contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12, gap: 18, flexGrow: 1 }}
        renderItem={({ item }) => <Message m={item} flash={item.id === flash} />}
        ListEmptyComponent={
          <View style={[styles.empty, { transform: [{ scaleY: -1 }] }]}>
            <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 }}>Начни отсюда</Text>
            <Text style={{ color: c.text, fontSize: 30, fontWeight: '900', letterSpacing: -1.2, lineHeight: 34, marginTop: 6 }}>
              Сохрани что угодно{'\n'}или спроси
            </Text>
            <View style={{ gap: 8, marginTop: 22 }}>
              {EXAMPLES.map((e) => (
                <Pressable
                  key={e.text}
                  onPress={() => setSeed((s) => ({ text: e.text, files: [], n: (s?.n ?? 0) + 1 }))}
                  style={({ pressed }) => [styles.example, { borderColor: c.border, opacity: pressed ? 0.6 : 1 }]}
                >
                  <Icon name={e.icon} size={17} color={c.text} />
                  <Text style={{ color: c.text, fontSize: 15, fontWeight: '600', flex: 1 }}>{e.text}</Text>
                  <Icon name="arrow" size={15} color={c.textDim} />
                </Pressable>
              ))}
            </View>
            <Text style={{ color: c.textDim, fontSize: 13, marginTop: 18, lineHeight: 19 }}>Ссылки, фото и голосовые тоже сюда. Kept сам поймёт, сохранить это или ответить.</Text>
          </View>
        }
      />
      <Composer active={active} context={context} seed={seed} onClearContext={() => setContext(null)} bottom={insets.bottom} />
    </KeyboardAvoidingView>
  );
}

const Message = memo(function Message({ m, flash }: { m: ChatMessage; flash?: boolean }) {
  const c = useColors();
  const nav = useNav();
  const images = m.files.filter((f) => (f.mimeType ?? '').startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.path));
  const voice = !!m.audio_path && !m.text;
  const said = voice ? m.question : null;

  return (
    <View style={{ gap: 8 }}>
      {m.context ? <Text style={{ alignSelf: 'flex-end', color: c.textDim, fontSize: 12, fontWeight: '600' }}>в «{m.context.label}»</Text> : null}
      <View style={[styles.bubble, { backgroundColor: c.text }, flash && { borderWidth: 3, borderColor: c.lime }]}>
        {images.length ? (
          <View style={styles.imgs}>
            {images.map((f) => (
              <Image key={f.path} source={{ uri: f.path }} resizeMethod="resize" style={[styles.img, images.length === 1 && { width: 200, height: 200 }]} />
            ))}
          </View>
        ) : null}
        {voice ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="wave" size={18} color={c.lime} />
            <Text style={{ color: c.bg, fontSize: 15, fontWeight: '600' }}>Голосовое</Text>
          </View>
        ) : null}
        {said ? <Text style={{ color: c.bg, opacity: 0.75, fontSize: 14 }}>{said}</Text> : null}
        {m.text ? <Text style={{ color: c.bg, fontSize: 15, lineHeight: 21 }}>{m.text}</Text> : null}
      </View>

      {m.kind === 'pending' ? (
        <View style={styles.status}>
          <ActivityIndicator size="small" color={c.textDim} />
          <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600' }}>думаю…</Text>
        </View>
      ) : m.kind === 'error' ? (
        <View style={styles.status}>
          <Text style={{ color: c.danger, fontSize: 13, flex: 1 }}>Не получилось: {m.error}</Text>
          <Chip label="Повторить" onPress={() => void retryChat(m.id)} />
        </View>
      ) : m.kind === 'save' ? (
        <View style={{ gap: 6 }}>
          {messageCards(m.card_ids).map((card) => {
            const id = card.id;
            const t = typeMeta(card.type);
            const pending = card.state === 'pending' && !card.error;
            const failed = card.state === 'error' || (card.state === 'pending' && !!card.error);
            return (
              <Pressable key={id} onPress={() => nav.push({ name: 'card', id })} style={styles.status} hitSlop={6}>
                {pending ? <ActivityIndicator size="small" color={c.textDim} /> : <Icon name={failed ? 'alert' : 'check'} size={15} color={failed ? c.danger : c.text} />}
                <Text style={{ color: pending ? c.textDim : failed ? c.danger : c.text, fontSize: 13.5, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                  {pending ? 'разбираю…' : failed ? 'Сохранил, но не разобрал' : `Сохранил: ${t.label} · ${card.title ?? 'без названия'}`}
                </Text>
              </Pressable>
            );
          })}
          {!m.files.length && m.card_ids.some((id) => getCard(id)) ? (
            <View style={{ flexDirection: 'row' }}>
              <Chip label="Нет, это вопрос" onPress={() => void redoAsQuestion(m.id)} />
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Text style={{ color: c.text, fontSize: 16, lineHeight: 22, fontWeight: '600' }}>{m.answer}</Text>
          {m.action ? (
            <View style={[styles.confirm, { borderColor: m.action.kind === 'delete' ? c.danger : c.line }]}>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{m.action.summary}</Text>
              {m.action_result ? (
                <Text style={{ color: c.textDim, fontSize: 14, fontWeight: '600' }}>{m.action_result}</Text>
              ) : (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={async () => {
                      try {
                        setActionResult(m.id, await runAction(m.action!));
                      } catch (e) {
                        log('error', 'Команда из чата не выполнилась', e);
                        setActionResult(m.id, `Не получилось: ${errorMessage(e)}`);
                      }
                    }}
                    style={({ pressed }) => [styles.yes, { backgroundColor: m.action!.kind === 'delete' ? c.danger : c.text, opacity: pressed ? 0.8 : 1 }]}
                  >
                    <Text style={{ color: c.bg, fontWeight: '700', fontSize: 15 }}>{m.action.kind === 'delete' ? 'Да, удалить' : 'Да, сделать'}</Text>
                  </Pressable>
                  <Pressable onPress={() => setActionResult(m.id, 'Отменено')} style={({ pressed }) => [styles.no, { borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>Отмена</Text>
                  </Pressable>
                </View>
              )}
            </View>
          ) : null}
          {(m.action?.cardIds.length ? m.action.cardIds : m.answer_ids).map((id) => {
            const card = getCard(id);
            return card ? (
              <View key={id} style={{ marginHorizontal: -16 }}>
                <CardRow card={card} swipe={false} onPress={() => nav.push({ name: 'card', id })} />
              </View>
            ) : null;
          })}
          {!m.action ? (
            <View style={{ flexDirection: 'row' }}>
              <Chip label="Нет, просто сохрани" onPress={() => redoAsSave(m.id)} />
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
});

function Chip({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.chip, { borderColor: c.border, opacity: pressed ? 0.6 : 1 }]}>
      <Text style={{ color: c.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** Строка ввода как в мессенджерах: скрепка, растущее поле, микрофон превращается в стрелку. */
function Composer({ active, context, seed, onClearContext, bottom }: { active: boolean; context: ChatContext | null; seed: { text: string; files: SharedFile[]; n: number } | null; onClearContext: () => void; bottom: number }) {
  const c = useColors();
  const input = useRef<TextInputInstance>(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<SharedFile[]>([]);
  const [attach, setAttach] = useState(false);
  const [clip, setClip] = useState<string | null>(null);
  const dismissed = useRef<string | null>(null);
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const rec = useAudioRecorderState(recorder, 80);
  const [transcribing, setTranscribing] = useState(false);
  // Живая волна: последние уровни громкости микрофона
  const levels = useRef<number[]>(Array(WAVE_BARS).fill(0));
  if (rec.isRecording) {
    const db = typeof rec.metering === 'number' ? rec.metering : -60;
    levels.current = [...levels.current.slice(1), Math.max(0.04, Math.min(1, (db + 55) / 45))];
  }

  // Пример из пустого чата или содержимое из «Поделиться» кладём в строку ввода
  useEffect(() => {
    if (!seed) return;
    setText(seed.text);
    if (seed.files.length) setFiles(seed.files);
    if (seed.text && !seed.files.length) setTimeout(() => input.current?.focus(), 200);
  }, [seed?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Клавиатура только по нажатию на строку; при входе в чат смотрим, нет ли ссылки в буфере
  useEffect(() => {
    if (!active) {
      input.current?.blur();
      return;
    }
    void (async () => {
      try {
        if (!(await Clipboard.hasUrlAsync())) {
          const s = (await Clipboard.getStringAsync()).trim();
          if (/^https?:\/\/\S+$/i.test(s) && s !== dismissed.current) setClip(s);
          return;
        }
        const u = await Clipboard.getUrlAsync();
        if (u && u !== dismissed.current) setClip(u);
      } catch {}
    })();
  }, [active]);

  const canSend = !!text.trim() || files.length > 0;

  const send = () => {
    if (!canSend) return;
    const payload = { text, files, context };
    setText('');
    setFiles([]);
    setAttach(false);
    void sendChat(payload);
  };

  const pick = async (camera: boolean) => {
    setAttach(false);
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return;
      }
      const r = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.9 });
      if (r.canceled) return;
      setFiles((f) => [...f, ...r.assets.map((a) => ({ path: a.uri, mimeType: a.mimeType ?? 'image/jpeg', fileName: a.fileName ?? null }))]);
    } catch (e) {
      log('error', 'Чат: не открылась галерея или камера', e);
    }
  };

  const startVoice = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e) {
      log('error', 'Чат: микрофон не включился', e);
    }
  };
  /** cancel — выбросить; send — отправить голосовое как есть; text — расшифровать в строку ввода. */
  const stopVoice = async (mode: 'cancel' | 'send' | 'text') => {
    const long = (rec.durationMillis ?? 0) > 600;
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
    } catch (e) {
      log('error', 'Чат: запись не остановилась', e);
      return;
    }
    levels.current = Array(WAVE_BARS).fill(0);
    const uri = recorder.uri;
    if (mode === 'cancel' || !uri || !long) return;
    if (mode === 'send') {
      void sendChat({ audioUri: uri, context });
      return;
    }
    setTranscribing(true);
    try {
      const t = await transcribe(uri);
      if (t) setText((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t));
      setTimeout(() => input.current?.focus(), 150);
    } catch (e) {
      log('error', 'Чат: не получилось расшифровать', e);
      setText((cur) => cur || '');
    } finally {
      setTranscribing(false);
    }
  };

  const recording = rec.isRecording;

  return (
    <View style={{ paddingBottom: bottom + 8, paddingHorizontal: 12, gap: 8, paddingTop: 6 }}>
      {context || clip ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 8 }}>
          {context ? (
            <View style={[styles.ctx, { backgroundColor: c.surface }]}>
              <Text style={{ color: c.text, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
                {context.label}
              </Text>
              <Pressable onPress={onClearContext} hitSlop={10}>
                <Icon name="close" size={14} color={c.textDim} />
              </Pressable>
            </View>
          ) : null}
          {clip ? (
            <View style={[styles.ctx, { borderWidth: 1, borderColor: c.border }]}>
              <Pressable
                onPress={() => {
                  setText((t) => (t.trim() ? `${t.trim()} ${clip}` : clip));
                  dismissed.current = clip;
                  setClip(null);
                }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
              >
                <Icon name="link" size={14} color={c.text} />
                <Text style={{ color: c.text, fontSize: 13, fontWeight: '600', maxWidth: 220 }} numberOfLines={1}>
                  Вставить {clip.replace(/^https?:\/\/(www\.)?/, '')}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  dismissed.current = clip;
                  setClip(null);
                }}
                hitSlop={10}
              >
                <Icon name="close" size={14} color={c.textDim} />
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      ) : null}

      {files.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {files.map((f, i) => (
            <View key={f.path + i}>
              <Image source={{ uri: f.path }} resizeMethod="resize" style={styles.prev} />
              <Pressable onPress={() => setFiles((x) => x.filter((_, j) => j !== i))} style={[styles.prevX, { backgroundColor: c.text }]} hitSlop={6}>
                <Icon name="close" size={12} color={c.bg} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}

      {attach ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable onPress={() => void pick(false)} style={[styles.attachBtn, { borderColor: c.border }]}>
            <Icon name="image" size={18} color={c.text} />
            <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>Галерея</Text>
          </Pressable>
          <Pressable onPress={() => void pick(true)} style={[styles.attachBtn, { borderColor: c.border }]}>
            <Icon name="camera" size={18} color={c.text} />
            <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>Камера</Text>
          </Pressable>
        </View>
      ) : null}

      {recording ? (
        <View style={[styles.bar, { backgroundColor: c.surface, alignItems: 'center' }]}>
          <Pressable onPress={() => void stopVoice('cancel')} hitSlop={8} style={styles.side}>
            <Icon name="close" size={20} color={c.textDim} />
          </Pressable>
          <View style={styles.wave}>
            {levels.current.map((v, i) => (
              <View key={i} style={{ flex: 1, height: 4 + v * 30, borderRadius: 2, backgroundColor: i > WAVE_BARS - 4 ? c.text : c.textDim }} />
            ))}
          </View>
          <Text style={{ color: c.text, fontSize: 14, fontWeight: '700', marginHorizontal: 8, fontVariant: ['tabular-nums'] }}>
            {Math.floor((rec.durationMillis ?? 0) / 60000)}:{String(Math.floor(((rec.durationMillis ?? 0) / 1000) % 60)).padStart(2, '0')}
          </Text>
          <Pressable onPress={() => void stopVoice('text')} style={({ pressed }) => [styles.send, { borderWidth: 1.5, borderColor: c.text, opacity: pressed ? 0.7 : 1, marginRight: 6 }]}>
            <Icon name="stop" size={14} color={c.text} />
          </Pressable>
          <Pressable onPress={() => void stopVoice('send')} style={({ pressed }) => [styles.send, { backgroundColor: c.text, opacity: pressed ? 0.8 : 1 }]}>
            <Icon name="send" size={20} stroke={2.4} color={c.lime} />
          </Pressable>
        </View>
      ) : (
        <View style={[styles.bar, { backgroundColor: c.surface }]}>
          <Pressable onPress={() => setAttach((a) => !a)} hitSlop={6} style={styles.side}>
            <View style={{ transform: [{ rotate: attach ? '45deg' : '0deg' }] }}>
              <Icon name="plus" size={23} stroke={2.2} color={attach ? c.text : c.textDim} />
            </View>
          </Pressable>
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            editable={!transcribing}
            placeholder={transcribing ? 'Расшифровываю…' : context?.hint ?? (context ? `Спроси про «${context.label}»` : 'Сохрани или спроси…')}
            placeholderTextColor={c.textDim}
            multiline
            style={[styles.field, { color: c.text }]}
          />
          {transcribing ? (
            <View style={styles.send}>
              <ActivityIndicator size="small" color={c.textDim} />
            </View>
          ) : canSend ? (
            <Pressable onPress={send} style={({ pressed }) => [styles.send, { backgroundColor: c.text, opacity: pressed ? 0.8 : 1 }]}>
              <Icon name="send" size={20} stroke={2.4} color={c.lime} />
            </Pressable>
          ) : (
            <Pressable onPress={() => void startVoice()} style={({ pressed }) => [styles.send, { backgroundColor: c.lime, opacity: pressed ? 0.8 : 1 }]}>
              <Icon name="mic" size={20} color={c.limeText} />
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 18, paddingBottom: 6 },
  title: { flex: 1, fontSize: 26, fontWeight: '800', letterSpacing: -1 },
  empty: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 6, paddingBottom: 8 },
  bubble: { alignSelf: 'flex-end', maxWidth: '85%', borderRadius: 20, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10, gap: 6 },
  imgs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  img: { width: 110, height: 110, borderRadius: 12 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, height: 32, justifyContent: 'center' },
  confirm: { borderWidth: 1.5, borderRadius: 20, padding: 14, gap: 12 },
  yes: { flex: 1, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  no: { flex: 1, height: 46, borderRadius: 23, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  ctx: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 32, borderRadius: 16, paddingHorizontal: 12 },
  prev: { width: 64, height: 64, borderRadius: 12 },
  prevX: { position: 'absolute', top: -4, right: -4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  attachBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, borderRadius: 19, borderWidth: 1, paddingHorizontal: 14 },
  bar: { flexDirection: 'row', alignItems: 'flex-end', borderRadius: 26, paddingLeft: 4, paddingRight: 5, paddingVertical: 5, minHeight: 52 },
  side: { width: 40, height: 42, alignItems: 'center', justifyContent: 'center' },
  field: { flex: 1, fontSize: 16, maxHeight: 130, paddingTop: 10, paddingBottom: 10, paddingHorizontal: 4 },
  send: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  recDot: { width: 10, height: 10, borderRadius: 5, alignSelf: 'center', marginRight: 10 },
  wave: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2, height: 36 },
  example: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, height: 52 },
});
