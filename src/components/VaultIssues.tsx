// Предупреждения о файлах папки Kept (битый файл настроек, удалённый файл агента). Показываются на главном и в настройках.
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { Icon } from './Icon';
import { useColors } from '../theme';
import { useVaultIssues } from '../vault/issues';

export function VaultIssues({ compact }: { compact?: boolean }) {
  const c = useColors();
  const issues = useVaultIssues();
  if (!issues.length) return null;
  return (
    <View style={{ gap: 8, marginTop: compact ? 4 : 12 }}>
      {issues.map((i) => (
        <View key={i.id} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', borderWidth: 1, borderColor: c.danger, borderRadius: 16, padding: 12 }}>
          <Icon name="alert" size={17} color={c.danger} />
          <View style={{ flex: 1, gap: 8 }}>
            <Text style={{ color: c.text, fontSize: 13, lineHeight: 18 }} numberOfLines={compact ? 3 : undefined}>
              {i.text}
            </Text>
            {i.action ? (
              <Pressable
                onPress={() => void i.action!.run()}
                style={({ pressed }) => ({ alignSelf: 'flex-start', backgroundColor: c.text, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, opacity: pressed ? 0.7 : 1 })}
              >
                <Text style={{ color: c.bg, fontSize: 13, fontWeight: '700' }}>{i.action.label}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}
