import { Camera, Map, Marker } from '@maplibre/maplibre-react-native';
import { useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { allCards } from '../cards';
import { subtitleOf, Thumb } from '../components/CardRow';
import { MAP_STYLE, Pin } from '../components/MiniMap';
import { Button, Header } from '../components/ui';
import { useLive } from '../hooks';
import { useNav } from '../nav';
import { CARD_TYPES, TYPE_META, typeMeta, useColors } from '../theme';
import { VIEWS } from '../views/configs';
import { applyView } from '../views/engine';

export function openRoute(lat: number, lon: number) {
  void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`);
}

export function MapScreen() {
  const c = useColors();
  const nav = useNav();
  const cards = useLive(() => allCards(false)) ?? [];
  const pts = useMemo(() => applyView(cards, VIEWS.map), [cards]);
  const [selId, setSelId] = useState<string | null>(null);
  const sel = pts.find((p) => p.id === selId) ?? null;

  const initial = useMemo(() => {
    if (!pts.length) return { center: [44.79, 41.72] as [number, number], zoom: 11 };
    if (pts.length === 1) return { center: [pts[0].lon!, pts[0].lat!] as [number, number], zoom: 13 };
    const lons = pts.map((p) => p.lon!);
    const lats = pts.map((p) => p.lat!);
    return {
      bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] as [number, number, number, number],
      padding: { top: 60, bottom: 60, left: 40, right: 40 },
    };
  }, [pts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const present = CARD_TYPES.filter((t) => pts.some((p) => p.type === t));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Карта" />
      <View style={{ flex: 1 }}>
        <Map style={{ flex: 1 }} mapStyle={MAP_STYLE} logo={false} attributionPosition={{ bottom: 8, left: 8 }} onPress={() => setSelId(null)}>
          <Camera initialViewState={initial} />
          {pts.map((p) => (
            <Marker key={p.id} id={p.id} lngLat={[p.lon!, p.lat!]} onPress={() => setSelId(p.id)}>
              <Pressable onPress={() => setSelId(p.id)} hitSlop={8}>
                <Pin color={typeMeta(p.type).color} selected={p.id === selId} />
              </Pressable>
            </Marker>
          ))}
        </Map>
        {present.length > 1 && !sel ? (
          <View style={[styles.legend, { backgroundColor: c.surface }]}>
            {present.map((t) => (
              <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: TYPE_META[t].color }} />
                <Text style={{ color: c.text, fontSize: 12 }}>{TYPE_META[t].label}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {!pts.length ? (
          <View style={[styles.hint, { backgroundColor: c.surface }]}>
            <Text style={{ color: c.text }}>Здесь появятся места и площадки событий из твоих карточек.</Text>
          </View>
        ) : null}
        {sel ? (
          <View style={[styles.sheet, { backgroundColor: c.surface, borderColor: c.border }]}>
            <Pressable style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }} onPress={() => nav.push({ name: 'card', id: sel.id })}>
              <Thumb card={sel} size={56} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: 17, fontWeight: '600' }} numberOfLines={2}>
                  {sel.title}
                </Text>
                <Text style={{ color: c.textDim }} numberOfLines={2}>
                  {[sel.address, subtitleOf(sel)].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </Pressable>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Button title="Открыть" kind="secondary" style={{ flex: 1 }} onPress={() => nav.push({ name: 'card', id: sel.id })} />
              <Button title="Маршрут" style={{ flex: 1 }} onPress={() => openRoute(sel.lat!, sel.lon!)} />
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { position: 'absolute', top: 10, left: 10, right: 10, flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: 8, borderRadius: 10, elevation: 2 },
  hint: { position: 'absolute', top: 10, left: 10, right: 10, padding: 12, borderRadius: 10, elevation: 2 },
  sheet: { position: 'absolute', left: 10, right: 10, bottom: 100, padding: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, elevation: 6 },
});
