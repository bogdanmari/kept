import { Camera, Map, Marker } from '@maplibre/maplibre-react-native';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useColors } from '../theme';

export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

export function Pin({ color, selected }: { color: string; selected?: boolean }) {
  const size = selected ? 26 : 20;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        borderWidth: 3,
        borderColor: '#fff',
        elevation: 3,
      }}
      pointerEvents="none"
    />
  );
}

export function UserDot() {
  return (
    <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#2F80ED33', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: '#2F80ED', borderWidth: 2, borderColor: '#fff' }} />
    </View>
  );
}

export function MiniMap({ lat, lon, color, style }: { lat: number; lon: number; color: string; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return (
    <View style={[{ height: 160, borderRadius: 14, overflow: 'hidden', backgroundColor: c.surfaceAlt }, style]} pointerEvents="none">
      <Map style={{ flex: 1 }} mapStyle={MAP_STYLE} logo={false} attribution={false} compass={false} dragPan={false} touchZoom={false}>
        <Camera initialViewState={{ center: [lon, lat], zoom: 14 }} />
        <Marker lngLat={[lon, lat]}>
          <Pin color={color} />
        </Marker>
      </Map>
    </View>
  );
}
