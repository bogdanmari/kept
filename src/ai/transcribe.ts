// Расшифровка голоса в текст для строки ввода чата («Стоп» → текст можно поправить и отправить).
import { File } from 'expo-file-system';
import { provider } from '../pipeline';
import type { Skill } from './skill';

const TRANSCRIBE: Skill = {
  id: 'transcribe',
  version: 1,
  name: 'Расшифровка',
  prompt: `Расшифруй голосовое сообщение дословно на языке говорящего. Убери слова-паразиты («ну», «э-э») и поставь знаки препинания. Ничего не добавляй и не отвечай на сказанное. Если речи нет, верни пустую строку.`,
  schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  examples: [],
};

export async function transcribe(uri: string): Promise<string> {
  const p = await provider();
  const r = await p.classify(
    { parts: [{ kind: 'text', text: 'Голосовое ниже.' }, { kind: 'media', mime: 'audio/mp4', base64: await new File(uri).base64(), label: 'voice' }], context: '', types: [] },
    TRANSCRIBE,
  );
  return typeof r.json.text === 'string' ? r.json.text.trim() : '';
}
