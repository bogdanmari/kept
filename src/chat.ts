// Общий чат: всё, что человек отправляет, и что Kept с этим сделал.
// Одна отправка = одно сообщение (текст и все вложения вместе), под ним итог: сохранил или ответил.
import { askMemory, runAction, type Action, type QA } from './ask';
import { deleteCard, getCard, parseCard, type Card, type CardRow } from './cards';
import { db, notifyChange, nowIso } from './db';
import { errorMessage, log } from './db/log';
import { ulid } from './lib/ids';
import { lastCoords } from './location';
import { guessMime, saveCapture, type SharedFile } from './originals';
import { processQueue } from './pipeline';
import { cancelAllFor } from './reminders';

export type ChatContext = { label: string; cardIds: string[]; hint?: string };

export type ChatMessage = {
  id: string;
  created_at: string;
  text: string | null;
  files: SharedFile[];
  audio_path: string | null;
  kind: 'pending' | 'save' | 'ask' | 'error';
  card_ids: string[];
  question: string | null;
  answer: string | null;
  answer_ids: string[];
  action: Action | null;
  action_result: string | null;
  error: string | null;
  context: ChatContext | null;
  /** Ответ на это сообщение (как реплай в мессенджерах). */
  reply_to: string | null;
};

type Row = Omit<ChatMessage, 'files' | 'card_ids' | 'answer_ids' | 'action' | 'context' | 'kind'> & {
  kind: string;
  files: string;
  card_ids: string;
  answer_ids: string;
  action: string | null;
  context: string | null;
};

const parse = <T,>(s: string | null, d: T): T => {
  if (!s) return d;
  try {
    return JSON.parse(s) as T;
  } catch {
    return d;
  }
};

function fromRow(r: Row): ChatMessage {
  return {
    ...r,
    kind: (['pending', 'save', 'ask', 'error'].includes(r.kind) ? r.kind : 'error') as ChatMessage['kind'],
    files: parse(r.files, []),
    card_ids: parse(r.card_ids, []),
    answer_ids: parse(r.answer_ids, []),
    action: parse(r.action, null),
    context: parse(r.context, null),
  };
}

/** Последние сообщения, новые первыми. */
export function chatMessages(limit = 200): ChatMessage[] {
  return db().getAllSync<Row>('SELECT * FROM chat ORDER BY created_at DESC, id DESC LIMIT ?', limit).map(fromRow);
}

function update(id: string, patch: Partial<Record<keyof Row, unknown>>) {
  const keys = Object.keys(patch);
  if (!keys.length) return;
  db().runSync(
    `UPDATE chat SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
    ...keys.map((k) => {
      const v = (patch as Record<string, unknown>)[k];
      return v === undefined ? null : typeof v === 'string' || typeof v === 'number' || v === null ? v : JSON.stringify(v);
    }),
    id,
  );
  notifyChange();
}

export function getMessage(id: string): ChatMessage | null {
  const r = db().getFirstSync<Row>('SELECT * FROM chat WHERE id = ?', id);
  return r ? fromRow(r) : null;
}

// Явный вопрос или просьба. Всё остальное по умолчанию сохраняется.
const ASK_RE =
  /^(добавь (поле|оценк|рейтинг)|найди|найти|покажи|показать|где|когда|что|чем|какой|какая|какое|какие|сколько|есть ли|куда|кто|почему|зачем|напомни мне,? что|удали|удалить|поменяй|измени|исправь|перенеси|переименуй|убери|верни|архивируй|отметь|создай (тип|категори)|заведи (тип|категори)|сделай (тип|категори))(\s|$|[,.:!?])/i;

export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  return t.endsWith('?') || ASK_RE.test(t);
}

function toQA(m: ChatMessage): QA {
  return m.kind === 'save'
    ? { question: m.text || m.question || 'голосовое', answer: `Сохранил: ${messageCards(m.card_ids).map((x) => x.title ?? 'без названия').join(', ')}`, cardIds: messageCards(m.card_ids).map((x) => x.id) }
    : { question: m.question || m.text || '', answer: m.answer ?? '', cardIds: m.action?.cardIds.length ? m.action.cardIds : m.answer_ids };
}

function history(replyTo?: ChatMessage | null): QA[] {
  // Последние сообщения и карточки, которые Kept в них показал или сохранил: «удали эту заметку» понятно, о какой речь
  const recent = chatMessages(12)
    .filter((m) => m.id !== replyTo?.id && ((m.kind === 'ask' && m.answer) || (m.kind === 'save' && m.card_ids.length)))
    .slice(0, 8)
    .reverse()
    .map(toQA);
  // Реплай: сообщение, на которое отвечают, идёт последним — оно и есть «это»
  if (replyTo) recent.push({ ...toQA(replyTo), question: `[человек отвечает именно на это сообщение] ${toQA(replyTo).question}` });
  return recent;
}

/** Карточки сообщения: сохранённые из него или показанные в ответе. */
export function cardsOfMessage(m: ChatMessage): string[] {
  return m.kind === 'save' ? messageCards(m.card_ids).map((x) => x.id) : m.action?.cardIds.length ? m.action.cardIds : m.answer_ids;
}

function save(msgId: string, input: { text?: string | null; files?: SharedFile[]; audioUri?: string | null }) {
  const coords = lastCoords();
  const files = input.files ?? [];
  let ids: string[];
  if (files.length) ids = saveCapture({ coords, files, note: input.text?.trim() || null, noteAudioUri: input.audioUri ?? null });
  else if (input.audioUri) ids = saveCapture({ coords, files: [{ path: input.audioUri, mimeType: guessMime(input.audioUri, 'audio/mp4'), fileName: 'voice.m4a' }] });
  else ids = saveCapture({ coords, text: input.text ?? null });
  // Картинки в чате показываем из папки оригиналов: временные файлы галереи могут пропасть
  const kept = files.length
    ? ids
        .map((cid) => db().getFirstSync<{ file_path: string | null; mime: string | null }>('SELECT o.file_path, o.mime FROM cards c JOIN originals o ON o.id = c.original_id WHERE c.id = ?', cid))
        .filter((r): r is { file_path: string; mime: string | null } => !!r?.file_path)
        .map((r) => ({ path: r.file_path, mimeType: r.mime }))
    : null;
  update(msgId, { kind: 'save', card_ids: ids, error: null, ...(kept?.length ? { files: kept } : {}) });
  void processQueue();
}

async function ask(msgId: string, input: { text?: string | null; audioUri?: string | null }, context: ChatContext | null, decide: boolean, replyTo?: ChatMessage | null) {
  const r = await askMemory(input, history(replyTo), { scope: context?.cardIds ?? null, decide });
  if (r.intent === 'save') {
    update(msgId, { question: r.question });
    save(msgId, { audioUri: input.audioUri, text: input.text });
    return;
  }
  update(msgId, { kind: 'ask', question: r.question, answer: r.answer, answer_ids: r.cardIds, action: r.action ?? null, error: null });
  // Напоминание и смену вида показа делаем сразу: это легко отменить, спрашивать «да» незачем
  if (r.action && (r.action.kind === 'remind' || r.action.kind === 'set_display' || r.action.kind === 'add_field')) {
    try {
      update(msgId, { action_result: await runAction(r.action) });
    } catch (e) {
      update(msgId, { action_result: `Не получилось: ${errorMessage(e)}` });
    }
  }
}

/** Все карточки, которые получились из сообщения (ИИ мог сделать из одного сохранения несколько). */
export function messageCards(cardIds: string[]): Card[] {
  if (!cardIds.length) return [];
  const rows = db().getAllSync<CardRow>(
    `SELECT * FROM cards WHERE trashed_at IS NULL AND original_id IN (SELECT original_id FROM cards WHERE id IN (${cardIds.map(() => '?').join(',')})) ORDER BY created_at, slot`,
    ...cardIds,
  );
  return rows.map(parseCard);
}

/** Отправка из чата. Вложения и ссылки сохраняются всегда; текст — если это не явный вопрос; голос решает ИИ. */
export async function sendChat(input: { text?: string | null; files?: SharedFile[]; audioUri?: string | null; context?: ChatContext | null; forceAsk?: boolean; replyTo?: string | null }): Promise<void> {
  const id = ulid();
  const text = input.text?.trim() || null;
  const files = input.files ?? [];
  const replyTo = input.replyTo ? getMessage(input.replyTo) : null;
  db().runSync(
    'INSERT INTO chat(id, created_at, text, files, audio_path, kind, context, reply_to) VALUES (?,?,?,?,?,?,?,?)',
    id, nowIso(), text, JSON.stringify(files), input.audioUri ?? null, 'pending', input.context ? JSON.stringify(input.context) : null, replyTo?.id ?? null,
  );
  notifyChange();
  try {
    if (files.length) save(id, { text, files });
    else if (replyTo) {
      // Ответ на старое сообщение: ИИ видит его и его карточки, сам решает — команда это, вопрос или новое сохранение
      await ask(id, input.audioUri ? { audioUri: input.audioUri } : { text }, input.context ?? null, !(text && looksLikeQuestion(text)), replyTo);
    } else if (input.audioUri) await ask(id, { audioUri: input.audioUri }, input.context ?? null, !input.context);
    else if (text && (input.forceAsk || input.context || looksLikeQuestion(text))) await ask(id, { text }, input.context ?? null, false);
    else save(id, { text });
  } catch (e) {
    log('error', 'Чат: не получилось обработать сообщение', e);
    update(id, { kind: 'error', error: errorMessage(e) });
  }
}

/** «Нет, это вопрос»: убираем сохранённое и спрашиваем. */
export async function redoAsQuestion(id: string) {
  const m = getMessage(id);
  if (!m) return;
  for (const card of messageCards(m.card_ids)) {
    await cancelAllFor(card.id);
    deleteCard(card.id);
  }
  update(id, { kind: 'pending', card_ids: [] });
  try {
    await ask(id, { text: m.text, audioUri: m.text ? null : m.audio_path }, m.context, false);
  } catch (e) {
    update(id, { kind: 'error', error: errorMessage(e) });
  }
}

/** «Нет, просто сохрани». */
export function redoAsSave(id: string) {
  const m = getMessage(id);
  if (!m) return;
  try {
    save(id, { text: m.text, audioUri: m.audio_path, files: m.files });
    update(id, { answer: null, answer_ids: [], action: null });
  } catch (e) {
    update(id, { kind: 'error', error: errorMessage(e) });
  }
}

export async function retryChat(id: string) {
  const m = getMessage(id);
  if (!m) return;
  update(id, { kind: 'pending', error: null });
  try {
    if (m.files.length || (!m.audio_path && m.text && !m.context && !looksLikeQuestion(m.text))) save(id, { text: m.text, files: m.files });
    else await ask(id, { text: m.text, audioUri: m.text ? null : m.audio_path }, m.context, !!m.audio_path && !m.context, m.reply_to ? getMessage(m.reply_to) : null);
  } catch (e) {
    update(id, { kind: 'error', error: errorMessage(e) });
  }
}

export function setActionResult(id: string, result: string) {
  update(id, { action_result: result });
}

export function clearChat() {
  db().runSync('DELETE FROM chat');
  notifyChange();
}
