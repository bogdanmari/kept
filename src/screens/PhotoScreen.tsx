import { File } from 'expo-file-system';
import { saveDirOf, touchSave } from '../originals';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addCorrection, getCard } from '../cards';
import { errorMessage, log } from '../db/log';
import { ZoomImage } from '../components/ZoomImage';
import { Icon } from '../components/Icon';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { useToast } from '../toast';

/** Своё фото карточки кладётся рядом с оригиналом в папку сохранения: оригинал не трогаем, в карточку пишется правка. */
function storePhoto(cardId: string, src: string): string {
  const card = getCard(cardId);
  if (!card) throw new Error('Карточка не найдена');
  const dir = saveDirOf(card.original_id);
  const ext = (/\.([a-z0-9]{2,5})(\?|$)/i.exec(src)?.[1] ?? 'jpg').toLowerCase();
  const target = new File(dir, `cover-${Date.now()}.${ext}`);
  new File(src).copySync(target);
  touchSave(card.original_id);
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
          <Icon name="close" size={20} color="#fff" />
        </Pressable>
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}>
        {img ? (
          <>
            <Pressable onPress={replace} style={styles.action}>
              <Icon name="refresh" size={18} color="#fff" />
              <Text style={styles.btnText}>Заменить</Text>
            </Pressable>
            <Pressable onPress={remove} style={styles.action}>
              <Icon name="trash" size={18} color="#fff" />
              <Text style={styles.btnText}>Убрать</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Pressable onPress={() => void pick(false)} style={styles.action}>
              <Icon name="image" size={18} color="#fff" />
              <Text style={styles.btnText}>Галерея</Text>
            </Pressable>
            <Pressable onPress={() => void pick(true)} style={styles.action}>
              <Icon name="camera" size={18} color="#fff" />
              <Text style={styles.btnText}>Камера</Text>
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
  btn: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  action: { flex: 1, flexDirection: 'row', gap: 8, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.7)', alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
