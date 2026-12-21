import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { allCards, createManualCard, searchCards, typeCounts, type Card } from '../../cards';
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
import { CalendarScreen } from '../CalendarScreen';
import { MapScreen } from '../MapScreen';
import { cardsWord, spaceCards, spaceCounts, SOON_SPACES, SPACES, Tile, type Ex } from './shared';
import { SelectionBar, SelectionHeader, useSelection, type Selection } from '../../components/Selection';

function titleOf(ex: Ex): string {
  if (ex.kind === 'cats') return 'Категории';
  if (ex.kind === 'recent') return 'Все карточки';
  if (ex.kind === 'space') return SPACES.find((s) => s.id === ex.id)?.title ?? '';
  if (ex.kind === 'template') return getType(ex.id).plural;
  return getType(ex.id).plural;
}

function placeholderOf(ex: Ex): string {
  if (ex.kind === 'cats') return 'Найти категорию';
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
  const [sel, setSel] = useState<Selection | null>(null);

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
        {sel ? (
          <SelectionHeader sel={sel} topInset={insets.top} />
        ) : (
          <View style={[styles.head, { paddingTop: insets.top + 8 }]}>
            <IconButton icon="back" onPress={onBack} />
            <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
              {titleOf(ex)}
            </Text>
            <Logo size={17} dim ring={false} />
          </View>
        )}
        <Body key={stack.length + ex.kind + ('id' in ex ? ex.id : '')} ex={ex} onPush={onPush} onBack={onBack} onSel={setSel} />
        {!sel && (ex.kind === 'type' || ex.kind === 'space' || ex.kind === 'recent') ? (
          <ChatFab bottom={insets.bottom} onPress={() => nav.push({ name: 'chat', context: contextOf(ex) })} />
        ) : null}
      </Animated.View>
    </Animated.View>
  );
}

function Body({ ex, onPush, onBack, onSel }: { ex: Ex; onPush: (e: Ex) => void; onBack: () => void; onSel: (s: Selection | null) => void }) {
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

  if (ex.kind === 'space' && (ex.id === 'favorite' || ex.id === 'hidden' || ex.id === 'archive' || ex.id === 'trash')) {
    return (
      <Animated.View style={{ flex: 1, opacity: fade }}>
        {search}
        <Cards q={q} type={null} space={ex.id} onOpen={(id) => nav.push({ name: 'card', id })} onSel={onSel} />
      </Animated.View>
    );
  }

  if (ex.kind === 'space' && SOON_SPACES.includes(ex.id)) {
    return (
      <Animated.View style={{ flex: 1, opacity: fade }}>
        <SoonSpace id={ex.id} />
      </Animated.View>
    );
  }

  if (ex.kind === 'space') {
    return (
      <Animated.View style={{ flex: 1, opacity: fade }}>
        {ex.id === 'calendar' ? <CalendarScreen bare /> : <MapScreen bare />}
      </Animated.View>
    );
  }

  return (
    <Animated.View style={{ flex: 1, opacity: fade }}>
      {search}
      {ex.kind === 'cats' ? (
        <Categories q={q} onOpen={(id, empty) => (empty ? nav.push({ name: 'card', id: createManualCard(id), draft: true }) : onPush({ kind: 'type', id }))} onSpace={(id) => onPush({ kind: 'space', id })} />
      ) : (
        <Cards q={q} type={ex.kind === 'type' ? ex.id : null} onOpen={(id) => nav.push({ name: 'card', id })} onSel={onSel} />
      )}
    </Animated.View>
  );
}

const SOON_TEXT: Partial<Record<Space, string>> = {
  gallery: 'Всё, у чего есть картинка: фото, обложки, постеры. Плитка разной высоты, как в Pinterest.',
  people: 'Все, кто упоминается в карточках. Под именем самое важное: ближайший повод или сколько карточек.',
  checklists: 'Все списки из всех карточек с прогрессом. Пункты можно будет отмечать прямо здесь.',
};

/** Заглушка пространства, которое ещё делаем. */
function SoonSpace({ id }: { id: Space }) {
  const c = useColors();
  const s = SPACES.find((x) => x.id === id);
  return (
    <View style={{ flex: 1, paddingHorizontal: 28, justifyContent: 'center', paddingBottom: 80 }}>
      <View style={[styles.soonIcon, { backgroundColor: c.surface }]}>
        <Icon name={s?.icon ?? 'dot'} size={30} color={c.text} />
      </View>
      <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 22 }}>Скоро</Text>
      <Text style={{ color: c.text, fontSize: 30, fontWeight: '900', letterSpacing: -1.2, lineHeight: 34, marginTop: 6 }}>{s?.title}</Text>
      <Text style={{ color: c.textDim, fontSize: 15, lineHeight: 22, marginTop: 10 }}>{SOON_TEXT[id]}</Text>
    </View>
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

function Categories({ q, onOpen, onSpace }: { q: string; onOpen: (id: string, empty: boolean) => void; onSpace: (id: Space) => void }) {
  const c = useColors();
  const counts = useLive(() => typeCounts()) ?? new Map<string, number>();
  const sc = useLive(() => spaceCounts());
  const types = useMemo(
    () =>
      allTypes()
        .filter((t) => t.id !== 'card')
        .filter((t) => !q.trim() || norm(t.plural).includes(norm(q)) || norm(t.label).includes(norm(q)))
        .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)),
    [counts, q],
  );
  const match = (w: string) => !q.trim() || norm(w).includes(norm(q));
  const full = types.filter((t) => counts.get(t.id));
  const empty = types.filter((t) => !counts.get(t.id));
  const fav = sc?.favorite ?? 0;
  const system = [
    { id: 'archive' as Space, title: 'Архив', icon: 'archive' as const, n: sc?.archive ?? 0 },
    { id: 'hidden' as Space, title: 'Скрытое', icon: 'eyeoff' as const, n: sc?.hidden ?? 0 },
    { id: 'trash' as Space, title: 'Корзина', icon: 'trash' as const, n: sc?.trash ?? 0 },
  ].filter((x) => match(x.title));
  return (
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ padding: 16, paddingBottom: 100, gap: 10 }}>
      {match('Избранное') ? (
        <Pressable onPress={() => onSpace('favorite')} style={({ pressed }) => [styles.favRow, { backgroundColor: c.surface, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="star" size={20} color={c.text} />
          <Text style={{ flex: 1, fontSize: 17, fontWeight: '700', color: c.text }}>Избранное</Text>
          <Text style={{ fontSize: 14, color: c.textDim }}>{fav}</Text>
        </Pressable>
      ) : null}
      {rowsOf(
        full.map((t) => {
          const n = counts.get(t.id) ?? 0;
          return <Tile key={t.id} icon={typeIconName(t)} title={t.plural} sub={`${n} ${cardsWord(n)}`} onPress={() => onOpen(t.id, false)} />;
        }),
      )}
      {system.length ? <Text style={[styles.group, { color: c.textDim }]}>Служебное</Text> : null}
      {rowsOf(system.map((x) => <Tile key={x.id} icon={x.icon} title={x.title} sub={`${x.n} ${cardsWord(x.n)}`} onPress={() => onSpace(x.id)} />))}
      {empty.length ? <Text style={[styles.group, { color: c.textDim }]}>Пока пустые</Text> : null}
      {empty.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {empty.map((t) => (
            <Pressable key={t.id} onPress={() => onOpen(t.id, true)} style={({ pressed }) => [styles.emptyChip, { borderColor: c.border, opacity: pressed ? 0.6 : 1 }]}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: c.textDim }}>{t.plural}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

function Cards({ q, type, space, onOpen, onSel }: { q: string; type: string | null; space?: Space; onOpen: (id: string) => void; onSel: (s: Selection | null) => void }) {
  const c = useColors();
  const all = useLive(() => (space ? spaceCards(space) : allCards(false)), [space]) ?? [];
  const found = useLive(
    () =>
      space === 'trash'
        ? q.trim()
          ? all.filter((x) => [x.title, x.summary].some((t) => (t ?? '').toLowerCase().includes(q.trim().toLowerCase())))
          : null
        : q.trim()
        ? searchCards(q, { archived: space === 'archive' ? true : space === 'hidden' ? null : false, types: type ? [type] : [], period: 'all', hidden: space === 'hidden' })
        : null,
    [q, type, space, all],
  );
  const scoped = useMemo(() => (found && space && space !== 'archive' && space !== 'trash' ? found.filter((x) => (space === 'hidden' ? x.hidden : x.favorite)) : found), [found, space]);
  const data: Card[] = useMemo(() => scoped ?? (type ? all.filter((x) => x.type === type) : all), [scoped, type, all]);
  const ids = useMemo(() => data.map((x) => x.id), [data]);
  const sel = useSelection(ids);
  // Шапку «Выбрано N» меняем только когда выбор правда поменялся (иначе бесконечная перерисовка)
  useEffect(() => onSel(sel.on ? sel : null), [sel.on, sel.ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onSel(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={data}
        extraData={sel}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={14}
        maxToRenderPerBatch={16}
        windowSize={11}
        getItemLayout={(_, i) => ({ length: ROW_HEIGHT, offset: 8 + ROW_HEIGHT * i, index: i })}
        contentContainerStyle={{ paddingTop: 8, paddingBottom: 110 }}
        renderItem={({ item }) => (
          <CardRow
            card={item}
            selecting={sel.on}
            selected={sel.ids.has(item.id)}
            onLongPress={() => (sel.on ? sel.toggle(item.id) : sel.start(item.id))}
            onPress={() => (sel.on ? sel.toggle(item.id) : onOpen(item.id))}
          />
        )}
        ListEmptyComponent={q.trim() ? <Empty icon="search" title="Ничего не нашлось" /> : <Empty icon={space === 'archive' ? 'archive' : space === 'trash' ? 'trash' : 'spark'} title={space === 'trash' ? 'Корзина пуста' : 'Пока пусто'} />}
        ListFooterComponent={
          data.length && !sel.on ? (
            <Text style={{ textAlign: 'center', color: c.textDim, marginTop: 16, fontSize: 12 }}>Смахни карточку влево или долго нажми, чтобы выбрать несколько</Text>
          ) : undefined
        }
      />
      {sel.on ? <SelectionBar sel={sel} archived={space === 'archive'} trash={space === 'trash'} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  soonIcon: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 8, paddingRight: 18 },
  title: { flex: 1, fontSize: 26, fontWeight: '800', letterSpacing: -1 },
  search: { marginHorizontal: 16, marginTop: 12, height: 46, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 6 },
  favRow: { height: 60, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  group: { fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 2, marginLeft: 4 },
  emptyChip: { height: 36, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, justifyContent: 'center' },
  field: { paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1 },
  del: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 25, borderWidth: 1.5, marginHorizontal: 20, marginTop: 28 },
  fab: { position: 'absolute', right: 18, width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', elevation: 8, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
});
