import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { memo, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { runAction } from '../ask';
import { getCard } from '../cards';
import { chatMessages, redoAsQuestion, redoAsSave, retryChat, sendChat, setActionResult, type ChatContext, type ChatMessage } from '../chat';
import { CardRow } from '../components/CardRow';
import { Icon } from '../components/Icon';
import { Text, TextInput } from '../components/Text';
import { IconButton, Logo } from '../components/ui';
import { errorMessage, log } from '../db/log';
import { useLive } from '../hooks';
import type { SharedFile } from '../originals';
import { useNav } from '../nav';
import { typeMeta, useColors } from '../theme';

/** Общий чат Kept: сохранить, найти, изменить, создать — всё в одной строке. */
export function ChatScreen({ context: initialContext, active = true, onClose }: { context?: ChatContext | null; active?: boolean; onClose?: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const messages = useLive(() => chatMessages()) ?? [];
  const [context, setContext] = useState<ChatContext | null>(initialContext ?? null);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[styles.head, { paddingTop: insets.top + 8 }]}>
        {onClose ? <IconButton icon="back" onPress={onClose} /> : <View style={{ width: 12 }} />}
        <Text style={[styles.title, { color: c.text }]}>Чат</Text>
        <Logo size={17} dim ring={false} />
      </View>
      <FlatList
        data={messages}
        inverted
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12, gap: 18, flexGrow: 1 }}
        renderItem={({ item }) => <Message m={item} />}
        ListEmptyComponent={
          <View style={[styles.empty, { transform: [{ scaleY: -1 }] }]}>
            <Text style={{ color: c.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.5, textAlign: 'center' }}>Скинь сюда что угодно</Text>
            <Text style={{ color: c.textDim, fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 8 }}>
              Ссылку, фото, мысль голосом — Kept сохранит и разложит. Или спроси: «куда мы хотели сходить?», «перенеси концерт на пятницу».
            </Text>
          </View>
        }
      />
      <Composer active={active} context={context} onClearContext={() => setContext(null)} bottom={insets.bottom} />
    </KeyboardAvoidingView>
  );
}

const Message = memo(function Message({ m }: { m: ChatMessage }) {
  const c = useColors();
  const nav = useNav();
  const images = m.files.filter((f) => (f.mimeType ?? '').startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.path));
  const voice = !!m.audio_path && !m.text;
  const said = voice ? m.question : null;

  return (
    <View style={{ gap: 8 }}>
      {m.context ? <Text style={{ alignSelf: 'flex-end', color: c.textDim, fontSize: 12, fontWeight: '600' }}>в «{m.context.label}»</Text> : null}
      <View style={[styles.bubble, { backgroundColor: c.text }]}>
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
          {m.card_ids.map((id) => {
            const card = getCard(id);
            if (!card) return null;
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
function Composer({ active, context, onClearContext, bottom }: { active: boolean; context: ChatContext | null; onClearContext: () => void; bottom: number }) {
  const c = useColors();
  const input = useRef<TextInputInstance>(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<SharedFile[]>([]);
  const [attach, setAttach] = useState(false);
  const [clip, setClip] = useState<string | null>(null);
  const dismissed = useRef<string | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 250);

  // Клавиатура сразу, как только чат на экране; заодно смотрим, нет ли ссылки в буфере
  useEffect(() => {
    if (!active) {
      input.current?.blur();
      return;
    }
    const t = setTimeout(() => input.current?.focus(), 250);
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
    return () => clearTimeout(t);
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
  const stopVoice = async (keep: boolean) => {
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
      if (keep && recorder.uri && (rec.durationMillis ?? 0) > 600) void sendChat({ audioUri: recorder.uri, context });
    } catch (e) {
      log('error', 'Чат: запись не остановилась', e);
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
        <View style={[styles.bar, { backgroundColor: c.surface }]}>
          <Pressable onPress={() => void stopVoice(false)} hitSlop={8} style={styles.side}>
            <Icon name="close" size={20} color={c.textDim} />
          </Pressable>
          <View style={[styles.recDot, { backgroundColor: c.danger }]} />
          <Text style={{ flex: 1, color: c.text, fontSize: 16, fontWeight: '600' }}>
            Запись {Math.floor((rec.durationMillis ?? 0) / 60000)}:{String(Math.floor(((rec.durationMillis ?? 0) / 1000) % 60)).padStart(2, '0')}
          </Text>
          <Pressable onPress={() => void stopVoice(true)} style={[styles.send, { backgroundColor: c.text }]}>
            <Icon name="send" size={20} stroke={2.4} color={c.lime} />
          </Pressable>
        </View>
      ) : (
        <View style={[styles.bar, { backgroundColor: c.surface }]}>
          <Pressable onPress={() => setAttach((a) => !a)} hitSlop={6} style={styles.side}>
            <Icon name="clip" size={21} color={attach ? c.text : c.textDim} />
          </Pressable>
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            placeholder={context ? `Спроси про «${context.label}»` : 'Сохрани или спроси…'}
            placeholderTextColor={c.textDim}
            multiline
            style={[styles.field, { color: c.text }]}
          />
          {canSend ? (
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
  empty: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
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
});
