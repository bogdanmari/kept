import { useMemo, useState } from 'react';
import { ScrollView, SectionList, View } from 'react-native';
import { Text } from '../components/Text';
import { allCards } from '../cards';
import { CardRow } from '../components/CardRow';
import { typeIconName } from '../components/Icon';
import { Chip, Empty, Header, IconButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { useColors } from '../theme';
import { allTypes } from '../types';
import { VIEWS } from '../views/configs';
import { applyView, groupBy } from '../views/engine';

export function WantScreen({ embedded, bare }: { embedded?: boolean; bare?: boolean } = {}) {
  const c = useColors();
  const nav = useNav();
  const cards = useLive(() => allCards(false)) ?? [];
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const types = allTypes();
  const order = (k: string) => {
    const i = types.findIndex((t) => t.id === k);
    return i < 0 ? 99 : i;
  };
  const view = VIEWS.want;

  const visible = useMemo(
    () => applyView(cards, view, typeFilter ? [{ field: 'type', op: 'eq', value: typeFilter }] : []),
    [cards, view, typeFilter],
  );
  const sections = useMemo(() => {
    const pending = visible.filter((x) => x.state !== 'ready');
    const ready = visible.filter((x) => x.state === 'ready');
    const groups = groupBy(ready, view.group ?? 'type').sort((a, b) => order(a.key) - order(b.key));
    const out = groups.map((g) => ({ title: types.find((t) => t.id === g.key)?.plural ?? 'Другое', data: g.items }));
    if (pending.length) out.unshift({ title: 'Новое', data: pending });
    return out;
  }, [visible, view.group, types]); // eslint-disable-line react-hooks/exhaustive-deps
  const present = new Set(cards.map((x) => x.type));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {bare ? null : <Header title="Хочу" left={embedded ? undefined : <IconButton label="←" onPress={nav.pop} />} />}
      {cards.length > 0 ? (
        <View>
          <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 22, paddingBottom: 6, paddingTop: bare ? 12 : 0 }}>
            <Chip label="Все" active={!typeFilter} onPress={() => setTypeFilter(null)} />
            {types.filter((t) => present.has(t.id)).map((t) => (
              <Chip
                key={t.id}
                icon={typeIconName(t)}
                label={t.plural}
                active={typeFilter === t.id}
                onPress={() => setTypeFilter(typeFilter === t.id ? null : t.id)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}
      <SectionList
        sections={sections}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingBottom: embedded ? 190 : bare ? 130 : 120 }}
        renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
        stickySectionHeadersEnabled={false}
        renderItem={({ item }) => (
          <CardRow card={item} swipe={!embedded} onPress={() => nav.push({ name: 'card', id: item.id })} />
        )}
        ListEmptyComponent={
          <Empty
            icon="spark"
            title="Пока пусто"
            text={'Поделись ссылкой, фото или голосовым из любого приложения и выбери Kept.\nИли нажми «+» внизу.'}
          />
        }
        ListFooterComponent={
          cards.length > 0 && !embedded ? (
            <Text style={{ textAlign: 'center', color: c.textDim, marginTop: 16, fontSize: 12 }}>Смахни карточку влево: «В архив» или «Удалить»</Text>
          ) : undefined
        }
      />
    </View>
  );
}
