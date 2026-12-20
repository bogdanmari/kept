import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, PanResponder, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { askMemory, runAction, type QA } from '../ask';
import { getCard, type Card } from '../cards';
import { subtitleOf } from '../components/CardRow';
import { Icon, typeIconName } from '../components/Icon';
import { errorMessage, log } from '../db/log';
import { useNav } from '../nav';
import { typeMeta, useColors } from '../theme';

type Turn = QA & { cards: Card[] };

const WAVE_BARS = 22;
const EXAMPLES = ['Куда мы хотели сходить?', 'Поменяй дату на пятницу', 'Создай тип Вино', 'Удали заметку про шарф'];

/** Голосовой вопрос к своим карточкам: панель снизу, микрофон включается сам. */
export function AskScreen() {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const rec = useAudioRecorderState(recorder, 90);
  // Живая волна: последние уровни громкости микрофона
  const levels = useRef<number[]>(Array(WAVE_BARS).fill(0));
  if (rec.isRecording) {
    const db = typeof rec.metering === 'number' ? rec.metering : -60;
    levels.current = [...levels.current.slice(1), Math.max(0, Math.min(1, (db + 55) / 50))];
  }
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
  // Панель всегда тёмная, как в макете; на тёмной теме чуть светлее фона и с рамкой
  const P = { bg: c.dark ? '#161616' : '#0A0A0A', tx: '#EDEDEF', dim: '#8D8D93', ln: '#2A2A2D', lime: c.lime };
  const status = recording ? 'Слушаю' : busy ? 'Думаю…' : turns.length ? 'Готово' : 'Скажи или напиши';

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)' }]} onPress={close} />
      <Animated.View
        style={[
          styles.sheet,
          {
            backgroundColor: P.bg,
            borderColor: P.ln,
            borderWidth: c.dark ? 1 : 0,
            maxHeight: height * 0.85,
            bottom: insets.bottom + 8,
            transform: [{ translateY: drag }],
          },
        ]}
      >
        <View {...pan.panHandlers} style={styles.top}>
          <View style={[styles.stDot, { backgroundColor: recording || busy ? P.lime : P.dim }]} />
          <Text style={{ color: P.dim, fontSize: 13, fontWeight: '600', flex: 1 }}>{status}</Text>
          {recording ? (
            <Pressable onPress={stopAndSend} hitSlop={8} style={[styles.stop, { backgroundColor: P.lime }]}>
              <View style={styles.stopSq} />
            </Pressable>
          ) : null}
        </View>
        <ScrollView ref={scroll} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          {turns.map((t, i) => (
            <View key={i} style={{ gap: 8 }}>
              <Text style={{ color: P.dim, fontSize: 15, fontWeight: '600' }}>{t.question}</Text>
              <Text style={{ color: P.tx, fontSize: 19, lineHeight: 25, fontWeight: '700', letterSpacing: -0.2 }}>{t.answer}</Text>
              {t.action ? (
                <View style={[styles.confirm, { borderColor: t.action.kind === 'delete' ? c.danger : P.ln }]}>
                  <Text style={{ color: P.tx, fontSize: 15, fontWeight: '700' }}>{t.action.summary}</Text>
                  {done[i] ? (
                    <Text style={{ color: P.dim, fontSize: 14, fontWeight: '600' }}>{done[i]}</Text>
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
                        style={({ pressed }) => [styles.yes, { backgroundColor: t.action!.kind === 'delete' ? '#FF6B5E' : P.lime, opacity: pressed ? 0.8 : 1 }]}
                      >
                        <Text style={{ color: '#0A0A0A', fontWeight: '700', fontSize: 15 }}>{t.action.kind === 'delete' ? 'Да, удалить' : 'Да, сделать'}</Text>
                      </Pressable>
                      <Pressable onPress={() => setDone((d) => ({ ...d, [i]: 'Отменено' }))} style={({ pressed }) => [styles.no, { borderColor: P.ln, opacity: pressed ? 0.7 : 1 }]}>
                        <Text style={{ color: P.tx, fontWeight: '700', fontSize: 15 }}>Отмена</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ) : null}
              {(t.action && t.action.cardIds.length ? t.action.cardIds : t.cardIds).map((id) => {
                const card = getCard(id);
                if (!card) return null;
                const m = typeMeta(card.type);
                return (
                  <Pressable key={id} onPress={() => nav.push({ name: 'card', id })} style={({ pressed }) => [styles.row, { borderColor: P.ln, opacity: pressed ? 0.7 : 1 }]}>
                    <View style={[styles.rowIc, { backgroundColor: '#1F1F22' }]}>
                      <Icon name={typeIconName(m)} size={17} color={P.tx} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: P.tx, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>
                        {card.title || 'Без названия'}
                      </Text>
                      <Text style={{ color: P.dim, fontSize: 12.5 }} numberOfLines={1}>
                        {subtitleOf(card) || m.label}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
          {busy ? <ActivityIndicator style={{ marginVertical: 6, alignSelf: 'flex-start' }} color={P.lime} /> : null}
          {err ? <Text style={{ color: '#FF6B5E' }}>{err}</Text> : null}
        </ScrollView>

        {recording ? (
          <>
            <Text style={[styles.said, { color: P.dim }]}>Говори, я слушаю… {Math.floor((rec.durationMillis ?? 0) / 1000)} с</Text>
            <View style={styles.wave}>
              {levels.current.map((v, i) => (
                <View key={i} style={{ flex: 1, borderRadius: 3, backgroundColor: P.lime, height: 6 + v * 38 }} />
              ))}
            </View>
          </>
        ) : null}

        {!turns.length && !busy ? (
          <View style={styles.ex}>
            {EXAMPLES.map((e) => (
              <Pressable key={e} onPress={() => setText(e)} style={[styles.exChip, { borderColor: P.ln }]}>
                <Text style={{ color: '#CFCFD2', fontSize: 12, fontWeight: '600' }}>«{e}»</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {!recording ? (
          <View style={styles.bottom}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="или напиши"
              placeholderTextColor={P.dim}
              style={[styles.input, { color: P.tx, borderColor: P.ln }]}
              returnKeyType="send"
              onSubmitEditing={() => {
                const q = text.trim();
                if (!q) return;
                setText('');
                void send({ text: q });
              }}
            />
            <Pressable disabled={busy} onPress={start} style={[styles.mic, { backgroundColor: P.lime, opacity: busy ? 0.5 : 1 }]}>
              <Icon name="mic" size={22} color="#0A0A0A" />
            </Pressable>
          </View>
        ) : null}
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 8, right: 8, borderRadius: 30, padding: 18, paddingTop: 14, elevation: 16 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, marginBottom: 8 },
  stDot: { width: 8, height: 8, borderRadius: 4 },
  stop: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  stopSq: { width: 12, height: 12, borderRadius: 3, backgroundColor: '#0A0A0A' },
  said: { fontSize: 19, fontWeight: '700', lineHeight: 25, marginTop: 4, marginBottom: 14, letterSpacing: -0.2 },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, marginBottom: 14 },
  ex: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  exChip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  confirm: { borderWidth: 1.5, borderRadius: 20, padding: 14, gap: 12 },
  yes: { flex: 1, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  no: { flex: 1, height: 46, borderRadius: 23, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1 },
  rowIc: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 14 },
  input: { flex: 1, borderBottomWidth: 1.5, paddingHorizontal: 0, paddingVertical: 10, fontSize: 16 },
  mic: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
