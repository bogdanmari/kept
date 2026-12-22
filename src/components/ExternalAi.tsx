// «Спросить внешний ИИ»: по умолчанию уходит только карточка, галочками — оригинал и связанное.
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, View } from 'react-native';
import { externalText, relatedCount } from '../share';
import { useColors } from '../theme';
import { useToast } from '../toast';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { Text } from './Text';

const APPS: { id: string; name: string; letter: string; color: string; url?: (q: string) => string }[] = [
  { id: 'chatgpt', name: 'ChatGPT', letter: 'G', color: '#10A37F', url: (q) => `https://chatgpt.com/?q=${encodeURIComponent(q)}` },
  { id: 'claude', name: 'Claude', letter: 'C', color: '#D97757', url: (q) => `https://claude.ai/new?q=${encodeURIComponent(q)}` },
  { id: 'gemini', name: 'Gemini', letter: 'G', color: '#4285F4', url: () => 'https://gemini.google.com/app' },
  { id: 'other', name: 'Другое', letter: '⋯', color: '' },
];

export function ExternalAiSheet({ cardId, visible, onClose }: { cardId: string; visible: boolean; onClose: () => void }) {
  const c = useColors();
  const toast = useToast();
  const [original, setOriginal] = useState(false);
  const [related, setRelated] = useState(false);
  const rel = visible ? relatedCount(cardId) : { n: 0, reasons: '' };
  const send = async (app: (typeof APPS)[number]) => {
    const q = externalText(cardId, { original, related });
    onClose();
    if (!app.url) {
      await Share.share({ message: q }).catch(() => {});
      return;
    }
    // Текст ещё и в буфере: если приложение не подставит его само, можно вставить
    await Clipboard.setStringAsync(q);
    await Linking.openURL(app.url(q)).catch(() => {});
    toast({ text: app.id === 'gemini' ? 'Текст скопирован: вставь его в Gemini' : 'Текст скопирован на всякий случай' });
  };
  const box = (on: boolean, lock?: boolean) => (
    <View style={[styles.bx, { borderColor: on ? c.text : c.border, backgroundColor: on ? c.text : 'transparent', opacity: lock ? 0.55 : 1 }]}>{on ? <Icon name="check" size={13} stroke={3} color={c.bg} /> : null}</View>
  );
  const row = (title: string, sub: string, on: boolean, toggle?: () => void) => (
    <Pressable disabled={!toggle} onPress={toggle} style={styles.xck}>
      {box(on, !toggle)}
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>{title}</Text>
        <Text style={{ color: c.textDim, fontSize: 12.5 }}>{sub}</Text>
      </View>
    </Pressable>
  );
  return (
    <Sheet visible={visible} onClose={onClose} title="Спросить внешний ИИ">
      <Text style={[styles.lbl, { color: c.textDim }]}>Что отправить</Text>
      {row('Карточку', 'название, основное и поля, всегда', true)}
      {row('Оригинал', 'текст сообщения или ссылка, без фото', original, () => setOriginal((v) => !v))}
      {rel.n ? row('Связанное', `ещё ${rel.n} карточек${rel.reasons ? `: ${rel.reasons}` : ''}`, related, () => setRelated((v) => !v)) : null}
      <Text style={[styles.lbl, { color: c.textDim, marginTop: 14 }]}>Куда</Text>
      <View style={styles.apps}>
        {APPS.map((a) => (
          <Pressable key={a.id} onPress={() => void send(a)} style={({ pressed }) => [styles.app, { opacity: pressed ? 0.6 : 1 }]}>
            <View style={[styles.appI, { backgroundColor: a.color || c.surface }]}>
              <Text style={{ color: a.color ? '#fff' : c.text, fontSize: 18, fontWeight: '800' }}>{a.letter}</Text>
            </View>
            <Text style={{ color: c.text, fontSize: 12.5, fontWeight: '600' }}>{a.name}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={{ color: c.textDim, fontSize: 12.5, marginTop: 12 }}>Kept соберёт текст с вопросом и откроет приложение.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  lbl: { fontSize: 13, fontWeight: '700', marginBottom: 6 },
  xck: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  bx: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  apps: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  app: { alignItems: 'center', gap: 6, width: 72 },
  appI: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
