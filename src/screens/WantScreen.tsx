import { useMemo, useState } from 'react';
import { ScrollView, SectionList, Text, View } from 'react-native';
import { allCards, archiveCard } from '../cards';
import { CardRow } from '../components/CardRow';
import { Chip, Empty, Header, IconButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { CARD_TYPES, TYPE_META, type CardType, useColors } from '../theme';
import { useToast } from '../toast';
import { VIEWS } from '../views/configs';
import { applyView, groupBy } from '../views/engine';

export function WantScreen() {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const cards = useLive(() => allCards(false)) ?? [];
  const [typeFilter, setTypeFilter] = useState<CardType | null>(null);
  const view = VIEWS.want;

  const visible = useMemo(
    () => applyView(cards, view, typeFilter ? [{ field: 'type', op: 'eq', value: typeFilter }] : []),
    [cards, view, typeFilter],
  );
  const sections = useMemo(() => {
    const pending = visible.filter((x) => x.state !== 'ready');
    const ready = visible.filter((x) => x.state === 'ready');
    const groups = groupBy(ready, view.group ?? 'type').sort(
      (a, b) => CARD_TYPES.indexOf(a.key as CardType) - CARD_TYPES.indexOf(b.key as CardType),
    );
    const out = groups.map((g) => ({ title: TYPE_META[g.key as CardType]?.plural ?? 'Другое', data: g.items }));
    if (pending.length) out.unshift({ title: 'Новое', data: pending });
    return out;
  }, [visible, view.group]);
  const present = new Set(cards.map((x) => x.type));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Хочу" right={<IconButton label="⚙︎" onPress={() => nav.push({ name: 'settings' })} />} />
      {cards.length > 0 ? (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingBottom: 6 }}>
            <Chip label="Все" active={!typeFilter} onPress={() => setTypeFilter(null)} />
            {CARD_TYPES.filter((t) => present.has(t)).map((t) => (
              <Chip
                key={t}
                label={`${TYPE_META[t].icon} ${TYPE_META[t].plural}`}
                color={TYPE_META[t].color}
                active={typeFilter === t}
                onPress={() => setTypeFilter(typeFilter === t ? null : t)}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}
      <SectionList
        sections={sections}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ paddingBottom: 120 }}
        renderSectionHeader={({ section }) => <SectionTitle>{section.title}</SectionTitle>}
        stickySectionHeadersEnabled={false}
        renderItem={({ item }) => (
          <CardRow
            card={item}
            onPress={() => nav.push({ name: 'card', id: item.id })}
            onArchive={() => {
              archiveCard(item.id);
              toast({ text: `«${item.title}» в архиве`, action: { label: 'Вернуть', run: () => archiveCard(item.id, false) } });
            }}
          />
        )}
        ListEmptyComponent={
          <Empty
            icon="🗂️"
            title="Пока пусто"
            text={'Поделись ссылкой, фото или голосовым из любого приложения и выбери Kept.\nИли нажми «+» внизу.'}
          />
        }
        ListFooterComponent={
          cards.length > 0 ? (
            <Text style={{ textAlign: 'center', color: c.textDim, marginTop: 16, fontSize: 12 }}>Свайп вправо убирает карточку в архив</Text>
          ) : undefined
        }
      />
    </View>
  );
}
