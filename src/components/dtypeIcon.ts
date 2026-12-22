// Иконки типов данных (настройка карточки, «+ Поле»).
import type { DataType } from '../fields';
import type { IconName } from './Icon';

export const DTYPE_ICON: Record<DataType, IconName> = {
  string: 'lines',
  text: 'text',
  number: 'hash',
  bool: 'toggle',
  rating: 'star',
  money: 'money',
  date: 'cal',
  period: 'event',
  duration: 'clock',
  place: 'place',
  link: 'link',
  person: 'person',
  one_of: 'radio',
  many_of: 'checkbox',
  checklist: 'checklist',
  card_link: 'link',
  file: 'image',
};
