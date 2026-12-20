import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform } from 'react-native';

/** Системный выбор даты, затем времени. Отмена времени = только дата. */
export function pickDateTime(initial: Date, withTime: boolean, onPick: (d: Date, withTime: boolean) => void, askTime = true) {
  if (Platform.OS !== 'android') return;
  DateTimePickerAndroid.open({
    value: initial,
    mode: 'date',
    onChange: (ev, date) => {
      if (ev.type !== 'set' || !date) return;
      if (!askTime) {
        onPick(date, false);
        return;
      }
      DateTimePickerAndroid.open({
        value: withTime ? initial : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 19, 0),
        mode: 'time',
        is24Hour: true,
        onChange: (ev2, time) => {
          if (ev2.type === 'set' && time) {
            onPick(new Date(date.getFullYear(), date.getMonth(), date.getDate(), time.getHours(), time.getMinutes()), true);
          } else {
            onPick(date, false);
          }
        },
      });
    },
  });
}
