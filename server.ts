import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Strict allowlist for Alight Motion share link fetching
const ALLOWED_AM_HOSTS = new Set([
  'alightcreative.com',
  'www.alightcreative.com',
  'alightmotion.com',
  'www.alightmotion.com',
  'share.alightmotion.com',
  'alight.link',
]);

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB
const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function validateAmUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrBlockedHost(host)) return null;
    if (!ALLOWED_AM_HOSTS.has(host)) return null;
    // Upgrade http to https for Alight Motion links
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractMetaContent(html: string, property: string): string | null {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
    'i'
  );
  const match = html.match(re1) || html.match(re2);
  if (!match) return null;
  return match[1]
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function extractXmlIfPresent(body: string, contentType: string): string | null {
  const trimmed = body.trim();
  if (
    (contentType.includes('xml') || trimmed.startsWith('<?xml') || trimmed.startsWith('<scene')) &&
    (trimmed.includes('<scene') || trimmed.includes('<shape') || trimmed.includes('<media'))
  ) {
    return trimmed;
  }
  return null;
}

async function fetchWithAllowlistRedirects(startUrl: URL): Promise<{
  finalUrl: string;
  contentType: string;
  text: string;
}> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; AMCapCutStudio/1.0)',
          Accept: 'application/xml,text/xml,text/html;q=0.9,*/*;q=0.8',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) {
          throw new Error('Link mengarah ke halaman tanpa tujuan redirect yang valid.');
        }
        const nextUrl = validateAmUrl(new URL(loc, currentUrl).toString());
        if (!nextUrl) {
          throw new Error('Redirect link berada di luar domain resmi Alight Motion.');
        }
        currentUrl = nextUrl;
        continue;
      }

      if (!res.ok) {
        throw new Error(`Server Alight Motion mengembalikan status ${res.status}.`);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('Tidak dapat membaca respons dari tautan.');
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new Error('Ukuran respons melebihi batas maksimal 5 MB.');
        }
        chunks.push(value);
      }

      const merged = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }

      const text = new TextDecoder('utf-8', { fatal: false }).decode(merged);
      return {
        finalUrl: currentUrl.toString(),
        contentType,
        text,
      };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Terlalu banyak pengalihan (redirect) pada link tersebut.');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.post('/api/fetch-am-link', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      return res.status(400).json({
        ok: false,
        error: 'Masukkan link preset Alight Motion terlebih dahulu.',
      });
    }

    const validated = validateAmUrl(rawUrl);
    if (!validated) {
      return res.status(400).json({
        ok: false,
        error:
          'Link tidak didukung. Gunakan domain resmi Alight Motion seperti https://alightcreative.com/am/share/... atau https://alight.link/...',
      });
    }

    try {
      const { finalUrl, contentType, text } = await fetchWithAllowlistRedirects(validated);
      const xml = extractXmlIfPresent(text, contentType);
      if (xml) {
        return res.json({
          ok: true,
          hasXml: true,
          finalUrl,
          xml,
          title: null,
          description: null,
        });
      }

      const ogTitle = extractMetaContent(text, 'og:title');
      const ogDescription = extractMetaContent(text, 'og:description');
      const pageTitleMatch = text.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title = ogTitle || pageTitleMatch?.[1]?.trim() || null;

      return res.json({
        ok: true,
        hasXml: false,
        finalUrl,
        title,
        description: ogDescription,
        message:
          'Link Alight Motion terdeteksi, namun file proyek di tautan ini dikunci dalam paket terenkripsi aplikasi Alight Motion dan tidak menyediakan XML publik secara langsung. Ekspor proyek sebagai file .xml dari Alight Motion, lalu unggah melalui menu Import File XML.',
      });
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Waktu tunggu habis saat menghubungi server Alight Motion. Coba lagi atau gunakan Import File XML.'
          : err instanceof Error
            ? err.message
            : 'Gagal mengakses link Alight Motion.';
      return res.status(502).json({
        ok: false,
        error: msg,
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build belum tersedia.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
