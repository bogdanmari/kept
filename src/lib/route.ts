import { Linking } from 'react-native';

export function openRoute(lat: number, lon: number) {
  void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`);
}
