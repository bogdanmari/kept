// Карточка (этап 2): шапка как в Instagram, блоки без заголовков, тап по полю меняет данные.
// Порядок: Шапка → Основное → поля категории → Напоминания → Связанное → Оригинал → Служебное.
import * as Clipboard from 'expo-clipboard';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Image, Linking, Modal, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { archiveWithUndo, deleteForever, moveToTrash, restoreFromTrash } from '../actions';
import { addCorrection, allTags, discardManualCard, getCard, relatedGroups, type Card } from '../cards';
import { Thumb } from '../components/CardRow';
import { ExternalAiSheet } from '../components/ExternalAi';
import { FieldEditor, FieldValue, Unclear } from '../components/Fields';
import { Icon, typeIconName, type IconName } from '../components/Icon';
import { MiniMap } from '../components/MiniMap';
import { Sheet } from '../components/Sheet';
import { Text, TextInput } from '../components/Text';
import { IconButton } from '../components/ui';
import { db } from '../db';
import { fullDate, isEmptyValue, isUnclear, relativeDay, reminderLabel, valueText, parseValue } from '../fields';
import { useLive } from '../hooks';
import { formatDateTime, toLocalDate } from '../lib/dates';
import { usePreview } from '../lib/linkPreview';
import { pickDateTime } from '../lib/pickDate';
import { useNav } from '../nav';
import { setOpenCard } from '../notify';
import { getOriginal } from '../originals';
import { retryCard } from '../pipeline';
import { addReminder, remindersFor, removeReminder, syncAutoReminders, type Reminder } from '../reminders';
import { shareCard } from '../share';
import { typeMeta, useColors } from '../theme';
import { useToast } from '../toast';
import { allTypes, deleteType, typeFields, type ResolvedField } from '../types';
import { decodePlace, displayInfo, isValid } from '../values';

function AudioOriginal({ uri, label }: { uri: string; label: string }) {
  const c = useColors();
  const player = useAudioPlayer(uri);
  const st = useAudioPlayerStatus(player);
  return (
    <Pressable
      onPress={() => {
        if (st.playing) player.pause();
        else {
          if (st.didJustFinish || (st.duration && st.currentTime >= st.duration - 0.1)) void player.seekTo(0);
          player.play();
        }
      }}
      style={[styles.audio, { backgroundColor: c.bg }]}
    >
      <View style={[styles.play, { backgroundColor: c.text }]}>
        <Icon name={st.playing ? 'pause' : 'play'} size={16} color={c.bg} stroke={2.6} />
      </View>
      <Text style={{ color: c.text }}>
        {label} {st.duration ? `· ${Math.round(st.duration)} с` : ''}
      </Text>
    </Pressable>
  );
}

/** Сообщение чата, из которого появилась карточка (или её соседи по тому же сохранению). */
function chatMessageFor(card: Card): string | null {
  const ids = db().getAllSync<{ id: string }>('SELECT id FROM cards WHERE original_id = ?', card.original_id).map((r) => r.id);
  for (const id of ids) {
    const m = db().getFirstSync<{ id: string }>('SELECT id FROM chat WHERE card_ids LIKE ? ORDER BY created_at DESC LIMIT 1', `%"${id}"%`);
    if (m) return m.id;
  }
  return null;
}

/** Типы, которые правятся строкой текста (с разбором на лету). Остальные — своими редакторами. */
const TEXT_TYPES = new Set(['string', 'text', 'number', 'money', 'duration', 'link', 'place', 'person', 'card_link', 'file']);
/** Поля, которые показываются под подписью во всю ширину. */
const wideOf = (f: ResolvedField) => f.dtype === 'text' || f.dtype === 'checklist' || f.display === 'minimap' || f.display === 'preview';

type Pop = { y: number; title?: string; items: { icon: IconName; label: string; run: () => void; danger?: boolean }[] };
type Editing = { kind: 'field'; f: ResolvedField } | { kind: 'title' } | { kind: 'summary' } | { kind: 'expires' } | null;

/** Маленькое меню у места нажатия: «Позвонить, Скопировать, Изменить», «Изменить время, Удалить». */
function PopMenu({ pop, onClose }: { pop: Pop | null; onClose: () => void }) {
  const c = useColors();
  const { height } = useWindowDimensions();
  if (!pop) return null;
  const top = Math.min(Math.max(pop.y - 20, 60), height - 70 - pop.items.length * 50);
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.12)' }]} onPress={onClose} />
      <View style={[styles.pop, { top, backgroundColor: c.bg, borderColor: c.border }]}>
        {pop.title ? (
          <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 }}>
            <Text style={{ color: c.textDim, fontSize: 13 }}>Напоминание</Text>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{pop.title}</Text>
          </View>
        ) : null}
        {pop.items.map((a, i) => (
          <Pressable
            key={a.label}
            onPress={() => {
              onClose();
              setTimeout(a.run, 120);
            }}
            style={({ pressed }) => [styles.popRow, (i > 0 || pop.title) && { borderTopWidth: 1, borderTopColor: c.border }, pressed && { backgroundColor: c.surface }]}
          >
            <Icon name={a.icon} size={18} color={a.danger ? c.danger : c.text} />
            <Text style={{ color: a.danger ? c.danger : c.text, fontSize: 15, fontWeight: '600' }}>{a.label}</Text>
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

/** Превью ссылки: картинка страницы, заголовок, сайт. */
function LinkPreview({ url, big }: { url: string; big?: boolean }) {
  const c = useColors();
  const p = usePreview(/^https?:/i.test(url) ? url : `https://${url}`);
  if (big)
    return (
      <View style={[styles.lpv, { backgroundColor: c.bg }]}>
        {p?.image ? <Image source={{ uri: p.image }} style={{ height: 84, width: '100%' }} resizeMode="cover" /> : null}
        <View style={{ padding: 10 }}>
          <Text style={{ color: c.text, fontSize: 13.5, fontWeight: '700' }} numberOfLines={2}>
            {p?.title ?? url}
          </Text>
          <Text style={{ color: c.textDim, fontSize: 11.5 }}>{p?.site}</Text>
        </View>
      </View>
    );
  return (
    <View style={{ flexDirection: 'row', gap: 12, padding: 12 }}>
      {p?.image ? <Image source={{ uri: p.image }} style={{ width: 64, height: 64, borderRadius: 12 }} /> : (
        <View style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="link" size={22} color={c.textDim} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 14, fontWeight: '700' }} numberOfLines={3}>
          {p?.title ?? url}
        </Text>
        <Text style={{ color: c.textDim, fontSize: 12, marginTop: 3 }}>{p?.site}</Text>
      </View>
    </View>
  );
}

/** Значение поля в строке карточки. Пустое — серый прочерк. */
function RowValue({ f, value, onChange }: { f: ResolvedField; value: unknown; onChange: (v: unknown) => void }) {
  const c = useColors();
  if (isEmptyValue(value)) return <Text style={{ color: c.textDim, fontSize: 15, fontWeight: '500' }}>—</Text>;
  if (typeof value === 'string' && isUnclear(f, value)) return <Unclear text={value} right={!wideOf(f)} />;
  const v = String(value);
  if (f.display === 'phone')
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="phone" size={14} color={c.text} />
        <Text style={[styles.val, { color: c.text }]}>{v}</Text>
      </View>
    );
  if (f.display === 'minimap') {
    const p = decodePlace(v);
    return (
      <View style={{ gap: 8 }}>
        <Text style={[styles.val, { color: c.text, textAlign: 'left' }]}>{p?.name ?? v}</Text>
        {p && p.lat !== null && p.lon !== null ? <MiniMap lat={p.lat} lon={p.lon} color={c.text} style={{ height: 96, borderRadius: 14 }} /> : null}
      </View>
    );
  }
  if (f.dtype === 'place') return <Text style={[styles.val, { color: c.text }]}>{decodePlace(v)?.name ?? v}</Text>;
  if (f.display === 'preview') return <LinkPreview url={v} big />;
  if (f.dtype === 'link') return <Text style={[styles.val, { color: c.text }]} numberOfLines={1}>{valueText(f, v)}</Text>;
  if (f.dtype === 'text')
    return f.display === 'quote' ? (
      <View style={{ borderLeftWidth: 3, borderLeftColor: c.lime, paddingLeft: 12 }}>
        <Text style={{ color: c.text, fontSize: 15, lineHeight: 22, fontStyle: 'italic' }}>{v}</Text>
      </View>
    ) : (
      <Text style={{ color: c.text, fontSize: 15, lineHeight: 22 }}>{v}</Text>
    );
  return <FieldValue f={f} value={value} compact={!wideOf(f)} onChange={f.dtype === 'checklist' ? onChange : undefined} />;
}

/** Строка ввода для «текстовых» типов: Kept сразу показывает, как понял. */
function TextFieldInput({ f, value, onDone }: { f: ResolvedField | null; value: string; onDone: (v: string | null) => void }) {
  const c = useColors();
  const [text, setText] = useState(value);
  const multiline = !f || f.dtype === 'text';
  const parsed = f && text.trim() ? parseValue(f.dtype, text, { options: f.options, unit: f.unit }) : null;
  const ok = !f || !parsed || isValid(f.dtype, parsed, { options: f.options, unit: f.unit });
  const shown = f && parsed && ok && !['string', 'text'].includes(f.dtype) ? valueText(f, parsed) : null;
  return (
    <View>
      <TextInput
        value={text}
        onChangeText={setText}
        autoFocus
        multiline={multiline}
        keyboardType={f?.dtype === 'number' ? 'numeric' : f?.dtype === 'link' ? 'url' : f?.display === 'phone' ? 'phone-pad' : 'default'}
        autoCapitalize={f?.dtype === 'link' ? 'none' : 'sentences'}
        placeholder="—"
        placeholderTextColor={c.textDim}
        style={[styles.input, { color: c.text, backgroundColor: c.surface }, multiline && { minHeight: 110, textAlignVertical: 'top' }]}
      />
      {f && text.trim() && !['string', 'text'].includes(f.dtype) ? (
        <Text style={{ color: ok ? c.textDim : c.danger, fontSize: 13, marginTop: 8 }}>{ok ? `Kept понял: ${shown}` : 'Не понял формат: сохранится как текст с пометкой'}</Text>
      ) : null}
      <Pressable onPress={() => onDone(text.trim() ? (f ? parsed ?? text.trim() : text.trim()) : null)} style={({ pressed }) => [styles.done, { backgroundColor: c.text, opacity: pressed ? 0.8 : 1 }]}>
        <Text style={{ color: c.bg, fontWeight: '700', fontSize: 16 }}>Готово</Text>
      </Pressable>
    </View>
  );
}

const editTextOf = (f: ResolvedField, v: unknown): string => {
  if (isEmptyValue(v)) return '';
  if (typeof v !== 'string') return String(v);
  if (isUnclear(f, v)) return v;
  if (f.dtype === 'money' || f.dtype === 'duration') return valueText({ ...f, display: f.dtype === 'duration' ? 'hm' : 'sum' }, v).replace(/\u00a0/g, ' ');
  return v;
};

export function CardScreen({ id, embedded, onClose, draft }: { id: string; embedded?: boolean; onClose?: () => void; draft?: boolean }) {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const card = useLive(() => getCard(id), [id]);
  const reminders = useLive(() => remindersFor(id), [id]) ?? [];
  const groups = useLive(() => (card ? relatedGroups(card) : []), [id, card?.updated_at]) ?? [];
  const [menu, setMenu] = useState(false);
  const [typeSheet, setTypeSheet] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [tagText, setTagText] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [ext, setExt] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const close = onClose ?? nav.pop;
  const top = embedded ? 0 : insets.top;
  useEffect(() => {
    console.log('[card] open', id, card ? card.state : 'missing');
    setOpenCard(id);
    return () => setOpenCard(null);
  }, [id]);

  if (!card) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: top + 8 }}>
        {embedded ? null : <IconButton icon="back" onPress={close} />}
        <Text style={{ color: c.textDim, padding: 20 }}>Карточка не найдена.</Text>
      </View>
    );
  }

  const o = getOriginal(card.original_id);
  const m = typeMeta(card.type);
  const fields = typeFields(m);
  const set = (field: string, v: unknown) => addCorrection(card.id, field, v);
  const setProp = (f: ResolvedField, v: unknown) => set(`props.${f.key}`, v === '' ? null : v);
  const expired = !!card.expires_at && !card.archived_at && card.expires_at.slice(0, 10) < toLocalDate(new Date());
  const chatCtx = { label: `${m.label} · ${card.title || 'без названия'}`, cardIds: [card.id] };
  const img = typeof card.props.image === 'string' ? card.props.image : null;
  const images = [...new Set([img, o?.kind === 'photo' ? o.file_path : null].filter((x): x is string => !!x))];
  const openPhoto = () => nav.push({ name: 'photo', cardId: id });

  const archive = () => {
    const was = !!card.archived_at;
    archiveWithUndo([card.id], toast, !was, card.title);
    if (!was) close();
  };
  const remove = () => (card.trashed_at ? deleteForever([card.id], toast, close) : moveToTrash([card.id], toast, card.title, close));
  const showInChat = () => {
    const msg = chatMessageFor(card);
    if (msg) nav.push({ name: 'chat', focusId: msg });
    else toast({ text: 'Сообщение удалено из чата' });
  };

  // ——— Тап по полю: одно действие — сразу правка, несколько — маленькое меню ———
  const tapField = (f: ResolvedField, e: GestureResponderEvent) => {
    const v = card.props[f.key];
    const info = displayInfo(f.display);
    if (info?.tapKind === 'toggle') {
      setProp(f, v === 'да' ? 'нет' : 'да');
      return;
    }
    const edit = () => setEditing({ kind: 'field', f });
    if (info?.tapKind !== 'menu' || isEmptyValue(v) || (typeof v === 'string' && isUnclear(f, v))) return edit();
    const s = String(v);
    const items: Pop['items'] = [];
    for (const a of info.actions ?? []) {
      if (a === 'call') items.push({ icon: 'phone', label: 'Позвонить', run: () => void Linking.openURL(`tel:${s.replace(/[^\d+]/g, '')}`).catch(() => {}) });
      if (a === 'copy')
        items.push({
          icon: 'copy',
          label: 'Скопировать',
          run: () => {
            void Clipboard.setStringAsync(f.dtype === 'place' ? decodePlace(s)?.name ?? s : s);
            toast({ text: 'Скопировано' });
          },
        });
      if (a === 'map') {
        const p = decodePlace(s);
        items.push({
          icon: 'map',
          label: 'На карте',
          run: () => void Linking.openURL(p && p.lat !== null && p.lon !== null ? `geo:${p.lat},${p.lon}?q=${p.lat},${p.lon}(${encodeURIComponent(p.name)})` : `geo:0,0?q=${encodeURIComponent(p?.name ?? s)}`).catch(() => {}),
        });
      }
      if (a === 'open') items.push({ icon: 'external', label: 'Открыть', run: () => void Linking.openURL(/^https?:/i.test(s) ? s : `https://${s}`).catch(() => {}) });
      if (a === 'open_card' || a === 'open_file') items.push({ icon: 'external', label: 'Открыть', run: () => (a === 'open_card' ? nav.push({ name: 'search', filter: s.replace(/[[\]]/g, '') }) : void Linking.openURL(s).catch(() => {})) });
      if (a === 'edit') items.push({ icon: 'edit', label: 'Изменить', run: edit });
    }
    setPop({ y: e.nativeEvent.pageY, items });
  };

  // ——— Напоминания ———
  const sortedRem = [...reminders].sort((a, b) => a.fire_at.localeCompare(b.fire_at));
  const nextDefault = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(19, 0, 0, 0);
    return d;
  };
  const remind = (initial: Date, replace?: Reminder) =>
    pickDateTime(initial, true, (d) => {
      if (d.getTime() < Date.now()) {
        toast({ text: 'Это время уже прошло' });
        return;
      }
      void (async () => {
        if (replace) await removeReminder(replace.id);
        await addReminder(card.id, d);
        toast({ text: `Напомню: ${reminderLabel(d).toLowerCase()}` });
      })();
    });
  const remMenu = (r: Reminder, e: GestureResponderEvent) => {
    const d = new Date(r.fire_at);
    setPop({
      y: e.nativeEvent.pageY,
      title: `${fullDate(r.fire_at.slice(0, 10))}, ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`,
      items: [
        { icon: 'edit', label: 'Изменить время', run: () => remind(d, r) },
        { icon: 'trash', label: 'Удалить', danger: true, run: () => void removeReminder(r.id) },
      ],
    });
  };

  const addTag = (t: string) => {
    const v = t.trim().toLowerCase();
    if (v && !card.tags.includes(v)) set('tags', [...card.tags, v]);
    setTagText(null);
  };

  // ——— Шапка ———
  const iconRow = (over: boolean) => {
    const btn = (icon: IconName, label: string, onPress: () => void, on?: boolean) => (
      <Pressable
        key={label}
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [styles.cb, { backgroundColor: on ? c.text : c.surface, borderColor: c.bg, opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon name={icon} size={19} stroke={on ? 0 : 1.9} color={on ? c.lime : c.text} />
      </Pressable>
    );
    return (
      <View style={[styles.cbRow, over && { marginTop: -28 }]}>
        {btn(card.favorite ? 'starfill' : 'star', 'Избранное', () => set('favorite', !card.favorite), !!card.favorite)}
        {btn('share', 'Поделиться', () => void shareCard(card.id))}
        {btn('spark', 'Спросить Kept', () => nav.push({ name: 'chat', context: chatCtx }))}
        {btn('more', 'Ещё', () => setMenu(true))}
      </View>
    );
  };
  const catLine = (addPhoto: boolean) => (
    <View style={styles.catl}>
      <Pressable onPress={() => setTypeSheet(true)} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name={typeIconName(m)} size={13} color={c.textDim} />
        <Text style={{ color: c.textDim, fontSize: 14, fontWeight: '600' }}>{m.label}</Text>
        {card.hidden ? <Text style={{ color: c.textDim, fontSize: 14, fontWeight: '600' }}>· скрытая</Text> : null}
      </Pressable>
      <View style={{ flex: 1 }} />
      {addPhoto ? (
        <Pressable onPress={openPhoto} accessibilityLabel="Добавить фото" style={[styles.addp, { borderColor: c.textDim }]}>
          <Icon name="image" size={15} color={c.textDim} />
          <View style={[styles.addpPlus, { backgroundColor: c.text }]}>
            <Icon name="plus" size={9} stroke={3} color={c.bg} />
          </View>
        </Pressable>
      ) : null}
    </View>
  );
  const title = (big: boolean) => (
    <Pressable onPress={() => setEditing({ kind: 'title' })}>
      <Text style={[styles.h1, big && { fontSize: 36, lineHeight: 37 }, { color: card.title ? c.text : c.textDim }]}>{card.title || (draft ? `Название: ${m.label.toLowerCase()}` : 'Без названия')}</Text>
    </Pressable>
  );

  const header = images.length ? (
    <>
      <View style={{ height: 165 + top, backgroundColor: c.surface }}>
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}>
          {images.map((u) => (
            <Pressable key={u} onPress={openPhoto}>
              <Image source={{ uri: u }} style={{ width, height: 165 + top }} resizeMode="cover" />
            </Pressable>
          ))}
        </ScrollView>
        {images.length > 1 ? (
          <View style={[styles.dots, { top: top + 22 }]} pointerEvents="none">
            {images.map((u, i) => (
              <View key={u} style={[styles.dot, { backgroundColor: i === page ? '#fff' : 'rgba(255,255,255,0.5)' }]} />
            ))}
          </View>
        ) : null}
        <Pressable onPress={close} accessibilityLabel="back" style={[styles.bkc, { top: top + 10 }]}>
          <Icon name={embedded ? 'close' : 'back'} size={20} stroke={2.2} color="#fff" />
        </Pressable>
      </View>
      {iconRow(true)}
      <View style={{ paddingHorizontal: 20, paddingTop: 14 }}>
        {title(false)}
        {catLine(false)}
      </View>
    </>
  ) : (
    <>
      <View style={[styles.head, { paddingTop: top + 8 }]}>
        <IconButton icon={embedded ? 'close' : 'back'} onPress={close} />
      </View>
      <View style={{ paddingHorizontal: 20, paddingTop: 6 }}>
        {title(true)}
        {catLine(true)}
      </View>
      {iconRow(false)}
    </>
  );

  // ——— Плашки состояния ———
  const banners = (
    <View style={{ paddingHorizontal: 16 }}>
      {card.archived_at ? <Text style={{ color: c.textDim, marginTop: 14, fontWeight: '600', paddingHorizontal: 4 }}>В архиве с {formatDateTime(card.archived_at)}</Text> : null}
      {expired ? (
        <View style={[styles.banner, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>Срок прошёл {relativeDay(card.expires_at!)}. Убрать в архив?</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
            <Pressable onPress={archive} style={[styles.smallBtn, { backgroundColor: c.text }]}>
              <Text style={{ color: c.bg, fontWeight: '700' }}>В архив</Text>
            </Pressable>
            <Pressable onPress={() => set('expires_at', null)} style={[styles.smallBtn, { borderWidth: 1, borderColor: c.border }]}>
              <Text style={{ color: c.text, fontWeight: '700' }}>Оставить</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {card.trashed_at ? (
        <View style={[styles.banner, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.text, fontWeight: '700', marginBottom: 8 }}>Карточка в корзине</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={() => restoreFromTrash([card.id], toast)} style={[styles.smallBtn, { backgroundColor: c.text }]}>
              <Text style={{ color: c.bg, fontWeight: '700' }}>Вернуть</Text>
            </Pressable>
            <Pressable onPress={() => deleteForever([card.id], toast, close)} style={[styles.smallBtn, { borderWidth: 1, borderColor: c.danger }]}>
              <Text style={{ color: c.danger, fontWeight: '700' }}>Удалить навсегда</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {card.state === 'pending' ? (
        <View style={[styles.banner, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.text }}>Kept разбирает запись…{card.error ? `\nПоследняя ошибка: ${card.error}` : ''}</Text>
        </View>
      ) : null}
      {card.state === 'error' ? (
        <View style={[styles.banner, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.danger, marginBottom: 8 }}>{card.error}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Pressable
              onPress={() => {
                retryCard(card.id);
                toast({ text: 'Kept разбирает заново' });
              }}
              style={[styles.smallBtn, { backgroundColor: c.text }]}
            >
              <Text style={{ color: c.bg, fontWeight: '700' }}>Обновить</Text>
            </Pressable>
            <Pressable onPress={() => nav.push({ name: 'chat', context: { ...chatCtx, hint: 'Что не так с карточкой?' } })} style={[styles.smallBtn, { borderWidth: 1, borderColor: c.border }]}>
              <Text style={{ color: c.text, fontWeight: '700' }}>Через чат</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {typeof card.props.clarify === 'string' && card.state === 'ready' ? (
        <View style={[styles.banner, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.text, fontWeight: '600' }}>{card.props.clarify}</Text>
          <Text style={{ color: c.textDim, fontSize: 12, marginTop: 4 }}>Ответь в чате или поправь поле тапом.</Text>
        </View>
      ) : null}
    </View>
  );

  // ——— Основное: описание и теги ———
  const main = (
    <View style={styles.blk}>
      <Pressable onPress={() => setEditing({ kind: 'summary' })}>
        <Text style={{ color: card.summary ? c.text : c.textDim, fontSize: 15, lineHeight: 22.5 }}>{card.summary || 'Добавить описание'}</Text>
      </Pressable>
      <View style={styles.tags}>
        {card.tags.map((t) => (
          <Pressable
            key={t}
            onPress={(e) => setPop({ y: e.nativeEvent.pageY, items: [{ icon: 'search', label: `Найти «${t}»`, run: () => nav.push({ name: 'search', filter: t }) }, { icon: 'close', label: 'Убрать тег', danger: true, run: () => set('tags', card.tags.filter((x) => x !== t)) }] })}
            style={[styles.chip, { borderColor: c.border, backgroundColor: c.bg }]}
          >
            <Text style={{ color: c.text, fontSize: 12.5, fontWeight: '600' }}>{t}</Text>
          </Pressable>
        ))}
        {tagText === null ? (
          <Pressable onPress={() => setTagText('')} style={[styles.chip, { borderColor: c.border, borderStyle: 'dashed' }]}>
            <Text style={{ color: c.textDim, fontSize: 12.5, fontWeight: '600' }}>+ тег</Text>
          </Pressable>
        ) : (
          <TextInput
            value={tagText}
            onChangeText={setTagText}
            autoFocus
            autoCapitalize="none"
            placeholder="тег"
            placeholderTextColor={c.textDim}
            onSubmitEditing={() => addTag(tagText ?? '')}
            onBlur={() => addTag(tagText ?? '')}
            style={[styles.chip, { borderColor: c.line, color: c.text, minWidth: 80, paddingVertical: 0 }]}
          />
        )}
      </View>
      {tagText !== null ? (
        <View style={[styles.tags, { marginTop: 8 }]}>
          {allTags()
            .filter((t) => !card.tags.includes(t) && (!tagText || t.startsWith(tagText.trim().toLowerCase())))
            .slice(0, 8)
            .map((t) => (
              <Pressable key={t} onPress={() => addTag(t)} style={[styles.chip, { borderColor: c.border }]}>
                <Text style={{ color: c.textDim, fontSize: 12.5, fontWeight: '600' }}>+ {t}</Text>
              </Pressable>
            ))}
        </View>
      ) : null}
    </View>
  );

  // ——— Поля категории: все, пустые с прочерком ———
  const fieldsBlock = fields.length ? (
    <View style={[styles.grp, { backgroundColor: c.surface }]}>
      {fields.map((f, i) => {
        const wide = wideOf(f) && !isEmptyValue(card.props[f.key]);
        return (
          <Pressable
            key={f.key}
            onPress={(e) => tapField(f, e)}
            style={({ pressed }) => [wide ? styles.frWide : styles.fr, i > 0 && { borderTopWidth: 1, borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
          >
            <Text style={{ color: c.textDim, fontSize: 13.5 }}>{f.label}</Text>
            <View style={wide ? { marginTop: 8 } : { flexShrink: 1, alignItems: 'flex-end', marginLeft: 12 }}>
              <RowValue f={f} value={card.props[f.key]} onChange={(v) => setProp(f, v)} />
            </View>
          </Pressable>
        );
      })}
    </View>
  ) : null;

  // ——— Напоминания облачками ———
  const remBlock = (
    <View style={[styles.blk, styles.tags]}>
      {sortedRem.map((r) => {
        const d = new Date(r.fire_at);
        const past = d.getTime() < Date.now() || !!r.done;
        return (
          <Pressable key={r.id} onLongPress={(e) => remMenu(r, e)} onPress={(e) => remMenu(r, e)} delayLongPress={350} style={[styles.rch, { borderColor: c.border, opacity: past ? 0.5 : 1 }]}>
            <Icon name="bell" size={13} color={c.text} />
            <Text style={{ color: c.text, fontSize: 13.5, fontWeight: '600' }}>{reminderLabel(d)}</Text>
          </Pressable>
        );
      })}
      <Pressable onPress={() => remind(nextDefault())} style={[styles.rch, { borderColor: c.border, borderStyle: 'dashed' }]}>
        <Icon name={sortedRem.length ? 'plus' : 'bell'} size={13} color={c.textDim} />
        <Text style={{ color: c.textDim, fontSize: 13.5, fontWeight: '600' }}>Напомнить</Text>
      </Pressable>
    </View>
  );

  // ——— Связанное по причинам ———
  const relBlock = groups.length ? (
    <View style={styles.blk}>
      {groups.map((g) => (
        <View key={g.name} style={{ marginBottom: 12 }}>
          <Pressable disabled={!g.filter} onPress={() => nav.push({ name: 'search', filter: g.filter })} style={styles.rg}>
            <Text style={{ color: c.text, fontSize: 14, fontWeight: '700' }}>{g.name}</Text>
            <Text style={{ color: c.textDim, fontSize: 14, fontWeight: '600' }}>· {g.count}</Text>
            <View style={{ flex: 1 }} />
            {g.filter ? <Icon name="chevron" size={14} color={c.textDim} /> : null}
          </Pressable>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {g.cards.map((x) => (
              <Pressable key={x.id} onPress={() => nav.push({ name: 'card', id: x.id })} style={{ width: 76 }}>
                {typeof x.props.image === 'string' ? (
                  <Image source={{ uri: x.props.image }} style={{ width: 76, height: 96, borderRadius: 12, backgroundColor: c.surface }} />
                ) : (
                  <View style={{ width: 76, height: 96, borderRadius: 12, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
                    <Thumb card={x} size={52} />
                  </View>
                )}
                <Text style={{ color: c.text, fontSize: 11.5, fontWeight: '600', lineHeight: 14, marginTop: 5 }} numberOfLines={2}>
                  {x.title || 'Без названия'}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ))}
    </View>
  ) : null;

  // ——— Оригинал виден сам ———
  const origText = o ? o.note || o.text || (typeof card.props.transcript === 'string' ? `«${card.props.transcript}»` : null) : null;
  const origBlock =
    o && o.source_app !== 'manual' ? (
      <View style={[styles.blk, styles.og, { backgroundColor: c.surface }]}>
        {o.url ? (
          <Pressable onPress={() => void Linking.openURL(o.url!).catch(() => {})}>
            <LinkPreview url={o.url} />
          </Pressable>
        ) : null}
        {o.kind === 'photo' && o.file_path && !images.includes(o.file_path) ? <Image source={{ uri: o.file_path }} style={styles.origImg} resizeMode="cover" /> : null}
        {o.kind === 'photo' && o.file_path && images.includes(o.file_path) && !origText ? (
          <Text style={{ color: c.textDim, fontSize: 14, margin: 12, marginBottom: 0 }}>Фото — в шапке карточки</Text>
        ) : null}
        {origText && !(o.url && origText.trim() === o.url) ? (
          <View style={[styles.bub, { backgroundColor: c.bg }]}>
            <Text style={{ color: c.text, fontSize: 14, lineHeight: 20 }} numberOfLines={12}>
              {origText}
            </Text>
          </View>
        ) : null}
        {o.kind === 'audio' && o.file_path ? (
          <View style={{ margin: 12, marginBottom: 0 }}>
            <AudioOriginal uri={o.file_path} label="Голосовое" />
          </View>
        ) : null}
        {o.note_audio_path ? (
          <View style={{ margin: 12, marginBottom: 0 }}>
            <AudioOriginal uri={o.note_audio_path} label="Фраза голосом" />
          </View>
        ) : null}
        <Pressable onPress={showInChat} style={({ pressed }) => [styles.sc, { borderTopColor: c.border, opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ color: c.text, fontSize: 13.5, fontWeight: '700' }}>Показать в чате</Text>
          <Text style={{ color: c.textDim, fontSize: 12 }}>{formatDateTime(o.captured_at)} ›</Text>
        </Pressable>
      </View>
    ) : null;

  // ——— Служебное ———
  const saved = `${fullDate(card.created_at.slice(0, 10))}${card.updated_at && card.updated_at.slice(0, 10) !== card.created_at.slice(0, 10) ? ` · изменено ${fullDate(card.updated_at.slice(0, 10))}` : ''}`;
  const sysRow = (label: string, value: string, onPress?: () => void, last?: boolean) => (
    <Pressable disabled={!onPress} onPress={onPress} style={[styles.sysRow, !last && { borderBottomWidth: 1, borderBottomColor: c.border }]}>
      <Text style={{ color: c.textDim, fontSize: 13 }}>{label}</Text>
      <Text style={{ color: c.text, fontSize: 14, fontWeight: '500', flexShrink: 1, textAlign: 'right', marginLeft: 12 }}>{value}</Text>
    </Pressable>
  );
  const sysBlock = (
    <View style={[styles.sys, { borderColor: c.border }]}>
      {sysRow('Актуально до', card.expires_at ? `до ${fullDate(card.expires_at)}` : '—', () => setEditing({ kind: 'expires' }))}
      {sysRow('Скрытая', card.hidden ? 'да' : 'нет', () => set('hidden', !card.hidden))}
      {sysRow('Сохранено', saved, undefined, true)}
    </View>
  );

  // ——— Шторка правки ———
  const ef = editing?.kind === 'field' ? editing.f : null;
  const editSheet = (
    <Sheet visible={!!editing} onClose={() => setEditing(null)} title={editing?.kind === 'title' ? 'Название' : editing?.kind === 'summary' ? 'Описание' : editing?.kind === 'expires' ? 'Актуально до' : ef?.label}>
      {editing?.kind === 'title' ? (
        <TextFieldInput f={null} value={card.title ?? ''} onDone={(v) => { set('title', v ? v.replace(/\s*\n+\s*/g, ' ') : null); setEditing(null); }} />
      ) : editing?.kind === 'summary' ? (
        <TextFieldInput f={null} value={card.summary ?? ''} onDone={(v) => { set('summary', v); setEditing(null); }} />
      ) : editing?.kind === 'expires' ? (
        <View>
          <FieldEditor f={{ dtype: 'date', label: 'Актуально до' }} value={card.expires_at} onChange={(v) => set('expires_at', typeof v === 'string' ? v.slice(0, 10) : null)} />
          <Pressable onPress={() => setEditing(null)} style={[styles.done, { backgroundColor: c.text }]}>
            <Text style={{ color: c.bg, fontWeight: '700', fontSize: 16 }}>Готово</Text>
          </Pressable>
        </View>
      ) : ef && TEXT_TYPES.has(ef.dtype) ? (
        <View>
          <TextFieldInput f={ef} value={editTextOf(ef, card.props[ef.key])} onDone={(v) => { setProp(ef, v); setEditing(null); }} />
          {ef.dtype === 'place' ? (
            <Pressable onPress={() => { setEditing(null); nav.push({ name: 'pickLocation', cardId: card.id, field: ef.key }); }} style={{ alignSelf: 'center', padding: 12 }}>
              <Text style={{ color: c.text, fontWeight: '700' }}>Указать точку на карте</Text>
            </Pressable>
          ) : null}
        </View>
      ) : ef ? (
        <View>
          <FieldEditor f={ef} value={card.props[ef.key]} onChange={(v) => setProp(ef, v)} />
          <Pressable onPress={() => setEditing(null)} style={[styles.done, { backgroundColor: c.text }]}>
            <Text style={{ color: c.bg, fontWeight: '700', fontSize: 16 }}>Готово</Text>
          </Pressable>
        </View>
      ) : null}
    </Sheet>
  );

  const panelBtn = (icon: IconName, label: string, run: () => void, danger?: boolean) => (
    <Pressable
      key={label}
      onPress={() => {
        setMenu(false);
        setTimeout(run, 150);
      }}
      style={({ pressed }) => [styles.mp, { backgroundColor: c.surface, opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={20} color={danger ? c.danger : c.text} />
      <Text style={{ color: danger ? c.danger : c.text, fontSize: 13, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
  const menuRow = (icon: IconName, label: string, sub: string, run: () => void) => (
    <Pressable
      key={label}
      onPress={() => {
        setMenu(false);
        setTimeout(run, 150);
      }}
      style={({ pressed }) => [styles.menuRow, { opacity: pressed ? 0.6 : 1 }]}
    >
      <View style={[styles.ti, { backgroundColor: c.surface }]}>
        <Icon name={icon} size={19} color={c.text} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>{label}</Text>
        <Text style={{ color: c.textDim, fontSize: 12.5, marginTop: 1 }}>{sub}</Text>
      </View>
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: embedded ? c.surface : c.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 60 }}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={64}
        onScroll={(e) => {
          const s = e.nativeEvent.contentOffset.y > (images.length ? 165 : 40);
          if (s !== scrolled) setScrolled(s);
        }}
      >
        {header}
        {banners}
        {main}
        {fieldsBlock}
        {remBlock}
        {relBlock}
        {origBlock}
        {sysBlock}
        {draft ? (
          <View style={{ paddingHorizontal: 20 }}>
            <View style={[styles.banner, { backgroundColor: c.surface }]}>
              <Text style={{ color: c.textDim, fontSize: 14, lineHeight: 20 }}>Можно ничего не заполнять руками: скажи в чат, например «{m.label.toLowerCase()}: …», и Kept разложит по полям.</Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable
                onPress={() => {
                  discardManualCard(card.id);
                  close();
                }}
                style={[styles.bigBtn, { backgroundColor: c.surface }]}
              >
                <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>Отмена</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (!card.title) set('title', m.label);
                  void syncAutoReminders(card.id);
                  close();
                }}
                style={[styles.bigBtn, { backgroundColor: c.text }]}
              >
                <Text style={{ color: c.bg, fontWeight: '700', fontSize: 15 }}>Сохранить</Text>
              </Pressable>
            </View>
            {allTypes().length > 1 ? (
              <Pressable
                onPress={() =>
                  Alert.alert('Удалить категорию?', `«${m.plural}» пропадёт из списка. Карточек в ней нет.`, [
                    { text: 'Отмена', style: 'cancel' },
                    {
                      text: 'Удалить',
                      style: 'destructive',
                      onPress: () => {
                        discardManualCard(card.id);
                        deleteType(m.id);
                        close();
                      },
                    },
                  ])
                }
                style={{ alignSelf: 'center', padding: 16 }}
              >
                <Text style={{ color: c.danger, fontWeight: '700' }}>Удалить категорию «{m.plural}»</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      {/* Под строкой состояния — подложка, когда карточку прокрутили */}
      {scrolled && top ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: top, backgroundColor: c.bg }} /> : null}
      {editSheet}
      <PopMenu pop={pop} onClose={() => setPop(null)} />
      <ExternalAiSheet cardId={card.id} visible={ext} onClose={() => setExt(false)} />

      <Sheet visible={menu} onClose={() => setMenu(false)}>
        {menuRow('external', 'Спросить внешний ИИ', 'отправить карточку в ChatGPT, Claude или другой', () => setExt(true))}
        {menuRow('sliders', 'Настроить карточку', `поля, порядок и вид для всей категории «${m.label}»`, () => nav.push({ name: 'cardSetup', typeId: m.id }))}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
          {panelBtn(card.hidden ? 'eye' : 'eyeoff', card.hidden ? 'Показать' : 'Скрыть', () => {
            set('hidden', !card.hidden);
            toast({ text: card.hidden ? 'Карточка снова видна' : 'Скрыта из ленты, недавних и поиска' });
          })}
          {panelBtn(card.archived_at ? 'undo' : 'archive', card.archived_at ? 'Вернуть' : 'В архив', archive)}
          {panelBtn('trash', 'Удалить', remove, true)}
        </View>
      </Sheet>

      <Sheet visible={typeSheet} onClose={() => setTypeSheet(false)} title="Категория">
        <ScrollView>
          {allTypes()
            .filter((t) => t.id !== 'card')
            .map((t) => (
              <Pressable
                key={t.id}
                onPress={() => {
                  if (t.id !== card.type) set('type', t.id);
                  setTypeSheet(false);
                }}
                style={({ pressed }) => [styles.typeRow, { opacity: pressed ? 0.6 : 1 }]}
              >
                <Icon name={typeIconName(t)} size={19} color={c.text} />
                <Text style={{ flex: 1, color: c.text, fontSize: 16, fontWeight: t.id === card.type ? '800' : '600' }}>{t.label}</Text>
                {t.id === card.type ? <Icon name="check" size={18} color={c.text} /> : null}
              </Pressable>
            ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

/** Для тестов и других экранов: вид блока без заголовка. */
export function Block({ children }: { children: ReactNode }) {
  return <View style={styles.blk}>{children}</View>;
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 4 },
  h1: { fontSize: 30, fontWeight: '800', letterSpacing: -1.3, lineHeight: 31 },
  catl: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, minHeight: 36 },
  addp: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  addpPlus: { position: 'absolute', right: -2, bottom: -2, width: 15, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  cbRow: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginTop: 16, zIndex: 2 },
  cb: { width: 56, height: 56, borderRadius: 28, borderWidth: 4, alignItems: 'center', justifyContent: 'center' },
  bkc: { position: 'absolute', left: 12, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.32)', alignItems: 'center', justifyContent: 'center' },
  dots: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  banner: { padding: 14, borderRadius: 18, marginTop: 14 },
  smallBtn: { height: 36, borderRadius: 18, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  blk: { marginTop: 22, marginHorizontal: 20 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: { height: 26, borderRadius: 13, borderWidth: 1, paddingHorizontal: 10, justifyContent: 'center' },
  grp: { marginTop: 22, marginHorizontal: 16, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 2 },
  fr: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 46, paddingVertical: 9 },
  frWide: { paddingVertical: 11 },
  val: { fontSize: 15, fontWeight: '600', textAlign: 'right' },
  rch: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12 },
  rg: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, marginBottom: 8 },
  og: { borderRadius: 18, overflow: 'hidden', marginHorizontal: 16 },
  bub: { margin: 12, marginBottom: 0, padding: 12, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderBottomRightRadius: 16, borderBottomLeftRadius: 4 },
  sc: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, marginTop: 12, paddingVertical: 11, paddingHorizontal: 12 },
  origImg: { width: '100%', height: 200 },
  lpv: { borderRadius: 14, overflow: 'hidden' },
  sys: { marginTop: 22, marginHorizontal: 16, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed' },
  sysRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40, paddingVertical: 6 },
  pop: { position: 'absolute', right: 22, minWidth: 210, borderRadius: 16, borderWidth: 1, padding: 6, elevation: 12 },
  popRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 10 },
  input: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, minHeight: 50 },
  done: { height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  audio: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 26 },
  play: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
  ti: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  mp: { flex: 1, height: 72, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 6 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15 },
  bigBtn: { flex: 1, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
