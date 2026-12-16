import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useState } from 'react';
import { Alert, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addCorrection, aiHistory, archiveCard, correctedFields, deleteCard, getCard, setEnrichment, assembleCard, type Card } from '../cards';
import { notifyChange } from '../db';
import { errorMessage, log } from '../db/log';
import { Thumb } from '../components/CardRow';
import { MiniMap } from '../components/MiniMap';
import { Button, Chip, Header, IconButton, SectionTitle } from '../components/ui';
import { useLive } from '../hooks';
import { formatDate, formatDateTime, hasTime, parseLocal, toLocalDate, toLocalDateTime } from '../lib/dates';
import { useNav } from '../nav';
import { getOriginal } from '../originals';
import { enrich, retryCard } from '../pipeline';
import { addReminder, cancelAllFor, remindersFor, removeReminder, syncAutoReminders } from '../reminders';
import { CARD_TYPES, TYPE_META, typeMeta, useColors, type CardType } from '../theme';
import { useToast } from '../toast';
import { openRoute } from './MapScreen';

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
        {corrected.has(field) ? <View style={[styles.dot, { backgroundColor: c.dot }]} /> : null}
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
        style={[styles.input, { color: c.text, borderColor: focused ? c.accent : c.border, backgroundColor: c.surface }]}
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
      style={[styles.audio, { backgroundColor: c.surfaceAlt }]}
    >
      <Text style={{ fontSize: 22 }}>{st.playing ? '⏸' : '▶️'}</Text>
      <Text style={{ color: c.text }}>
        {label} {st.duration ? `· ${Math.round(st.duration)} с` : ''}
      </Text>
    </Pressable>
  );
}

export function CardScreen({ id }: { id: string }) {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const card = useLive(() => getCard(id), [id]);
  const corrected = useLive(() => correctedFields(id), [id]) ?? new Set<string>();
  const reminders = useLive(() => remindersFor(id), [id]) ?? [];
  const [showTech, setShowTech] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!card) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Header title="Карточка" left={<IconButton label="←" onPress={nav.pop} />} />
        <Text style={{ color: c.textDim, padding: 20 }}>Карточка не найдена.</Text>
      </View>
    );
  }
  const o = getOriginal(card.original_id);
  const m = typeMeta(card.type);
  const k = card.type ?? 'note';

  const setType = (t: CardType) => {
    if (t === card.type) return;
    addCorrection(card.id, 'type', t);
  };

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

  const img = typeof card.props.image === 'string' ? card.props.image : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header
        title={m.label}
        left={<IconButton label="←" onPress={nav.pop} />}
        right={
          <IconButton
            label={card.archived_at ? '↩︎' : '🗄'}
            onPress={() => {
              archiveCard(card.id, !card.archived_at);
              if (!card.archived_at) {
                void cancelAllFor(card.id);
                toast({ text: 'В архиве', action: { label: 'Вернуть', run: () => archiveCard(card.id, false) } });
                nav.pop();
              } else {
                void syncAutoReminders(card.id);
                toast({ text: 'Вернул из архива' });
              }
            }}
          />
        }
      />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled">
        {img ? <Image source={{ uri: img }} style={styles.hero} resizeMode="cover" /> : null}
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          {!img ? <Thumb card={card} size={56} /> : null}
          <Text style={[styles.h1, { color: c.text }]}>{card.title || 'Без названия'}</Text>
          {card.summary ? <Text style={{ color: c.textDim, fontSize: 15 }}>{card.summary}</Text> : null}
          {card.archived_at ? <Text style={{ color: c.warn, marginTop: 6 }}>🗄 В архиве с {formatDateTime(card.archived_at)}</Text> : null}

          {card.state === 'pending' ? (
            <View style={[styles.banner, { backgroundColor: c.surfaceAlt }]}>
              <Text style={{ color: c.text }}>⏳ ИИ разбирает запись…{card.error ? `\nПоследняя ошибка: ${card.error}` : ''}</Text>
            </View>
          ) : null}
          {card.state === 'error' ? (
            <View style={[styles.banner, { backgroundColor: c.surfaceAlt }]}>
              <Text style={{ color: c.danger, marginBottom: 8 }}>⚠️ {card.error}</Text>
              <Button title="Повторить" onPress={() => retryCard(card.id)} />
            </View>
          ) : null}
          {typeof card.props.clarify === 'string' && card.state === 'ready' ? (
            <View style={[styles.banner, { backgroundColor: c.surfaceAlt }]}>
              <Text style={{ color: c.text }}>🤔 {card.props.clarify}</Text>
              <Text style={{ color: c.textDim, fontSize: 12, marginTop: 4 }}>Поправь поля ниже, если ИИ ошибся.</Text>
            </View>
          ) : null}

          <SectionTitle>Тип</SectionTitle>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {CARD_TYPES.map((t) => (
              <Chip key={t} label={`${TYPE_META[t].icon} ${TYPE_META[t].label}`} color={TYPE_META[t].color} active={card.type === t} onPress={() => setType(t)} />
            ))}
            {corrected.has('type') ? <View style={[styles.dot, { backgroundColor: c.dot, alignSelf: 'center' }]} /> : null}
          </View>

          <Field key={`title${card.title}`} label="Название" value={card.title} field="title" card={card} corrected={corrected} />
          <Field key={`sum${card.summary}`} label="Коротко" value={card.summary} field="summary" card={card} corrected={corrected} multiline />

          <View style={styles.field}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={[styles.label, { color: c.textDim }]}>Дата</Text>
              {corrected.has('date_start') ? <View style={[styles.dot, { backgroundColor: c.dot }]} /> : null}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={setDate} style={[styles.input, { flex: 1, borderColor: c.border, backgroundColor: c.surface, justifyContent: 'center' }]}>
                <Text style={{ color: card.date_start ? c.text : c.textDim, fontSize: 16 }}>{card.date_start ? formatDate(card.date_start) : 'Выбрать дату'}</Text>
              </Pressable>
              {card.date_start ? (
                <Button
                  title="✕"
                  kind="secondary"
                  onPress={() => {
                    addCorrection(card.id, 'date_start', null);
                    void syncAutoReminders(card.id);
                  }}
                />
              ) : null}
            </View>
          </View>

          <Field key={`w${card.with_whom}`} label="С кем" value={card.with_whom} field="with_whom" card={card} corrected={corrected} />

          {k === 'place' || k === 'event' ? (
            <>
              <Field key={`pn${card.place_name}`} label={k === 'event' ? 'Площадка' : 'Место'} value={card.place_name} field="place_name" card={card} corrected={corrected} />
              <Field key={`ad${card.address}`} label="Адрес" value={card.address} field="address" card={card} corrected={corrected} />
              <Field key={`ci${card.props.city}`} label="Город" value={card.props.city as string} field="props.city" card={card} corrected={corrected} />
              {k === 'place' ? <Field key={`ca${card.props.category}`} label="Категория" value={card.props.category as string} field="props.category" card={card} corrected={corrected} /> : null}
              {k === 'event' ? <Field key={`pr${card.props.price}`} label="Цена" value={card.props.price as string} field="props.price" card={card} corrected={corrected} /> : null}
              {card.lat !== null && card.lon !== null ? (
                <View style={{ marginTop: 12 }}>
                  <MiniMap lat={card.lat} lon={card.lon} color={m.color} />
                  <Button title="🧭 Маршрут в Google Maps" kind="secondary" style={{ marginTop: 8 }} onPress={() => openRoute(card.lat!, card.lon!)} />
                </View>
              ) : (
                <Text style={{ color: c.textDim, marginTop: 8 }}>Координаты не найдены. Уточни адрес и нажми «Найти заново».</Text>
              )}
            </>
          ) : null}
          {k === 'film' ? (
            <>
              <Field key={`y${card.props.year}`} label="Год" value={card.props.year as number} field="props.year" card={card} corrected={corrected} keyboard="numeric" />
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <Chip label="Фильм" active={card.props.film_kind !== 'series'} onPress={() => addCorrection(card.id, 'props.film_kind', 'film')} />
                <Chip label="Сериал" active={card.props.film_kind === 'series'} onPress={() => addCorrection(card.id, 'props.film_kind', 'series')} />
              </View>
            </>
          ) : null}
          {k === 'book' ? (
            <>
              <Field key={`au${card.props.author}`} label="Автор" value={card.props.author as string} field="props.author" card={card} corrected={corrected} />
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <Chip label="Книга" active={card.props.book_kind !== 'article'} onPress={() => addCorrection(card.id, 'props.book_kind', 'book')} />
                <Chip label="Статья" active={card.props.book_kind === 'article'} onPress={() => addCorrection(card.id, 'props.book_kind', 'article')} />
              </View>
            </>
          ) : null}
          {k === 'note' ? (
            <Field key={`nt${card.props.note_text}`} label="Текст" value={card.props.note_text as string} field="props.note_text" card={card} corrected={corrected} multiline />
          ) : null}
          <Field key={`tg${card.tags.join(',')}`} label="Теги" value={card.tags.join(', ')} field="tags" card={card} corrected={corrected} placeholder="через запятую" />

          {typeof card.props.about === 'string' ? (
            <>
              <SectionTitle>Об объекте</SectionTitle>
              <Text style={{ color: c.text, lineHeight: 20 }}>{card.props.about}</Text>
              {typeof card.props.wiki_url === 'string' ? (
                <Text style={{ color: c.accent, marginTop: 6 }} onPress={() => Linking.openURL(card.props.wiki_url as string)}>
                  Открыть в Википедии
                </Text>
              ) : null}
            </>
          ) : null}
          {k === 'film' || k === 'book' || k === 'place' || k === 'event' ? (
            <Button title={busy ? 'Ищу…' : 'Не тот объект? Найти заново'} kind="ghost" loading={busy} onPress={findAgain} style={{ marginTop: 6 }} />
          ) : null}

          <SectionTitle>Напоминания</SectionTitle>
          {reminders.map((r) => (
            <View key={r.id} style={[styles.reminder, { borderColor: c.border }]}>
              <Text style={{ color: new Date(r.fire_at) < new Date() ? c.textDim : c.text, flex: 1 }}>
                🔔 {formatDateTime(r.fire_at)} {r.auto ? '(авто)' : ''}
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

          <SectionTitle>Оригинал</SectionTitle>
          {o ? (
            <View style={[styles.original, { backgroundColor: c.surface, borderColor: c.border }]}>
              <Text style={{ color: c.textDim, fontSize: 12, marginBottom: 6 }}>
                Сохранено {formatDateTime(o.captured_at)}
                {o.source_app ? ` · из ${o.source_app}` : ''}
              </Text>
              {o.url ? (
                <Text style={{ color: c.accent, marginBottom: 6 }} onPress={() => Linking.openURL(o.url!)} numberOfLines={3}>
                  🔗 {typeof card.props.link_title === 'string' ? card.props.link_title : o.url}
                </Text>
              ) : null}
              {o.text ? <Text style={{ color: c.text, marginBottom: 6 }}>{o.text}</Text> : null}
              {o.kind === 'photo' && o.file_path && o.file_path !== img ? <Image source={{ uri: o.file_path }} style={styles.origImg} resizeMode="contain" /> : null}
              {o.kind === 'audio' && o.file_path ? <AudioOriginal uri={o.file_path} label="Голосовое" /> : null}
              {typeof card.props.transcript === 'string' ? <Text style={{ color: c.textDim, fontStyle: 'italic', marginTop: 6 }}>«{card.props.transcript}»</Text> : null}
              {o.note ? <Text style={{ color: c.text, marginTop: 6 }}>💬 {o.note}</Text> : null}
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
            <Button title="Разобрать заново (ИИ)" kind="secondary" onPress={() => retryCard(card.id)} />
            <Button title={showTech ? 'Скрыть ответ ИИ' : 'Показать ответ ИИ'} kind="ghost" onPress={() => setShowTech(!showTech)} />
            {showTech ? (
              <Text selectable style={{ color: c.textDim, fontFamily: 'monospace', fontSize: 11 }}>
                {aiHistory(card.id)
                  .slice(0, 3)
                  .map((h) => `${formatDateTime(h.created_at)} · ${h.model} · ${h.skill_id} v${h.skill_version}\n${JSON.stringify(JSON.parse(h.raw_json), null, 1)}`)
                  .join('\n\n') || 'Ответов ИИ пока нет'}
              </Text>
            ) : null}
            <Button
              title="Удалить карточку"
              kind="danger"
              onPress={() =>
                Alert.alert('Удалить карточку?', 'Оригинал останется в папке приложения, но карточка пропадёт.', [
                  { text: 'Отмена', style: 'cancel' },
                  {
                    text: 'Удалить',
                    style: 'destructive',
                    onPress: () => {
                      void cancelAllFor(card.id).then(() => {
                        deleteCard(card.id);
                        nav.pop();
                      });
                    },
                  },
                ])
              }
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { width: '100%', height: 220 },
  h1: { fontSize: 26, fontWeight: '700', marginTop: 8, marginBottom: 4 },
  banner: { padding: 12, borderRadius: 12, marginTop: 12 },
  field: { marginTop: 12 },
  label: { fontSize: 13, marginBottom: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 46 },
  audio: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12 },
  reminder: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 4, marginBottom: 6 },
  original: { padding: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  origImg: { width: '100%', height: 260, borderRadius: 8 },
});
