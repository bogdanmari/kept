import { Camera, Map, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { Icon } from '../components/Icon';
import { openRoute } from '../lib/route';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { allCards } from '../cards';
import { BottomSheet } from '../components/BottomSheet';
import { subtitleOf, Thumb } from '../components/CardRow';
import { MAP_STYLE, Pin, UserDot } from '../components/MiniMap';
import { Button, Header, IconButton } from '../components/ui';
import { useLive } from '../hooks';
import { currentCoords, lastCoords, type Coords } from '../location';
import { useNav } from '../nav';
import { typeMeta, useColors } from '../theme';
import { allTypes } from '../types';
import { VIEWS } from '../views/configs';
import { applyView } from '../views/engine';
import { CardScreen } from './CardScreen';


export function MapScreen({ bare }: { bare?: boolean } = {}) {
  const c = useColors();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const cards = useLive(() => allCards(false)) ?? [];
  const pts = useMemo(() => applyView(cards, VIEWS.map), [cards]);
  const [selId, setSelId] = useState<string | null>(null);
  const [me, setMe] = useState<Coords | null>(lastCoords());
  const zoom = useRef(12);
  const cam = useRef<CameraRef>(null);
  const sel = pts.find((p) => p.id === selId) ?? null;

  useEffect(() => {
    void currentCoords({ fresh: true }).then((m) => {
      if (!m) return;
      setMe(m);
      cam.current?.jumpTo({ center: [m.lon, m.lat], zoom: 12 });
    });
  }, []);

  const initial = useMemo(() => {
    if (me) return { center: [me.lon, me.lat] as [number, number], zoom: 12 };
    if (!pts.length) return { center: [44.79, 41.72] as [number, number], zoom: 11 };
    if (pts.length === 1) return { center: [pts[0].lon!, pts[0].lat!] as [number, number], zoom: 13 };
    const lons = pts.map((p) => p.lon!);
    const lats = pts.map((p) => p.lat!);
    return {
      bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)] as [number, number, number, number],
      padding: { top: 60, bottom: 60, left: 40, right: 40 },
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Нажатие на карту: ищем ближайшую точку в радиусе ~28 px
  const onMapPress = (lngLat: [number, number]) => {
    const [lon, lat] = lngLat;
    const degPerPx = 360 / (256 * Math.pow(2, zoom.current));
    const thr = 28 * degPerPx;
    let best: { id: string; d: number } | null = null;
    for (const p of pts) {
      const dx = (p.lon! - lon) * Math.cos((lat * Math.PI) / 180);
      const dy = p.lat! - lat;
      const d = Math.sqrt(dx * dx + dy * dy) / Math.cos((lat * Math.PI) / 180);
      if (d < thr && (!best || d < best.d)) best = { id: p.id, d };
    }
    setSelId(best ? best.id : null);
  };

  const present = allTypes().filter((t) => pts.some((p) => p.type === t.id));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {bare ? <View style={{ height: 10 }} /> : <Header title="Карта" small left={<IconButton label="←" onPress={nav.pop} />} />}
      <View style={{ flex: 1 }}>
        <Map
          style={{ flex: 1 }}
          mapStyle={MAP_STYLE}
          logo={false}
          attributionPosition={{ top: 8, right: 8 }}
          onPress={(e) => onMapPress(e.nativeEvent.lngLat)}
          onRegionDidChange={(e) => {
            zoom.current = e.nativeEvent.zoom;
          }}
        >
          <Camera ref={cam} initialViewState={initial} />
          {me ? (
            <Marker lngLat={[me.lon, me.lat]}>
              <UserDot />
            </Marker>
          ) : null}
          {pts.map((p) => (
            <Marker key={p.id} id={p.id} lngLat={[p.lon!, p.lat!]} onPress={() => setSelId(p.id)}>
              <Pin color={c.text} selected={p.id === selId} />
            </Marker>
          ))}
        </Map>
        {pts.length && !sel ? (
          <View style={[styles.legend, { backgroundColor: c.text }]}>
            <Text style={{ color: c.bg, fontSize: 13, fontWeight: '700' }}>
              {pts.length} {present.length === 1 ? present[0].plural.toLowerCase() : 'на карте'}
            </Text>
          </View>
        ) : null}
        {!pts.length ? (
          <View style={[styles.hint, { backgroundColor: c.bg }]}>
            <Text style={{ color: c.text, fontWeight: '600' }}>Здесь появятся места и площадки событий из твоих карточек.</Text>
          </View>
        ) : null}
        {me && !sel ? (
          <Pressable
            style={[styles.meBtn, { backgroundColor: c.bg, borderColor: c.line, bottom: insets.bottom + 20 }]}
            onPress={() => cam.current?.flyTo({ center: [me.lon, me.lat], zoom: 14 })}
          >
            <Icon name="locate" size={22} />
          </Pressable>
        ) : null}
        {sel ? (
          <BottomSheet
            key={sel.id}
            onClose={() => setSelId(null)}
            compact={
              <View style={{ paddingHorizontal: 22 }}>
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <Thumb card={sel} size={56} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4 }} numberOfLines={2}>
                      {sel.title}
                    </Text>
                    <Text style={{ color: c.textDim }} numberOfLines={2}>
                      {[sel.address, subtitleOf(sel)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <IconButton label="✕" size={18} onPress={() => setSelId(null)} />
                </View>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <Button title="Маршрут" icon="route" style={{ flex: 1 }} onPress={() => openRoute(sel.lat!, sel.lon!)} />
                </View>
                <Text style={{ color: c.textDim, fontSize: 12, textAlign: 'center', marginTop: 8 }}>Потяни вверх, чтобы открыть карточку</Text>
              </View>
            }
            full={<CardScreen id={sel.id} embedded onClose={() => setSelId(null)} />}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { position: 'absolute', top: 12, left: 14, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18 },
  hint: { position: 'absolute', top: 12, left: 14, right: 14, padding: 14, borderRadius: 18, elevation: 2 },
  meBtn: { position: 'absolute', right: 16, width: 50, height: 50, borderRadius: 25, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', elevation: 3 },
});
