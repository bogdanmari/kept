// Загрузка страниц и внешних баз. Всё бесплатное, без ключей.

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
export const APP_UA = 'Kept-prototype/0.1 (personal memory app)';

export async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 15000): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function meta(html: string, key: string): string | null {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, 'i');
  const m = re1.exec(html) ?? re2.exec(html);
  return m ? decodeEntities(m[1]).trim() || null : null;
}

export type PageInfo = {
  finalUrl: string;
  title: string | null;
  description: string | null;
  image: string | null;
  siteName: string | null;
  text: string | null;
  coords: { lat: number; lon: number } | null;
};

export function coordsFromUrl(url: string): { lat: number; lon: number } | null {
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&](?:q|ll|query)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/];
  for (const p of pats) {
    const m = p.exec(decodeURIComponent(url));
    if (m) {
      const lat = +m[1];
      const lon = +m[2];
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
    }
  }
  return null;
}

export async function fetchPage(url: string): Promise<PageInfo> {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ru,en;q=0.8' } }, 15000);
  const finalUrl = res.url || url;
  let html = '';
  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('html') || ct.includes('text') || !ct) {
    html = (await res.text()).slice(0, 1_500_000);
  }
  const title = meta(html, 'og:title') ?? (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ? decodeEntities(/<title[^>]*>([^<]*)<\/title>/i.exec(html)![1]).trim() : null);
  const description = meta(html, 'og:description') ?? meta(html, 'description');
  let image = meta(html, 'og:image') ?? meta(html, 'twitter:image');
  if (image && image.startsWith('/')) {
    try {
      image = new URL(image, finalUrl).toString();
    } catch {}
  }
  const siteName = meta(html, 'og:site_name');
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const text = decodeEntities(body).replace(/\s+/g, ' ').trim().slice(0, 4000) || null;
  return { finalUrl, title, description, image, siteName, text, coords: coordsFromUrl(finalUrl) ?? coordsFromUrl(url) };
}

let lastNominatim = 0;
async function nominatimWait() {
  const wait = lastNominatim + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastNominatim = Date.now();
}

export type GeoHit = { lat: number; lon: number; display: string; osmId: string };

/** Поиск адреса/места. near — ищем в первую очередь рядом с человеком. */
export async function geocodeMany(q: string, near?: { lat: number; lon: number } | null, limit = 5): Promise<GeoHit[]> {
  await nominatimWait();
  const vb = near ? `&viewbox=${near.lon - 0.4},${near.lat + 0.3},${near.lon + 0.4},${near.lat - 0.3}` : '';
  const res = await fetchWithTimeout(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&accept-language=ru${vb}&q=${encodeURIComponent(q)}`,
    { headers: { 'User-Agent': APP_UA } },
  );
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const arr = (await res.json()) as any[];
  return (arr ?? []).map((r) => ({ lat: +r.lat, lon: +r.lon, display: r.display_name, osmId: `${r.osm_type}:${r.osm_id}` }));
}

export async function reverseGeocode(lat: number, lon: number): Promise<{ address: string; city: string | null; name: string | null } | null> {
  await nominatimWait();
  const res = await fetchWithTimeout(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=ru&lat=${lat}&lon=${lon}`,
    { headers: { 'User-Agent': APP_UA } },
  );
  if (!res.ok) return null;
  const j = await res.json();
  const a = j?.address ?? {};
  const street = [a.road, a.house_number].filter(Boolean).join(' ');
  return {
    address: street || (j?.display_name ?? '').split(',').slice(0, 2).join(','),
    city: a.city ?? a.town ?? a.village ?? null,
    name: j?.name || null,
  };
}

export async function geocode(q: string, near?: { lat: number; lon: number } | null): Promise<GeoHit | null> {
  if (near) {
    const hits = await geocodeMany(q, near, 5);
    if (!hits.length) return null;
    // ближайший к человеку
    const d = (h: GeoHit) => (h.lat - near.lat) ** 2 + (h.lon - near.lon) ** 2;
    return hits.sort((a, b) => d(a) - d(b))[0];
  }
  await nominatimWait();
  const res = await fetchWithTimeout(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=ru&q=${encodeURIComponent(q)}`,
    { headers: { 'User-Agent': APP_UA } },
  );
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const arr = (await res.json()) as any[];
  if (!arr?.length) return null;
  const r = arr[0];
  return { lat: +r.lat, lon: +r.lon, display: r.display_name, osmId: `${r.osm_type}:${r.osm_id}` };
}

export async function wikiLookup(q: string): Promise<{ title: string; extract: string | null; image: string | null; url: string } | null> {
  const s = await fetchWithTimeout(
    `https://ru.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=1&srsearch=${encodeURIComponent(q)}`,
    { headers: { 'User-Agent': APP_UA } },
  );
  if (!s.ok) return null;
  const sj = await s.json();
  const title: string | undefined = sj?.query?.search?.[0]?.title;
  if (!title) return null;
  const r = await fetchWithTimeout(`https://ru.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, {
    headers: { 'User-Agent': APP_UA },
  });
  if (!r.ok) return null;
  const j = await r.json();
  return {
    title: j.title ?? title,
    extract: j.extract ?? null,
    image: j.thumbnail?.source ?? j.originalimage?.source ?? null,
    url: j.content_urls?.mobile?.page ?? `https://ru.wikipedia.org/wiki/${encodeURIComponent(title)}`,
  };
}

export async function openLibraryLookup(q: string): Promise<{ key: string; title: string; author: string | null; cover: string | null; pages: number | null } | null> {
  const res = await fetchWithTimeout(`https://openlibrary.org/search.json?limit=1&q=${encodeURIComponent(q)}`, {
    headers: { 'User-Agent': APP_UA },
  });
  if (!res.ok) return null;
  const j = await res.json();
  const d = j?.docs?.[0];
  if (!d) return null;
  return {
    key: d.key,
    title: d.title,
    author: d.author_name?.[0] ?? null,
    cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
    pages: d.number_of_pages_median ?? null,
  };
}
