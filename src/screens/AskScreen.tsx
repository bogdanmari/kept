import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { askMemory, type QA } from '../ask';
import { getCard, type Card } from '../cards';
import { CardRow } from '../components/CardRow';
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
          <View style={[styles.handle, { backgroundColor: c.border }]} />
        </View>
        <ScrollView ref={scroll} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
          {!turns.length && !busy ? (
            <Text style={{ color: c.textDim, fontSize: 15, textAlign: 'center', paddingVertical: 12 }}>
              Спроси про своё: «какой фильм посмотреть?», «куда мы с Аней хотели сходить?»
            </Text>
          ) : null}
          {turns.map((t, i) => (
            <View key={i} style={{ gap: 6 }}>
              <View style={[styles.q, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.text, fontSize: 15 }}>{t.question}</Text>
              </View>
              <Text style={{ color: c.text, fontSize: 16, lineHeight: 22 }}>{t.answer}</Text>
              {t.cardIds.map((id) => {
                const card = getCard(id);
                return card ? (
                  <View key={id} style={{ marginHorizontal: -12 }}>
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
            placeholder="или напиши вопрос"
            placeholderTextColor={c.textDim}
            style={[styles.input, { color: c.text, backgroundColor: c.surface, borderColor: c.border }]}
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
            style={[styles.mic, { backgroundColor: recording ? c.danger : c.accent, opacity: busy ? 0.5 : 1 }]}
          >
            <Text style={{ fontSize: 26 }}>{recording ? '⏹' : '🎙'}</Text>
          </Pressable>
        </View>
        {recording ? (
          <Text style={{ color: c.textDim, textAlign: 'center', marginTop: 6 }}>
            Слушаю… {Math.floor((rec.durationMillis ?? 0) / 1000)} с. Нажми ⏹, когда закончишь
          </Text>
        ) : null}
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  handle: { width: 40, height: 5, borderRadius: 3 },
  q: { alignSelf: 'flex-end', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, maxWidth: '85%' },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 10 },
  input: { flex: 1, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, fontSize: 16 },
  mic: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
});
