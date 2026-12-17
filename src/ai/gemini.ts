import { AiError, type AiInput, type AiProvider, type AiResult } from './provider';
import { renderSkillPrompt, type Skill } from './skill';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export class GeminiProvider implements AiProvider {
  id = 'gemini';
  constructor(private apiKey: string, private model: string, private fallbackModel?: string) {}

  async classify(input: AiInput, skill: Skill): Promise<AiResult> {
    try {
      return await this.call(this.model, input, skill);
    } catch (e) {
      // Перегрузка или таймаут основной модели: пробуем запасную
      const overloaded = e instanceof AiError && (/\b(503|500)\b/.test(e.message) || /aborted|Нет связи/.test(e.message));
      if (overloaded && this.fallbackModel && this.fallbackModel !== this.model) {
        return await this.call(this.fallbackModel, input, skill);
      }
      throw e;
    }
  }

  private async call(model: string, input: AiInput, skill: Skill): Promise<AiResult> {
    if (!this.apiKey) throw new AiError('Не задан ключ Gemini. Открой Настройки и вставь ключ.', false);
    const parts = input.parts.map((p) =>
      p.kind === 'text' ? { text: p.text } : { inline_data: { mime_type: p.mime, data: p.base64 } },
    );
    const body = {
      systemInstruction: { parts: [{ text: renderSkillPrompt(skill, input.context, input.types) }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: skill.schema,
        temperature: 0.2,
      },
    };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60_000);
    let res: Response;
    try {
      res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (e) {
      throw new AiError(`Нет связи с Gemini: ${e instanceof Error ? e.message : String(e)}`, true);
    } finally {
      clearTimeout(timer);
    }
    const raw = await res.text();
    if (!res.ok) {
      let msg = raw;
      try {
        msg = JSON.parse(raw)?.error?.message ?? raw;
      } catch {}
      const retryable = res.status === 429 || res.status >= 500;
      throw new AiError(`Gemini ответил ${res.status}: ${String(msg).slice(0, 300)}`, retryable, raw.slice(0, 4000));
    }
    let data: any;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new AiError('Gemini вернул не JSON', true, raw.slice(0, 4000));
    }
    const cand = data?.candidates?.[0];
    const text: string | undefined = cand?.content?.parts?.filter((p: any) => typeof p.text === 'string' && !p.thought).map((p: any) => p.text).join('');
    if (!text) {
      throw new AiError(`Пустой ответ Gemini (${cand?.finishReason ?? data?.promptFeedback?.blockReason ?? 'нет причины'})`, true, raw.slice(0, 4000));
    }
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AiError('Ответ Gemini не по схеме', true, text.slice(0, 4000));
    }
    return { json, model: data?.modelVersion ?? model, raw: text };
  }
}
