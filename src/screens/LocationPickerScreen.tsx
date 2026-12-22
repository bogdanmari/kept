import { Camera, Map, type CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addCorrections, getCard } from '../cards';
import { errorMessage, log } from '../db/log';
import { MAP_STYLE } from '../components/MiniMap';
import { Button, Header, IconButton } from '../components/ui';
import { geocodeMany, reverseGeocode, type GeoHit } from '../lib/web';
import { currentCoords, lastCoords } from '../location';
import { useNav } from '../nav';
import { useColors } from '../theme';
import { useToast } from '../toast';
import { decodePlace, encodePlace } from '../values';

/** «Указать на карте»: двигаешь карту под меткой или ищешь адрес строкой, потом «Готово». */
export function LocationPickerScreen({ cardId, field }: { cardId: string; field: string }) {
  const c = useColors();
  const nav = useNav();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const card = getCard(cardId);
  const own = typeof card?.props[field] === 'string' ? decodePlace(card.props[field] as string) : null;
  const start: [number, number] =
    own?.lat != null && own?.lon != null ? [own.lon, own.lat] : card?.lat != null && card?.lon != null ? [card.lon, card.lat] : lastCoords() ? [lastCoords()!.lon, lastCoords()!.lat] : [44.79, 41.72];
  const center = useRef<[number, number]>(start);
  const cam = useRef<CameraRef>(null);
  const [q, setQ] = useState((typeof card?.props[field] === 'string' ? decodePlace(card.props[field] as string)?.name : null) ?? card?.place_name ?? '');
  const [hits, setHits] = useState<GeoHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (card?.lat == null) {
      void currentCoords().then((m) => {
        if (m) cam.current?.jumpTo({ center: [m.lon, m.lat], zoom: 15 });
      });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const search = async () => {
    if (!q.trim()) return;
    setBusy(true);
    try {
      const near = lastCoords() ?? (card?.lat != null && card?.lon != null ? { lat: card.lat, lon: card.lon } : null);
      const r = await geocodeMany(q.trim(), near, 6);
      setHits(r);
      if (!r.length) toast({ text: 'Ничего не нашёл, подвинь карту вручную' });
    } catch (e) {
      toast({ text: `Поиск не удался: ${errorMessage(e)}` });
    } finally {
      setBusy(false);
    }
  };

  const done = async () => {
    setSaving(true);
    const [lon, lat] = center.current;
    try {
      const rev = await reverseGeocode(lat, lon).catch(() => null);
      // Точка пишется в само поле-место: «Название (широта, долгота)»
      const cur = typeof card?.props[field] === 'string' ? decodePlace(card.props[field] as string) : null;
      const name = cur?.name || rev?.name || rev?.address || q.trim() || 'Точка';
      const changes: [string, unknown][] = [[`props.${field}`, encodePlace({ name, lat, lon })]];
      if (rev?.city) changes.push(['props.city', rev.city]);
      addCorrections(cardId, changes);
      toast({ text: 'Место сохранено' });
      nav.pop();
    } catch (e) {
      log('error', 'Не удалось сохранить место', e);
      toast({ text: `Не сохранилось: ${errorMessage(e)}` });
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Указать на карте" small left={<IconButton label="←" onPress={nav.pop} />} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 22, paddingBottom: 10 }}>
        <TextInput
          value={q}
          onChangeText={setQ}
          onSubmitEditing={search}
          placeholder="Адрес или название"
          placeholderTextColor={c.textDim}
          returnKeyType="search"
          style={[styles.input, { flex: 1, color: c.text, borderColor: c.line }]}
        />
        <Button title={busy ? '…' : 'Найти'} kind="secondary" onPress={search} />
      </View>
      <View style={{ flex: 1 }}>
        <Map
          style={{ flex: 1 }}
          mapStyle={MAP_STYLE}
          logo={false}
          attributionPosition={{ top: 8, right: 8 }}
          onRegionDidChange={(e) => {
            center.current = e.nativeEvent.center;
          }}
        >
          <Camera ref={cam} initialViewState={{ center: start, zoom: card?.lat != null ? 16 : 14 }} />
        </Map>
        <View pointerEvents="none" style={styles.pinWrap}>
          <View style={{ alignItems: 'center', marginBottom: 40 }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: '#C8FF3C', borderWidth: 3, borderColor: '#0A0A0A' }} />
            <View style={{ width: 3, height: 14, backgroundColor: '#0A0A0A' }} />
          </View>
        </View>
        {hits.length ? (
          <View style={[styles.hits, { backgroundColor: c.bg, borderColor: c.border }]}>
            <FlatList
              data={hits}
              keyboardShouldPersistTaps="handled"
              keyExtractor={(h) => h.osmId}
              renderItem={({ item }) => (
                <Pressable
                  style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: c.border }}
                  onPress={() => {
                    center.current = [item.lon, item.lat];
                    cam.current?.flyTo({ center: [item.lon, item.lat], zoom: 17 });
                    setHits([]);
                  }}
                >
                  <Text style={{ color: c.text }} numberOfLines={2}>
                    {item.display}
                  </Text>
                </Pressable>
              )}
            />
          </View>
        ) : null}
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
          <Text style={{ color: c.bg, textAlign: 'center', marginBottom: 10, backgroundColor: c.text, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, fontSize: 13, fontWeight: '600', overflow: 'hidden' }}>
            Подвинь карту, чтобы метка стояла на нужном месте
          </Text>
          {saving ? <ActivityIndicator /> : <Button title="Готово" onPress={done} />}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderBottomWidth: 2, paddingHorizontal: 0, paddingVertical: 10, fontSize: 17 },
  pinWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  hits: { position: 'absolute', top: 0, left: 12, right: 12, maxHeight: 260, borderRadius: 18, borderWidth: 1, elevation: 6 },
  bottom: { position: 'absolute', left: 16, right: 16, bottom: 0 },
});
