import { File } from 'expo-file-system';
import { ASK, cardLine } from './ai/ask';
import type { AiPart } from './ai/provider';
import { addCorrections, allCards, archiveCard, getCard, searchCards, trashCards, type Card } from './cards';
import { addReminder, cancelAllFor, syncAutoReminders } from './reminders';
import { ensureField, findField, getField, parseValue } from './fields';
import { displayByLabel, displayInfo } from './values';
import { formatDateTime, parseLocal } from './lib/dates';
import { log } from './db/log';
import { todayContext } from './lib/dates';
import { provider } from './pipeline';
import { addTypeField, allTypes, createType, ensureTypeField, getType, setTypeFieldDisplay, typeExists, typeFields } from './types';

export type Action = {
  kind: 'archive' | 'unarchive' | 'delete' | 'edit' | 'create_type' | 'remind' | 'set_display' | 'add_field';
  cardIds: string[];
  changes: { field: string; value: string }[];
  typeLabel?: string;
  typePlural?: string;
  remindAt?: string;
  fieldId?: string;
  display?: string;
  /** add_field: название, тип данных, в какую категорию и (необязательно) значение для card_ids */
  fieldLabel?: string;
  dtype?: string;
  typeId?: string;
  value?: string;
  summary: string;
};

const KINDS = ['archive', 'unarchive', 'delete', 'edit', 'create_type', 'remind', 'set_display', 'add_field'];

export type QA = { question: string; answer: string; cardIds: string[]; action?: Action | null };

const EDITABLE = new Set(['title', 'summary', 'expires_at', 'tags', 'type', 'favorite', 'hidden']);
/** «Когда», «Где», «С кем» — поля категории; если у категории их нет, добавляются. */
const SYSTEM = new Set(['when', 'where', 'with_whom']);
const editable = (f: string) => EDITABLE.has(f) || SYSTEM.has(f.replace(/^props\./, '')) || !!getField(f.replace(/^props\./, '')) || !!findField(f);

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
  const fieldLabel = typeof o.field_label === 'string' ? o.field_label.trim() : '';
  const typeId = typeof o.type_id === 'string' && typeExists(o.type_id) ? o.type_id : undefined;
  if (kind === 'add_field') {
    if (!fieldLabel && !fieldId) return null;
    if (!typeId && !cardIds.length) return null;
  } else if (kind === 'set_display') {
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
    fieldLabel: fieldLabel || undefined,
    dtype: typeof o.dtype === 'string' ? o.dtype : undefined,
    typeId,
    value: typeof o.value === 'string' && o.value.trim() ? o.value.trim() : undefined,
    typeLabel: typeLabel || undefined,
    typePlural: typeof o.type_plural === 'string' ? o.type_plural.trim() || undefined : undefined,
    summary: typeof o.summary === 'string' && o.summary.trim() ? o.summary.trim() : 'Выполнить команду',
  };
}

/** Правка из команды → поле карточки и значение в нормальном виде. */
function toCorrection(field: string, value: string, type?: string | null): [string, unknown] {
  const v = value.trim();
  if (field === 'tags') return ['tags', v.split(',').map((t) => t.trim()).filter(Boolean)];
  if (field === 'favorite' || field === 'hidden') return [field, parseValue('bool', v) === 'да'];
  if (EDITABLE.has(field)) return [field, v || null];
  const k = field.replace(/^props\./, '');
  if (SYSTEM.has(k)) {
    const dtype = (type ? typeFields(getType(type)).find((x) => x.key === k)?.dtype : null) ?? (k === 'when' ? 'date' : k === 'where' ? 'place' : 'person');
    return [`props.${k}`, v ? parseValue(dtype, v) ?? v : null];
  }
  const def = getField(k) ?? findField(field);
  if (!def) return [field, v || null];
  return [`props.${def.id}`, v ? parseValue(def.dtype, v) ?? v : null];
}

/** Выполняет команду после «да». Возвращает короткий итог. */
export async function runAction(a: Action): Promise<string> {
  log('info', `Голосовая команда: ${a.kind}`, a);
  if (a.kind === 'set_display') {
    const f = getField(a.fieldId ?? '');
    const info = displayInfo(a.display) ?? displayByLabel(a.display ?? '');
    if (!f || !info) return 'Такого вида показа нет';
    // Вид живёт в категории: меняем в категории карточки, без карточки — во всех категориях с этим полем
    const fromCards = a.cardIds.map((id) => getCard(id)?.type).filter((t): t is string => !!t);
    const types = (fromCards.length ? [...new Set(fromCards)].map((id) => getType(id)) : allTypes()).filter((t) => typeFields(t).some((x) => x.key === f.id && x.dtype === info.dtype));
    if (!types.length) return 'Такого вида показа нет';
    for (const t of types) setTypeFieldDisplay(t.id, f.id, info.id);
    return `«${f.label}» теперь показывается иначе`;
  }
  if (a.kind === 'add_field') {
    const types = new Set<string>(a.typeId ? [a.typeId] : a.cardIds.map((id) => getCard(id)?.type).filter((t): t is string => !!t));
    const existing = a.fieldId ? getField(a.fieldId) : null;
    const label = existing?.label ?? a.fieldLabel ?? '';
    const key = existing?.id ?? ensureField({ label, dtype: a.dtype });
    for (const t of types) addTypeField(t, getField(key)?.label ?? label, getField(key)?.dtype);
    const def = getField(key);
    if (def && a.value) for (const id of a.cardIds) if (getCard(id)) addCorrections(id, [[`props.${def.id}`, parseValue(def.dtype, a.value)]]);
    const names = [...types].map((t) => `«${getType(t).plural}»`).join(', ');
    return `Поле «${def?.label ?? label}» добавлено${names ? ` в ${names}` : ''}`;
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
      trashCards([id], true);
    } else if (a.kind === 'archive') {
      archiveCard(id, true);
      await cancelAllFor(id);
    } else if (a.kind === 'unarchive') {
      archiveCard(id, false);
      await syncAutoReminders(id);
    } else {
      const type = getCard(id)?.type;
      for (const ch of a.changes) {
        const k = ch.field.replace(/^props\./, '');
        if (type && SYSTEM.has(k)) ensureTypeField(type, k as 'when' | 'where' | 'with_whom');
      }
      addCorrections(id, a.changes.map(({ field, value }) => toCorrection(field, value, type)));
      if (a.changes.some((ch) => /^(props\.)?when$/.test(ch.field))) await syncAutoReminders(id);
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
