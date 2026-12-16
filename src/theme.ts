import { useColorScheme } from 'react-native';

export type CardType = 'place' | 'film' | 'book' | 'event' | 'note';

export const CARD_TYPES: CardType[] = ['place', 'film', 'book', 'event', 'note'];

export const TYPE_META: Record<CardType, { label: string; plural: string; icon: string; color: string }> = {
  place: { label: 'Место', plural: 'Места', icon: '📍', color: '#D9643A' },
  film: { label: 'Фильм/сериал', plural: 'Фильмы и сериалы', icon: '🎬', color: '#6C4BD1' },
  book: { label: 'Книга/статья', plural: 'Книги и статьи', icon: '📖', color: '#2F7FB8' },
  event: { label: 'Событие', plural: 'События', icon: '🎟️', color: '#C23B6B' },
  note: { label: 'Заметка', plural: 'Заметки', icon: '📝', color: '#5E7A5A' },
};

export function typeMeta(t: string | null | undefined) {
  return TYPE_META[(t as CardType) in TYPE_META ? (t as CardType) : 'note'];
}

const light = {
  bg: '#F6F3EE',
  surface: '#FFFFFF',
  surfaceAlt: '#EFEBE4',
  text: '#1D221F',
  textDim: '#6A716C',
  border: '#E2DDD4',
  accent: '#2F6B4F',
  accentText: '#FFFFFF',
  danger: '#B3261E',
  warn: '#A46A00',
  dot: '#2F6B4F',
};
const dark: typeof light = {
  bg: '#141715',
  surface: '#1E2220',
  surfaceAlt: '#262B28',
  text: '#ECEFEC',
  textDim: '#9AA39D',
  border: '#313733',
  accent: '#6FBF95',
  accentText: '#0F1A14',
  danger: '#F2B8B5',
  warn: '#E2B65C',
  dot: '#6FBF95',
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}
