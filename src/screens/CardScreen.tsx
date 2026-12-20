import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Animated, Image, Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Text, TextInput } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addCorrection, archiveCard, correctedFields, getCard, relatedCards, setEnrichment, assembleCard, type Card } from '../cards';
import { db, notifyChange } from '../db';
import { errorMessage, log } from '../db/log';
import { CardRow, confirmDelete, Thumb } from '../components/CardRow';
import { Icon, typeIconName } from '../components/Icon';
import { TagEditor } from '../components/TagEditor';
import { MiniMap } from '../components/MiniMap';
import { FieldEditor, FieldValue } from '../components/Fields';
import { Button, ChatFab, Header, IconButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { fullDate, isEmptyValue, relativeDay } from '../fields';
import { formatDateTime, hasTime, parseLocal, toLocalDate, toLocalDateTime } from '../lib/dates';
import { pickDateTime } from '../lib/pickDate';
import { useNav } from '../nav';
import { getOriginal } from '../originals';
import { enrich } from '../pipeline';
import { cancelAllFor, remindersFor, removeReminder, syncAutoReminders } from '../reminders';
import { typeMeta, useColors } from '../theme';
import { addTypeField, allTypes, typeFields } from '../types';
import { useToast } from '../toast';
import { openRoute } from '../lib/route';
import { setOpenCard } from '../notify';

const HERO = 260;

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

/** Строка «подпись — значение» в режиме просмотра. */
function Row({ label, children, mark }: { label: string; children: ReactNode; mark?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.row, { borderBottomColor: c.border }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <Text style={[styles.label, { color: c.textDim }]}>{label}</Text>
        {mark ? <View style={[styles.dot, { backgroundColor: c.lime, borderColor: c.text }]} /> : null}
      </View>
      {children}
    </View>
  );
}

/** Поле ввода в режиме правки: пишет правку, когда уходишь из поля. */
function EditText({ label, value, onSave, multiline, big }: { label?: string; value: string | null | undefined; onSave: (v: string | null) => void; multiline?: boolean; big?: boolean }) {
  const c = useColors();
  const initial = value ?? '';
  const [text, setText] = useState(initial);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ marginTop: label ? 14 : 0 }}>
      {label ? <Text style={[styles.label, { color: c.textDim }]}>{label}</Text> : null}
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
        placeholder="—"
        placeholderTextColor={c.textDim}
        style={[big ? styles.h1Input : styles.input, { color: c.text, borderColor: focused ? c.line : c.border }]}
      />
    </View>
  );
}

function Switch({ label, sub, on, onPress, icon }: { label: string; sub?: string; on: boolean; onPress: () => void; icon: 'star' | 'eyeoff' }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} style={[styles.switchRow, { borderBottomColor: c.border }]}>
      <Icon name={icon} size={19} color={c.text} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 16, fontWeight: '600' }}>{label}</Text>
        {sub ? <Text style={{ color: c.textDim, fontSize: 13 }}>{sub}</Text> : null}
      </View>
      <View style={[styles.track, { backgroundColor: on ? c.lime : c.surfaceAlt, borderColor: on ? c.text : c.surfaceAlt }]}>
        <View style={[styles.knob, { backgroundColor: on ? c.text : c.bg, alignSelf: on ? 'flex-end' : 'flex-start' }]} />
      </View>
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

export function CardScreen({ id, embedded, onClose }: { id: string; embedded?: boolean; onClose?: () => void }) {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const card = useLive(() => getCard(id), [id]);
  const corrected = useLive(() => correctedFields(id), [id]) ?? new Set<string>();
  const reminders = useLive(() => remindersFor(id), [id]) ?? [];
  const related = useLive(() => (card ? relatedCards(card) : []), [id, card?.updated_at]) ?? [];
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newField, setNewField] = useState('');
  const [showOriginal, setShowOriginal] = useState(false);
  const close = onClose ?? nav.pop;
  const scrollY = useRef(0);
  const pull = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    setOpenCard(id);
    return () => setOpenCard(null);
  }, [id]);

  const img = card && typeof card.props.image === 'string' ? card.props.image : null;
  const openPhoto = () => nav.push({ name: 'photo', cardId: id });

  // Потянул обложку вниз, когда карточка в самом верху, — открывается фото на весь экран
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
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        {embedded ? null : <Header title="Карточка" left={<IconButton label="←" onPress={close} />} />}
        <Text style={{ color: c.textDim, padding: 20 }}>Карточка не найдена.</Text>
      </View>
    );
  }
  const o = getOriginal(card.original_id);
  const m = typeMeta(card.type);
  const fields = typeFields(m);
  const types = allTypes();
  const placeData = card.lat !== null || !!card.place_name || !!card.address || !!card.props.city;
  const filled = fields.filter((f) => !isEmptyValue(card.props[f.key]));
  const expired = !!card.expires_at && !card.archived_at && card.expires_at.slice(0, 10) < toLocalDate(new Date());
  const chatCtx = { label: `${m.label} · ${card.title ?? 'без названия'}`, cardIds: [card.id] };

  const setFav = () => addCorrection(card.id, 'favorite', !card.favorite);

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

  const toggleArchive = () => {
    archiveCard(card.id, !card.archived_at);
    if (!card.archived_at) {
      void cancelAllFor(card.id);
      toast({ text: 'В архиве', action: { label: 'Вернуть', run: () => archiveCard(card.id, false) } });
      close();
    } else {
      void syncAutoReminders(card.id);
      toast({ text: 'Вернул из архива' });
    }
  };

  const openOriginal = () => {
    const msg = chatMessageFor(card);
    if (msg) nav.push({ name: 'chat', focusId: msg });
    else setShowOriginal((v) => !v);
  };

  const heroH = pull.interpolate({ inputRange: [0, 320], outputRange: [HERO, HERO + 170], extrapolate: 'clamp' });
  const hintOpacity = pull.interpolate({ inputRange: [60, 110], outputRange: [0, 1], extrapolate: 'clamp' });

  const body = (
    <ScrollView
      contentContainerStyle={{ paddingBottom: insets.bottom + 110 }}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={(e) => {
        scrollY.current = e.nativeEvent.contentOffset.y;
      }}
    >
      {img ? (
        <Pressable onPress={openPhoto}>
          <Animated.View style={{ height: heroH, overflow: 'hidden' }}>
            <Image source={{ uri: img }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            <Animated.View style={[styles.pullHint, { opacity: hintOpacity }]}>
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>Отпусти — откроется фото</Text>
            </Animated.View>
          </Animated.View>
        </Pressable>
      ) : null}
      <View style={{ paddingHorizontal: 22, paddingTop: 16 }}>
        {!img && edit ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <Thumb card={card} size={56} />
            <Button title="+ Фото" kind="secondary" onPress={openPhoto} />
          </View>
        ) : null}

        {/* Категория: в просмотре одна, в правке весь список */}
        {edit ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {types.map((t) => (
              <Pressable
                key={t.id}
                onPress={() => t.id !== card.type && addCorrection(card.id, 'type', t.id)}
                style={[styles.typeChip, { borderColor: card.type === t.id ? c.text : c.border, backgroundColor: card.type === t.id ? c.text : 'transparent' }]}
              >
                <Icon name={typeIconName(t)} size={14} color={card.type === t.id ? c.bg : c.text} />
                <Text style={{ color: card.type === t.id ? c.bg : c.text, fontWeight: '600', fontSize: 13 }}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name={typeIconName(m)} size={15} color={c.textDim} />
            <Text style={{ color: c.textDim, fontWeight: '700', fontSize: 13 }}>{m.label}</Text>
            {card.hidden ? (
              <View style={[styles.flag, { backgroundColor: c.surface }]}>
                <Icon name="eyeoff" size={12} color={c.textDim} />
                <Text style={{ color: c.textDim, fontSize: 12, fontWeight: '700' }}>скрытая</Text>
              </View>
            ) : null}
          </View>
        )}

        {edit ? (
          <>
            <EditText value={card.title} big onSave={(v) => addCorrection(card.id, 'title', v)} />
            <EditText label="Коротко" value={card.summary} multiline onSave={(v) => addCorrection(card.id, 'summary', v)} />
          </>
        ) : (
          <>
            <Text style={[styles.h1, { color: c.text }]}>{card.title || 'Без названия'}</Text>
            {card.summary ? <Text style={{ color: c.textDim, fontSize: 16, lineHeight: 22 }}>{card.summary}</Text> : null}
          </>
        )}

        {Array.isArray(card.props.instructions) && card.props.instructions.length && !edit ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            <View style={[styles.dot, { backgroundColor: c.lime, borderColor: c.text, width: 10, height: 10, borderRadius: 5 }]} />
            <Text style={{ color: c.text, fontSize: 13, fontWeight: '600', flex: 1 }}>{(card.props.instructions as string[]).join(' · ')}</Text>
          </View>
        ) : null}
        {card.archived_at ? <Text style={{ color: c.textDim, marginTop: 8, fontWeight: '600' }}>В архиве с {formatDateTime(card.archived_at)}</Text> : null}

        {expired ? (
          <View style={[styles.banner, { backgroundColor: c.surface }]}>
            <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>Срок прошёл {relativeDay(card.expires_at!)}. Убрать в архив?</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <Button title="В архив" onPress={toggleArchive} style={{ flex: 1 }} />
              <Button title="Оставить" kind="secondary" onPress={() => addCorrection(card.id, 'expires_at', null)} style={{ flex: 1 }} />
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
            <Button title="Попросить Kept разобрать заново" onPress={() => nav.push({ name: 'chat', context: { ...chatCtx, hint: 'Что не так с карточкой?' } })} />
          </View>
        ) : null}
        {typeof card.props.clarify === 'string' && card.state === 'ready' && !edit ? (
          <View style={[styles.banner, { backgroundColor: c.surface }]}>
            <Text style={{ color: c.text, fontWeight: '600' }}>{card.props.clarify}</Text>
            <Text style={{ color: c.textDim, fontSize: 12, marginTop: 4 }}>Ответь в чате или поправь через карандаш.</Text>
          </View>
        ) : null}

        {edit ? (
          <>
            <SectionTitle flush>Когда и с кем</SectionTitle>
            <Text style={[styles.label, { color: c.textDim, marginTop: 6 }]}>Дата</Text>
            <FieldEditor
              f={{ dtype: 'date', label: 'Дата' }}
              value={card.date_start}
              onChange={(v) => {
                addCorrection(card.id, 'date_start', v);
                void syncAutoReminders(card.id);
              }}
            />
            {card.date_start || card.date_end ? (
              <>
                <Text style={[styles.label, { color: c.textDim, marginTop: 14 }]}>До</Text>
                <FieldEditor f={{ dtype: 'date', label: 'До' }} value={card.date_end} onChange={(v) => addCorrection(card.id, 'date_end', v)} />
              </>
            ) : null}
            <EditText label="С кем" value={card.with_whom} onSave={(v) => addCorrection(card.id, 'with_whom', v)} />

            <SectionTitle flush>Место</SectionTitle>
            <EditText label="Название места" value={card.place_name} onSave={(v) => addCorrection(card.id, 'place_name', v)} />
            <EditText label="Адрес" value={card.address} onSave={(v) => addCorrection(card.id, 'address', v)} />
            <EditText label="Город" value={card.props.city as string | undefined} onSave={(v) => addCorrection(card.id, 'props.city', v)} />
            <Button title="📍 Указать на карте" kind="secondary" style={{ marginTop: 10 }} onPress={() => nav.push({ name: 'pickLocation', cardId: card.id })} />
            {placeData || card.entity_ref ? <Button title={busy ? 'Ищу…' : 'Не тот объект? Найти заново'} kind="ghost" loading={busy} onPress={findAgain} /> : null}

            <SectionTitle flush>Поля «{m.label}»</SectionTitle>
            {fields.map((f) => (
              <View key={f.key} style={{ marginTop: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                  <Text style={[styles.label, { color: c.textDim }]}>{f.label}</Text>
                  {corrected.has(`props.${f.key}`) ? <View style={[styles.dot, { backgroundColor: c.lime, borderColor: c.text }]} /> : null}
                </View>
                <FieldEditor f={f} value={card.props[f.key]} onChange={(v) => addCorrection(card.id, `props.${f.key}`, v)} />
              </View>
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 }}>
              <TextInput
                value={newField}
                onChangeText={setNewField}
                placeholder="Новое поле, например «Цена»"
                placeholderTextColor={c.textDim}
                style={[styles.input, { flex: 1, color: c.text, borderColor: c.border }]}
              />
              <IconButton
                icon="plus"
                onPress={() => {
                  if (newField.trim()) addTypeField(m.id, newField.trim());
                  setNewField('');
                }}
              />
            </View>
            <Text style={{ color: c.textDim, fontSize: 12, marginTop: 4 }}>Новое поле появится у всех карточек «{m.plural}».</Text>

            <TagEditor tags={card.tags} corrected={corrected.has('tags')} onChange={(t) => addCorrection(card.id, 'tags', t)} />

            <SectionTitle flush>Ещё</SectionTitle>
            <Switch icon="star" label="В избранном" on={!!card.favorite} onPress={setFav} />
            <Switch icon="eyeoff" label="Скрытая" sub="Не видна в Ленте, недавних и поиске" on={!!card.hidden} onPress={() => addCorrection(card.id, 'hidden', !card.hidden)} />
            <Text style={[styles.label, { color: c.textDim, marginTop: 14 }]}>Актуально до</Text>
            <FieldEditor f={{ dtype: 'date', label: 'Актуально до' }} value={card.expires_at} onChange={(v) => addCorrection(card.id, 'expires_at', typeof v === 'string' ? v.slice(0, 10) : null)} />
          </>
        ) : (
          <View style={{ marginTop: 10 }}>
            {card.date_start ? (
              <Row label="Когда" mark={corrected.has('date_start')}>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={[styles.big, { color: c.text }]}>{relativeDay(card.date_start)}</Text>
                  <Text style={{ color: c.textDim, fontSize: 14 }}>
                    {fullDate(card.date_start)}
                    {card.date_end ? ` — ${fullDate(card.date_end)}` : ''}
                  </Text>
                </View>
              </Row>
            ) : null}
            {card.with_whom ? (
              <Row label="С кем" mark={corrected.has('with_whom')}>
                <FieldValue f={{ dtype: 'person', label: 'С кем' }} value={card.with_whom} />
              </Row>
            ) : null}
            {placeData ? (
              <Row label="Где">
                {card.place_name ? <Text style={{ color: c.text, fontSize: 17, fontWeight: '700' }}>{card.place_name}</Text> : null}
                {card.address || card.props.city ? <Text style={{ color: c.textDim, fontSize: 15, marginTop: 2 }}>{[card.address, card.props.city].filter(Boolean).join(', ')}</Text> : null}
                {card.lat !== null && card.lon !== null ? (
                  <View style={{ marginTop: 10 }}>
                    <MiniMap lat={card.lat} lon={card.lon} color={c.text} />
                    <Button title="🧭 Маршрут" kind="ghost" style={{ marginTop: 4 }} onPress={() => openRoute(card.lat!, card.lon!)} />
                  </View>
                ) : null}
              </Row>
            ) : null}
            {filled.map((f) => (
              <Row key={f.key} label={f.label} mark={corrected.has(`props.${f.key}`)}>
                <FieldValue f={f} value={card.props[f.key]} onChange={(v) => addCorrection(card.id, `props.${f.key}`, v)} />
              </Row>
            ))}
            {card.expires_at && !expired ? (
              <Row label="Актуально до">
                <FieldValue f={{ dtype: 'date', label: 'Актуально до' }} value={card.expires_at} />
              </Row>
            ) : null}
            {card.tags.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 14 }}>
                {card.tags.map((t) => (
                  <View key={t} style={[styles.tag, { backgroundColor: c.surface }]}>
                    <Text style={{ color: c.text, fontWeight: '600', fontSize: 14 }}>#{t}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        )}

        {typeof card.props.about === 'string' && !edit ? (
          <>
            <SectionTitle flush>Об этом</SectionTitle>
            <Text style={{ color: c.text, lineHeight: 21, fontSize: 15 }}>{card.props.about}</Text>
            {typeof card.props.wiki_url === 'string' ? (
              <Text style={{ color: c.text, fontWeight: '700', textDecorationLine: 'underline', marginTop: 6 }} onPress={() => Linking.openURL(card.props.wiki_url as string)}>
                Открыть в Википедии
              </Text>
            ) : null}
          </>
        ) : null}

        {reminders.length ? (
          <>
            <SectionTitle flush>Напоминания</SectionTitle>
            {reminders.map((r) => {
              const past = new Date(r.fire_at) < new Date();
              return (
                <View key={r.id} style={[styles.reminder, { borderColor: c.border }]}>
                  <Icon name="bell" size={17} color={past ? c.textDim : c.text} />
                  <Text style={{ color: past ? c.textDim : c.text, flex: 1, fontSize: 15 }}>
                    {formatDateTime(r.fire_at)} {r.auto ? '· само' : ''}
                  </Text>
                  <IconButton icon="close" size={16} onPress={() => removeReminder(r.id)} />
                </View>
              );
            })}
          </>
        ) : null}

        {related.length && !edit ? (
          <>
            <SectionTitle flush>Связанное</SectionTitle>
            {related.map((r) => (
              <View key={r.card.id}>
                <Text style={{ color: c.textDim, fontSize: 12, fontWeight: '600', marginTop: 6 }}>{r.reason}</Text>
                <View style={{ marginHorizontal: -22 }}>
                  <CardRow card={r.card} swipe={false} onPress={() => nav.push({ name: 'card', id: r.card.id })} />
                </View>
              </View>
            ))}
          </>
        ) : null}

        {/* Оригинал: нажатие открывает его сообщение в чате */}
        {o ? (
          <Pressable onPress={openOriginal} style={({ pressed }) => [styles.original, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name={o.kind === 'photo' ? 'image' : o.kind === 'audio' ? 'mic' : o.url ? 'link' : 'note'} size={18} color={c.text} />
              <Text style={{ flex: 1, color: c.text, fontWeight: '700', fontSize: 15 }}>Оригинал</Text>
              <Text style={{ color: c.textDim, fontSize: 13 }}>{formatDateTime(o.captured_at)}</Text>
              <Icon name="chevron" size={16} color={c.textDim} />
            </View>
            <Text style={{ color: c.textDim, fontSize: 14, marginTop: 6 }} numberOfLines={showOriginal ? undefined : 2}>
              {o.note || o.text || (typeof card.props.transcript === 'string' ? `«${card.props.transcript}»` : null) || (typeof card.props.link_title === 'string' ? card.props.link_title : o.url) || (o.kind === 'photo' ? 'Фото' : 'Голосовое')}
            </Text>
            {showOriginal ? (
              <View style={{ marginTop: 8, gap: 8 }}>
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

        <View style={{ gap: 8, marginTop: 22 }}>
          <Button
            title="Переработать с ИИ"
            icon="spark"
            kind="secondary"
            onPress={() => nav.push({ name: 'chat', context: { ...chatCtx, hint: 'Что поправить в карточке?' } })}
          />
          <Button title={card.archived_at ? 'Вернуть из архива' : 'В архив'} icon={card.archived_at ? 'undo' : 'archive'} kind="secondary" onPress={toggleArchive} />
          <Button title="Удалить карточку" icon="trash" kind="danger" onPress={() => confirmDelete(card, close)} />
        </View>
      </View>
    </ScrollView>
  );

  return (
    <View style={{ flex: 1, backgroundColor: embedded ? c.surface : c.bg }}>
      {embedded ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 22, paddingRight: 8, gap: 6 }}>
          <Icon name={typeIconName(m)} size={15} color={c.textDim} />
          <Text style={{ flex: 1, color: c.textDim, fontWeight: '700', fontSize: 13 }}>{m.label}</Text>
          <IconButton icon={edit ? 'check' : 'edit'} onPress={() => setEdit(!edit)} />
          <IconButton icon="close" onPress={close} />
        </View>
      ) : (
        <Header
          title=""
          left={<IconButton icon="back" onPress={edit ? () => setEdit(false) : close} />}
          right={
            <>
              <Pressable onPress={setFav} hitSlop={8} style={styles.headBtn}>
                <StarIcon on={!!card.favorite} />
              </Pressable>
              {edit ? (
                <Pressable onPress={() => setEdit(false)} style={[styles.done, { backgroundColor: c.text }]}>
                  <Text style={{ color: c.bg, fontWeight: '700' }}>Готово</Text>
                </Pressable>
              ) : (
                <IconButton icon="edit" onPress={() => setEdit(true)} />
              )}
            </>
          }
        />
      )}
      {embedded ? body : <GestureDetector gesture={gesture}>{body}</GestureDetector>}
      {embedded || edit ? null : <ChatFab bottom={insets.bottom} onPress={() => nav.push({ name: 'chat', context: chatCtx })} />}
    </View>
  );
}

function StarIcon({ on }: { on: boolean }) {
  const c = useColors();
  if (!on) return <Icon name="star" size={22} color={c.text} />;
  return (
    <View>
      <Icon name="starfill" size={22} color={c.lime} stroke={0} />
      <View style={StyleSheet.absoluteFill}>
        <Icon name="star" size={22} color={c.text} />
      </View>
    </View>
  );
}

void Alert;
void hasTime;
void parseLocal;
void toLocalDateTime;
void pickDateTime;

const styles = StyleSheet.create({
  h1: { fontSize: 34, fontWeight: '900', letterSpacing: -1.2, lineHeight: 38, marginTop: 6, marginBottom: 6 },
  h1Input: { fontSize: 28, fontWeight: '900', letterSpacing: -1, borderBottomWidth: 1.5, paddingVertical: 6, marginTop: 2 },
  big: { fontSize: 19, fontWeight: '800', letterSpacing: -0.4 },
  banner: { padding: 14, borderRadius: 18, marginTop: 14 },
  row: { paddingVertical: 14, borderBottomWidth: 1 },
  label: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 22, borderRadius: 11, paddingHorizontal: 8, marginLeft: 6 },
  input: { borderBottomWidth: 1.5, paddingHorizontal: 0, paddingVertical: 8, fontSize: 17, minHeight: 44 },
  typeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, borderRadius: 17, borderWidth: 1, paddingHorizontal: 12 },
  tag: { height: 30, borderRadius: 15, paddingHorizontal: 12, justifyContent: 'center' },
  audio: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 26 },
  play: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  reminder: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, paddingVertical: 6, marginBottom: 6 },
  original: { padding: 14, borderRadius: 18, marginTop: 22 },
  origImg: { width: '100%', height: 240, borderRadius: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  track: { width: 46, height: 28, borderRadius: 14, borderWidth: 1.5, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10 },
  pullHint: { position: 'absolute', bottom: 14, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 14, height: 30, borderRadius: 15, justifyContent: 'center' },
  headBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  done: { height: 36, borderRadius: 18, paddingHorizontal: 16, justifyContent: 'center', marginLeft: 6 },
});
