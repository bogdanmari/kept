import { Camera, Map, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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


export function MapScreen() {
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
      <Header title="Карта" left={<IconButton label="←" onPress={nav.pop} />} />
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
              <Pin color={typeMeta(p.type).color} selected={p.id === selId} />
            </Marker>
          ))}
        </Map>
        {present.length > 1 && !sel ? (
          <View style={[styles.legend, { backgroundColor: c.surface }]}>
            {present.map((t) => (
              <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.color }} />
                <Text style={{ color: c.text, fontSize: 12 }}>{t.label}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {!pts.length ? (
          <View style={[styles.hint, { backgroundColor: c.surface }]}>
            <Text style={{ color: c.text }}>Здесь появятся места и площадки событий из твоих карточек.</Text>
          </View>
        ) : null}
        {me && !sel ? (
          <Pressable
            style={[styles.meBtn, { backgroundColor: c.surface, bottom: insets.bottom + 20 }]}
            onPress={() => cam.current?.flyTo({ center: [me.lon, me.lat], zoom: 14 })}
          >
            <Text style={{ fontSize: 20 }}>📍</Text>
          </Pressable>
        ) : null}
        {sel ? (
          <BottomSheet
            key={sel.id}
            onClose={() => setSelId(null)}
            compact={
              <View style={{ paddingHorizontal: 16 }}>
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                  <Thumb card={sel} size={56} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: c.text, fontSize: 17, fontWeight: '600' }} numberOfLines={2}>
                      {sel.title}
                    </Text>
                    <Text style={{ color: c.textDim }} numberOfLines={2}>
                      {[sel.address, subtitleOf(sel)].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <IconButton label="✕" size={18} onPress={() => setSelId(null)} />
                </View>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <Button title="Маршрут" style={{ flex: 1 }} onPress={() => openRoute(sel.lat!, sel.lon!)} />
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
  legend: { position: 'absolute', top: 10, left: 10, right: 90, flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: 8, borderRadius: 10, elevation: 2 },
  hint: { position: 'absolute', top: 10, left: 10, right: 10, padding: 12, borderRadius: 10, elevation: 2 },
  meBtn: { position: 'absolute', right: 14, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', elevation: 4 },
});
