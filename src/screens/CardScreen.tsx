import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addCorrection, aiHistory, archiveCard, correctedFields, getCard, relatedCards, setEnrichment, assembleCard, type Card } from '../cards';
import { notifyChange } from '../db';
import { errorMessage, log } from '../db/log';
import { CardRow, confirmDelete, Thumb } from '../components/CardRow';
import { Icon, typeIconName } from '../components/Icon';
import { TagEditor } from '../components/TagEditor';
import { MiniMap } from '../components/MiniMap';
import { Button, Chip, Header, IconButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { formatDate, formatDateTime, hasTime, parseLocal, toLocalDate, toLocalDateTime } from '../lib/dates';
import { useNav } from '../nav';
import { getOriginal } from '../originals';
import { enrich, retryCard } from '../pipeline';
import { addReminder, cancelAllFor, remindersFor, removeReminder, syncAutoReminders } from '../reminders';
import { typeMeta, useColors } from '../theme';
import { addTypeField, allTypes, removeTypeField, renameTypeField, type TypeField } from '../types';
import { useToast } from '../toast';
import { openRoute } from '../lib/route';
import { setOpenCard } from '../notify';

function pickDateTime(initial: Date, withTime: boolean, onPick: (d: Date, withTime: boolean) => void) {
  if (Platform.OS !== 'android') return;
  DateTimePickerAndroid.open({
    value: initial,
    mode: 'date',
    onChange: (ev, date) => {
      if (ev.type !== 'set' || !date) return;
      DateTimePickerAndroid.open({
        value: withTime ? initial : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 19, 0),
        mode: 'time',
        is24Hour: true,
        onChange: (ev2, time) => {
          if (ev2.type === 'set' && time) {
            onPick(new Date(date.getFullYear(), date.getMonth(), date.getDate(), time.getHours(), time.getMinutes()), true);
          } else {
            onPick(date, false);
          }
        },
      });
    },
  });
}
void DateTimePicker;

function Field({
  label,
  value,
  field,
  card,
  corrected,
  multiline,
  keyboard,
  placeholder,
}: {
  label: string;
  value: string | number | null | undefined;
  field: string;
  card: Card;
  corrected: Set<string>;
  multiline?: boolean;
  keyboard?: 'numeric';
  placeholder?: string;
}) {
  const c = useColors();
  const initial = value === null || value === undefined ? '' : String(value);
  const [text, setText] = useState(initial);
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : initial;
  return (
    <View style={styles.field}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={[styles.label, { color: c.textDim }]}>{label}</Text>
        {corrected.has(field) ? <View style={[styles.dot, { backgroundColor: c.lime, borderWidth: 1.5, borderColor: c.text }]} /> : null}
      </View>
      <TextInput
        value={shown}
        onFocus={() => {
          setText(initial);
          setFocused(true);
        }}
        onChangeText={setText}
        onBlur={() => {
          setFocused(false);
          if (text.trim() !== initial.trim()) {
            const v =
              field === 'tags'
                ? text.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 5)
                : keyboard === 'numeric'
                  ? text.trim() && isFinite(Number(text.trim())) ? Number(text.trim()) : null
                  : text.trim() || null;
            addCorrection(card.id, field, v);
          }
        }}
        multiline={multiline}
        keyboardType={keyboard === 'numeric' ? 'numeric' : 'default'}
        placeholder={placeholder ?? '—'}
        placeholderTextColor={c.textDim}
        style={[styles.input, { color: c.text, borderColor: focused ? c.line : c.border }]}
      />
    </View>
  );
}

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
      style={[styles.audio, { backgroundColor: c.surface }]}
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

function TypeFieldsEditor({ typeId, onDone }: { typeId: string; onDone: () => void }) {
  const c = useColors();
  const t = allTypes().find((x) => x.id === typeId);
  const [newLabel, setNewLabel] = useState('');
  if (!t) return null;
  return (
    <View style={[styles.banner, { backgroundColor: c.surface }]}>
      <Text style={{ color: c.text, fontWeight: '700' }}>Поля типа «{t.label}»</Text>
      <Text style={{ color: c.textDim, fontSize: 12, marginBottom: 8 }}>Изменения применятся ко всем карточкам этого типа. Значения у каждой карточки свои.</Text>
      {t.fields.map((f) => (
        <View key={f.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
          <TextInput
            defaultValue={f.label}
            onEndEditing={(e) => {
              const v = e.nativeEvent.text.trim();
              if (v && v !== f.label) renameTypeField(t.id, f.key, v);
            }}
            style={[styles.input, { flex: 1, color: c.text, borderColor: c.border, minHeight: 40, paddingVertical: 6 }]}
          />
          <IconButton label="✕" size={16} onPress={() => removeTypeField(t.id, f.key)} />
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <TextInput
          value={newLabel}
          onChangeText={setNewLabel}
          placeholder="Новое поле, например «Цена»"
          placeholderTextColor={c.textDim}
          style={[styles.input, { flex: 1, color: c.text, borderColor: c.border, minHeight: 40, paddingVertical: 6 }]}
        />
        <Button
          title="+"
          kind="secondary"
          onPress={() => {
            if (newLabel.trim()) addTypeField(t.id, newLabel.trim());
            setNewLabel('');
          }}
        />
      </View>
      <Button title="Готово" kind="ghost" onPress={onDone} style={{ marginTop: 4 }} />
    </View>
  );
}

function TypeFieldInput({ f, card, corrected }: { f: TypeField; card: Card; corrected: Set<string> }) {
  const c = useColors();
  const v = card.props[f.key];
  if (f.kind === 'enum' && f.options) {
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: c.textDim }]}>{f.label}</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {f.options.map((o) => (
            <Chip key={o.value} label={o.label} active={v === o.value} onPress={() => addCorrection(card.id, `props.${f.key}`, v === o.value ? null : o.value)} />
          ))}
          {corrected.has(`props.${f.key}`) ? <View style={[styles.dot, { backgroundColor: c.lime, borderWidth: 1.5, borderColor: c.text, alignSelf: 'center' }]} /> : null}
        </View>
      </View>
    );
  }
  return (
    <Field
      key={`${f.key}${String(v)}`}
      label={f.label}
      value={v as string | number | null | undefined}
      field={`props.${f.key}`}
      card={card}
      corrected={corrected}
      multiline={f.kind === 'longtext'}
      keyboard={f.kind === 'number' ? 'numeric' : undefined}
    />
  );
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
  const [showTech, setShowTech] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editType, setEditType] = useState(false);
  const [showPlace, setShowPlace] = useState(false);
  const close = onClose ?? nav.pop;
  useEffect(() => {
    setOpenCard(id);
    return () => setOpenCard(null);
  }, [id]);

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
  const types = allTypes();
  const hasPlaceData = card.lat !== null || !!card.place_name || !!card.address || !!card.props.city;
  const placeOpen = m.hasPlace || hasPlaceData || showPlace;

  const setDate = () => {
    const cur = parseLocal(card.date_start) ?? new Date();
    pickDateTime(cur, hasTime(card.date_start), (d, withTime) => {
      addCorrection(card.id, 'date_start', withTime ? toLocalDateTime(d) : toLocalDate(d));
      void syncAutoReminders(card.id);
    });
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

  const img = typeof card.props.image === 'string' ? card.props.image : null;

  return (
    <View style={{ flex: 1, backgroundColor: embedded ? c.surface : c.bg }}>
      {embedded ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 22, paddingRight: 8, gap: 6 }}>
          <Icon name={typeIconName(m)} size={15} color={c.textDim} />
          <Text style={{ flex: 1, color: c.textDim, fontWeight: '700', fontSize: 13 }}>{m.label}</Text>
          <IconButton label={card.archived_at ? '↩︎' : '🗄'} onPress={toggleArchive} />
          <IconButton label="✕" onPress={close} />
        </View>
      ) : (
        <Header
          title=""
          left={<IconButton label="←" onPress={close} />}
          right={
            <>
              <IconButton icon="chat" size={20} onPress={() => nav.push({ name: 'chat', context: { label: `${m.label} · ${card.title ?? 'без названия'}`, cardIds: [card.id] } })} />
              <IconButton label={card.archived_at ? '↩︎' : '🗄'} onPress={toggleArchive} />
            </>
          }
        />
      )}
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
        {img ? (
          <Pressable onPress={() => nav.push({ name: 'photo', cardId: card.id })}>
            <Image source={{ uri: img }} style={styles.hero} resizeMode="cover" />
          </Pressable>
        ) : null}
        <View style={{ paddingHorizontal: 22, paddingTop: 14 }}>
          {!img ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Thumb card={card} size={56} />
              <Chip label="Фото" icon="plus" onPress={() => nav.push({ name: 'photo', cardId: card.id })} />
            </View>
          ) : null}
          {!embedded ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 }}>
              <Icon name={typeIconName(m)} size={15} color={c.textDim} />
              <Text style={{ color: c.textDim, fontWeight: '700', fontSize: 13 }}>{m.label}</Text>
            </View>
          ) : null}
          <Text style={[styles.h1, { color: c.text }]}>{card.title || 'Без названия'}</Text>
          {card.summary ? <Text style={{ color: c.textDim, fontSize: 15 }}>{card.summary}</Text> : null}
          {Array.isArray(card.props.instructions) && card.props.instructions.length ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
              <View style={[styles.limeDot, { backgroundColor: c.lime, borderColor: c.text }]} />
              <Text style={{ color: c.text, fontSize: 13, fontWeight: '600', flex: 1 }}>{(card.props.instructions as string[]).join(' · ')}</Text>
            </View>
          ) : null}
          {card.archived_at ? <Text style={{ color: c.textDim, marginTop: 6, fontWeight: '600' }}>В архиве с {formatDateTime(card.archived_at)}</Text> : null}

          {card.state === 'pending' ? (
            <View style={[styles.banner, { backgroundColor: c.surface }]}>
              <Text style={{ color: c.text }}>ИИ разбирает запись…{card.error ? `\nПоследняя ошибка: ${card.error}` : ''}</Text>
              {card.error ? <Button title="↻ Повторить сейчас" kind="secondary" style={{ marginTop: 8 }} onPress={() => retryCard(card.id)} /> : null}
            </View>
          ) : null}
          {card.state === 'error' ? (
            <View style={[styles.banner, { backgroundColor: c.surface }]}>
              <Text style={{ color: c.danger, marginBottom: 8 }}>{card.error}</Text>
              <Button title="↻ Повторить" onPress={() => retryCard(card.id)} />
            </View>
          ) : null}
          {typeof card.props.clarify === 'string' && card.state === 'ready' ? (
            <View style={[styles.banner, { backgroundColor: c.surface }]}>
              <Text style={{ color: c.text, fontWeight: '600' }}>{card.props.clarify}</Text>
              <Text style={{ color: c.textDim, fontSize: 12, marginTop: 4 }}>Поправь поля ниже, если ИИ ошибся.</Text>
            </View>
          ) : null}

          <SectionTitle flush>Тип</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {types.map((t) => (
              <Chip key={t.id} icon={typeIconName(t)} label={t.label} active={card.type === t.id} onPress={() => t.id !== card.type && addCorrection(card.id, 'type', t.id)} />
            ))}
            {corrected.has('type') ? <View style={[styles.dot, { backgroundColor: c.lime, borderWidth: 1.5, borderColor: c.text, alignSelf: 'center' }]} /> : null}
          </View>

          <Field key={`title${card.title}`} label="Название" value={card.title} field="title" card={card} corrected={corrected} />
          <Field key={`sum${card.summary}`} label="Коротко" value={card.summary} field="summary" card={card} corrected={corrected} multiline />

          <View style={styles.field}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[styles.label, { color: c.textDim }]}>Дата</Text>
              {corrected.has('date_start') ? <View style={[styles.dot, { backgroundColor: c.lime, borderWidth: 1.5, borderColor: c.text }]} /> : null}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={setDate} style={[styles.input, { flex: 1, borderColor: c.border, justifyContent: 'center' }]}>
                <Text style={{ color: card.date_start ? c.text : c.textDim, fontSize: 16 }}>{card.date_start ? formatDate(card.date_start) : 'Выбрать дату'}</Text>
              </Pressable>
              {card.date_start ? (
                <IconButton
                  icon="close"
                  onPress={() => {
                    addCorrection(card.id, 'date_start', null);
                    void syncAutoReminders(card.id);
                  }}
                />
              ) : null}
            </View>
          </View>

          <Field key={`w${card.with_whom}`} label="С кем" value={card.with_whom} field="with_whom" card={card} corrected={corrected} />

          {placeOpen ? (
            <>
              <SectionTitle flush>Место</SectionTitle>
              <Field key={`pn${card.place_name}`} label="Название места" value={card.place_name} field="place_name" card={card} corrected={corrected} />
              <Field key={`ad${card.address}`} label="Адрес" value={card.address} field="address" card={card} corrected={corrected} />
              <Field key={`ci${card.props.city}`} label="Город" value={card.props.city as string} field="props.city" card={card} corrected={corrected} />
              <Button title="📍 Указать на карте" kind="secondary" style={{ marginTop: 10 }} onPress={() => nav.push({ name: 'pickLocation', cardId: card.id })} />
              {card.lat !== null && card.lon !== null ? (
                <View style={{ marginTop: 10 }}>
                  <MiniMap lat={card.lat} lon={card.lon} color={c.text} />
                  <Button title="🧭 Маршрут в Google Maps" kind="ghost" style={{ marginTop: 4 }} onPress={() => openRoute(card.lat!, card.lon!)} />
                </View>
              ) : (
                <Text style={{ color: c.textDim, marginTop: 8 }}>Точка на карте не найдена. Укажи её вручную или уточни адрес.</Text>
              )}
            </>
          ) : (
            <Button title="+ Добавить место" kind="ghost" style={{ marginTop: 8 }} onPress={() => setShowPlace(true)} />
          )}

          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 18 }}>
            <Text style={[styles.sectionInline, { color: c.textDim, flex: 1 }]}>Поля типа «{m.label}»</Text>
            <Pressable onPress={() => setEditType(!editType)} hitSlop={8}>
              <Text style={{ color: c.text, fontWeight: '700' }}>{editType ? 'Закрыть' : 'Изменить поля'}</Text>
            </Pressable>
          </View>
          {editType ? <TypeFieldsEditor typeId={m.id} onDone={() => setEditType(false)} /> : null}
          {m.fields.map((f) => (
            <TypeFieldInput key={f.key} f={f} card={card} corrected={corrected} />
          ))}
          {!m.fields.length && !editType ? <Text style={{ color: c.textDim, marginTop: 6 }}>Своих полей нет.</Text> : null}

          <TagEditor tags={card.tags} corrected={corrected.has('tags')} onChange={(t) => addCorrection(card.id, 'tags', t)} />

          {typeof card.props.about === 'string' ? (
            <>
              <SectionTitle flush>Об объекте</SectionTitle>
              <Text style={{ color: c.text, lineHeight: 20 }}>{card.props.about}</Text>
              {typeof card.props.wiki_url === 'string' ? (
                <Text style={{ color: c.text, fontWeight: '700', textDecorationLine: 'underline', marginTop: 6 }} onPress={() => Linking.openURL(card.props.wiki_url as string)}>
                  Открыть в Википедии
                </Text>
              ) : null}
            </>
          ) : null}
          {card.type === 'film' || card.type === 'book' || placeOpen ? (
            <Button title={busy ? 'Ищу…' : 'Не тот объект? Найти заново'} kind="ghost" loading={busy} onPress={findAgain} style={{ marginTop: 6 }} />
          ) : null}

          <SectionTitle flush>Напоминания</SectionTitle>
          {reminders.map((r) => (
            <View key={r.id} style={[styles.reminder, { borderColor: c.border }]}>
              <Icon name="bell" size={17} color={new Date(r.fire_at) < new Date() ? c.textDim : c.text} />
              <Text style={{ color: new Date(r.fire_at) < new Date() ? c.textDim : c.text, flex: 1, fontSize: 15 }}>
                {formatDateTime(r.fire_at)} {r.auto ? '· авто' : ''}
              </Text>
              <IconButton label="✕" size={16} onPress={() => removeReminder(r.id)} />
            </View>
          ))}
          <Button
            title="+ Напомнить"
            kind="secondary"
            onPress={() => {
              const base = new Date(Date.now() + 3600_000);
              pickDateTime(base, true, (d) => {
                void addReminder(card.id, d).then(() => toast({ text: `Напомню ${formatDateTime(d.toISOString())}` }));
              });
            }}
          />

          {related.length ? (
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

          <SectionTitle flush>Оригинал</SectionTitle>
          {o ? (
            <View style={[styles.original, { backgroundColor: c.surface }]}>
              <Text style={{ color: c.textDim, fontSize: 12, marginBottom: 6 }}>
                Сохранено {formatDateTime(o.captured_at)}
                {o.source_app ? ` · из ${o.source_app}` : ''}
              </Text>
              {o.url ? (
                <Pressable onPress={() => Linking.openURL(o.url!)} style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
                  <Icon name="link" size={17} />
                  <Text style={{ color: c.text, fontWeight: '600', textDecorationLine: 'underline', flex: 1 }} numberOfLines={3}>
                    {typeof card.props.link_title === 'string' ? card.props.link_title : o.url}
                  </Text>
                </Pressable>
              ) : null}
              {o.text ? <Text style={{ color: c.text, marginBottom: 6 }}>{o.text}</Text> : null}
              {o.kind === 'photo' && o.file_path && o.file_path !== img ? <Image source={{ uri: o.file_path }} style={styles.origImg} resizeMode="contain" /> : null}
              {o.kind === 'audio' && o.file_path ? <AudioOriginal uri={o.file_path} label="Голосовое" /> : null}
              {typeof card.props.transcript === 'string' ? <Text style={{ color: c.textDim, fontStyle: 'italic', marginTop: 6 }}>«{card.props.transcript}»</Text> : null}
              {o.note ? <Text style={{ color: c.text, marginTop: 6, fontWeight: '600' }}>«{o.note}»</Text> : null}
              {o.note_audio_path ? (
                <View style={{ marginTop: 6 }}>
                  <AudioOriginal uri={o.note_audio_path} label="Фраза голосом" />
                </View>
              ) : null}
            </View>
          ) : (
            <Text style={{ color: c.danger }}>Оригинал не найден</Text>
          )}

          <View style={{ gap: 8, marginTop: 20 }}>
            <Button title="Переобработать (ИИ)" icon="refresh" kind="secondary" onPress={() => retryCard(card.id)} />
            <Button title={showTech ? 'Скрыть ответ ИИ' : 'Показать ответ ИИ'} kind="ghost" onPress={() => setShowTech(!showTech)} />
            {showTech ? (
              <Text selectable style={{ color: c.textDim, fontFamily: 'monospace', fontSize: 11 }}>
                {aiHistory(card.original_id)
                  .slice(0, 3)
                  .map((h) => `${formatDateTime(h.created_at)} · ${h.model} · ${h.skill_id} v${h.skill_version}\n${JSON.stringify(JSON.parse(h.raw_json), null, 1)}`)
                  .join('\n\n') || 'Ответов ИИ пока нет'}
              </Text>
            ) : null}
            <Button title="Удалить карточку" icon="trash" kind="danger" onPress={() => confirmDelete(card, close)} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { width: '100%', height: 260 },
  h1: { fontSize: 34, fontWeight: '900', letterSpacing: -1.2, lineHeight: 38, marginTop: 6, marginBottom: 6 },
  banner: { padding: 14, borderRadius: 18, marginTop: 14 },
  field: { marginTop: 14 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 2 },
  sectionInline: { fontSize: 13, fontWeight: '700' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  limeDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  input: { borderBottomWidth: 1.5, paddingHorizontal: 0, paddingVertical: 8, fontSize: 17, minHeight: 44 },
  audio: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 26 },
  play: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  reminder: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, paddingVertical: 6, marginBottom: 6 },
  original: { padding: 14, borderRadius: 18 },
  origImg: { width: '100%', height: 260, borderRadius: 12 },
});
