import { FlatList, View } from 'react-native';
import { Text } from '../components/Text';
import { searchCards } from '../cards';
import { CardRow } from '../components/CardRow';
import { Empty, Header, IconButton } from '../components/ui';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { useColors } from '../theme';

export function ArchiveScreen({ bare }: { bare?: boolean } = {}) {
  const c = useColors();
  const nav = useNav();
  const cards = useLive(() => searchCards('', { archived: true, types: [], period: 'all' })) ?? [];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {bare ? null : <Header title="Архив" left={<IconButton label="←" onPress={nav.pop} />} />}
      <FlatList
        data={cards}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingBottom: bare ? 130 : 60, paddingTop: bare ? 10 : 0 }}
        renderItem={({ item }) => <CardRow card={item} onPress={() => nav.push({ name: 'card', id: item.id })} />}
        ListHeaderComponent={cards.length ? <Text style={{ color: c.textDim, marginHorizontal: 16, marginBottom: 6 }}>Смахни карточку влево, чтобы вернуть или удалить.</Text> : undefined}
        ListEmptyComponent={<Empty icon="archive" title="Архив пуст" />}
      />
    </View>
  );
}
