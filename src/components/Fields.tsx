// Показ и правка значений полей по их типу данных. Хранение одно, показ — из готового набора.
import { createContext, useContext, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, ClipPath, Path, Rect, G } from 'react-native-svg';
import { Text, TextInput } from './Text';
import { Icon } from './Icon';
import { encodeChecklist, encodeList, encodeNumber, type DataType } from '../values';
import {
  DATA_TYPES,
  displayOf,
  formatMoney,
  formatNumber,
  fullDate,
  isEmptyValue,
  isUnclear,
  parseChecklist,
  parseDuration,
  parseList,
  parseMoney,
  parsePeriod,
  parseRating,
  parseValue,
  relativeDay,
  valueText,
  type CheckItem,
  type FieldDef,
} from '../fields';
import { parseLocal, toLocalDate, toLocalDateTime, hasTime } from '../lib/dates';
import { pickDateTime } from '../lib/pickDate';
import { useColors } from '../theme';

/** Внутри блока полей карточки поля ввода — белые скруглённые плашки, а не подчёркивание. */
export const BoxedInputs = createContext(false);

function useInputStyle(focused = false) {
  const c = useColors();
  const boxed = useContext(BoxedInputs);
  return boxed
    ? [styles.boxInput, { backgroundColor: c.bg, borderColor: focused ? c.line : 'transparent' }]
    : [styles.input, { borderColor: focused ? c.line : c.border }];
}

type F = Pick<FieldDef, 'dtype' | 'display' | 'unit' | 'options' | 'label'>;

const STAR = 'M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z';

/** Пять звёзд, заполненных на нужный процент. С onPick звёзды нажимаются (каждая = 20%). */
export function Stars({ percent, size = 22, onPick, ink }: { percent: number; size?: number; onPick?: (p: number | null) => void; ink?: boolean }) {
  const c = useColors();
  const w = size * 5 + 4 * 4;
  const fillW = (Math.max(0, Math.min(100, percent)) / 100) * 5;
  const id = `clip${Math.round(percent)}${size}`;
  const stars = [0, 1, 2, 3, 4];
  const svg = (
    <Svg width={w} height={size} viewBox={`0 0 ${w} ${size}`}>
      <Defs>
        <ClipPath id={id}>
          {stars.map((i) => {
            const part = Math.max(0, Math.min(1, fillW - i));
            return part > 0 ? <Rect key={i} x={i * (size + 4)} y={0} width={size * part} height={size} /> : null;
          })}
        </ClipPath>
      </Defs>
      {stars.map((i) => (
        <G key={i} transform={`translate(${i * (size + 4)} 0) scale(${size / 24})`}>
          <Path d={STAR} fill={ink ? c.border : c.surfaceAlt} stroke={ink ? 'none' : c.text} strokeWidth={1.4} strokeLinejoin="round" />
        </G>
      ))}
      <G clipPath={`url(#${id})`}>
        {stars.map((i) => (
          <G key={i} transform={`translate(${i * (size + 4)} 0) scale(${size / 24})`}>
            <Path d={STAR} fill={ink ? c.text : c.lime} stroke={ink ? 'none' : c.text} strokeWidth={1.4} strokeLinejoin="round" />
          </G>
        ))}
      </G>
    </Svg>
  );
  if (!onPick) return svg;
  return (
    <View style={{ width: w, height: size }}>
      {svg}
      <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
        {stars.map((i) => (
          <Pressable
            key={i}
            hitSlop={6}
            style={{ flex: 1 }}
            onPress={() => {
              const p = (i + 1) * 20;
              onPick(Math.round(percent) === p ? null : p);
            }}
          />
        ))}
      </View>
    </View>
  );
}

function Bar({ value, height = 8 }: { value: number; height?: number }) {
  const c = useColors();
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: c.surfaceAlt, overflow: 'hidden', flex: 1 }}>
      <View style={{ width: `${Math.max(0, Math.min(100, value))}%`, height, borderRadius: height / 2, backgroundColor: c.lime, borderWidth: value > 0 ? 1 : 0, borderColor: c.text }} />
    </View>
  );
}

function Pill({ label, icon, onPress, light }: { label: string; icon?: 'link' | 'image' | 'person'; onPress?: () => void; light?: boolean }) {
  const c = useColors();
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.pill, { backgroundColor: light ? c.bg : c.surface, opacity: pressed ? 0.6 : 1 }, light && styles.pillSm]}>
      {icon ? <Icon name={icon} size={14} color={c.text} /> : null}
      <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function Person({ name, plain, light, onTap }: { name: string; plain?: boolean; light?: boolean; onTap?: (v: string) => void }) {
  const c = useColors();
  if (plain) return <Text style={[styles.text, { color: c.text }]}>{name}</Text>;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: light ? 'flex-end' : 'flex-start' }}>
      {parseList(name).map((n) => (
        <Pressable
          key={n}
          disabled={!onTap}
          onPress={() => onTap?.(n)}
          style={({ pressed }) => [styles.pill, { backgroundColor: light ? c.bg : c.surface, paddingLeft: 4, opacity: pressed ? 0.6 : 1 }, light && styles.pillSm]}
        >
          <View style={[styles.avatar, { backgroundColor: c.text }]}>
            <Text style={{ color: c.lime, fontSize: 12, fontWeight: '800' }}>{n.trim().charAt(0).toUpperCase()}</Text>
          </View>
          <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>{n}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Чек-лист: полоска прогресса и пункты. Пункт отмечается нажатием даже без режима правки. */
export function Checklist({ items, onToggle, compact }: { items: CheckItem[]; onToggle?: (i: number) => void; compact?: boolean }) {
  const c = useColors();
  const done = items.filter((x) => x.d).length;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Bar value={items.length ? (done / items.length) * 100 : 0} />
        <Text style={{ color: c.textDim, fontSize: 13, fontWeight: '700' }}>
          {done} из {items.length}
        </Text>
      </View>
      {compact
        ? null
        : items.map((x, i) => (
            <Pressable key={i} disabled={!onToggle} onPress={() => onToggle?.(i)} style={styles.checkRow} hitSlop={4}>
              <View style={[styles.box, { borderColor: c.text, backgroundColor: x.d ? c.lime : 'transparent' }]}>{x.d ? <Icon name="check" size={13} stroke={3} color={c.limeText} /> : null}</View>
              <Text style={{ flex: 1, color: x.d ? c.textDim : c.text, fontSize: 16, textDecorationLine: x.d ? 'line-through' : 'none' }}>{x.t}</Text>
            </Pressable>
          ))}
    </View>
  );
}

/** Значение не по формату типа: текст как есть и пометка «не понял». */
export function Unclear({ text, right }: { text: string; right?: boolean }) {
  const c = useColors();
  return (
    <View style={{ alignItems: right ? 'flex-end' : 'flex-start', gap: 3, flexShrink: 1 }}>
      <Text style={{ color: c.text, fontSize: 15, textAlign: right ? 'right' : 'left' }}>{text}</Text>
      <Text style={{ color: c.danger, fontSize: 11, fontWeight: '700' }}>не понял</Text>
    </View>
  );
}

/**
 * Что отдают редакторы (звёзды — проценты, да/нет — true/false, списки — массивы, период — {from, to},
 * дата — «ГГГГ-ММ-ДДTЧЧ:ММ», текст — уже строгое значение) → строгий текст для файла и базы.
 */
function strictOf(dtype: DataType, v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'boolean') return v ? 'да' : 'нет';
  if (typeof v === 'number') return dtype === 'rating' ? encodeNumber(Math.max(0, Math.min(100, v)) / 100) : encodeNumber(v);
  if (Array.isArray(v)) {
    if (!v.length) return null;
    return dtype === 'checklist' ? encodeChecklist(v as CheckItem[]) : encodeList(v.map(String));
  }
  if (typeof v === 'object') {
    const p = v as { from?: string | null; to?: string | null };
    const a = (p.from ?? '').replace('T', ' ');
    const b = (p.to ?? '').replace('T', ' ');
    return a || b ? `${a}/${b}` : null;
  }
  const t = String(v);
  return dtype === 'date' ? t.replace('T', ' ') : t;
}

/** Красивый показ значения по типу данных и выбранному виду. */
/** compact — строка в блоке полей карточки: значение справа, плашки светлые и нажимаются (onTap → поиск). */
export function FieldValue({ f, value, onChange: rawChange, compact, onTap }: { f: F; value: unknown; onChange?: (v: unknown) => void; compact?: boolean; onTap?: (v: string) => void }) {
  const c = useColors();
  const onChange = rawChange ? (v: unknown) => rawChange(strictOf(f.dtype, v)) : undefined;
  if (isEmptyValue(value)) return null;
  if (isUnclear(f, value)) return <Unclear text={String(value)} right={compact} />;
  const display = displayOf(f);
  if (compact) {
    const strong = [styles.strong, { color: c.text }];
    switch (f.dtype) {
      case 'rating': {
        const p = parseRating(value);
        if (p === null) break;
        if (display === 'stars') return <Stars percent={p} size={16} ink onPick={onChange ? (v) => onChange(v) : undefined} />;
        const t = valueText(f, value);
        const m = /^(.*?)(\s*\/\s*\d+)$/.exec(t);
        return m ? (
          <Text style={strong}>
            {m[1]}
            <Text style={{ color: c.textDim, fontWeight: '500' }}> / {m[2].replace(/[\s/]/g, '')}</Text>
          </Text>
        ) : (
          <Text style={strong}>{t}</Text>
        );
      }
      case 'date':
        if (typeof value !== 'string') break;
        return (
          <Text style={strong}>
            {relativeDay(value).charAt(0).toUpperCase() + relativeDay(value).slice(1)}
            <Text style={{ fontWeight: '500' }}>, {fullDate(value)}</Text>
          </Text>
        );
      case 'person':
        return <Person name={String(value)} light onTap={onTap} />;
      case 'one_of': {
        const v = String(parseValue('one_of', value) ?? value);
        return <Pill label={v} light onPress={onTap ? () => onTap(v) : undefined} />;
      }
      case 'many_of':
        return (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
            {parseList(value).map((x) => (
              <Pill key={x} label={x} light onPress={onTap ? () => onTap(x) : undefined} />
            ))}
          </View>
        );
      case 'link': {
        const url = String(value);
        return (
          <Text style={[strong, { textDecorationLine: 'underline' }]} numberOfLines={1} onPress={() => void Linking.openURL(/^https?:/i.test(url) ? url : `https://${url}`).catch(() => {})}>
            {valueText(f, url)}
          </Text>
        );
      }
      case 'place':
        return (
          <Text style={strong} onPress={onTap ? () => onTap(String(value)) : undefined}>
            {String(value)}
          </Text>
        );
      case 'checklist':
      case 'text':
        break;
      default:
        return (
          <Text style={[strong, { textAlign: 'right' }]}>
            {valueText(f, value)}
          </Text>
        );
    }
  }
  switch (f.dtype) {
    case 'rating': {
      const p = parseRating(value);
      if (p === null) break;
      if (display === 'stars') return <Stars percent={p} onPick={onChange ? (v) => onChange(v) : undefined} />;
      if (display === 'bar')
        return (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Bar value={p} height={10} />
            <Text style={[styles.big, { color: c.text, fontSize: 18 }]}>{Math.round(p)}%</Text>
          </View>
        );
      return <Text style={[styles.big, { color: c.text }]}>{valueText(f, value)}</Text>;
    }
    case 'money': {
      const m = parseMoney(value);
      if (!m) break;
      return <Text style={[styles.big, { color: c.text }]}>{formatMoney(m, display === 'sum_short')}</Text>;
    }
    case 'number': {
      const n = typeof value === 'number' ? value : (parseValue('number', value) as number | null);
      if (n === null) break;
      return (
        <Text style={[styles.big, { color: c.text }]}>
          {formatNumber(n, display === 'compact')}
          {f.unit ? <Text style={{ color: c.textDim, fontSize: 15, fontWeight: '600' }}> {f.unit}</Text> : null}
        </Text>
      );
    }
    case 'date': {
      if (typeof value !== 'string') break;
      if (display === 'in_days')
        return (
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <Text style={[styles.big, { color: c.text, fontSize: 18 }]}>{relativeDay(value)}</Text>
            <Text style={{ color: c.textDim, fontSize: 14 }}>{fullDate(value)}</Text>
          </View>
        );
      break;
    }
    case 'period': {
      const p = parsePeriod(value);
      if (!p) break;
      return <Text style={[styles.text, { color: c.text, fontWeight: '600' }]}>{valueText(f, value)}</Text>;
    }
    case 'duration': {
      const m = parseDuration(value);
      if (m === null) break;
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="clock" size={18} color={c.text} />
          <Text style={[styles.big, { color: c.text, fontSize: 18 }]}>{valueText(f, value)}</Text>
        </View>
      );
    }
    case 'bool': {
      const yes = value === 'да';
      if (display === 'yesno') return <Text style={[styles.text, { color: c.text, fontWeight: '700' }]}>{yes ? 'Да' : 'Нет'}</Text>;
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={[styles.box, { borderColor: c.text, backgroundColor: yes ? c.lime : 'transparent', width: 24, height: 24, borderRadius: 8 }]}>{yes ? <Icon name="check" size={15} stroke={3} color={c.limeText} /> : null}</View>
          <Text style={[styles.text, { color: c.text }]}>{yes ? 'Да' : 'Нет'}</Text>
        </View>
      );
    }
    case 'person':
      return <Person name={String(value)} plain={display === 'person_name'} />;
    case 'one_of': {
      const v = String(parseValue('one_of', value) ?? value);
      return display === 'option_text' ? <Text style={[styles.text, { color: c.text }]}>{v}</Text> : <View style={{ flexDirection: 'row' }}><Pill label={v} /></View>;
    }
    case 'many_of': {
      const l = parseList(value);
      if (display === 'commas') return <Text style={[styles.text, { color: c.text }]}>{l.join(', ')}</Text>;
      return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {l.map((x) => (
            <Pill key={x} label={x} />
          ))}
        </View>
      );
    }
    case 'checklist': {
      const items = parseChecklist(value);
      return (
        <Checklist
          items={items}
          compact={display === 'progress'}
          onToggle={onChange ? (i) => onChange(items.map((x, j) => (j === i ? { ...x, d: !x.d } : x))) : undefined}
        />
      );
    }
    case 'link': {
      const url = String(value);
      return (
        <View style={{ flexDirection: 'row' }}>
          <Pill label={valueText(f, url)} icon="link" onPress={() => void Linking.openURL(/^https?:/i.test(url) ? url : `https://${url}`).catch(() => {})} />
        </View>
      );
    }
    case 'file':
      return (
        <View style={{ flexDirection: 'row' }}>
          <Pill label={String(value).split('/').pop() ?? 'Файл'} icon="image" />
        </View>
      );
    case 'text':
      if (display === 'quote')
        return (
          <View style={{ borderLeftWidth: 3, borderLeftColor: c.lime, paddingLeft: 12 }}>
            <Text style={[styles.text, { color: c.text, fontStyle: 'italic' }]}>{String(value)}</Text>
          </View>
        );
      break;
    case 'place':
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="place" size={18} color={c.text} />
          <Text style={[styles.text, { color: c.text }]}>{String(value)}</Text>
        </View>
      );
    default:
      break;
  }
  return <Text style={[styles.text, { color: c.text }]}>{valueText(f, value)}</Text>;
}

/** Правка значения: свой способ ввода для каждого типа данных. */
export function FieldEditor({ f, value, onChange }: { f: F; value: unknown; onChange: (v: unknown) => void }) {
  // Редакторы отдают числа, списки, объекты — в файл и базу идёт строгий текст
  return <FieldEditorInner f={f} value={value} onChange={(v) => onChange(strictOf(f.dtype, v))} />;
}

function FieldEditorInner({ f, value, onChange }: { f: F; value: unknown; onChange: (v: unknown) => void }) {
  const c = useColors();
  const boxed = useContext(BoxedInputs);
  switch (f.dtype) {
    case 'rating':
      return (
        <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }, boxed && { backgroundColor: c.bg, borderRadius: 12, paddingHorizontal: 12, minHeight: 44 }]}>
          <Stars percent={parseRating(value) ?? 0} size={boxed ? 22 : 30} ink={boxed} onPick={onChange} />
          {!isEmptyValue(value) ? (
            <Pressable onPress={() => onChange(null)} hitSlop={8}>
              <Text style={{ color: c.textDim, fontWeight: '600' }}>Убрать</Text>
            </Pressable>
          ) : null}
        </View>
      );
    case 'bool': {
      const v = value === 'да' ? true : value === 'нет' ? false : null;
      return (
        <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 4 }}>
          {[true, false].map((b) => (
            <Choice key={String(b)} label={b ? 'Да' : 'Нет'} active={v === b} onPress={() => onChange(v === b ? null : b)} />
          ))}
        </View>
      );
    }
    case 'one_of': {
      value = parseValue('one_of', value);
      return (
        <View style={{ gap: 8 }}>
          {f.options?.length ? (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {f.options.map((o) => (
                <Choice key={o} label={o} active={value === o} onPress={() => onChange(value === o ? null : o)} />
              ))}
            </View>
          ) : null}
          {!f.options?.length || (typeof value === 'string' && value && !f.options.includes(value)) ? <TextEdit f={f} value={value} onChange={onChange} /> : null}
        </View>
      );
    }
    case 'many_of':
      return <ListEdit items={parseList(value)} options={f.options ?? []} onChange={(l) => onChange(l.length ? l : null)} />;
    case 'checklist':
      return <ChecklistEdit items={parseChecklist(value)} onChange={(l) => onChange(l.length ? l : null)} />;
    case 'date':
      return <DateEdit value={typeof value === 'string' ? value : null} onChange={onChange} />;
    case 'period': {
      const p = parsePeriod(value) ?? { from: null, to: null };
      return (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <DateEdit value={p.from} dateOnly placeholder="С" onChange={(v) => onChange(v || p.to ? { from: v as string | null, to: p.to } : null)} />
          </View>
          <Text style={{ color: c.textDim }}>—</Text>
          <View style={{ flex: 1 }}>
            <DateEdit value={p.to} dateOnly placeholder="По" onChange={(v) => onChange(v || p.from ? { from: p.from, to: v as string | null } : null)} />
          </View>
        </View>
      );
    }
    default:
      return <TextEdit f={f} value={value} onChange={onChange} />;
  }
}

function Choice({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} style={[styles.choice, { borderColor: active ? c.text : c.border, backgroundColor: active ? c.text : 'transparent' }]}>
      <Text style={{ color: active ? c.bg : c.text, fontWeight: '600', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

function editText(f: F, v: unknown): string {
  if (isEmptyValue(v)) return '';
  if (f.dtype === 'money') {
    const m = parseMoney(v);
    return m ? formatMoney(m).replace(/\u00a0/g, ' ') : String(v);
  }
  if (f.dtype === 'duration') {
    const m = parseDuration(v);
    return m === null ? String(v) : valueText({ ...f, display: 'hm' }, v);
  }
  return typeof v === 'string' || typeof v === 'number' ? String(v) : valueText(f, v);
}

function TextEdit({ f, value, onChange }: { f: F; value: unknown; onChange: (v: unknown) => void }) {
  const c = useColors();
  const initial = editText(f, value);
  const [text, setText] = useState(initial);
  const [focused, setFocused] = useState(false);
  const hint = DATA_TYPES[f.dtype].hint;
  const inputStyle = useInputStyle(focused);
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
        if (text.trim() !== initial.trim()) onChange(text.trim() ? parseValue(f.dtype, text) ?? text.trim() : null);
      }}
      multiline={f.dtype === 'text'}
      keyboardType={f.dtype === 'number' ? 'numeric' : f.dtype === 'link' ? 'url' : 'default'}
      autoCapitalize={f.dtype === 'link' ? 'none' : 'sentences'}
      placeholder={f.dtype === 'string' || f.dtype === 'text' ? '—' : hint}
      placeholderTextColor={c.textDim}
      style={[...inputStyle, { color: c.text }]}
    />
  );
}

function DateEdit({ value, onChange, dateOnly, placeholder }: { value: string | null; onChange: (v: unknown) => void; dateOnly?: boolean; placeholder?: string }) {
  const c = useColors();
  const inputStyle = useInputStyle();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Pressable
        onPress={() =>
          pickDateTime(parseLocal(value) ?? new Date(), hasTime(value), (d, withTime) => onChange(withTime ? toLocalDateTime(d) : toLocalDate(d)), !dateOnly)
        }
        style={[...inputStyle, { flex: 1, justifyContent: 'center', flexDirection: 'row', alignItems: 'center', gap: 8 }]}
      >
        <Icon name="cal" size={16} color={c.textDim} />
        <Text style={{ color: value ? c.text : c.textDim, fontSize: 16, flex: 1 }}>{value ? fullDate(value) : placeholder ?? 'Выбрать дату'}</Text>
      </Pressable>
      {value ? (
        <Pressable onPress={() => onChange(null)} hitSlop={8}>
          <Icon name="close" size={16} color={c.textDim} />
        </Pressable>
      ) : null}
    </View>
  );
}

function ListEdit({ items, options, onChange }: { items: string[]; options: string[]; onChange: (l: string[]) => void }) {
  const c = useColors();
  const inputStyle = useInputStyle();
  const [text, setText] = useState('');
  const add = () => {
    const v = text.trim();
    if (v && !items.includes(v)) onChange([...items, v]);
    setText('');
  };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {items.map((x) => (
          <View key={x} style={[styles.pill, { backgroundColor: c.surface }]}>
            <Text style={{ color: c.text, fontWeight: '600', fontSize: 14 }}>{x}</Text>
            <Pressable hitSlop={8} onPress={() => onChange(items.filter((y) => y !== x))}>
              <Icon name="close" size={13} color={c.textDim} />
            </Pressable>
          </View>
        ))}
        {options
          .filter((o) => !items.includes(o))
          .map((o) => (
            <Pressable key={o} onPress={() => onChange([...items, o])} style={[styles.pill, { borderWidth: 1, borderColor: c.border }]}>
              <Text style={{ color: c.textDim, fontWeight: '600', fontSize: 14 }}>+ {o}</Text>
            </Pressable>
          ))}
      </View>
      <TextInput
        value={text}
        onChangeText={setText}
        onSubmitEditing={add}
        onBlur={add}
        placeholder="Добавить…"
        placeholderTextColor={c.textDim}
        style={[...inputStyle, { color: c.text }]}
      />
    </View>
  );
}

function ChecklistEdit({ items, onChange }: { items: CheckItem[]; onChange: (l: CheckItem[]) => void }) {
  const c = useColors();
  const inputStyle = useInputStyle();
  const [text, setText] = useState('');
  const add = () => {
    const v = text.trim();
    if (v) onChange([...items, { t: v, d: false }]);
    setText('');
  };
  return (
    <View style={{ gap: 6 }}>
      {items.map((x, i) => (
        <View key={i} style={styles.checkRow}>
          <Pressable onPress={() => onChange(items.map((y, j) => (j === i ? { ...y, d: !y.d } : y)))} hitSlop={6}>
            <View style={[styles.box, { borderColor: c.text, backgroundColor: x.d ? c.lime : 'transparent' }]}>{x.d ? <Icon name="check" size={13} stroke={3} color={c.limeText} /> : null}</View>
          </Pressable>
          <Text style={{ flex: 1, color: c.text, fontSize: 16 }}>{x.t}</Text>
          <Pressable onPress={() => onChange(items.filter((_, j) => j !== i))} hitSlop={8}>
            <Icon name="close" size={15} color={c.textDim} />
          </Pressable>
        </View>
      ))}
      <TextInput
        value={text}
        onChangeText={setText}
        onSubmitEditing={add}
        onBlur={add}
        blurOnSubmit={false}
        placeholder="Добавить пункт"
        placeholderTextColor={c.textDim}
        style={[...inputStyle, { color: c.text }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 17, lineHeight: 23 },
  big: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, borderRadius: 16, paddingHorizontal: 12 },
  pillSm: { height: 30, borderRadius: 15, paddingHorizontal: 10 },
  strong: { fontSize: 15, fontWeight: '700' },
  avatar: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  choice: { height: 36, borderRadius: 18, borderWidth: 1, paddingHorizontal: 14, justifyContent: 'center' },
  boxInput: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 44 },
  input: { borderBottomWidth: 1.5, paddingHorizontal: 0, paddingVertical: 8, fontSize: 17, minHeight: 44 },
});
