// «Настроить карточку»: структура всей категории — порядок полей (держи и тяни), вид каждого, «+ Поле», убрать поле.
// Тип данных следует из вида. Смена типа — только в трёх разрешённых группах, с итогом и «Отменить».
import { useRef, useState, type ReactNode } from 'react';
import { Alert, Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DTYPE_ICON } from '../components/FieldPicker';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { Text, TextInput } from '../components/Text';
import { IconButton } from '../components/ui';
import { db } from '../db';
import { conversionsFor, convertField, removedFields, similarFields, typeLabel, type Conversion } from '../fieldOps';
import { getField, type DataType } from '../fields';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { useColors } from '../theme';
import { useToast } from '../toast';
import { addTypeField, getType, moveTypeField, removeTypeField, renameTypeField, setTypeFieldDisplay, typeFields, type ResolvedField } from '../types';
import { displayInfo, displaysOf, TYPE_IDS } from '../values';

/** Типы, которые можно выбрать для нового поля (связь с карточкой и файл пока не открыты). */
const PICKABLE: DataType[] = TYPE_IDS.filter((t) => t !== 'card_link' && t !== 'file');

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

export function CardSetupScreen({ typeId }: { typeId: string }) {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const t = useLive(() => getType(typeId), [typeId]);
  const count = useLive(() => db().getFirstSync<{ n: number }>('SELECT COUNT(*) n FROM cards WHERE type = ? AND trashed_at IS NULL', typeId)?.n ?? 0, [typeId]) ?? 0;
  const removed = useLive(() => removedFields(typeId), [typeId]) ?? [];
  const [sel, setSel] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [typeChange, setTypeChange] = useState(false);
  const [question, setQuestion] = useState<Conversion | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [newType, setNewType] = useState<DataType | null>(null);
  if (!t) return null;
  const fields = typeFields(t);
  const f = fields.find((x) => x.key === sel) ?? null;

  const runConvert = (conv: Conversion, answer: string | null) => {
    if (!f) return;
    try {
      const r = convertField(typeId, f.key, conv, answer);
      setTypeChange(false);
      setQuestion(null);
      setSel(null);
      toast({
        text: r.total ? `«${f.label}» теперь ${typeLabel(conv.to).toLowerCase()}: переведено ${r.done} из ${r.total}${r.unclear ? `, ${r.unclear} не понял (остались текстом с пометкой)` : ''}` : `«${f.label}» теперь ${typeLabel(conv.to).toLowerCase()}`,
        undo: { run: r.undo, seconds: 8 },
      });
    } catch (e) {
      toast({ text: `Не получилось: ${String(e)}` });
    }
  };
  const remove = (x: ResolvedField) =>
    Alert.alert(`Убрать поле «${x.label}»?`, `Оно пропадёт у всех карточек «${t.plural}». Значения не пропадут: уйдут в раздел «Убранные поля» в файле карточки, поле можно вернуть через «+ Поле».`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Убрать',
        style: 'destructive',
        onPress: () => {
          setSel(null);
          removeTypeField(typeId, x.key);
        },
      },
    ]);
  const closeAdd = () => {
    setAdding(false);
    setName('');
    setNewType(null);
  };
  const similar = adding ? similarFields(name, t.fields.map((x) => x.key)) : [];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8 }}>
      <View style={styles.head}>
        <IconButton icon="back" onPress={nav.pop} />
        <Text style={[styles.h, { color: c.text }]}>Настроить карточку</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40 }}>
        <View style={[styles.scope, { backgroundColor: c.surface }]}>
          <Text style={{ color: c.text, fontWeight: '700', fontSize: 15 }}>
            Категория «{t.label}» · {count} {count % 10 === 1 && count % 100 !== 11 ? 'карточка' : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 10 || count % 100 >= 20) ? 'карточки' : 'карточек'}
          </Text>
          <Text style={{ color: c.textDim, fontSize: 13.5, marginTop: 4, lineHeight: 19 }}>Всё, что меняешь здесь, изменится во всех карточках этой категории.</Text>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 22, marginBottom: 8, marginHorizontal: 4 }}>
          <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '700' }}>Поля категории</Text>
          <Text style={{ color: c.textDim, fontSize: 12, fontWeight: '600' }}>тяни за ручку</Text>
        </View>
        <View style={[styles.grp, { backgroundColor: c.surface }]}>
          <DraggableFields
            keys={fields.map((x) => x.key)}
            onMove={(k, to) => moveTypeField(typeId, k, to)}
            render={(k, handle, onLayout) => {
              const x = fields.find((y) => y.key === k)!;
              return (
                <View onLayout={(e) => onLayout(e.nativeEvent.layout.height)} style={[styles.cf, { borderBottomColor: c.border }]}>
                  <View style={{ width: 28, alignItems: 'center' }}>{handle}</View>
                  <Pressable onPress={() => setSel(x.key)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: c.text, fontSize: 15.5, fontWeight: '700' }}>{x.label}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                        <Icon name={DTYPE_ICON[x.dtype]} size={11} color={c.textDim} />
                        <Text style={{ color: c.textDim, fontSize: 12.5 }}>{displayInfo(x.display)?.label}</Text>
                      </View>
                    </View>
                    <Icon name="chevron" size={16} color={c.textDim} />
                  </Pressable>
                </View>
              );
            }}
          />
          <Pressable onPress={() => setAdding(true)} style={({ pressed }) => [styles.addf, { opacity: pressed ? 0.6 : 1 }]}>
            <Icon name="plus" size={18} stroke={2.4} color={c.text} />
            <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>Поле</Text>
          </Pressable>
        </View>
        <Text style={{ color: c.textDim, fontSize: 12.5, lineHeight: 18, marginTop: 14, marginHorizontal: 4 }}>
          Основное, Напоминания, Связанное, Оригинал и Служебное есть у каждой карточки, здесь они не настраиваются.
        </Text>
      </ScrollView>

      {/* Поле: название, тип данных (следует из вида), вид, убрать */}
      <Sheet visible={!!f && !typeChange && !question} onClose={() => { setSel(null); setRenaming(null); }} title={f?.label}>
        {f ? (
          <ScrollView>
            {renaming !== null ? (
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                <TextInput value={renaming} onChangeText={setRenaming} autoFocus style={[styles.input, { flex: 1, color: c.text, backgroundColor: c.surface }]} />
                <Pressable
                  onPress={() => {
                    const v = renaming.trim();
                    if (v && !fields.some((y) => y.key !== f.key && y.label.toLowerCase() === v.toLowerCase())) renameTypeField(typeId, f.key, v);
                    setRenaming(null);
                  }}
                  style={[styles.ok, { backgroundColor: c.text }]}
                >
                  <Text style={{ color: c.bg, fontWeight: '700' }}>Готово</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => setRenaming(f.label)} style={[styles.kv, { borderBottomColor: c.border }]}>
                <Text style={{ color: c.textDim, fontSize: 14 }}>Название</Text>
                <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{f.label} ›</Text>
              </Pressable>
            )}
            <Pressable onPress={() => setTypeChange(true)} style={[styles.kv, { borderBottomColor: c.border }]}>
              <Text style={{ color: c.textDim, fontSize: 14 }}>Тип данных</Text>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{typeLabel(f.dtype)} ›</Text>
            </Pressable>
            <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '700', marginTop: 16, marginBottom: 8 }}>Как показывать</Text>
            <View style={styles.seg}>
              {displaysOf(f.dtype).map((d) => (
                <Pressable key={d.id} onPress={() => setTypeFieldDisplay(typeId, f.key, d.id)} style={[styles.opt, { borderColor: d.id === f.display ? c.text : c.border, backgroundColor: d.id === f.display ? c.text : 'transparent' }]}>
                  <Text style={{ color: d.id === f.display ? c.bg : c.text, fontSize: 13.5, fontWeight: '700' }}>{d.label}</Text>
                  <Text style={{ color: d.id === f.display ? c.bg : c.textDim, fontSize: 11.5, opacity: 0.85 }} numberOfLines={1}>
                    {d.looks}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable onPress={() => remove(f)} style={[styles.dang, { borderColor: c.border }]}>
              <Text style={{ color: c.danger, fontWeight: '700', fontSize: 15 }}>Убрать поле из категории</Text>
            </Pressable>
            <Text style={{ color: c.textDim, fontSize: 12, marginTop: 10 }}>Значения из карточек не пропадут: уйдут в раздел «Убранные поля» в файле карточки.</Text>
          </ScrollView>
        ) : null}
      </Sheet>

      {/* Смена типа данных: только разрешённые группы */}
      <Sheet visible={!!f && typeChange} onClose={() => setTypeChange(false)} title="Сменить тип данных">
        {f ? (
          <ScrollView>
            <Text style={{ color: c.textDim, fontSize: 13.5, lineHeight: 19, marginBottom: 8 }}>
              Сейчас «{f.label}» — {typeLabel(f.dtype).toLowerCase()}. Kept переведёт значения во всех карточках. Что не поймёт, останется текстом с пометкой. Можно отменить.
            </Text>
            {conversionsFor(f.dtype).map((cv) => (
              <Pressable
                key={cv.to}
                onPress={() => (cv.question ? setQuestion(cv) : runConvert(cv, null))}
                style={({ pressed }) => [styles.kv, { borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 }]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon name={DTYPE_ICON[cv.to]} size={16} color={c.text} />
                  <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{typeLabel(cv.to)}</Text>
                </View>
                <Text style={{ color: c.textDim, fontSize: 12.5 }}>{cv.group === 'lossless' ? 'без потерь' : cv.group === 'question' ? 'один вопрос' : 'распознаю'}</Text>
              </Pressable>
            ))}
            {!conversionsFor(f.dtype).length ? <Text style={{ color: c.textDim }}>Для этого типа смены пока нет.</Text> : null}
          </ScrollView>
        ) : null}
      </Sheet>

      <Sheet visible={!!question} onClose={() => setQuestion(null)} title={question?.question?.title}>
        <View style={styles.seg}>
          {question?.question?.options.map((o) => (
            <Pressable key={o.label} onPress={() => runConvert(question, o.value)} style={[styles.opt, { borderColor: c.border }]}>
              <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{o.label}</Text>
            </Pressable>
          ))}
        </View>
      </Sheet>

      {/* «+ Поле»: похожие уже есть («Взять»), убранные («Вернуть»), иначе новое с выбором вида */}
      <Sheet visible={adding} onClose={closeAdd} title="Новое поле">
        <ScrollView keyboardShouldPersistTaps="handled">
          <TextInput value={name} onChangeText={setName} autoFocus placeholder="Название поля" placeholderTextColor={c.textDim} style={[styles.input, { color: c.text, backgroundColor: c.surface }]} />
          {similar.length ? (
            <>
              <Text style={[styles.lbl, { color: c.textDim }]}>Похожие уже есть</Text>
              {similar.map((s) => (
                <View key={s.id} style={[styles.kv, { borderBottomColor: c.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{s.label}</Text>
                    <Text style={{ color: c.textDim, fontSize: 12.5 }}>{typeLabel(s.dtype)}</Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      addTypeField(typeId, s.label, s.dtype);
                      closeAdd();
                    }}
                    style={[styles.ok, { backgroundColor: c.text }]}
                  >
                    <Text style={{ color: c.bg, fontWeight: '700' }}>Взять</Text>
                  </Pressable>
                </View>
              ))}
            </>
          ) : null}
          {removed.length && !name.trim() ? (
            <>
              <Text style={[styles.lbl, { color: c.textDim }]}>Убранные из категории</Text>
              {removed.map((r) => (
                <View key={r.key} style={[styles.kv, { borderBottomColor: c.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{r.label}</Text>
                    <Text style={{ color: c.textDim, fontSize: 12.5 }}>значения в {r.count} карт.</Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      addTypeField(typeId, r.label, getField(r.key)?.dtype);
                      closeAdd();
                    }}
                    style={[styles.ok, { backgroundColor: c.text }]}
                  >
                    <Text style={{ color: c.bg, fontWeight: '700' }}>Вернуть</Text>
                  </Pressable>
                </View>
              ))}
            </>
          ) : null}
          {name.trim() ? (
            <>
              <Text style={[styles.lbl, { color: c.textDim }]}>{similar.length ? 'Или новое: что в нём будет?' : 'Что в нём будет?'}</Text>
              <View style={styles.seg}>
                {PICKABLE.map((d) => (
                  <Pressable key={d} onPress={() => setNewType(d)} style={[styles.opt, { flexDirection: 'row', alignItems: 'center', gap: 6, borderColor: newType === d ? c.text : c.border, backgroundColor: newType === d ? c.text : 'transparent' }]}>
                    <Icon name={DTYPE_ICON[d]} size={14} color={newType === d ? c.bg : c.text} />
                    <Text style={{ color: newType === d ? c.bg : c.text, fontSize: 13.5, fontWeight: '700' }}>{typeLabel(d)}</Text>
                  </Pressable>
                ))}
              </View>
              {newType ? (
                <>
                  <Text style={[styles.lbl, { color: c.textDim }]}>Как показывать</Text>
                  <View style={styles.seg}>
                    {displaysOf(newType).map((d) => (
                      <Pressable
                        key={d.id}
                        onPress={() => {
                          addTypeField(typeId, name.trim(), newType, d.id);
                          closeAdd();
                        }}
                        style={[styles.opt, { borderColor: c.border }]}
                      >
                        <Text style={{ color: c.text, fontSize: 13.5, fontWeight: '700' }}>{d.label}</Text>
                        <Text style={{ color: c.textDim, fontSize: 11.5 }} numberOfLines={1}>
                          {d.looks}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
            </>
          ) : null}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8 },
  h: { fontSize: 22, fontWeight: '800', letterSpacing: -0.6 },
  scope: { borderRadius: 18, padding: 14 },
  grp: { borderRadius: 20, paddingHorizontal: 8, paddingVertical: 2 },
  cf: { flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingVertical: 8, paddingRight: 6, borderBottomWidth: 1 },
  addf: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 52 },
  kv: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 50, paddingVertical: 8, borderBottomWidth: 1 },
  seg: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  opt: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, maxWidth: '100%' },
  dang: { marginTop: 22, height: 50, borderRadius: 25, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, minHeight: 50 },
  ok: { height: 36, borderRadius: 18, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  lbl: { fontSize: 13, fontWeight: '700', marginTop: 16, marginBottom: 6 },
});
