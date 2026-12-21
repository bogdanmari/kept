import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Animated, Image, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { archiveWithUndo, deleteWithUndo } from '../actions';
import {
  addCorrection,
  assembleCard,
  correctedFields,
  discardManualCard,
  dropCorrectionsSince,
  getCard,
  relatedCards,
  setEnrichment,
  type Card,
} from '../cards';
import { CardRow, subtitleOf, Thumb } from '../components/CardRow';
import { DTYPE_ICON, FieldPicker, type SystemField } from '../components/FieldPicker';
import { BoxedInputs, FieldEditor, FieldValue } from '../components/Fields';
import { Icon, typeIconName, type IconName } from '../components/Icon';
import { MiniMap } from '../components/MiniMap';
import { Sheet } from '../components/Sheet';
import { Text, TextInput } from '../components/Text';
import { ChatFab, IconButton } from '../components/ui';
import { db, notifyChange, nowIso } from '../db';
import { errorMessage, log } from '../db/log';
import { fullDate, isEmptyValue, relativeDay } from '../fields';
import { useLive } from '../hooks';
import { formatDateTime, toLocalDate } from '../lib/dates';
import { openRoute } from '../lib/route';
import { useNav } from '../nav';
import { setOpenCard } from '../notify';
import { getOriginal, saveCapture } from '../originals';
import { enrich, processQueue } from '../pipeline';
import { remindersFor, removeReminder, syncAutoReminders } from '../reminders';
import { typeMeta, useColors } from '../theme';
import { useToast } from '../toast';
import { addTypeField, allTypes, deleteType, moveTypeField, removeTypeField, typeFields } from '../types';
import { allTags, deleteCard } from '../cards';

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

// ——— Просмотр ———

/** Строка блока полей: подпись слева, значение справа. wide — значение под подписью (чек-лист, текст). */
function ViewRow({ label, children, wide, last }: { label: string; children: ReactNode; wide?: boolean; last?: boolean }) {
  const c = useColors();
  return (
    <View style={[wide ? styles.vRowWide : styles.vRow, !last && { borderBottomWidth: 1, borderBottomColor: c.bg }]}>
      <Text style={[styles.vLabel, { color: c.textDim }]}>{label}</Text>
      <View style={wide ? { marginTop: 8 } : { flexShrink: 1, alignItems: 'flex-end', marginLeft: 12 }}>{children}</View>
    </View>
  );
}

function Caption({ children, icon }: { children: ReactNode; icon?: IconName }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 24, marginBottom: 8 }}>
      {icon ? <Icon name={icon} size={14} color={c.textDim} /> : null}
      <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600' }}>{children}</Text>
    </View>
  );
}

function Pills({ items, onTap }: { items: string[]; onTap?: (v: string) => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
      {items.map((t) => (
        <Pressable key={t} disabled={!onTap} onPress={() => onTap?.(t)} style={({ pressed }) => [styles.pill, { backgroundColor: c.bg, borderColor: c.border, opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ color: c.text, fontSize: 13.5, fontWeight: '600' }}>{t}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// ——— Правка ———

function SwitchRow({ label, sub, on, onPress, last }: { label: string; sub?: string; on: boolean; onPress: () => void; last?: boolean }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} style={[styles.vRow, !last && { borderBottomWidth: 1, borderBottomColor: c.bg }]}>
      <Text style={[styles.vLabel, { color: c.textDim }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
        {sub ? (
          <Text style={{ color: c.textDim, fontSize: 12, textAlign: 'right', flexShrink: 1 }} numberOfLines={2}>
            {sub}
          </Text>
        ) : null}
        <View style={[styles.track, { backgroundColor: on ? c.text : c.border }]}>
          <View style={[styles.knob, { backgroundColor: on ? c.lime : c.bg, alignSelf: on ? 'flex-end' : 'flex-start' }]} />
        </View>
      </View>
    </Pressable>
  );
}

/** Поле ввода, которое сохраняет правку, когда уходишь из поля. */
function EditText({ value, onSave, placeholder, multiline, big }: { value: string | null | undefined; onSave: (v: string | null) => void; placeholder?: string; multiline?: boolean; big?: boolean }) {
  const c = useColors();
  const initial = value ?? '';
  const [text, setText] = useState(initial);
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      value={focused ? text : initial}
      onFocus={() => {
        setText(initial);
        setFocused(true);
      }}
      onChangeText={setText}
      onBlur={() => {
        setFocused(false);
        if (text.trim() !== initial.trim()) onSave(text.trim() || null);
      }}
      multiline={multiline}
      placeholder={placeholder ?? '—'}
      placeholderTextColor={c.textDim}
      style={
        big
          ? [styles.titleInput, { color: c.text, borderBottomColor: c.text }]
          : [styles.boxInput, { color: c.text, backgroundColor: c.bg, borderColor: focused ? c.line : 'transparent' }, multiline && { minHeight: 80, textAlignVertical: 'top' }]
      }
    />
  );
}

/** Строка поля в правке: ручка слева (переставить), подпись с иконкой типа, ввод, крестик справа. */
function EditRow({
  label,
  icon,
  children,
  onRemove,
  handle,
  last,
  onLayout,
}: {
  label: string;
  icon: IconName;
  children: ReactNode;
  onRemove?: () => void;
  handle?: ReactNode;
  last?: boolean;
  onLayout?: (h: number) => void;
}) {
  const c = useColors();
  return (
    <View onLayout={(e) => onLayout?.(e.nativeEvent.layout.height)} style={[styles.eRow, !last && { borderBottomWidth: 1, borderBottomColor: c.bg }]}>
      <View style={{ width: 22, alignItems: 'center', paddingTop: 30 }}>{handle}</View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 }}>
          <Icon name={icon} size={12} color={c.textDim} />
          <Text style={{ color: c.textDim, fontSize: 12.5, fontWeight: '600' }}>{label}</Text>
        </View>
        {children}
      </View>
      <View style={{ width: 30, alignItems: 'center', paddingTop: 30 }}>
        {onRemove ? (
          <Pressable onPress={onRemove} hitSlop={10}>
            <Icon name="close" size={16} color={c.textDim} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** Поля категории с перестановкой за ручку. */
function DraggableFields({ keys, render, onMove }: { keys: string[]; render: (key: string, handle: ReactNode, onLayout: (h: number) => void) => ReactNode; onMove: (key: string, to: number) => void }) {
  const c = useColors();
  const heights = useRef<Record<string, number>>({});
  const [drag, setDrag] = useState<string | null>(null);
  const dy = useRef(new Animated.Value(0)).current;
  return (
    <>
      {keys.map((k, i) => {
        const pan = Gesture.Pan()
          .runOnJS(true)
          .minDistance(2)
          .onBegin(() => {
            dy.setValue(0);
            setDrag(k);
          })
          .onUpdate((e) => dy.setValue(e.translationY))
          .onEnd((e) => {
            // Куда встала строка: считаем по высотам соседей
            let to = i;
            let rest = e.translationY;
            if (rest > 0) {
              while (to < keys.length - 1 && rest > (heights.current[keys[to + 1]] ?? 80) / 2) {
                rest -= heights.current[keys[to + 1]] ?? 80;
                to++;
              }
            } else {
              while (to > 0 && -rest > (heights.current[keys[to - 1]] ?? 80) / 2) {
                rest += heights.current[keys[to - 1]] ?? 80;
                to--;
              }
            }
            if (to !== i) onMove(k, to);
          })
          .onFinalize(() => {
            dy.setValue(0);
            setDrag(null);
          });
        const handle = (
          <GestureDetector gesture={pan}>
            <View hitSlop={12} style={{ padding: 4 }}>
              <Icon name="handle" size={16} stroke={3} color={c.textDim} />
            </View>
          </GestureDetector>
        );
        return (
          <Animated.View
            key={k}
            style={drag === k ? { transform: [{ translateY: dy }], zIndex: 10, elevation: 6, backgroundColor: c.surface, borderRadius: 14 } : undefined}
          >
            {render(k, handle, (h) => (heights.current[k] = h))}
          </Animated.View>
        );
      })}
    </>
  );
}

// ——— Экран ———

/** Файл карточки в папке Kept повреждён: показать как текст, удалить или отдать ИИ починить. */
function BrokenFile({ raw, reason, name, onDelete, onRepair }: { raw: string; reason: string; name: string; onDelete: () => void; onRepair: () => void }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.banner, { backgroundColor: c.surface }]}>
      <Text style={{ color: c.danger, fontWeight: '700' }}>Файл повреждён</Text>
      <Text style={{ color: c.textDim, fontSize: 13, marginTop: 4 }}>
        {name ? `Cards/${name}: ` : ''}
        {reason || 'Kept не смог прочитать файл карточки.'}
      </Text>
      {open ? (
        <ScrollView style={{ maxHeight: 320, marginTop: 10, borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 10 }} nestedScrollEnabled>
          <Text selectable style={{ color: c.text, fontSize: 12, fontFamily: 'monospace' }}>
            {raw || '(файл пустой)'}
          </Text>
        </ScrollView>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        <Pressable onPress={() => setOpen((v) => !v)} style={[styles.smallBtn, { borderWidth: 1, borderColor: c.border }]}>
          <Text style={{ color: c.text, fontWeight: '700' }}>{open ? 'Скрыть текст' : 'Открыть как текст'}</Text>
        </Pressable>
        <Pressable onPress={onRepair} disabled={!raw.trim()} style={[styles.smallBtn, { backgroundColor: c.text, opacity: raw.trim() ? 1 : 0.4 }]}>
          <Text style={{ color: c.bg, fontWeight: '700' }}>Починить ИИ</Text>
        </Pressable>
        <Pressable onPress={onDelete} style={[styles.smallBtn, { borderWidth: 1, borderColor: c.danger }]}>
          <Text style={{ color: c.danger, fontWeight: '700' }}>Удалить</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function CardScreen({ id, embedded, onClose, draft }: { id: string; embedded?: boolean; onClose?: () => void; draft?: boolean }) {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const card = useLive(() => getCard(id), [id]);
  const corrected = useLive(() => correctedFields(id), [id]) ?? new Set<string>();
  const reminders = useLive(() => remindersFor(id), [id]) ?? [];
  const related = useLive(() => (card ? relatedCards(card) : []), [id, card?.updated_at]) ?? [];
  const [edit, setEdit] = useState(!!draft);
  const editSince = useRef<string>(nowIso());
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const [menu, setMenu] = useState(false);
  const [typeSheet, setTypeSheet] = useState(false);
  const [shownSys, setShownSys] = useState<SystemField[]>([]);
  const [tagText, setTagText] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const close = onClose ?? nav.pop;
  const scrollY = useRef(0);
  const pull = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    console.log('[card] open', id, card ? card.state : 'missing');
    setOpenCard(id);
    return () => setOpenCard(null);
  }, [id]);
  void corrected;

  const img = card && typeof card.props.image === 'string' ? card.props.image : null;
  const openPhoto = () => nav.push({ name: 'photo', cardId: id });

  // Потянул карточку вниз, когда она в самом верху, — открывается фото на весь экран
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY(12)
    .failOffsetX([-24, 24])
    .onUpdate((e) => {
      if (img && scrollY.current <= 0 && e.translationY > 0) pull.setValue(e.translationY);
    })
    .onEnd((e) => {
      if (img && scrollY.current <= 0 && e.translationY > 110) openPhoto();
      Animated.spring(pull, { toValue: 0, useNativeDriver: false, bounciness: 4 }).start();
    })
    .onFinalize(() => {
      Animated.spring(pull, { toValue: 0, useNativeDriver: false, bounciness: 4 }).start();
    });
  const gesture = Gesture.Simultaneous(pan, Gesture.Native());

  if (!card) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8 }}>
        {embedded ? null : <IconButton icon="back" onPress={close} />}
        <Text style={{ color: c.textDim, padding: 20 }}>Карточка не найдена.</Text>
      </View>
    );
  }

  const o = getOriginal(card.original_id);
  const m = typeMeta(card.type);
  const fields = typeFields(m);
  const filled = fields.filter((f) => !isEmptyValue(card.props[f.key]));
  const hasDate = !!card.date_start;
  const hasWho = !!card.with_whom;
  const hasPlace = card.lat !== null || !!card.place_name || !!card.address || !!card.props.city;
  const sysOn = (s: SystemField) => shownSys.includes(s) || (s === 'date' ? hasDate : s === 'with_whom' ? hasWho : hasPlace);
  const expired = !!card.expires_at && !card.archived_at && card.expires_at.slice(0, 10) < toLocalDate(new Date());
  const chatCtx = { label: `${m.label} · ${card.title || 'без названия'}`, cardIds: [card.id] };
  const search = (v: string) => nav.push({ name: 'search', filter: v });
  const set = (field: string, v: unknown) => addCorrection(card.id, field, v);

  const startEdit = () => {
    editSince.current = nowIso();
    setShownSys([]);
    setEdit(true);
  };
  const finishEdit = () => {
    setEdit(false);
    if (draft && !card.title) set('title', `${m.label}`);
    void syncAutoReminders(card.id);
  };
  const cancelEdit = () => {
    if (draft) {
      discardManualCard(card.id);
      close();
      return;
    }
    dropCorrectionsSince(card.id, editSince.current);
    setEdit(false);
  };

  const findAgain = async () => {
    setBusy(true);
    try {
      for (const f of ['lat', 'lon', 'entity_ref', 'props.image', 'props.about', 'props.wiki_url', 'props.osm_id']) {
        if (!(o?.kind === 'photo' && f === 'props.image')) setEnrichment(card.id, f, null, 'reset');
      }
      assembleCard(card.id);
      await enrich(card.id);
      assembleCard(card.id);
      notifyChange();
      toast({ text: 'Поискал заново' });
    } catch (e) {
      log('warn', 'Повторное опознание не удалось', e);
      toast({ text: `Не получилось: ${errorMessage(e)}` });
    } finally {
      setBusy(false);
    }
  };

  const archive = () => {
    const was = !!card.archived_at;
    archiveWithUndo([card.id], toast, !was, card.title);
    if (!was) close();
  };
  const remove = () => deleteWithUndo([card.id], toast, card.title, close);

  const openOriginal = () => {
    const msg = chatMessageFor(card);
    if (msg) nav.push({ name: 'chat', focusId: msg });
    else setShowOriginal((v) => !v);
  };

  const removeField = (key: string, label: string) =>
    Alert.alert(`Убрать поле «${label}»?`, `Оно пропадёт у всех карточек «${m.plural}». Значения останутся в истории правок.`, [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Убрать', style: 'destructive', onPress: () => removeTypeField(m.id, key) },
    ]);

  const tall = ['film', 'series', 'book'].includes(card.type ?? '') || /фильм|сериал|книг/i.test(m.label);
  const coverH = pull.interpolate({ inputRange: [0, 300], outputRange: [tall ? 136 : 96, (tall ? 136 : 96) + 60], extrapolate: 'clamp' });
  const origLabel = o
    ? o.source_app === 'manual'
      ? 'Заполнено вручную'
      : `${o.kind === 'photo' ? 'Фото' : o.kind === 'audio' ? 'Голосовое' : o.url ? 'Ссылка' : 'Текст'}, ${formatDateTime(o.captured_at)}`
    : '';

  // ——— Просмотр ———
  const viewBody = (
    <>
      <View style={styles.hero}>
        <Pressable onPress={openPhoto}>
          {img ? (
            <Animated.View style={{ width: 96, height: coverH, borderRadius: 18, overflow: 'hidden', backgroundColor: c.surface }}>
              <Image source={{ uri: img }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            </Animated.View>
          ) : (
            <Thumb card={card} size={96} />
          )}
        </Pressable>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Icon name={typeIconName(m)} size={13} color={c.textDim} />
            <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600' }}>{m.label}</Text>
            {card.hidden ? (
              <View style={[styles.flag, { backgroundColor: c.surface }]}>
                <Icon name="eyeoff" size={11} color={c.textDim} />
                <Text style={{ color: c.textDim, fontSize: 11, fontWeight: '700' }}>скрытая</Text>
              </View>
            ) : null}
          </View>
          <Text style={[styles.h1, { color: c.text }]}>{card.title || 'Без названия'}</Text>
          {subtitleOf(card) && subtitleOf(card) !== card.summary ? (
            <Text style={{ color: c.textDim, fontSize: 14 }} numberOfLines={2}>
              {subtitleOf(card)}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
        <Pressable onPress={startEdit} style={({ pressed }) => [styles.btn, { borderColor: c.text, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="edit" size={16} color={c.text} />
          <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>Изменить</Text>
        </Pressable>
        <Pressable
          onPress={() => set('favorite', !card.favorite)}
          style={({ pressed }) => [styles.btn, card.favorite ? { backgroundColor: c.text, borderColor: c.text } : { borderColor: c.text }, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Icon name={card.favorite ? 'starfill' : 'star'} size={16} stroke={card.favorite ? 0 : 1.8} color={card.favorite ? c.lime : c.text} />
          <Text style={{ color: card.favorite ? c.bg : c.text, fontSize: 15, fontWeight: '700' }}>{card.favorite ? 'В избранном' : 'В избранное'}</Text>
        </Pressable>
      </View>

      {card.archived_at ? <Text style={{ color: c.textDim, marginTop: 14, fontWeight: '600' }}>В архиве с {formatDateTime(card.archived_at)}</Text> : null}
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
      {card.state === 'pending' ? (
        <View style={[styles.banner, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.text }}>Kept разбирает запись…{card.error ? `\nПоследняя ошибка: ${card.error}` : ''}</Text>
        </View>
      ) : null}
      {typeof card.props.broken_file === 'string' ? (
        <BrokenFile
          raw={card.props.broken_file}
          reason={String(card.props.broken_reason ?? '')}
          name={String(card.props.broken_name ?? '')}
          onDelete={() =>
            Alert.alert('Удалить карточку?', 'Файл карточки тоже удалится из папки Kept.', [
              { text: 'Отмена', style: 'cancel' },
              {
                text: 'Удалить',
                style: 'destructive',
                onPress: () => {
                  deleteCard(card.id);
                  close();
                },
              },
            ])
          }
          onRepair={() => {
            // ИИ разберёт текст файла как новое сохранение, битая карточка уходит
            saveCapture({ text: String(card.props.broken_file), sourceApp: 'repair' });
            deleteCard(card.id);
            void processQueue();
            toast({ text: 'ИИ разбирает файл заново' });
            close();
          }}
        />
      ) : card.state === 'error' ? (
        <View style={[styles.banner, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.danger, marginBottom: 8 }}>{card.error}</Text>
          <Pressable onPress={() => nav.push({ name: 'chat', context: { ...chatCtx, hint: 'Что не так с карточкой?' } })} style={[styles.smallBtn, { backgroundColor: c.text, alignSelf: 'flex-start' }]}>
            <Text style={{ color: c.bg, fontWeight: '700' }}>Разобрать заново через чат</Text>
          </Pressable>
        </View>
      ) : null}
      {typeof card.props.clarify === 'string' && card.state === 'ready' ? (
        <View style={[styles.banner, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.text, fontWeight: '600' }}>{card.props.clarify}</Text>
          <Text style={{ color: c.textDim, fontSize: 12, marginTop: 4 }}>Ответь в чате или нажми «Изменить».</Text>
        </View>
      ) : null}

      {hasDate || hasWho || hasPlace || filled.length ? (
        <>
          <Caption>{m.label}</Caption>
          <View style={[styles.box, { backgroundColor: c.surface }]}>
            {(() => {
              const rows: { key: string; label: string; wide?: boolean; node: ReactNode }[] = [];
              if (hasDate)
                rows.push({ key: 'date', label: 'Когда', node: (
                    <Text style={{ color: c.text, fontSize: 15, fontWeight: '700', textAlign: 'right' }}>
                      {relativeDay(card.date_start!).charAt(0).toUpperCase() + relativeDay(card.date_start!).slice(1)}
                      <Text style={{ fontWeight: '500' }}>
                        , {fullDate(card.date_start!)}
                        {card.date_end ? ` — ${fullDate(card.date_end)}` : ''}
                      </Text>
                    </Text>
                  ) });
              if (hasWho)
                rows.push({ key: 'who', label: 'С кем', node: (
                    <FieldValue f={{ dtype: 'person', label: 'С кем' }} value={card.with_whom} compact onTap={search} />
                  ) });
              if (hasPlace)
                rows.push({ key: 'place', label: 'Где', node: (<>
                    <Text style={{ color: c.text, fontSize: 15, fontWeight: '700', textAlign: 'right' }} onPress={card.place_name ? () => search(card.place_name!) : undefined}>
                      {card.place_name || card.address || String(card.props.city ?? '')}
                    </Text>
                    {card.place_name && (card.address || card.props.city) ? (
                      <Text style={{ color: c.textDim, fontSize: 13, textAlign: 'right', marginTop: 2 }}>{[card.address, card.props.city].filter(Boolean).join(', ')}</Text>
                    ) : null}
                  </>) });
              for (const f of filled) {
                const wide = f.dtype === 'checklist' || f.dtype === 'text';
                rows.push({ key: f.key, label: f.label, wide, node: (
                    <FieldValue f={f} value={card.props[f.key]} compact={!wide} onTap={search} onChange={(v) => set(`props.${f.key}`, v)} />
                  ) });
              }
              return rows.map((r, i) => (
                <ViewRow key={r.key} label={r.label} wide={r.wide} last={i === rows.length - 1}>
                  {r.node}
                </ViewRow>
              ));
            })()}
          </View>
          {card.lat !== null && card.lon !== null ? (
            <View style={{ marginTop: 10, borderRadius: 18, overflow: 'hidden' }}>
              <MiniMap lat={card.lat} lon={card.lon} color={c.text} />
              <Pressable onPress={() => openRoute(card.lat!, card.lon!)} style={[styles.route, { backgroundColor: c.bg }]}>
                <Icon name="route" size={15} color={c.text} />
                <Text style={{ color: c.text, fontWeight: '700', fontSize: 13 }}>Маршрут</Text>
              </Pressable>
            </View>
          ) : null}
        </>
      ) : null}

      {card.summary || typeof card.props.about === 'string' ? (
        <>
          <Caption>Об этом</Caption>
          {card.summary ? <Text style={{ color: c.text, fontSize: 16, lineHeight: 23 }}>{card.summary}</Text> : null}
          {typeof card.props.about === 'string' ? <Text style={{ color: c.textDim, fontSize: 15, lineHeight: 21, marginTop: card.summary ? 8 : 0 }}>{card.props.about}</Text> : null}
          {typeof card.props.wiki_url === 'string' ? (
            <Text style={{ color: c.text, fontWeight: '700', textDecorationLine: 'underline', marginTop: 6 }} onPress={() => Linking.openURL(card.props.wiki_url as string)}>
              Открыть в Википедии
            </Text>
          ) : null}
        </>
      ) : null}

      {reminders.length ? (
        <>
          <Caption icon="bell">Напоминания</Caption>
          {reminders.map((r) => {
            const past = new Date(r.fire_at) < new Date();
            return (
              <View key={r.id} style={[styles.reminder, { borderColor: c.border }]}>
                <Text style={{ color: past ? c.textDim : c.text, flex: 1, fontSize: 15 }}>
                  {formatDateTime(r.fire_at)} {r.auto ? '· само' : ''}
                </Text>
                <IconButton icon="close" size={16} onPress={() => removeReminder(r.id)} />
              </View>
            );
          })}
        </>
      ) : null}

      <View style={[styles.service, { borderColor: c.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <Icon name="spark" size={13} color={c.textDim} />
          <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '700' }}>Служебное</Text>
        </View>
        <View style={[styles.vRow, { borderBottomWidth: 1, borderBottomColor: c.surface }]}>
          <Text style={[styles.vLabel, { color: c.textDim }]}>Теги</Text>
          {card.tags.length ? <Pills items={card.tags} onTap={search} /> : <Text style={{ color: c.text, fontWeight: '700' }}>—</Text>}
        </View>
        <View style={[styles.vRow, { borderBottomWidth: 1, borderBottomColor: c.surface }]}>
          <Text style={[styles.vLabel, { color: c.textDim }]}>Актуально до</Text>
          <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>{card.expires_at ? `до ${fullDate(card.expires_at)}` : '—'}</Text>
        </View>
        <View style={styles.vRow}>
          <Text style={[styles.vLabel, { color: c.textDim }]}>Скрытая</Text>
          <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>{card.hidden ? 'да' : 'нет'}</Text>
        </View>
      </View>

      {related.length ? (
        <>
          <Caption>Связанное</Caption>
          {related.map((r) => (
            <View key={r.card.id}>
              <Text style={{ color: c.textDim, fontSize: 12, fontWeight: '600', marginTop: 6 }}>{r.reason}</Text>
              <View style={{ marginHorizontal: -20 }}>
                <CardRow card={r.card} swipe={false} onPress={() => nav.push({ name: 'card', id: r.card.id })} />
              </View>
            </View>
          ))}
        </>
      ) : null}

      {o && o.source_app !== 'manual' ? (
        <Pressable onPress={openOriginal} style={({ pressed }) => [styles.original, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Icon name="chat" size={20} color={c.text} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontWeight: '700', fontSize: 16 }}>Оригинал</Text>
              <Text style={{ color: c.textDim, fontSize: 13, marginTop: 2 }}>{origLabel}</Text>
            </View>
            <Icon name="arrow" size={16} color={c.textDim} />
          </View>
          {showOriginal ? (
            <View style={{ marginTop: 10, gap: 8 }}>
              <Text style={{ color: c.textDim, fontSize: 14 }}>{o.note || o.text || (typeof card.props.transcript === 'string' ? `«${card.props.transcript}»` : null) || o.url}</Text>
              {o.url ? (
                <Text style={{ color: c.text, fontWeight: '600', textDecorationLine: 'underline' }} onPress={() => Linking.openURL(o.url!)} numberOfLines={2}>
                  {o.url}
                </Text>
              ) : null}
              {o.kind === 'photo' && o.file_path && o.file_path !== img ? <Image source={{ uri: o.file_path }} style={styles.origImg} resizeMode="contain" /> : null}
              {o.kind === 'audio' && o.file_path ? <AudioOriginal uri={o.file_path} label="Голосовое" /> : null}
              {o.note_audio_path ? <AudioOriginal uri={o.note_audio_path} label="Фраза голосом" /> : null}
            </View>
          ) : null}
        </Pressable>
      ) : null}
    </>
  );

  // ——— Правка ———
  const sysRows: { id: SystemField; label: string; icon: IconName; node: ReactNode }[] = [];
  if (sysOn('date'))
    sysRows.push({
      id: 'date',
      label: 'Когда',
      icon: 'cal',
      node: (
        <View style={{ gap: 8 }}>
          <FieldEditor f={{ dtype: 'date', label: 'Когда' }} value={card.date_start} onChange={(v) => set('date_start', v)} />
          {card.date_start ? <FieldEditor f={{ dtype: 'date', label: 'До' }} value={card.date_end} onChange={(v) => set('date_end', v)} /> : null}
        </View>
      ),
    });
  if (sysOn('with_whom'))
    sysRows.push({ id: 'with_whom', label: 'С кем', icon: 'person', node: <EditText value={card.with_whom} placeholder="Имена" onSave={(v) => set('with_whom', v)} /> });
  if (sysOn('place'))
    sysRows.push({
      id: 'place',
      label: 'Где',
      icon: 'place',
      node: (
        <View style={{ gap: 8 }}>
          <EditText value={card.place_name} placeholder="Название места" onSave={(v) => set('place_name', v)} />
          <EditText value={card.address} placeholder="Адрес" onSave={(v) => set('address', v)} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={() => nav.push({ name: 'pickLocation', cardId: card.id })} style={[styles.smallBtn, { backgroundColor: c.bg }]}>
              <Text style={{ color: c.text, fontWeight: '700', fontSize: 13 }}>Указать на карте</Text>
            </Pressable>
            {hasPlace ? (
              <Pressable onPress={() => void findAgain()} style={[styles.smallBtn, { backgroundColor: c.bg }]}>
                <Text style={{ color: c.text, fontWeight: '700', fontSize: 13 }}>{busy ? 'Ищу…' : 'Найти заново'}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ),
    });
  const clearSys = (s: SystemField) => {
    setShownSys((x) => x.filter((y) => y !== s));
    if (s === 'date') {
      set('date_start', null);
      set('date_end', null);
    } else if (s === 'with_whom') set('with_whom', null);
    else for (const f of ['place_name', 'address', 'lat', 'lon']) set(f, null);
  };

  const editBody = (
    <BoxedInputs.Provider value>
      <EditText value={card.title} big placeholder={draft ? `Название: ${m.label.toLowerCase()}` : 'Название'} onSave={(v) => set('title', v)} />
      <Pressable onPress={() => setTypeSheet(true)} style={({ pressed }) => [styles.typeRow, { opacity: pressed ? 0.6 : 1 }]}>
        <Icon name={typeIconName(m)} size={14} color={c.textDim} />
        <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600' }}>Категория: </Text>
        <Text style={{ color: c.text, fontSize: 13, fontWeight: '700' }}>{m.label}</Text>
        <Icon name="chevron" size={13} color={c.textDim} />
      </Pressable>

      <Caption>Поля категории «{m.label}»</Caption>
      <View style={[styles.box, { backgroundColor: c.surface, paddingHorizontal: 6 }]}>
        {sysRows.map((r) => (
          <EditRow key={r.id} label={r.label} icon={r.icon} onRemove={() => clearSys(r.id)}>
            {r.node}
          </EditRow>
        ))}
        <DraggableFields
          keys={fields.map((f) => f.key)}
          onMove={(k, to) => moveTypeField(m.id, k, to)}
          render={(k, handle, onLayout) => {
            const f = fields.find((x) => x.key === k)!;
            return (
              <EditRow label={f.label} icon={DTYPE_ICON[f.dtype]} handle={handle} onLayout={onLayout} onRemove={() => removeField(f.key, f.label)}>
                <FieldEditor f={f} value={card.props[f.key]} onChange={(v) => set(`props.${f.key}`, v)} />
              </EditRow>
            );
          }}
        />
        <Pressable onPress={() => setPicker(true)} style={({ pressed }) => [styles.addField, { borderColor: c.text, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="plus" size={18} stroke={2.2} color={c.text} />
          <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>Поле</Text>
        </Pressable>
      </View>

      <Caption>Об этом</Caption>
      <EditText value={card.summary} multiline placeholder="Коротко, о чём карточка" onSave={(v) => set('summary', v)} />

      <Caption>Служебное</Caption>
      <View style={[styles.box, { backgroundColor: c.surface }]}>
        <SwitchRow label="Избранное" on={!!card.favorite} onPress={() => set('favorite', !card.favorite)} />
        <View style={[styles.vRow, { borderBottomWidth: 1, borderBottomColor: c.bg, alignItems: 'flex-start' }]}>
          <Text style={[styles.vLabel, { color: c.textDim, marginTop: 6 }]}>Теги</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end', flex: 1, marginLeft: 12 }}>
            {card.tags.map((t) => (
              <Pressable key={t} onPress={() => set('tags', card.tags.filter((x) => x !== t))} style={[styles.pill, { backgroundColor: c.bg, borderColor: c.border, flexDirection: 'row', gap: 4 }]}>
                <Text style={{ color: c.text, fontSize: 13.5, fontWeight: '600' }}>{t}</Text>
                <Icon name="close" size={11} color={c.textDim} />
              </Pressable>
            ))}
            {tagText === null ? (
              <Pressable onPress={() => setTagText('')} style={[styles.pill, { borderColor: c.text, borderStyle: 'dashed' }]}>
                <Text style={{ color: c.text, fontSize: 13.5, fontWeight: '700' }}>+ тег</Text>
              </Pressable>
            ) : (
              <TextInput
                value={tagText}
                onChangeText={setTagText}
                autoFocus
                autoCapitalize="none"
                placeholder="тег"
                placeholderTextColor={c.textDim}
                onSubmitEditing={() => {
                  const v = (tagText ?? '').trim().toLowerCase();
                  if (v && !card.tags.includes(v)) set('tags', [...card.tags, v]);
                  setTagText(null);
                }}
                onBlur={() => {
                  const v = (tagText ?? '').trim().toLowerCase();
                  if (v && !card.tags.includes(v)) set('tags', [...card.tags, v]);
                  setTagText(null);
                }}
                style={[styles.pill, { backgroundColor: c.bg, borderColor: c.line, color: c.text, minWidth: 80, paddingVertical: 0 }]}
              />
            )}
          </View>
        </View>
        {tagText !== null && allTags().length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 14, paddingBottom: 10 }}>
            {allTags()
              .filter((t) => !card.tags.includes(t) && (!tagText || t.startsWith(tagText.trim().toLowerCase())))
              .slice(0, 8)
              .map((t) => (
                <Pressable key={t} onPress={() => { set('tags', [...card.tags, t]); setTagText(null); }} style={[styles.pill, { borderColor: c.border }]}>
                  <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '600' }}>+ {t}</Text>
                </Pressable>
              ))}
          </View>
        ) : null}
        <View style={[styles.vRow, { borderBottomWidth: 1, borderBottomColor: c.bg }]}>
          <Text style={[styles.vLabel, { color: c.textDim }]}>Актуально до</Text>
          <View style={{ width: 190 }}>
            <FieldEditor f={{ dtype: 'date', label: 'Актуально до' }} value={card.expires_at} onChange={(v) => set('expires_at', typeof v === 'string' ? v.slice(0, 10) : null)} />
          </View>
        </View>
        <SwitchRow label="Скрытая" sub="не видна в ленте и поиске" on={!!card.hidden} onPress={() => set('hidden', !card.hidden)} last />
      </View>

      {draft ? (
        <>
          <View style={[styles.hint, { backgroundColor: c.surface }]}>
            <Text style={{ color: c.textDim, fontSize: 14, lineHeight: 20 }}>
              Можно ничего не заполнять руками: скажи в чат, например «{m.label.toLowerCase()}: …», и Kept разложит по полям.
            </Text>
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
        </>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 22 }}>
          <Pressable onPress={archive} style={({ pressed }) => [styles.bigBtn, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}>
            <Icon name={card.archived_at ? 'undo' : 'archive'} size={17} color={c.text} />
            <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>{card.archived_at ? 'Вернуть' : 'В архив'}</Text>
          </Pressable>
          <Pressable onPress={remove} style={({ pressed }) => [styles.bigBtn, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}>
            <Icon name="trash" size={17} color={c.danger} />
            <Text style={{ color: c.danger, fontWeight: '700', fontSize: 15 }}>Удалить</Text>
          </Pressable>
        </View>
      )}
    </BoxedInputs.Provider>
  );

  const body = (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 110 }}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={(e) => {
        scrollY.current = e.nativeEvent.contentOffset.y;
      }}
    >
      {edit ? editBody : viewBody}
    </ScrollView>
  );

  return (
    <View style={{ flex: 1, backgroundColor: embedded ? c.surface : c.bg }}>
      {edit ? (
        <View style={[styles.head, { paddingTop: (embedded ? 0 : insets.top) + 8 }]}>
          <Pressable onPress={cancelEdit} hitSlop={10} style={{ paddingVertical: 8, paddingHorizontal: 12 }}>
            <Text style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>Отмена</Text>
          </Pressable>
          <Pressable onPress={finishEdit} style={({ pressed }) => [styles.done, { backgroundColor: c.text, opacity: pressed ? 0.8 : 1 }]}>
            <Text style={{ color: c.bg, fontWeight: '700', fontSize: 15 }}>Готово</Text>
          </Pressable>
        </View>
      ) : (
        <View style={[styles.head, { paddingTop: (embedded ? 0 : insets.top) + 8 }]}>
          <IconButton icon={embedded ? 'close' : 'back'} onPress={close} />
          <IconButton icon="more" onPress={() => setMenu(true)} />
        </View>
      )}
      {embedded || edit ? body : <GestureDetector gesture={gesture}>{body}</GestureDetector>}
      {embedded || edit ? null : <ChatFab bottom={insets.bottom} onPress={() => nav.push({ name: 'chat', context: chatCtx })} />}

      <FieldPicker
        visible={picker}
        onClose={() => setPicker(false)}
        exclude={fields.map((f) => f.key)}
        systemFree={(['date', 'with_whom', 'place'] as SystemField[]).filter((s) => !sysOn(s))}
        onPick={(fid) => addTypeField(m.id, fid)}
        onPickSystem={(s) => setShownSys((x) => [...x, s])}
      />

      <Sheet visible={menu} onClose={() => setMenu(false)}>
        {(
          [
            { icon: 'spark', label: 'Переработать с ИИ', run: () => nav.push({ name: 'chat', context: { ...chatCtx, hint: 'Что поправить в карточке?' } }) },
            hasPlace || card.entity_ref ? { icon: 'refresh', label: 'Не тот объект? Найти заново', run: () => void findAgain() } : null,
            { icon: 'image', label: img ? 'Фото' : 'Добавить фото', run: openPhoto },
            { icon: card.archived_at ? 'undo' : 'archive', label: card.archived_at ? 'Вернуть из архива' : 'В архив', run: archive },
            { icon: 'trash', label: 'Удалить', run: remove, danger: true },
          ].filter(Boolean) as { icon: IconName; label: string; run: () => void; danger?: boolean }[]
        ).map((a) => (
          <Pressable
            key={a.label}
            onPress={() => {
              setMenu(false);
              setTimeout(a.run, 150);
            }}
            style={({ pressed }) => [styles.menuRow, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Icon name={a.icon} size={20} color={a.danger ? c.danger : c.text} />
            <Text style={{ color: a.danger ? c.danger : c.text, fontSize: 16, fontWeight: '600' }}>{a.label}</Text>
          </Pressable>
        ))}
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
                style={({ pressed }) => [styles.menuRow, { opacity: pressed ? 0.6 : 1 }]}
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

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingBottom: 4 },
  hero: { flexDirection: 'row', gap: 16, marginTop: 6 },
  h1: { fontSize: 26, fontWeight: '900', letterSpacing: -0.9, lineHeight: 29, marginTop: 4, marginBottom: 4 },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 20, borderRadius: 10, paddingHorizontal: 7, marginLeft: 4 },
  btn: { flex: 1, height: 46, borderRadius: 23, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  banner: { padding: 14, borderRadius: 18, marginTop: 14 },
  smallBtn: { height: 36, borderRadius: 18, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  box: { borderRadius: 20, paddingHorizontal: 14 },
  vRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 50, paddingVertical: 10 },
  vRowWide: { paddingVertical: 12 },
  vLabel: { fontSize: 14 },
  pill: { height: 30, borderRadius: 15, borderWidth: 1, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center' },
  route: { position: 'absolute', right: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, borderRadius: 16, paddingHorizontal: 12 },
  service: { borderWidth: 1.2, borderStyle: 'dashed', borderRadius: 20, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 2, marginTop: 24 },
  reminder: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, paddingVertical: 4 },
  original: { padding: 16, borderRadius: 20, marginTop: 24 },
  origImg: { width: '100%', height: 240, borderRadius: 12 },
  audio: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 26 },
  play: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  done: { height: 40, borderRadius: 20, paddingHorizontal: 18, justifyContent: 'center', marginRight: 8 },
  titleInput: { fontSize: 26, fontWeight: '900', letterSpacing: -0.9, borderBottomWidth: 2, paddingVertical: 8, marginTop: 6 },
  typeRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, alignSelf: 'flex-start', paddingVertical: 4 },
  eRow: { flexDirection: 'row', paddingVertical: 12 },
  boxInput: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 44 },
  addField: { height: 50, borderRadius: 16, borderWidth: 1.3, borderStyle: 'dashed', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, margin: 8, marginTop: 10 },
  track: { width: 46, height: 28, borderRadius: 14, padding: 3, justifyContent: 'center' },
  knob: { width: 22, height: 22, borderRadius: 11 },
  hint: { borderRadius: 18, padding: 16, marginTop: 22 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 15 },
  bigBtn: { flex: 1, height: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
