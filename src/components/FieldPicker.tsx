// «+ Поле»: поиск по словарю полей с синонимами, а если ничего не подошло — новое поле с выбором типа данных.
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { allFields, DATA_TYPES, ensureField, setFieldDisplay, type DataType, type FieldDef } from '../fields';
import { useColors } from '../theme';
import { Icon, type IconName } from './Icon';
import { Sheet } from './Sheet';
import { Text, TextInput } from './Text';

export const DTYPE_ICON: Record<DataType, IconName> = {
  string: 'lines',
  text: 'text',
  number: 'hash',
  bool: 'toggle',
  rating: 'star',
  money: 'money',
  date: 'cal',
  period: 'event',
  duration: 'clock',
  place: 'place',
  link: 'link',
  person: 'person',
  one_of: 'radio',
  many_of: 'checkbox',
  checklist: 'checklist',
  card_link: 'link',
  file: 'image',
};

/** Типы, которые можно выбрать для нового поля (связь с карточкой и файл пока не открыты). */
const PICKABLE: DataType[] = ['string', 'text', 'number', 'bool', 'rating', 'money', 'date', 'period', 'duration', 'place', 'link', 'person', 'one_of', 'many_of', 'checklist'];
const SHORT: Partial<Record<DataType, string>> = { one_of: 'Один из\nсписка', many_of: 'Несколько' };

/** Общие поля карточки, которые не из словаря, но их тоже можно «добавить», если они пустые. */
export type SystemField = 'date' | 'with_whom' | 'place';
const SYSTEM: { id: SystemField; label: string; icon: IconName; sub: string; words: string[] }[] = [
  { id: 'date', label: 'Когда', icon: 'cal', sub: 'Дата и время', words: ['когда', 'дата', 'время', 'день'] },
  { id: 'with_whom', label: 'С кем', icon: 'person', sub: 'Люди', words: ['с кем', 'кто', 'люди', 'человек', 'друзья'] },
  { id: 'place', label: 'Где', icon: 'place', sub: 'Место на карте', words: ['где', 'место', 'адрес', 'карта'] },
];

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е');

function matches(f: FieldDef, q: string): boolean {
  if (!q) return true;
  return [f.label, f.id, ...(f.synonyms ?? [])].some((w) => norm(w).includes(q));
}

function subOf(f: FieldDef): string {
  const t = DATA_TYPES[f.dtype];
  const disp = f.display ? t.displays.find((d) => d.id === f.display)?.label : null;
  const extra = f.synonyms?.filter((s) => norm(s) !== norm(f.label)).slice(0, 2).join(', ');
  return [t.label, disp?.toLowerCase(), extra].filter(Boolean).join(' · ');
}

export function FieldPicker({
  visible,
  onClose,
  exclude,
  systemFree,
  onPick,
  onPickSystem,
}: {
  visible: boolean;
  onClose: () => void;
  /** id полей, которые уже есть у категории */
  exclude: string[];
  /** пустые общие поля, которые можно показать */
  systemFree: SystemField[];
  onPick: (fieldId: string) => void;
  onPickSystem: (f: SystemField) => void;
}) {
  const c = useColors();
  const [step, setStep] = useState<'search' | 'new'>('search');
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [dtype, setDtype] = useState<DataType>('string');
  const [display, setDisplay] = useState<string | null>(null);
  useEffect(() => {
    if (visible) {
      setStep('search');
      setQ('');
    }
  }, [visible]);

  const nq = norm(q);
  const found = useMemo(() => allFields().filter((f) => !exclude.includes(f.id) && matches(f, nq)).slice(0, nq ? 12 : 8), [nq, exclude, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const sys = SYSTEM.filter((s) => systemFree.includes(s.id) && (!nq || s.words.some((w) => w.includes(nq) || nq.includes(w)) || norm(s.label).includes(nq)));

  const startNew = () => {
    setName(q.trim() ? q.trim().charAt(0).toUpperCase() + q.trim().slice(1) : '');
    setDtype(/оценк|рейтинг/.test(nq) ? 'rating' : /цен|стоим|бюджет/.test(nq) ? 'money' : /дат|когда/.test(nq) ? 'date' : 'string');
    setDisplay(null);
    setStep('new');
  };

  const create = () => {
    if (!name.trim()) return;
    const id = ensureField({ label: name.trim(), dtype });
    if (display) setFieldDisplay(id, display);
    onPick(id);
    onClose();
  };

  const displays = DATA_TYPES[dtype].displays;

  return (
    <Sheet visible={visible} onClose={onClose} title={step === 'search' ? 'Добавить поле' : 'Новое поле'}>
      {step === 'search' ? (
        <>
          <View style={[styles.search, { backgroundColor: c.surface }]}>
            <Icon name="search" size={18} color={c.textDim} />
            <TextInput
              value={q}
              onChangeText={setQ}
              autoFocus
              placeholder="Например, оценка или цена"
              placeholderTextColor={c.textDim}
              style={{ flex: 1, fontSize: 16, color: c.text, paddingVertical: 8 }}
            />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ marginTop: 6 }}>
            {sys.map((s) => (
              <Row key={s.id} icon={s.icon} title={s.label} sub={s.sub} onPress={() => { onPickSystem(s.id); onClose(); }} />
            ))}
            {found.map((f) => (
              <Row key={f.id} icon={DTYPE_ICON[f.dtype]} title={f.label} sub={subOf(f)} onPress={() => { onPick(f.id); onClose(); }} />
            ))}
            <Pressable onPress={startNew} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
              <View style={[styles.rowIcon, { backgroundColor: c.text }]}>
                <Icon name="plus" size={18} stroke={2.4} color={c.lime} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>{q.trim() ? `Новое поле «${q.trim()}»` : 'Новое поле'}</Text>
                <Text style={{ color: c.textDim, fontSize: 13 }}>сам выберешь тип данных</Text>
              </View>
            </Pressable>
          </ScrollView>
        </>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled">
          <View style={[styles.search, { backgroundColor: c.surface, paddingLeft: 16 }]}>
            <TextInput
              value={name}
              onChangeText={setName}
              autoFocus={!name}
              placeholder="Название поля"
              placeholderTextColor={c.textDim}
              style={{ flex: 1, fontSize: 16, color: c.text, paddingVertical: 8 }}
            />
          </View>
          <Text style={[styles.cap, { color: c.textDim }]}>Тип данных</Text>
          <View style={styles.grid}>
            {PICKABLE.map((d) => {
              const on = d === dtype;
              return (
                <Pressable
                  key={d}
                  onPress={() => {
                    setDtype(d);
                    setDisplay(null);
                  }}
                  style={[styles.cell, { backgroundColor: on ? c.text : c.surface }]}
                >
                  <Icon name={DTYPE_ICON[d]} size={18} color={on ? c.lime : c.text} />
                  <Text style={{ color: on ? c.bg : c.text, fontSize: 12, fontWeight: '600', textAlign: 'center' }} numberOfLines={2}>
                    {SHORT[d] ?? DATA_TYPES[d].label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {displays.length > 1 ? (
            <>
              <Text style={[styles.cap, { color: c.textDim }]}>Как показывать</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {displays.map((d, i) => {
                  const on = (display ?? displays[0].id) === d.id;
                  void i;
                  return (
                    <Pressable key={d.id} onPress={() => setDisplay(d.id)} style={[styles.chip, on ? { backgroundColor: c.text, borderColor: c.text } : { borderColor: c.border }]}>
                      <Text style={{ color: on ? c.bg : c.text, fontWeight: '600', fontSize: 14 }}>{d.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}
          <Pressable onPress={create} disabled={!name.trim()} style={({ pressed }) => [styles.add, { backgroundColor: c.text, opacity: !name.trim() ? 0.4 : pressed ? 0.8 : 1 }]}>
            <Text style={{ color: c.bg, fontSize: 16, fontWeight: '700' }}>Добавить поле</Text>
          </Pressable>
          <Pressable onPress={() => setStep('search')} style={{ alignSelf: 'center', padding: 12 }}>
            <Text style={{ color: c.textDim, fontWeight: '600' }}>Назад к поиску</Text>
          </Pressable>
        </ScrollView>
      )}
    </Sheet>
  );
}

function Row({ icon, title, sub, onPress }: { icon: IconName; title: string; sub: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, { borderBottomColor: c.border, borderBottomWidth: 1, opacity: pressed ? 0.6 : 1 }]}>
      <View style={[styles.rowIcon, { backgroundColor: c.surface }]}>
        <Icon name={icon} size={18} color={c.text} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 16, fontWeight: '700' }}>{title}</Text>
        <Text style={{ color: c.textDim, fontSize: 13 }} numberOfLines={1}>
          {sub}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  search: { height: 50, borderRadius: 25, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  cap: { fontSize: 13, fontWeight: '600', marginTop: 18, marginBottom: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { width: '31.5%', height: 64, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4 },
  chip: { height: 36, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, justifyContent: 'center' },
  add: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginTop: 22 },
});
