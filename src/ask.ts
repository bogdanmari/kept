import { File } from 'expo-file-system';
import { ASK, cardLine } from './ai/ask';
import type { AiPart } from './ai/provider';
import { addCorrections, allCards, archiveCard, deleteCard, getCard, searchCards, type Card } from './cards';
import { addReminder, cancelAllFor, syncAutoReminders } from './reminders';
import { findField, getField, parseValue, setFieldDisplay } from './fields';
import { formatDateTime, parseLocal } from './lib/dates';
import { log } from './db/log';
import { todayContext } from './lib/dates';
import { provider } from './pipeline';
import { allTypes, createType, typeExists } from './types';

export type Action = {
  kind: 'archive' | 'unarchive' | 'delete' | 'edit' | 'create_type' | 'remind' | 'set_display';
  cardIds: string[];
  changes: { field: string; value: string }[];
  typeLabel?: string;
  typePlural?: string;
  remindAt?: string;
  fieldId?: string;
  display?: string;
  summary: string;
};

const KINDS = ['archive', 'unarchive', 'delete', 'edit', 'create_type', 'remind', 'set_display'];

export type QA = { question: string; answer: string; cardIds: string[]; action?: Action | null };

const EDITABLE = new Set(['title', 'summary', 'date_start', 'date_end', 'expires_at', 'with_whom', 'place_name', 'address', 'tags', 'type', 'favorite', 'hidden']);
const editable = (f: string) => EDITABLE.has(f) || !!getField(f.replace(/^props\./, '')) || !!findField(f);

function parseAction(a: unknown): Action | null {
  if (!a || typeof a !== 'object') return null;
  const o = a as Record<string, unknown>;
  const kind = o.kind;
  if (typeof kind !== 'string' || !KINDS.includes(kind)) return null;
  const cardIds = (Array.isArray(o.card_ids) ? o.card_ids : []).filter((id): id is string => typeof id === 'string' && !!getCard(id));
  const changes = (Array.isArray(o.changes) ? o.changes : [])
    .map((x) => x as { field?: unknown; value?: unknown })
    .filter((x) => typeof x.field === 'string' && editable(x.field))
    .map((x) => ({ field: String(x.field), value: x.value == null ? '' : String(x.value) }))
    .filter((x) => x.field !== 'type' || typeExists(x.value));
  const typeLabel = typeof o.type_label === 'string' ? o.type_label.trim() : '';
  const remindAt = typeof o.remind_at === 'string' ? o.remind_at : undefined;
  const fieldId = typeof o.field_id === 'string' ? (getField(o.field_id) ?? findField(o.field_id))?.id : undefined;
  const display = typeof o.display === 'string' ? o.display : undefined;
  if (kind === 'set_display') {
    if (!fieldId || !display) return null;
  } else if (kind === 'create_type' ? !typeLabel : !cardIds.length) return null;
  if (kind === 'edit' && !changes.length) return null;
  if (kind === 'remind' && !(remindAt && parseLocal(remindAt))) return null;
  return {
    kind: kind as Action['kind'],
    remindAt,
    fieldId,
    display,
    cardIds,
    changes,
    typeLabel: typeLabel || undefined,
    typePlural: typeof o.type_plural === 'string' ? o.type_plural.trim() || undefined : undefined,
    summary: typeof o.summary === 'string' && o.summary.trim() ? o.summary.trim() : 'Выполнить команду',
  };
}

/** Правка из команды → поле карточки и значение в нормальном виде. */
function toCorrection(field: string, value: string): [string, unknown] {
  const v = value.trim();
  if (field === 'tags') return ['tags', v.split(',').map((t) => t.trim()).filter(Boolean)];
  if (field === 'favorite' || field === 'hidden') return [field, parseValue('bool', v) === true];
  if (EDITABLE.has(field)) return [field, v || null];
  const def = getField(field.replace(/^props\./, '')) ?? findField(field);
  if (!def) return [field, v || null];
  return [`props.${def.id}`, v ? parseValue(def.dtype, v) : null];
}

/** Выполняет команду после «да». Возвращает короткий итог. */
export async function runAction(a: Action): Promise<string> {
  log('info', `Голосовая команда: ${a.kind}`, a);
  if (a.kind === 'set_display') {
    const f = getField(a.fieldId ?? '');
    if (!f || !setFieldDisplay(f.id, a.display ?? '')) return 'Такого вида показа нет';
    return `«${f.label}» теперь показывается иначе`;
  }
  if (a.kind === 'remind') {
    const at = parseLocal(a.remindAt ?? '');
    if (!at || at.getTime() < Date.now()) return 'Это время уже прошло';
    for (const id of a.cardIds) if (getCard(id)) await addReminder(id, at);
    return `Напомню ${formatDateTime(at.toISOString())}`;
  }
  if (a.kind === 'create_type') {
    const cap = (x?: string) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);
    createType({ label: cap(a.typeLabel)!, plural: cap(a.typePlural) });
    return `Тип «${cap(a.typePlural ?? a.typeLabel)}» создан`;
  }
  for (const id of a.cardIds) {
    if (!getCard(id)) continue;
    if (a.kind === 'delete') {
      await cancelAllFor(id);
      deleteCard(id);
    } else if (a.kind === 'archive') {
      archiveCard(id, true);
      await cancelAllFor(id);
    } else if (a.kind === 'unarchive') {
      archiveCard(id, false);
      await syncAutoReminders(id);
    } else {
      addCorrections(id, a.changes.map(({ field, value }) => toCorrection(field, value)));
      if (a.changes.some((ch) => ch.field === 'date_start')) await syncAutoReminders(id);
    }
  }
  const n = a.cardIds.length;
  const what = n === 1 ? 'карточка' : n < 5 ? 'карточки' : 'карточек';
  if (a.kind === 'delete') return `Удалено: ${n} ${what}`;
  if (a.kind === 'archive') return `В архиве: ${n} ${what}`;
  if (a.kind === 'unarchive') return `Вернул из архива: ${n} ${what}`;
  return `Изменено: ${n} ${what}`;
}

const MAX_CARDS = 300;

/** Вопрос к своим карточкам: один запрос к ИИ. Голос + короткий список карточек. */
export async function askMemory(
  input: { audioUri?: string | null; text?: string | null },
  history: QA[],
  opts: { scope?: string[] | null; decide?: boolean } = {},
): Promise<QA & { cards: Card[]; intent: 'ask' | 'save' }> {
  let cards = allCards(true, true).sort((a, b) => Number(!!a.archived_at) - Number(!!b.archived_at));
  if (opts.scope?.length) {
    const s = new Set(opts.scope);
    cards = cards.filter((c) => s.has(c.id));
  }
  if (cards.length > MAX_CARDS && input.text) {
    const found = searchCards(input.text, { archived: null, types: [], period: 'all', hidden: true });
    const seen = new Set(found.map((c) => c.id));
    cards = [...found, ...cards.filter((c) => !seen.has(c.id))];
  }
  cards = cards.slice(0, MAX_CARDS);
  const lines = [
    history.length ? `Разговор до этого (слова «эта», «её», «ту заметку» относятся к карточкам из последних ответов):\n${history.map((h) => `— ${h.question}\n— ${h.answer}${h.cardIds.length ? ` [показаны карточки: ${h.cardIds.join(', ')}]` : ''}`).join('\n')}` : null,
    opts.decide
      ? 'Сначала реши intent: save, если человек просто диктует, что запомнить (мысль, место, фильм, покупку, заметку); ask, если это вопрос или просьба что-то найти или сделать с карточками. Если save — answer и card_ids пустые, action none, но question (расшифровку) заполни.'
      : null,
    opts.scope?.length ? 'Вопрос задан внутри раздела: отвечай только по карточкам ниже.' : null,
    input.text ? `Вопрос: ${input.text}` : 'Вопрос задан голосом, аудио ниже.',
    `Карточки (${cards.length}):\n${cards.map(cardLine).join('\n') || '(пока ничего не сохранено)'}`,
  ].filter(Boolean);
  const parts: AiPart[] = [{ kind: 'text', text: lines.join('\n\n') }];
  if (input.audioUri) parts.push({ kind: 'media', mime: 'audio/mp4', base64: await new File(input.audioUri).base64(), label: 'question' });
  const p = await provider();
  const r = await p.classify({ parts, context: todayContext(), types: allTypes() }, ASK);
  const j = r.json as { question?: string; answer?: string; card_ids?: string[]; action?: unknown; intent?: string };
  const action = parseAction(j.action);
  const ids = (Array.isArray(j.card_ids) ? j.card_ids : []).filter((id) => typeof id === 'string');
  const found = ids.map((id) => getCard(id)).filter((c): c is Card => !!c);
  log('ai', `Вопрос: ${j.question ?? input.text ?? ''}`, { answer: j.answer, ids, action, model: r.model });
  return { question: j.question || input.text || '…', answer: j.answer || 'Не получилось ответить.', cardIds: found.map((c) => c.id), cards: found, action, intent: opts.decide && j.intent === 'save' ? 'save' : 'ask' };
}
