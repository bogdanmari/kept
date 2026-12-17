import { Camera, Map, Marker } from '@maplibre/maplibre-react-native';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useColors } from '../theme';

// Светлая, почти бесцветная подложка: цвет на карте дают только точки
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';

export function Pin({ color, selected }: { color: string; selected?: boolean }) {
  const size = selected ? 28 : 20;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: selected ? '#C8FF3C' : color,
        borderWidth: selected ? 3 : 2.5,
        borderColor: selected ? '#0A0A0A' : '#fff',
        elevation: 3,
      }}
      pointerEvents="none"
    />
  );
}

/** «Я здесь»: лаймовая точка в чёрном кольце. */
export function UserDot() {
  return (
    <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(10,10,10,0.12)', alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: '#C8FF3C', borderWidth: 2.5, borderColor: '#0A0A0A' }} />
    </View>
  );
}

export function MiniMap({ lat, lon, color, style }: { lat: number; lon: number; color: string; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  return (
    <View style={[{ height: 170, borderRadius: 18, overflow: 'hidden', backgroundColor: c.surface }, style]} pointerEvents="none">
      <Map style={{ flex: 1 }} mapStyle={MAP_STYLE} logo={false} attribution={false} compass={false} dragPan={false} touchZoom={false}>
        <Camera initialViewState={{ center: [lon, lat], zoom: 14 }} />
        <Marker lngLat={[lon, lat]}>
          <Pin color={color} />
        </Marker>
      </Map>
    </View>
  );
}
