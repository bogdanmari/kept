import type { ComponentProps } from 'react';
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextProps, type TextStyle } from 'react-native';

/** Шрифт Onest во всём приложении. На Android вес задаётся отдельным файлом шрифта. */
const FAMILY: Record<string, string> = {
  '100': 'Onest_400Regular',
  '200': 'Onest_400Regular',
  '300': 'Onest_400Regular',
  '400': 'Onest_400Regular',
  normal: 'Onest_400Regular',
  '500': 'Onest_500Medium',
  '600': 'Onest_600SemiBold',
  '700': 'Onest_700Bold',
  bold: 'Onest_700Bold',
  '800': 'Onest_800ExtraBold',
  '900': 'Onest_900Black',
};

export function fontStyle(style: TextProps['style']): TextStyle {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  if (flat.fontFamily) return flat;
  const { fontWeight, ...rest } = flat;
  return { ...rest, fontFamily: FAMILY[String(fontWeight ?? '400')] ?? FAMILY['400'] };
}

export function Text(props: ComponentProps<typeof RNText>) {
  return <RNText {...props} style={fontStyle(props.style)} />;
}

export function TextInput(props: ComponentProps<typeof RNTextInput>) {
  return <RNTextInput {...props} style={fontStyle(props.style)} />;
}
