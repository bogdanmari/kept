import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import PasteInput, { type PastedFile } from '@mattermost/react-native-paste-input';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import type { ShareIntent } from 'expo-share-intent';
import { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage, log } from '../db/log';
import { Button, Header, IconButton } from '../components/ui';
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
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {fromShare ? (
          <View style={[styles.preview, { backgroundColor: c.surface, borderColor: c.border }]}>
            {files.map((f) =>
              (f.mimeType ?? '').startsWith('image/') ? (
                <Image key={f.path} source={{ uri: f.path }} style={styles.img} resizeMode="cover" />
              ) : (
                <Text key={f.path} style={{ color: c.text }}>
                  🎙 {f.fileName ?? 'Аудиофайл'}
                </Text>
              ),
            )}
            {metaTitle ? <Text style={{ color: c.text, fontWeight: '600' }}>{metaTitle}</Text> : null}
            {url ? (
              <Text style={{ color: c.accent }} numberOfLines={2}>
                🔗 {url}
              </Text>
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
            style={[styles.big, { color: c.text, backgroundColor: c.surface, borderColor: c.border }]}
          />
        )}
        {!fromShare ? (
          <>
            {clipImage ? (
              <Pressable onPress={pasteFromClipboard} style={[styles.src, { backgroundColor: c.surfaceAlt, flex: 0 }]}>
                <Text style={{ color: c.text, fontSize: 15 }}>📋 Вставить картинку из буфера</Text>
              </Pressable>
            ) : null}
            {photos.length ? (
              <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                {photos.map((p, i) => (
                  <Pressable key={p.path + i} onPress={() => setPhotos((all) => all.filter((_, j) => j !== i))}>
                    <Image source={{ uri: p.path }} style={styles.thumb} />
                    <Text style={[styles.remove, { backgroundColor: c.bg, color: c.text }]}>✕</Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={pickGallery} style={[styles.src, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.text, fontSize: 16 }}>🖼 Галерея</Text>
              </Pressable>
              <Pressable onPress={takePhoto} style={[styles.src, { backgroundColor: c.surfaceAlt }]}>
                <Text style={{ color: c.text, fontSize: 16 }}>📷 Камера</Text>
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
            style={[styles.input, { color: c.text, backgroundColor: c.surface, borderColor: c.border }]}
            returnKeyType="done"
            onSubmitEditing={save}
          />
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Pressable
            onPress={recording ? stopRec : startRec}
            style={[styles.mic, { backgroundColor: recording ? c.danger : c.surfaceAlt }]}
          >
            <Text style={{ fontSize: 26 }}>{recording ? '⏹' : '🎙'}</Text>
          </Pressable>
          <Text style={{ color: c.textDim, flex: 1 }}>
            {recording
              ? `Идёт запись… ${secs} с. Нажми, чтобы остановить`
              : recUri
                ? '✅ Голос записан. Можно сохранять'
                : fromShare
                  ? 'Или надиктуй фразу голосом'
                  : 'Или запиши голосом'}
          </Text>
        </View>
      </ScrollView>
      <View style={{ padding: 16, paddingBottom: insets.bottom + 16 }}>
        <Button title="Сохранить" onPress={save} loading={saving} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  preview: { padding: 12, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, gap: 8 },
  img: { width: '100%', height: 200, borderRadius: 10 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  big: { borderWidth: 1, borderRadius: 14, padding: 14, fontSize: 17, minHeight: 140, textAlignVertical: 'top' },
  thumb: { width: 96, height: 96, borderRadius: 10 },
  remove: { position: 'absolute', top: 4, right: 4, width: 22, height: 22, borderRadius: 11, textAlign: 'center', overflow: 'hidden' },
  src: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  mic: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
});
