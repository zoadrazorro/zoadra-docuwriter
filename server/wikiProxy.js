// Optional local HTTP proxy for an externally running worldbuilding wiki (e.g. http://localhost:4747).
// Keeps this public repo 100% free of private wiki files while allowing live reference hooks on macOS.
import http from 'node:http';
import https from 'node:https';

function isAllowedWikiUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function fetchJson(url, { method = 'GET', body = null, timeoutMs = 4000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* non-json */ }
    return { ok: res.ok, status: res.status, data, text };
  } finally {
    clearTimeout(timer);
  }
}

export function registerWikiProxyRoutes(app, getCfg, wrap) {
  const base = () => {
    const c = getCfg();
    if (!c.wikiEnabled || !c.wikiUrl || !isAllowedWikiUrl(c.wikiUrl)) return null;
    return c.wikiUrl.replace(/\/+$/, '');
  };

  app.get('/api/wiki/status', wrap(async () => {
    const c = getCfg();
    const url = base();
    if (!url) {
      return { enabled: Boolean(c.wikiEnabled), url: c.wikiUrl || '', connected: false, version: 0, pageCount: 0, categories: [] };
    }
    try {
      const [ver, cats] = await Promise.all([
        fetchJson(`${url}/api/version`, { timeoutMs: 2000 }),
        fetchJson(`${url}/api/categories`, { timeoutMs: 2000 }).catch(() => ({ ok: false, data: null })),
      ]);
      if (!ver.ok) {
        return { enabled: true, url, connected: false, error: `HTTP ${ver.status}`, version: 0, pageCount: 0, categories: [] };
      }
      const categories = Array.isArray(cats?.data) ? cats.data : [];
      const pageCount = categories.reduce((n, x) => n + (Number(x.count) || 0), 0);
      return { enabled: true, url, connected: true, version: ver.data?.version || 1, pageCount, categories };
    } catch (e) {
      return { enabled: true, url, connected: false, error: e.name === 'AbortError' ? 'Timed out' : 'Unreachable', version: 0, pageCount: 0, categories: [] };
    }
  }));

  app.get('/api/wiki/pages', wrap(async () => {
    const url = base();
    if (!url) return { connected: false, version: 0, pages: [] };
    try {
      const r = await fetchJson(`${url}/api/pages`, { timeoutMs: 6000 });
      if (!r.ok || !r.data) return { connected: false, version: 0, pages: [] };
      return { connected: true, version: r.data.version || 1, pages: r.data.pages || [] };
    } catch {
      return { connected: false, version: 0, pages: [] };
    }
  }));

  app.get('/api/wiki/page', wrap(async (req) => {
    const url = base();
    if (!url) { const e = new Error('External wiki is not connected.'); e.status = 503; throw e; }
    const qs = new URLSearchParams();
    if (req.query.id) qs.set('id', String(req.query.id));
    if (req.query.title) qs.set('title', String(req.query.title));
    const r = await fetchJson(`${url}/api/page?${qs.toString()}`, { timeoutMs: 5000 });
    if (!r.ok) { const e = new Error(r.data?.error || `Wiki returned ${r.status}`); e.status = r.status; throw e; }
    return r.data;
  }));

  app.get('/api/wiki/media-list', wrap(async () => {
    const url = base();
    if (!url) return [];
    try {
      const r = await fetchJson(`${url}/api/media`, { timeoutMs: 4000 });
      if (!r.ok || !Array.isArray(r.data)) return [];
      return r.data.map((m) => ({
        ...m,
        url: m.url?.startsWith('/media/') ? `/api/wiki/media/${m.url.slice(7)}` : m.url,
      }));
    } catch {
      return [];
    }
  }));

  // Stream images/media from the external wiki through our local server so no CORS setup is required on the wiki.
  app.get(/^\/api\/wiki\/media\/(.+)$/, (req, res) => {
    const url = base();
    if (!url) { res.status(404).end(); return; }
    const rel = req.params[0];
    const target = `${url}/media/${rel}`;
    const client = target.startsWith('https:') ? https : http;
    const proxyReq = client.get(target, (proxyRes) => {
      res.status(proxyRes.statusCode || 200);
      if (proxyRes.headers['content-type']) res.setHeader('Content-Type', proxyRes.headers['content-type']);
      if (proxyRes.headers['cache-control']) res.setHeader('Cache-Control', proxyRes.headers['cache-control']);
      proxyRes.pipe(res);
    });
    proxyReq.on('error', () => { if (!res.headersSent) res.status(502).end(); });
  });

  // Optional: publish a document directly to the connected external wiki over HTTP.
  app.post('/api/wiki/publish', wrap(async (req) => {
    const url = base();
    if (!url) { const e = new Error('Connect an external wiki first to publish.'); e.status = 503; throw e; }
    const { title, category = 'Literature', body = '', summary = '', tags = ['literature', 'manuscript'] } = req.body || {};
    if (!title) { const e = new Error('Title required.'); e.status = 400; throw e; }
    const lookup = await fetchJson(`${url}/api/resolve?title=${encodeURIComponent(title)}`, { timeoutMs: 4000 });
    const existingId = lookup.ok ? lookup.data?.id : null;
    if (existingId) {
      const r = await fetchJson(`${url}/api/page?id=${encodeURIComponent(existingId)}`, {
        method: 'PUT',
        body: { title, category, body, summary, tags },
        timeoutMs: 6000,
      });
      if (!r.ok) { const e = new Error(r.data?.error || `Wiki returned ${r.status}`); e.status = r.status; throw e; }
      return { ...r.data, updated: true };
    }
    const r = await fetchJson(`${url}/api/page`, {
      method: 'POST',
      body: { title, category, body, summary, tags },
      timeoutMs: 6000,
    });
    if (!r.ok) { const e = new Error(r.data?.error || `Wiki returned ${r.status}`); e.status = r.status; throw e; }
    return { ...r.data, created: true };
  }));
}
