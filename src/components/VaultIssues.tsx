// Предупреждения о папке Kept (файл восстановлен, чужие файлы, импорт…).
// На главном — карусель карточек наверху, как «От Kept»: по одной, листаются вбок, с точками. В настройках — списком.
import { useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Text } from './Text';
import { Icon } from './Icon';
import { useColors } from '../theme';
import { clearIssue, useVaultIssues, type VaultIssue } from '../vault/issues';

function IssueCard({ issue, width }: { issue: VaultIssue; width?: number }) {
  const c = useColors();
  return (
    <View style={{ width, backgroundColor: c.surface, borderRadius: 20, padding: 14, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="alert" size={16} color={c.text} />
        <Text style={{ flex: 1, color: c.text, fontSize: 14, fontWeight: '800' }} numberOfLines={1}>
          {issue.title ?? 'Папка Kept'}
        </Text>
        {issue.dismissable ? (
          <Pressable onPress={() => clearIssue(issue.id)} hitSlop={10} accessibilityLabel="Закрыть">
            <Icon name="close" size={16} color={c.textDim} />
          </Pressable>
        ) : null}
      </View>
      <Text style={{ color: c.textDim, fontSize: 13, lineHeight: 18 }} numberOfLines={width ? 4 : undefined}>
        {issue.text}
      </Text>
      {issue.actions?.length ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {issue.actions.map((a) => (
            <Pressable
              key={a.label}
              onPress={() => void a.run()}
              style={({ pressed }) => ({
                borderRadius: 16,
                paddingHorizontal: 14,
                paddingVertical: 7,
                opacity: pressed ? 0.7 : 1,
                ...(a.danger ? { borderWidth: 1.5, borderColor: c.danger } : { backgroundColor: c.text }),
              })}
            >
              <Text style={{ color: a.danger ? c.danger : c.bg, fontSize: 13, fontWeight: '700' }}>{a.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function VaultIssues({ carousel, onTouch }: { carousel?: boolean; onTouch?: (active: boolean) => void }) {
  const c = useColors();
  const issues = useVaultIssues();
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  if (!issues.length) return null;
  if (!carousel) {
    return (
      <View style={{ gap: 8, marginTop: 12 }}>
        {issues.map((i) => (
          <IssueCard key={i.id} issue={i} />
        ))}
      </View>
    );
  }
  const w = width - 32;
  const list = [...issues].reverse(); // новое — первым
  const current = Math.min(page, list.length - 1);
  return (
    <View style={{ marginTop: 12 }}>
      <ScrollView
        horizontal
        pagingEnabled
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        style={{ width: w }}
        onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / w))}
        scrollEventThrottle={32}
        onTouchStart={() => onTouch?.(true)}
        onTouchEnd={() => onTouch?.(false)}
        onTouchCancel={() => onTouch?.(false)}
        onScrollEndDrag={() => onTouch?.(false)}
      >
        {list.map((i) => (
          <IssueCard key={i.id} issue={i} width={w} />
        ))}
      </ScrollView>
      {list.length > 1 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 8 }}>
          {list.map((i, n) => (
            <View key={i.id} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: n === current ? c.text : c.line }} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
