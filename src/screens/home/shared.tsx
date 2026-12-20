import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '../../components/Icon';
import { Text } from '../../components/Text';
import { useColors } from '../../theme';
import type { Space } from '../../nav';

/** Раздел, который «Все» разворачивает на месте. */
export type Ex = { kind: 'cats' } | { kind: 'type'; id: string } | { kind: 'spaces' } | { kind: 'space'; id: Space } | { kind: 'recent' } | { kind: 'template'; id: string };

export const SPACES: { id: Space; title: string; icon: IconName }[] = [
  { id: 'want', title: 'Хочу', icon: 'star' },
  { id: 'calendar', title: 'Календарь', icon: 'cal' },
  { id: 'map', title: 'Карта', icon: 'map' },
  { id: 'archive', title: 'Архив', icon: 'archive' },
];

export function cardsWord(n: number): string {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return 'карточка';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'карточки';
  return 'карточек';
}

/** Плитка в развёрнутом разделе: иконка сверху, название и число снизу. */
export function Tile({ icon, title, sub, onPress, dashed, muted }: { icon: IconName; title: string; sub: string; onPress: () => void; dashed?: boolean; muted?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        dashed ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.border } : muted ? { borderWidth: 1, borderColor: c.border } : { backgroundColor: c.surface },
        pressed && { opacity: 0.6 },
      ]}
    >
      <Icon name={icon} size={20} color={dashed || muted ? c.textDim : c.text} />
      <View>
        <Text style={{ fontSize: 17, fontWeight: '700', letterSpacing: -0.2, color: muted ? c.textDim : c.text }} numberOfLines={1}>
          {title}
        </Text>
        <Text style={{ fontSize: 13, color: c.textDim }} numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, height: 104, borderRadius: 20, padding: 14, justifyContent: 'space-between' },
});
