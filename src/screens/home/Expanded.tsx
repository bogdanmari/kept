import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { allCards, searchCards, typeCounts, type Card } from '../../cards';
import { CardRow, ROW_HEIGHT } from '../../components/CardRow';
import { Icon, typeIconName } from '../../components/Icon';
import { TextInput } from '../../components/Text';
import { Text } from '../../components/Text';
import { ChatFab, Empty, IconButton, Logo } from '../../components/ui';
import { useLive } from '../../hooks';
import { useNav, type Space } from '../../nav';
import { useColors } from '../../theme';
import { allTypes, BASE_FIELDS, deleteType, getType, typeFields } from '../../types';
import { DATA_TYPES } from '../../fields';
import type { ChatContext } from '../../chat';
import { VIEWS } from '../../views/configs';
import { applyView } from '../../views/engine';
import { ArchiveScreen } from '../ArchiveScreen';
import { CalendarScreen } from '../CalendarScreen';
import { MapScreen } from '../MapScreen';
import { WantScreen } from '../WantScreen';
import { cardsWord, spaceCards, spaceCounts, SPACES, SYSTEM_SPACES, Tile, type Ex } from './shared';

function titleOf(ex: Ex): string {
  if (ex.kind === 'cats') return 'Категории';
  if (ex.kind === 'spaces') return 'Пространства';
  if (ex.kind === 'recent') return 'Все карточки';
  if (ex.kind === 'space') return SPACES.find((s) => s.id === ex.id)?.title ?? '';
  if (ex.kind === 'template') return getType(ex.id).plural;
  return getType(ex.id).plural;
}

function placeholderOf(ex: Ex): string {
  if (ex.kind === 'cats') return 'Найти категорию';
  if (ex.kind === 'spaces') return 'Найти пространство';
  return 'Найти карточку';
}

/** Контекст для чата из раздела: вопрос будет только про эти карточки. */
function contextOf(ex: Ex): ChatContext | null {
  if (ex.kind === 'type') {
    return { label: getType(ex.id).plural, cardIds: allCards(false).filter((x) => x.type === ex.id).map((x) => x.id) };
  }
  if (ex.kind === 'space') {
    return { label: SPACES.find((s) => s.id === ex.id)?.title ?? '', cardIds: spaceCards(ex.id).map((x) => x.id) };
  }
  return null;
}

const BASE_LABELS: Record<string, string> = {
  title: 'Название',
  summary: 'Коротко',
  date_start: 'Дата',
  date_end: 'Дата окончания',
  with_whom: 'С кем',
  place_name: 'Место',
  address: 'Адрес',
  'props.city': 'Город',
  tags: 'Теги',
  'props.image': 'Фото',
};

/** Шаблон пустой категории: какие поля будут у карточки. Только просмотр. */
function TypeTemplate({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const c = useColors();
  const t = getType(id);
  const [open, setOpen] = useState<string | null>(null);
  const base = BASE_FIELDS.filter((k) => !['lat', 'lon'].includes(k) && (t.hasPlace || !['place_name', 'address', 'props.city'].includes(k)));
  const rows: { key: string; label: string; kind?: string; options?: string[] }[] = [
    ...base.map((k) => ({ key: k, label: BASE_LABELS[k] ?? k })),
    ...typeFields(t).map((f) => ({ key: f.key, label: f.label, kind: DATA_TYPES[f.dtype].label, options: f.options?.length ? f.options : undefined })),
  ];
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 60 }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name={typeIconName(t)} size={22} color={c.text} />
        <Text style={{ color: c.textDim, fontSize: 14, flex: 1 }}>Так будет выглядеть карточка «{t.label}». Пока здесь пусто.</Text>
      </View>
      {rows.map((r) => (
        <Pressable
          key={r.key}
          disabled={!r.options?.length}
          onPress={() => setOpen(open === r.key ? null : r.key)}
          style={[styles.field, { borderBottomColor: c.border }]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ flex: 1, color: c.text, fontSize: 15, fontWeight: '600' }}>{r.label}</Text>
            <Text style={{ color: c.textDim, fontSize: 14 }}>{r.options?.length ? (open === r.key ? 'скрыть' : `${r.options.length} вариантов`) : r.kind ?? '—'}</Text>
          </View>
          {open === r.key && r.options ? <Text style={{ color: c.textDim, fontSize: 14, marginTop: 6, lineHeight: 20 }}>{r.options.join(' · ')}</Text> : null}
        </Pressable>
      ))}
      {false ? null : (
        <Pressable
          onPress={() =>
            Alert.alert('Удалить категорию?', `«${t.plural}» пропадёт из списка. Карточек в ней нет.`, [
              { text: 'Отмена', style: 'cancel' },
              { text: 'Удалить', style: 'destructive', onPress: () => deleteType(id) && onDeleted() },
            ])
          }
          style={({ pressed }) => [styles.del, { borderColor: c.danger, opacity: pressed ? 0.7 : 1 }]}
        >
          <Icon name="trash" size={18} color={c.danger} />
          <Text style={{ color: c.danger, fontSize: 15, fontWeight: '700' }}>Удалить категорию</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

/** Раздел, развёрнутый на месте: растёт от своего места на главной до полного экрана. */
export function Expanded({ stack, fromY, closing, onBack, onPush, onClosed }: {
  stack: Ex[];
  fromY: number;
  closing: boolean;
  onBack: () => void;
  onPush: (e: Ex) => void;
  onClosed: () => void;
}) {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const ex = stack[stack.length - 1];
  const p = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(p, { toValue: 1, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [p]);
  useEffect(() => {
    if (!closing) return;
    Animated.timing(p, { toValue: 0, duration: 230, easing: Easing.in(Easing.cubic), useNativeDriver: false }).start(() => onClosed());
  }, [closing]); // eslint-disable-line react-hooks/exhaustive-deps

  const top = p.interpolate({ inputRange: [0, 1], outputRange: [fromY, 0] });
  const radius = p.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  const opacity = p.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 0, 1] });
  const shift = p.interpolate({ inputRange: [0, 1], outputRange: [24, 0] });

  return (
    <Animated.View
      pointerEvents={closing ? 'none' : 'auto'}
      style={[styles.panel, { top, backgroundColor: c.bg, borderTopLeftRadius: radius, borderTopRightRadius: radius }]}
    >
      <Animated.View style={{ flex: 1, opacity, transform: [{ translateY: shift }] }}>
        <View style={[styles.head, { paddingTop: insets.top + 8 }]}>
          <IconButton icon="back" onPress={onBack} />
          <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
            {titleOf(ex)}
          </Text>
          <Logo size={17} dim ring={false} />
        </View>
        <Body key={stack.length + ex.kind + ('id' in ex ? ex.id : '')} ex={ex} onPush={onPush} onBack={onBack} />
        {ex.kind === 'type' || ex.kind === 'space' || ex.kind === 'recent' ? (
          <ChatFab bottom={insets.bottom} onPress={() => nav.push({ name: 'chat', context: contextOf(ex) })} />
        ) : null}
      </Animated.View>
    </Animated.View>
  );
}

function Body({ ex, onPush, onBack }: { ex: Ex; onPush: (e: Ex) => void; onBack: () => void }) {
  const c = useColors();
  const nav = useNav();
  const [q, setQ] = useState('');
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: 1, duration: 160, useNativeDriver: true }).start();
  }, [fade]);

  const search = (
    <View style={[styles.search, { backgroundColor: c.surface }]}>
      <Icon name="search" size={19} color={c.textDim} />
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder={placeholderOf(ex)}
        placeholderTextColor={c.textDim}
        style={{ flex: 1, fontSize: 15, color: c.text, paddingVertical: 8 }}
        autoCorrect={false}
        returnKeyType="search"
      />
      {q ? <IconButton icon="close" size={16} onPress={() => setQ('')} /> : null}
    </View>
  );

  if (ex.kind === 'template') {
    return (
      <Animated.View style={{ flex: 1, opacity: fade }}>
        <TypeTemplate id={ex.id} onDeleted={onBack} />
      </Animated.View>
    );
  }

  if (ex.kind === 'space' && (ex.id === 'favorite' || ex.id === 'hidden')) {
    return (
      <Animated.View style={{ flex: 1, opacity: fade }}>
        {search}
        <Cards q={q} type={null} space={ex.id} onOpen={(id) => nav.push({ name: 'card', id })} />
      </Animated.View>
    );
  }

  if (ex.kind === 'space') {
    return (
      <Animated.View style={{ flex: 1, opacity: fade }}>
        {ex.id === 'want' ? <WantScreen bare /> : ex.id === 'calendar' ? <CalendarScreen bare /> : ex.id === 'map' ? <MapScreen bare /> : <ArchiveScreen bare />}
      </Animated.View>
    );
  }

  return (
    <Animated.View style={{ flex: 1, opacity: fade }}>
      {search}
      {ex.kind === 'cats' ? (
        <Categories q={q} onOpen={(id, empty) => onPush(empty ? { kind: 'template', id } : { kind: 'type', id })} onSpace={(id) => onPush({ kind: 'space', id })} />
      ) : ex.kind === 'spaces' ? (
        <Spaces q={q} onOpen={(id) => onPush({ kind: 'space', id })} />
      ) : (
        <Cards q={q} type={ex.kind === 'type' ? ex.id : null} onOpen={(id) => nav.push({ name: 'card', id })} />
      )}
    </Animated.View>
  );
}

const norm = (s: string) => s.trim().toLowerCase();

function rowsOf(items: React.ReactNode[]) {
  const rows: React.ReactNode[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return rows.map((r, i) => (
    <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
      {r}
      {r.length < 2 ? <View style={{ flex: 1 }} /> : null}
    </View>
  ));
}

/** Плитки в два столбца; «rest» — под тонкой линией в конце (архив, пустые категории). */
function Grid({ items, rest }: { items: React.ReactNode[]; rest?: React.ReactNode[] }) {
  const c = useColors();
  return (
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ padding: 16, paddingBottom: 80, gap: 10 }}>
      {rowsOf(items)}
      {rest?.length ? <View style={{ height: 1, backgroundColor: c.border, marginVertical: 8 }} /> : null}
      {rest?.length ? rowsOf(rest) : null}
    </ScrollView>
  );
}

function Categories({ q, onOpen, onSpace }: { q: string; onOpen: (id: string, empty: boolean) => void; onSpace: (id: Space) => void }) {
  const counts = useLive(() => typeCounts()) ?? new Map<string, number>();
  const archived = useLive(() => spaceCounts().archive) ?? 0;
  const types = useMemo(
    () =>
      allTypes()
        .filter((t) => t.id !== 'card')
        .filter((t) => !q.trim() || norm(t.plural).includes(norm(q)) || norm(t.label).includes(norm(q)))
        .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)),
    [counts, q],
  );
  const tile = (t: (typeof types)[number]) => {
    const n = counts.get(t.id) ?? 0;
    return <Tile key={t.id} muted={!n} icon={typeIconName(t)} title={t.plural} sub={n ? `${n} ${cardsWord(n)}` : 'пока пусто'} onPress={() => onOpen(t.id, !n)} />;
  };
  // Под линией: архив первым, потом пустые категории
  const archiveTile = <Tile key="__archive" muted icon="archive" title="Архив" sub={`${archived} ${cardsWord(archived)}`} onPress={() => onSpace('archive')} />;
  const showArchive = !q.trim() || norm('архив').includes(norm(q));
  return <Grid items={types.filter((t) => counts.get(t.id)).map(tile)} rest={[...(showArchive ? [archiveTile] : []), ...types.filter((t) => !counts.get(t.id)).map(tile)]} />;
}

function Spaces({ q, onOpen }: { q: string; onOpen: (id: Space) => void }) {
  const count = useLive(() => spaceCounts());
  const tile = (s: (typeof SPACES)[number]) => {
    const n = count?.[s.id] ?? 0;
    return <Tile key={s.id} muted={SYSTEM_SPACES.includes(s.id)} icon={s.icon} title={s.title} sub={`${n} ${cardsWord(n)}`} onPress={() => onOpen(s.id)} />;
  };
  const shown = SPACES.filter((s) => !q.trim() || norm(s.title).includes(norm(q)));
  return <Grid items={shown.filter((s) => !SYSTEM_SPACES.includes(s.id)).map(tile)} rest={shown.filter((s) => SYSTEM_SPACES.includes(s.id)).map(tile)} />;
}

function Cards({ q, type, space, onOpen }: { q: string; type: string | null; space?: Space; onOpen: (id: string) => void }) {
  const c = useColors();
  const all = useLive(() => (space ? spaceCards(space) : allCards(false)), [space]) ?? [];
  const found = useLive(
    () => (q.trim() ? searchCards(q, { archived: space === 'hidden' ? null : false, types: type ? [type] : [], period: 'all', hidden: space === 'hidden' }) : null),
    [q, type, space],
  );
  const scoped = found && space ? found.filter((x) => (space === 'hidden' ? x.hidden : x.favorite)) : found;
  const data: Card[] = scoped ?? (type ? all.filter((x) => x.type === type) : all);
  return (
    <FlatList
      data={data}
      keyExtractor={(x) => x.id}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={14}
      maxToRenderPerBatch={16}
      windowSize={11}
      getItemLayout={(_, i) => ({ length: ROW_HEIGHT, offset: 8 + ROW_HEIGHT * i, index: i })}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 60 }}
      renderItem={({ item }) => <CardRow card={item} onPress={() => onOpen(item.id)} />}
      ListEmptyComponent={q.trim() ? <Empty icon="search" title="Ничего не нашлось" /> : <Empty icon="spark" title="Пока пусто" />}
      ListFooterComponent={
        data.length ? (
          <Text style={{ textAlign: 'center', color: c.textDim, marginTop: 16, fontSize: 12 }}>Смахни карточку влево: «В архив» или «Удалить»</Text>
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 18 },
  title: { flex: 1, fontSize: 26, fontWeight: '800', letterSpacing: -1 },
  search: { marginHorizontal: 16, marginTop: 12, height: 46, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 6 },
  field: { paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1 },
  del: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 25, borderWidth: 1.5, marginHorizontal: 20, marginTop: 28 },
  fab: { position: 'absolute', right: 18, width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', elevation: 8, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
});
