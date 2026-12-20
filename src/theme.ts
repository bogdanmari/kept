import { useColorScheme } from 'react-native';

import { getType } from './types';

export type CardType = string;

export function typeMeta(t: string | null | undefined) {
  return getType(t);
}

// Стиль «Журнал»: белый, почти монохромный, характер даёт шрифт. Один акцент — лайм.
// Цвет приходит только из обложек и фото самих карточек.
const light = {
  bg: '#FFFFFF',
  surface: '#F3F3F1',
  surfaceAlt: '#EAEAE7',
  text: '#0A0A0A',
  textDim: '#868686',
  border: '#EFEFEC',
  line: '#0A0A0A',
  accent: '#0A0A0A',
  accentText: '#FFFFFF',
  lime: '#C8FF3C',
  limeText: '#0A0A0A',
  danger: '#D93025',
  warn: '#8A6D00',
  dot: '#0A0A0A',
  pill: '#0A0A0A',
  pillText: 'rgba(200,255,60,0.85)',
  pillBorder: '#0A0A0A',
  dark: false,
};
const dark: typeof light = {
  bg: '#0A0A0A',
  surface: '#161616',
  surfaceAlt: '#222224',
  text: '#EDEDEF',
  textDim: '#8D8D93',
  border: '#1F1F22',
  line: '#EDEDEF',
  accent: '#EDEDEF',
  accentText: '#0A0A0A',
  lime: '#C8FF3C',
  limeText: '#0A0A0A',
  danger: '#FF6B5E',
  warn: '#E2B65C',
  dot: '#C8FF3C',
  pill: '#1C1C1E',
  pillText: '#EDEDEF',
  pillBorder: '#2A2A2D',
  dark: true,
};

export type Colors = typeof light;

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? dark : light;
}
