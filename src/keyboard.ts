import { useEffect, useRef, useState } from 'react';
import { Keyboard, LayoutAnimation, Platform, type LayoutChangeEvent } from 'react-native';

/**
 * Отступ снизу под клавиатуру, без KeyboardAvoidingView.
 * Android рисует приложение под системными панелями (edge-to-edge), и окно при клавиатуре
 * обычно не сжимается. Но на некоторых телефонах сжимается — тогда отступ не нужен.
 * Поэтому смотрим на высоту самого экрана: на сколько он уже сжался, столько из отступа и вычитаем.
 * После закрытия клавиатуры отступ всегда 0 — без белой полосы внизу.
 */
export function useKeyboardPad() {
  const [kb, setKb] = useState(0);
  const [shrunk, setShrunk] = useState(0);
  const base = useRef(0);
  const open = useRef(false);

  useEffect(() => {
    const ease = () => LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity'));
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      open.current = true;
      ease();
      setKb(e.endCoordinates.height);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      open.current = false;
      ease();
      setKb(0);
      setShrunk(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const onLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    if (!open.current || !base.current) {
      base.current = h;
      return;
    }
    setShrunk(Math.max(0, base.current - h));
  };

  return { pad: Math.max(0, kb - shrunk), open: kb > 0, onLayout };
}

/** Просто «клавиатура открыта?» — чтобы прятать нижние подсказки. */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const b = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return open;
}
