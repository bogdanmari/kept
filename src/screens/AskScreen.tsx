import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, PanResponder, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { askMemory, runAction, type QA } from '../ask';
import { getCard, type Card } from '../cards';
import { CardRow } from '../components/CardRow';
import { Icon } from '../components/Icon';
import { errorMessage, log } from '../db/log';
import { useNav } from '../nav';
import { useColors } from '../theme';

type Turn = QA & { cards: Card[] };

/** Голосовой вопрос к своим карточкам: панель снизу, микрофон включается сам. */
export function AskScreen() {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 250);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Record<number, string>>({});
  const scroll = useRef<ScrollViewInstance>(null);
  const drag = useRef(new Animated.Value(0)).current;

  const close = () => {
    if (rec.isRecording) void recorder.stop();
    nav.pop();
  };

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6,
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 120 || g.vy > 1.2) close();
        else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  const start = async () => {
    setErr(null);
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setErr('Нужно разрешение на микрофон');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e) {
      log('error', 'Микрофон для вопроса не включился', e);
      setErr(`Микрофон: ${errorMessage(e)}`);
    }
  };

  const send = async (input: { audioUri?: string | null; text?: string | null }) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await askMemory(input, turns);
      setTurns((t) => [...t, r]);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 100);
    } catch (e) {
      log('error', 'Вопрос к карточкам не удался', e);
      setErr(`Не получилось: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const stopAndSend = async () => {
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
      if (recorder.uri && (rec.durationMillis ?? 0) > 600) await send({ audioUri: recorder.uri });
    } catch (e) {
      log('error', 'Запись вопроса не остановилась', e);
    }
  };

  useEffect(() => {
    void start();
    return () => {
      try {
        void recorder.stop();
      } catch {}
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const recording = rec.isRecording;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)' }]} onPress={close} />
      <Animated.View
        style={[
          styles.sheet,
          { backgroundColor: c.bg, maxHeight: height * 0.85, paddingBottom: insets.bottom + 12, transform: [{ translateY: drag }] },
        ]}
      >
        <View {...pan.panHandlers} style={{ alignItems: 'center', paddingVertical: 10 }}>
          <View style={[styles.handle, { backgroundColor: c.text, opacity: 0.25 }]} />
        </View>
        <ScrollView ref={scroll} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 22, gap: 12 }} keyboardShouldPersistTaps="handled">
          {!turns.length && !busy ? (
            <View style={{ paddingVertical: 8 }}>
              <Text style={{ color: c.text, fontSize: 30, fontWeight: '900', letterSpacing: -1.2, lineHeight: 34 }}>Скажи или спроси</Text>
              <Text style={{ color: c.textDim, fontSize: 15, marginTop: 6, lineHeight: 21 }}>
                «Куда мы с Аней хотели сходить?», «перенеси концерт на пятницу», «удали заметку про шарф», «создай тип Вино». Перед изменениями спрошу «да».
              </Text>
            </View>
          ) : null}
          {turns.map((t, i) => (
            <View key={i} style={{ gap: 6 }}>
              <View style={[styles.q, { backgroundColor: c.text }]}>
                <Text style={{ color: c.bg, fontSize: 15, fontWeight: '600' }}>{t.question}</Text>
              </View>
              <Text style={{ color: c.text, fontSize: 19, lineHeight: 26, fontWeight: '600', letterSpacing: -0.2 }}>{t.answer}</Text>
              {t.action ? (
                <View style={[styles.confirm, { borderColor: t.action.kind === 'delete' ? c.danger : c.line }]}>
                  <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>{t.action.summary}</Text>
                  {done[i] ? (
                    <Text style={{ color: c.textDim, fontSize: 14, fontWeight: '600' }}>{done[i]}</Text>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        onPress={async () => {
                          try {
                            const msg = await runAction(t.action!);
                            setDone((d) => ({ ...d, [i]: msg }));
                          } catch (e) {
                            log('error', 'Команда не выполнилась', e);
                            setDone((d) => ({ ...d, [i]: `Не получилось: ${errorMessage(e)}` }));
                          }
                        }}
                        style={({ pressed }) => [styles.yes, { backgroundColor: t.action!.kind === 'delete' ? c.danger : c.text, opacity: pressed ? 0.8 : 1 }]}
                      >
                        <Text style={{ color: c.bg, fontWeight: '700', fontSize: 15 }}>{t.action.kind === 'delete' ? 'Да, удалить' : 'Да, сделать'}</Text>
                      </Pressable>
                      <Pressable onPress={() => setDone((d) => ({ ...d, [i]: 'Отменено' }))} style={({ pressed }) => [styles.no, { borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
                        <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>Отмена</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ) : null}
              {(t.action && t.action.cardIds.length ? t.action.cardIds : t.cardIds).map((id) => {
                const card = getCard(id);
                return card ? (
                  <View key={id} style={{ marginHorizontal: -22 }}>
                    <CardRow card={card} swipe={false} onPress={() => nav.push({ name: 'card', id })} />
                  </View>
                ) : null;
              })}
            </View>
          ))}
          {busy ? <ActivityIndicator style={{ marginVertical: 12 }} color={c.accent} /> : null}
          {err ? <Text style={{ color: c.danger }}>{err}</Text> : null}
        </ScrollView>
        <View style={styles.bottom}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="или напиши"
            placeholderTextColor={c.textDim}
            style={[styles.input, { color: c.text, borderColor: c.line }]}
            returnKeyType="send"
            onFocus={() => recording && void recorder.stop()}
            onSubmitEditing={() => {
              const q = text.trim();
              if (!q) return;
              setText('');
              void send({ text: q });
            }}
          />
          <Pressable
            disabled={busy}
            onPress={recording ? stopAndSend : start}
            style={[styles.mic, { backgroundColor: c.text, opacity: busy ? 0.5 : 1 }]}
          >
            {recording ? <View style={[styles.pulse, { borderColor: c.lime }]} /> : null}
            <Icon name={recording ? 'stop' : 'mic'} size={recording ? 20 : 24} color={c.lime} />
          </Pressable>
        </View>
        {recording ? (
          <Text style={{ color: c.text, textAlign: 'center', marginTop: 8, fontWeight: '600' }}>
            Слушаю… {Math.floor((rec.durationMillis ?? 0) / 1000)} с. Нажми на квадрат, когда закончишь
          </Text>
        ) : null}
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, elevation: 16 },
  handle: { width: 40, height: 5, borderRadius: 3 },
  confirm: { borderWidth: 1.5, borderRadius: 20, padding: 14, gap: 12 },
  yes: { flex: 1, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  no: { flex: 1, height: 46, borderRadius: 23, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  q: { alignSelf: 'flex-end', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, maxWidth: '85%' },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingTop: 12 },
  input: { flex: 1, borderBottomWidth: 2, paddingHorizontal: 0, paddingVertical: 10, fontSize: 17 },
  pulse: { position: 'absolute', width: 64, height: 64, borderRadius: 32, borderWidth: 3 },
  mic: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
});
