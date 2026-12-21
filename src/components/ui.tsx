import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** Старые подписи-эмодзи → иконки нового стиля. */
const LABEL_ICON: Record<string, IconName> = {
  '←': 'back', '✕': 'close', '⚙︎': 'gear', '⚙': 'gear', '↩︎': 'undo', '↩': 'undo', '🗄': 'archive', '📍': 'place', '🧭': 'route',
  '⬆️': 'upload', '⬇️': 'download', '📋': 'clipboard', '↻': 'refresh', '🔄': 'refresh', '🖼': 'image', '📷': 'camera', '🗑': 'trash',
  '🔍': 'search', '🗂️': 'project', '📅': 'cal', '✨': 'star', '🎙': 'mic', '🔔': 'bell', '✎': 'edit', '🔗': 'link', '💬': 'chat',
  '⚠️': 'alert', '🤔': 'question', '⏳': 'clock', '✓': 'check', '🗺️': 'map',
};

/** «📋 Журнал ошибок» → иконка + текст. */
function splitLabel(s: string): { icon: IconName | null; text: string } {
  const m = /^(\S+)\s+(.*)$/.exec(s);
  if (m && LABEL_ICON[m[1]]) return { icon: LABEL_ICON[m[1]], text: m[2] };
  if (LABEL_ICON[s]) return { icon: LABEL_ICON[s], text: '' };
  return { icon: null, text: s };
}

/** Шапка экрана как в журнале: строка кнопок, под ней крупный заголовок. */
export function Header({ title, left, right, small }: { title: string; left?: ReactNode; right?: ReactNode; small?: boolean }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 6, backgroundColor: c.bg }}>
      <View style={styles.headerRow}>
        {left ?? <View style={{ width: 40 }} />}
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', gap: 2 }}>{right}</View>
      </View>
      {title ? (
        <Text style={[small ? styles.titleSmall : styles.title, { color: c.text }]} numberOfLines={1}>
          {title}
        </Text>
      ) : null}
    </View>
  );
}

export function IconButton({ label, icon, onPress, size = 22, color }: { label?: string; icon?: IconName; onPress: () => void; size?: number; color?: string }) {
  const c = useColors();
  const name = icon ?? (label ? LABEL_ICON[label] : undefined);
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityLabel={name ?? label} style={({ pressed }) => [styles.iconBtn, pressed && { backgroundColor: c.surface }]}>
      {name ? <Icon name={name} size={size} color={color ?? c.text} /> : <Text style={{ fontSize: size, color: color ?? c.text }}>{label}</Text>}
    </Pressable>
  );
}

/** Круглая кнопка с обводкой (как 🎙 у поиска) или залитая (как «+»). */
export function RoundButton({ icon, onPress, onLongPress, filled, size = 48 }: { icon: IconName; onPress: () => void; onLongPress?: () => void; filled?: boolean; size?: number }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.round,
        { width: size, height: size, borderRadius: size / 2, borderColor: c.line, opacity: pressed ? 0.75 : 1 },
        filled && { backgroundColor: c.text, borderColor: c.text },
      ]}
    >
      <Icon name={icon} size={icon === 'plus' ? 24 : 21} stroke={icon === 'plus' ? 2.6 : 2} color={filled ? c.lime : c.text} />
    </Pressable>
  );
}

export function Button({
  title,
  icon,
  onPress,
  kind = 'primary',
  disabled,
  loading,
  style,
}: {
  title: string;
  icon?: IconName;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const parsed = splitLabel(title);
  const ic = icon ?? parsed.icon;
  const bg = kind === 'primary' ? c.accent : 'transparent';
  const fg = kind === 'primary' ? c.accentText : kind === 'danger' ? c.danger : c.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        kind === 'secondary' && { borderWidth: 1.5, borderColor: c.line },
        kind === 'danger' && { borderWidth: 1.5, borderColor: c.danger },
        kind === 'ghost' && { minHeight: 40, paddingHorizontal: 4 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {ic ? <Icon name={ic} size={19} color={fg} /> : null}
          {parsed.text ? <Text style={[styles.btnText, { color: fg }]}>{parsed.text}</Text> : null}
        </View>
      )}
    </Pressable>
  );
}

export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress?: () => void; color?: string; icon?: IconName }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { borderColor: active ? c.text : c.border, backgroundColor: active ? c.text : c.bg, opacity: pressed ? 0.7 : 1 },
      ]}
    >
      {icon ? <Icon name={icon} size={14} color={active ? c.bg : c.text} /> : null}
      <Text style={{ color: active ? c.bg : c.text, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function Empty({ icon, title, text }: { icon: string; title: string; text?: string }) {
  const c = useColors();
  const name = LABEL_ICON[icon] ?? (icon as IconName);
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { borderColor: c.line }]}>
        <Icon name={name} size={26} />
      </View>
      <Text style={{ fontSize: 20, fontWeight: '800', color: c.text, textAlign: 'center', letterSpacing: -0.4 }}>{title}</Text>
      {text ? <Text style={{ marginTop: 8, color: c.textDim, textAlign: 'center', lineHeight: 21, fontSize: 15 }}>{text}</Text> : null}
    </View>
  );
}

export function SectionTitle({ children, action, onAction, flush }: { children: ReactNode; action?: string; onAction?: () => void; flush?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.sectionRow, flush && { marginHorizontal: 0 }]}>
      <Text style={[styles.section, { color: c.textDim }]}>{children}</Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10}>
          <Text style={{ color: c.text, fontSize: 14, fontWeight: '700' }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Логотип «Kept.»: лаймовая точка стоит на строке, как точка в конце слова. */
export function Logo({ size = 52, color, dim, ring: withRing = true }: { size?: number; color?: string; dim?: boolean; ring?: boolean }) {
  const c = useColors();
  // На светлом у точки тонкая чёрная обводка (снаружи, как в макете), на тёмном без неё
  const ring = c.dark || !withRing ? 0 : Math.max(1, size * 0.029);
  const d = Math.max(5, size * 0.23) + ring * 2;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
      <Text style={{ fontSize: size, lineHeight: size * 1.02, fontWeight: '900', letterSpacing: -size * 0.065, color: color ?? (dim ? c.textDim : c.text), includeFontPadding: false }}>Kept</Text>
      <View
        style={{
          width: d,
          height: d,
          borderRadius: d / 2,
          backgroundColor: c.lime,
          borderWidth: ring,
          borderColor: '#0A0A0A',
          marginLeft: size * 0.045 - ring,
          marginBottom: size * 0.1 - ring,
        }}
      />
    </View>
  );
}

export function Divider({ inset = 22 }: { inset?: number }) {
  const c = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: c.border, marginHorizontal: inset }} />;
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, minHeight: 44 },
  title: { fontSize: 38, fontWeight: '900', letterSpacing: -1.6, lineHeight: 42, paddingHorizontal: 20, paddingTop: 2, paddingBottom: 10 },
  titleSmall: { fontSize: 22, fontWeight: '800', letterSpacing: -0.6, paddingHorizontal: 20, paddingBottom: 8 },
  iconBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  round: { borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  btn: { minHeight: 52, borderRadius: 26, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 16, fontWeight: '700' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 18, height: 36, paddingLeft: 11, paddingRight: 13 },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 32, paddingTop: 70 },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 24, marginBottom: 6, marginHorizontal: 22 },
  section: { fontSize: 13, fontWeight: '700' },
});

/** Круглая салатовая кнопка чата в правом нижнем углу внутренних экранов. */
export function ChatFab({ onPress, bottom = 0 }: { onPress: () => void; bottom?: number }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        {
          position: 'absolute',
          right: 18,
          bottom: bottom + 18,
          width: 60,
          height: 60,
          borderRadius: 30,
          backgroundColor: c.lime,
          borderWidth: c.dark ? 0 : 1.5,
          borderColor: c.text,
          alignItems: 'center',
          justifyContent: 'center',
          elevation: 6,
          shadowColor: '#000',
          shadowOpacity: 0.22,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 6 },
          transform: [{ scale: pressed ? 0.94 : 1 }],
        },
      ]}
    >
      <Icon name="chat" size={25} color={c.limeText} stroke={2.2} />
    </Pressable>
  );
}
