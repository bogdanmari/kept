import type { Skill } from './skill';

export type AiPart =
  | { kind: 'text'; text: string }
  | { kind: 'media'; mime: string; base64: string; label: string };

import type { CardTypeDef } from '../types';

export type AiInput = { parts: AiPart[]; context: string; types: CardTypeDef[] };

export type AiResult = { json: Record<string, unknown>; model: string; raw: string };

/** Единый интерфейс: сменить Gemini на другого провайдера = написать новый адаптер. */
export interface AiProvider {
  id: string;
  classify(input: AiInput, skill: Skill): Promise<AiResult>;
}

export class AiError extends Error {
  constructor(message: string, public retryable: boolean, public details?: unknown) {
    super(message);
    this.name = 'AiError';
  }
}
