// Превью ссылки: заголовок и картинка страницы (og:title, og:image). Кэш в памяти на время работы приложения.
import { useEffect, useState } from 'react';

export type Preview = { title: string | null; image: string | null; site: string };

const cache = new Map<string, Preview | null>();
const pending = new Map<string, Promise<Preview | null>>();

const site = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').split(/[/?#]/)[0];

function meta(html: string, prop: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
  const tag = re.exec(html)?.[0];
  const v = tag ? /content=["']([^"']+)["']/i.exec(tag)?.[1] : null;
  return v ? v.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() : null;
}

async function load(url: string): Promise<Preview | null> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Kept' } });
    clearTimeout(t);
    const html = (await r.text()).slice(0, 200_000);
    const title = meta(html, 'og:title') ?? /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]?.trim() ?? null;
    let image = meta(html, 'og:image') ?? meta(html, 'twitter:image');
    if (image && image.startsWith('/')) image = new URL(image, url).toString();
    return { title, image, site: site(url) };
  } catch {
    return null;
  }
}

export function usePreview(url: string | null): Preview | null {
  const [p, setP] = useState<Preview | null>(() => (url ? cache.get(url) ?? null : null));
  useEffect(() => {
    if (!url) return;
    if (cache.has(url)) {
      setP(cache.get(url) ?? null);
      return;
    }
    let alive = true;
    const job = pending.get(url) ?? load(url);
    pending.set(url, job);
    void job.then((v) => {
      cache.set(url, v);
      pending.delete(url);
      if (alive) setP(v);
    });
    return () => {
      alive = false;
    };
  }, [url]);
  return p ?? (url ? { title: null, image: null, site: site(url) } : null);
}
