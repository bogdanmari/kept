import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { allTags } from '../cards';
import { useColors } from '../theme';

/** Теги чипсами: ✕ убирает, «+» добавляет с подсказками из уже существующих. */
export function TagEditor({ tags, onChange, corrected }: { tags: string[]; onChange: (t: string[]) => void; corrected?: boolean }) {
  const c = useColors();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const add = (t: string) => {
    const v = t.trim().toLowerCase();
    if (v && !tags.includes(v)) onChange([...tags, v]);
    setText('');
    setAdding(false);
  };
  const suggestions = adding ? allTags().filter((t) => !tags.includes(t) && (!text || t.startsWith(text.trim().toLowerCase()))).slice(0, 8) : [];
  return (
    <View style={{ marginTop: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <Text style={{ color: c.textDim, fontSize: 13 }}>Теги</Text>
        {corrected ? <View style={[styles.dot, { backgroundColor: c.dot }]} /> : null}
      </View>
      <View style={styles.wrap}>
        {tags.map((t) => (
          <View key={t} style={[styles.tag, { backgroundColor: c.surfaceAlt, borderColor: c.border }]}>
            <Text style={{ color: c.text }}>#{t}</Text>
            <Pressable hitSlop={8} onPress={() => onChange(tags.filter((x) => x !== t))}>
              <Text style={{ color: c.textDim, fontSize: 13 }}>✕</Text>
            </Pressable>
          </View>
        ))}
        {adding ? (
          <TextInput
            autoFocus
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => add(text)}
            onBlur={() => (text.trim() ? add(text) : setAdding(false))}
            placeholder="новый тег"
            placeholderTextColor={c.textDim}
            autoCapitalize="none"
            style={[styles.input, { color: c.text, borderColor: c.accent }]}
          />
        ) : (
          <Pressable onPress={() => setAdding(true)} style={[styles.tag, { borderColor: c.accent, borderStyle: 'dashed' }]}>
            <Text style={{ color: c.accent, fontWeight: '600' }}>+ тег</Text>
          </Pressable>
        )}
      </View>
      {suggestions.length ? (
        <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 6 }}>
          {suggestions.map((t) => (
            <Pressable key={t} onPress={() => add(t)} style={[styles.tag, { borderColor: c.border }]}>
              <Text style={{ color: c.textDim }}>#{t}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5 },
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 4, minWidth: 110, fontSize: 14 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
