import * as SecureStore from 'expo-secure-store';

const KEY_API = 'gemini_api_key';
const KEY_MODEL = 'gemini_model';

// Lite быстрее (1–6 с) и реже перегружена; Flash умнее, но на бесплатном уровне часто отвечает 503.
export const DEFAULT_MODEL = 'gemini-flash-lite-latest';
export const FALLBACK_MODEL = 'gemini-flash-latest';
export const MODEL_OPTIONS = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-pro-latest'];

const BUILT_IN_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY ?? '';

let cache: { apiKey: string; model: string } | null = null;

export async function loadSettings() {
  if (cache) return cache;
  let apiKey = '';
  let model = DEFAULT_MODEL;
  try {
    apiKey = (await SecureStore.getItemAsync(KEY_API)) ?? '';
    model = (await SecureStore.getItemAsync(KEY_MODEL)) ?? DEFAULT_MODEL;
  } catch {}
  cache = { apiKey, model };
  return cache;
}

export async function getApiKey(): Promise<string> {
  const s = await loadSettings();
  return s.apiKey || BUILT_IN_KEY;
}

export function hasBuiltInKey() {
  return !!BUILT_IN_KEY;
}

export async function getModel(): Promise<string> {
  return (await loadSettings()).model;
}

export async function saveSettings(apiKey: string, model: string) {
  await SecureStore.setItemAsync(KEY_API, apiKey.trim());
  await SecureStore.setItemAsync(KEY_MODEL, model.trim() || DEFAULT_MODEL);
  cache = { apiKey: apiKey.trim(), model: model.trim() || DEFAULT_MODEL };
}
