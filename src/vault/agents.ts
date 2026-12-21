// Инструкции агентов лежат файлами в Kept/Settings/agents. Встроенные тексты — запасные:
// если файл удалён или пуст, работает встроенная инструкция.
import { ARCHIVIST } from '../ai/skill';
import { ASK } from '../ai/ask';

export type AgentId = 'parser' | 'assistant' | 'search' | 'librarian';

type AgentDef = { id: AgentId; file: string; title: string; builtin: string; apply?: (prompt: string) => void };

const BUILTIN_PARSER = ARCHIVIST.prompt;
const BUILTIN_ASSISTANT = ASK.prompt;

export const AGENTS: AgentDef[] = [
  { id: 'parser', file: 'parser.md', title: 'Разборщик', builtin: BUILTIN_PARSER, apply: (p) => void (ARCHIVIST.prompt = p) },
  { id: 'assistant', file: 'assistant.md', title: 'Ассистент', builtin: BUILTIN_ASSISTANT, apply: (p) => void (ASK.prompt = p) },
  {
    id: 'search',
    file: 'search.md',
    title: 'Поиск',
    builtin: 'Пока Поиск встроен в Ассистента: вопросы в чате ищут по карточкам по его инструкции (assistant.md). Этот файл пока не используется.',
  },
  {
    id: 'librarian',
    file: 'librarian.md',
    title: 'Библиотекарь',
    builtin: 'Библиотекарь появится позже: будет искать дубли, старые дела и предлагать порядок в Ленте. Этот файл пока не используется.',
  },
];

/** Текст из файла (или null = встроенный). */
export function applyAgent(id: AgentId, prompt: string | null) {
  const a = AGENTS.find((x) => x.id === id);
  if (!a?.apply) return;
  a.apply(prompt && prompt.trim() ? prompt : a.builtin);
}
