import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addCorrection, getCard } from '../cards';
import { errorMessage, log } from '../db/log';
import { ZoomImage } from '../components/ZoomImage';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { useToast } from '../toast';

/** Своё фото карточки хранится отдельно от оригиналов: оригинал не трогаем, в карточку пишется правка. */
function storePhoto(cardId: string, src: string): string {
  const dir = new Directory(Paths.document, 'card-photos');
  dir.create({ intermediates: true, idempotent: true });
  const ext = (/\.([a-z0-9]{2,5})(\?|$)/i.exec(src)?.[1] ?? 'jpg').toLowerCase();
  const target = new File(dir, `${cardId}-${Date.now()}.${ext}`);
  new File(src).copySync(target);
  return target.uri;
}

export function PhotoScreen({ cardId }: { cardId: string }) {
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const card = useLive(() => getCard(cardId), [cardId]);
  const img = card && typeof card.props.image === 'string' ? card.props.image : null;

  const pick = async (camera: boolean) => {
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          toast({ text: 'Нужно разрешение на камеру' });
          return;
        }
      }
      const res = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
      if (res.canceled || !res.assets[0]) return;
      addCorrection(cardId, 'props.image', storePhoto(cardId, res.assets[0].uri));
      toast({ text: 'Фото заменено' });
    } catch (e) {
      log('error', 'Не удалось сменить фото', e);
      toast({ text: `Не получилось: ${errorMessage(e)}` });
    }
  };

  const replace = () =>
    Alert.alert('Заменить фото', undefined, [
      { text: 'Галерея', onPress: () => void pick(false) },
      { text: 'Камера', onPress: () => void pick(true) },
      { text: 'Отмена', style: 'cancel' },
    ]);

  const remove = () =>
    Alert.alert('Убрать фото из карточки?', 'Оригинал сохранения останется в разделе «Оригинал».', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Убрать',
        style: 'destructive',
        onPress: () => {
          addCorrection(cardId, 'props.image', null);
          nav.pop();
        },
      },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {img ? (
        <ZoomImage uri={img} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#ccc', fontSize: 16 }}>У карточки пока нет фото</Text>
        </View>
      )}
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={nav.pop} style={styles.btn} hitSlop={10}>
          <Text style={styles.btnText}>✕</Text>
        </Pressable>
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
        {img ? (
          <>
            <Pressable onPress={replace} style={styles.action}>
              <Text style={styles.btnText}>🔄 Заменить</Text>
            </Pressable>
            <Pressable onPress={remove} style={styles.action}>
              <Text style={styles.btnText}>🗑 Убрать</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable onPress={() => void pick(false)} style={styles.action}>
              <Text style={styles.btnText}>🖼 Галерея</Text>
            </Pressable>
            <Pressable onPress={() => void pick(true)} style={styles.action}>
              <Text style={styles.btnText}>📷 Камера</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 12, flexDirection: 'row' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 12, paddingHorizontal: 16 },
  btn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  action: { flex: 1, paddingVertical: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
