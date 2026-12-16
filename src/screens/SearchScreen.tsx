import { useState } from 'react';
import { FlatList, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { searchCards } from '../cards';
import { CardRow } from '../components/CardRow';
import { Chip, Empty, Header } from '../components/ui';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { CARD_TYPES, TYPE_META, type CardType, useColors } from '../theme';

export function SearchScreen() {
  const c = useColors();
  const nav = useNav();
  const [q, setQ] = useState('');
  const [types, setTypes] = useState<CardType[]>([]);
  const [period, setPeriod] = useState<'all' | 'future' | 'past'>('all');
  const [archived, setArchived] = useState(false);
  const results = useLive(() => searchCards(q, { archived, types, period }), [q, archived, types.join(','), period]) ?? [];

  const toggle = (t: CardType) => setTypes((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Поиск" />
      <View style={{ paddingHorizontal: 12 }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Например: грузин гоча"
          placeholderTextColor={c.textDim}
          style={[styles.input, { backgroundColor: c.surface, color: c.text, borderColor: c.border }]}
          returnKeyType="search"
          autoCorrect={false}
        />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, padding: 12 }}>
          <Chip label={archived ? '🗄 Архив' : 'Активные'} active={archived} onPress={() => setArchived(!archived)} />
          {CARD_TYPES.map((t) => (
            <Chip key={t} label={`${TYPE_META[t].icon} ${TYPE_META[t].label}`} color={TYPE_META[t].color} active={types.includes(t)} onPress={() => toggle(t)} />
          ))}
          <Chip label="Впереди" active={period === 'future'} onPress={() => setPeriod(period === 'future' ? 'all' : 'future')} />
          <Chip label="Прошло" active={period === 'past'} onPress={() => setPeriod(period === 'past' ? 'all' : 'past')} />
        </ScrollView>
      </View>
      <FlatList
        data={results}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 120 }}
        renderItem={({ item }) => <CardRow card={item} onPress={() => nav.push({ name: 'card', id: item.id })} />}
        ListEmptyComponent={<Empty icon="🔍" title={q ? 'Ничего не нашлось' : archived ? 'Архив пуст' : 'Нет карточек'} text={q ? 'Ищу по началу слов в названии, тексте оригинала и полях.' : undefined} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
});
