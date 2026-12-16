import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import { Text, View } from 'react-native';

export default function App() {
  const extra = Constants.expoConfig?.extra ?? {};
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F4EFE6' }}>
      <Text style={{ fontSize: 32, fontWeight: '700', color: '#1F2A24' }}>Kept</Text>
      <Text style={{ marginTop: 8, color: '#5B6660' }}>сборка {String(extra.buildNumber)} · {String(extra.commit)}</Text>
      <StatusBar style="auto" />
    </View>
  );
}
