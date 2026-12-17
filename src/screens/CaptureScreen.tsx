import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import PasteInput, { type PastedFile } from '@mattermost/react-native-paste-input';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import type { ShareIntent } from 'expo-share-intent';
import { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage, log } from '../db/log';
import { Button, Header, IconButton } from '../components/ui';
import { Icon } from '../components/Icon';
import { fontStyle } from '../components/Text';
import { useNav } from '../nav';
import { extractUrl, guessMime, saveCapture, type SharedFile } from '../originals';
import { currentCoords, lastCoords } from '../location';
import { processQueue } from '../pipeline';
import { useColors } from '../theme';
import { useToast } from '../toast';

export function CaptureScreen({ share, voice, onDone }: { share?: ShareIntent | null; voice?: boolean; onDone?: () => void }) {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const fromShare = !!share;
  const [note, setNote] = useState('');
  const [text, setText] = useState('');
  const [recUri, setRecUri] = useState<string | null>(null);
  const [photos, setPhotos] = useState<SharedFile[]>([]);
  const [saving, setSaving] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const rec = useAudioRecorderState(recorder, 250);
  const startedVoice = useRef(false);

  const files: SharedFile[] = (share?.files ?? []).map((f) => ({ path: f.path, mimeType: f.mimeType, fileName: f.fileName }));
  const url = share ? share.webUrl || extractUrl(share.text) : null;
  const sharedText = share?.text && share.text !== url ? share.text : null;
  const metaTitle = (share?.meta?.title as string | undefined) ?? null;

  const startRec = async () => {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        toast({ text: 'Нужно разрешение на микрофон' });
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecUri(null);
    } catch (e) {
      log('error', 'Запись голоса не запустилась', e);
      toast({ text: `Микрофон: ${errorMessage(e)}` });
    }
  };
  const stopRec = async () => {
    try {
      await recorder.stop();
      setRecUri(recorder.uri);
      await setAudioModeAsync({ allowsRecording: false });
    } catch (e) {
      log('error', 'Запись голоса не остановилась', e);
    }
  };

  const addPicked = (res: ImagePicker.ImagePickerResult) => {
    if (res.canceled) return;
    const picked = res.assets.map((a) => ({ path: a.uri, mimeType: a.mimeType ?? guessMime(a.uri, 'image/jpeg'), fileName: a.fileName ?? null }));
    setPhotos((p) => [...p, ...picked]);
  };
  const pickGallery = async () => {
    try {
      addPicked(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.9 }));
    } catch (e) {
      log('error', 'Галерея не открылась', e);
      toast({ text: `Галерея: ${errorMessage(e)}` });
    }
  };
  const takePhoto = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        toast({ text: 'Нужно разрешение на камеру' });
        return;
      }
      addPicked(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 }));
    } catch (e) {
      log('error', 'Камера не открылась', e);
      toast({ text: `Камера: ${errorMessage(e)}` });
    }
  };

  useEffect(() => {
    void currentCoords({ ask: false });
  }, []);

  // Картинка из буфера обмена: «Вставить» в поле текста или запасная кнопка
  const [clipImage, setClipImage] = useState(false);
  useEffect(() => {
    if (fromShare) return;
    const check = () => void Clipboard.hasImageAsync().then(setClipImage).catch(() => setClipImage(false));
    check();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && check());
    return () => sub.remove();
  }, [fromShare]);
  const onPaste = (error: string | null | undefined, files: PastedFile[]) => {
    if (error) {
      log('warn', 'Вставка файла не удалась', error);
      toast({ text: `Вставка: ${error}` });
      return;
    }
    const imgs = files.filter((f) => (f.type ?? '').startsWith('image/'));
    if (!imgs.length) {
      toast({ text: 'Можно вставить только картинку' });
      return;
    }
    setPhotos((p) => [...p, ...imgs.map((f) => ({ path: f.uri, mimeType: f.type, fileName: f.fileName }))]);
  };
  const pasteFromClipboard = async () => {
    try {
      const img = await Clipboard.getImageAsync({ format: 'jpeg', jpegQuality: 0.9 });
      if (!img) {
        toast({ text: 'В буфере нет картинки' });
        return;
      }
      const f = new File(Paths.cache, `paste-${Date.now()}.jpg`);
      f.create();
      f.writeSync(img.data.replace(/^data:image\/\w+;base64,/, ''), { encoding: 'base64' });
      setPhotos((p) => [...p, { path: f.uri, mimeType: 'image/jpeg', fileName: 'paste.jpg' }]);
      setClipImage(false);
    } catch (e) {
      log('error', 'Не удалось вставить картинку', e);
      toast({ text: `Не получилось: ${errorMessage(e)}` });
    }
  };

  useEffect(() => {
    if (voice && !startedVoice.current) {
      startedVoice.current = true;
      void startRec();
    }
  }, [voice]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    if (rec.isRecording) void recorder.stop();
    onDone?.();
    nav.pop();
  };

  const save = async () => {
    setSaving(true);
    try {
      let uri = recUri;
      if (rec.isRecording) {
        await recorder.stop();
        uri = recorder.uri;
      }
      const coords = lastCoords() ?? (await Promise.race([currentCoords({ ask: false }), new Promise<null>((r) => setTimeout(() => r(null), 1500))]));
      if (fromShare) {
        saveCapture({
          coords,
          text: sharedText,
          url,
          files,
          note,
          noteAudioUri: uri,
          meta: share?.meta ?? null,
        });
      } else {
        const t = text.trim();
        if (!t && !uri && !photos.length) {
          toast({ text: 'Напиши что-нибудь, добавь фото или запиши голос' });
          setSaving(false);
          return;
        }
        if (photos.length) {
          // Фото — главный оригинал, текст и голос становятся подписью к нему
          saveCapture({ coords, files: photos, note: t || null, noteAudioUri: uri });
        } else {
          saveCapture({
            coords,
            text: t || null,
            files: uri ? [{ path: uri, mimeType: guessMime(uri, 'audio/mp4'), fileName: 'voice.m4a' }] : [],
          });
        }
      }
      void processQueue();
      onDone?.();
      if (fromShare) {
        toast({ text: 'Сохранено в Kept' });
        nav.pop();
        // Возвращаемся в приложение, из которого поделились
        setTimeout(() => BackHandler.exitApp(), 350);
      } else {
        toast({ text: 'Сохранено, ИИ разбирает' });
        nav.pop();
      }
    } catch (e) {
      log('error', 'Сохранение не удалось', e);
      toast({ text: `Не сохранилось: ${errorMessage(e)}` });
    } finally {
      setSaving(false);
    }
  };

  const recording = rec.isRecording;
  const secs = Math.floor((rec.durationMillis ?? 0) / 1000);

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title={fromShare ? 'Сохранить в Kept' : 'Новая запись'} left={<IconButton label="✕" onPress={close} />} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingVertical: 8, gap: 14 }} keyboardShouldPersistTaps="handled">
        {fromShare ? (
          <View style={[styles.preview, { backgroundColor: c.surface }]}>
            {files.map((f) =>
              (f.mimeType ?? '').startsWith('image/') ? (
                <Image key={f.path} source={{ uri: f.path }} style={styles.img} resizeMode="cover" />
              ) : (
                <View key={f.path} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon name="wave" size={18} />
                  <Text style={{ color: c.text, fontWeight: '600' }}>{f.fileName ?? 'Аудиофайл'}</Text>
                </View>
              ),
            )}
            {metaTitle ? <Text style={{ color: c.text, fontWeight: '800', fontSize: 20, letterSpacing: -0.4 }}>{metaTitle}</Text> : null}
            {url ? (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Icon name="link" size={16} color={c.textDim} />
                <Text style={{ color: c.textDim, flex: 1 }} numberOfLines={2}>
                  {url}
                </Text>
              </View>
            ) : null}
            {sharedText ? (
              <Text style={{ color: c.text }} numberOfLines={6}>
                {sharedText}
              </Text>
            ) : null}
            {!files.length && !url && !sharedText ? <Text style={{ color: c.textDim }}>Пустое сообщение</Text> : null}
          </View>
        ) : (
          <PasteInput
            value={text}
            onChangeText={setText}
            onPaste={onPaste}
            placeholder={'Что хочешь запомнить?\nНапример: «Посоветовали сериал Сёгун, посмотреть с женой»'}
            placeholderTextColor={c.textDim}
            multiline
            autoFocus={!voice}
            style={fontStyle([styles.big, { color: c.text, borderColor: c.line }])}
          />
        )}
        {!fromShare ? (
          <>
            {clipImage ? (
              <Pressable onPress={pasteFromClipboard} style={[styles.src, { borderColor: c.line, flex: 0 }]}>
                <Icon name="clipboard" size={18} />
                <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>Вставить картинку из буфера</Text>
              </Pressable>
            ) : null}
            {photos.length ? (
              <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                {photos.map((p, i) => (
                  <Pressable key={p.path + i} onPress={() => setPhotos((all) => all.filter((_, j) => j !== i))}>
                    <Image source={{ uri: p.path }} style={styles.thumb} />
                    <View style={[styles.remove, { backgroundColor: c.text }]}>
                      <Icon name="close" size={13} color={c.bg} stroke={2.6} />
                    </View>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={pickGallery} style={({ pressed }) => [styles.src, { borderColor: c.line, opacity: pressed ? 0.6 : 1 }]}>
                <Icon name="image" size={19} />
                <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>Галерея</Text>
              </Pressable>
              <Pressable onPress={takePhoto} style={({ pressed }) => [styles.src, { borderColor: c.line, opacity: pressed ? 0.6 : 1 }]}>
                <Icon name="camera" size={19} />
                <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>Камера</Text>
              </Pressable>
            </View>
          </>
        ) : null}
        {fromShare ? (
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Пара слов: «в пятницу с Аней»"
            placeholderTextColor={c.textDim}
            style={[styles.input, { color: c.text, borderColor: c.line }]}
            returnKeyType="done"
            onSubmitEditing={save}
          />
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Pressable
            onPress={recording ? stopRec : startRec}
            style={[styles.mic, recording ? { backgroundColor: c.text, borderColor: c.text } : { borderColor: c.line }]}
          >
            <Icon name={recording ? 'stop' : 'mic'} size={recording ? 20 : 24} color={recording ? c.lime : c.text} />
          </Pressable>
          <Text style={{ color: recording || recUri ? c.text : c.textDim, flex: 1, fontWeight: recording || recUri ? '700' : '400' }}>
            {recording
              ? `Идёт запись… ${secs} с. Нажми, чтобы остановить`
              : recUri
                ? 'Голос записан. Можно сохранять'
                : fromShare
                  ? 'Или надиктуй фразу голосом'
                  : 'Или запиши голосом'}
          </Text>
        </View>
      </ScrollView>
      <View style={{ paddingHorizontal: 22, paddingTop: 10, paddingBottom: insets.bottom + 16 }}>
        <Button title="Сохранить" onPress={save} loading={saving} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  preview: { padding: 16, borderRadius: 20, gap: 10 },
  img: { width: '100%', height: 200, borderRadius: 14 },
  input: { borderBottomWidth: 2, paddingHorizontal: 0, paddingVertical: 12, fontSize: 17 },
  big: { borderBottomWidth: 2, paddingHorizontal: 0, paddingVertical: 10, fontSize: 22, fontWeight: '600', lineHeight: 29, minHeight: 150, textAlignVertical: 'top' },
  thumb: { width: 96, height: 96, borderRadius: 16 },
  remove: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  src: { flex: 1, flexDirection: 'row', gap: 8, height: 52, borderRadius: 26, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  mic: { width: 60, height: 60, borderRadius: 30, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
