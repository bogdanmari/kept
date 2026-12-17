import * as Location from 'expo-location';
import { log } from './db/log';

export type Coords = { lat: number; lon: number };

let last: { c: Coords; at: number } | null = null;
let asked = false;

/** Геолокация берётся автоматически, когда нужна. Разрешение спрашивается один раз. */
export async function currentCoords(opts: { ask?: boolean; fresh?: boolean } = {}): Promise<Coords | null> {
  try {
    if (last && Date.now() - last.at < 5 * 60_000 && !opts.fresh) return last.c;
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && opts.ask !== false && !asked && perm.canAskAgain) {
      asked = true;
      perm = await Location.requestForegroundPermissionsAsync();
    }
    if (!perm.granted) return null;
    let pos = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60_000 });
    if (!pos || opts.fresh) {
      pos = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((r) => setTimeout(() => r(null), 8000)),
      ]);
    }
    if (!pos) return last?.c ?? null;
    last = { c: { lat: pos.coords.latitude, lon: pos.coords.longitude }, at: Date.now() };
    return last.c;
  } catch (e) {
    log('warn', 'Геолокация недоступна', e);
    return null;
  }
}

export function lastCoords(): Coords | null {
  return last?.c ?? null;
}
