import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api } from '../api.js';
import { renderWikiMarkdown, plainLinks, wikiMediaUrl } from '../markdown.js';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const CAT_ICONS = {
  Characters: '♟', Factions: '⚑', Places: '⌖', History: '⌛', Peoples: '☉',
  'Important Systems': '✷', 'Star Systems': '✦', Technology: '⚙', Folklore: '☽',
  Literature: '📜', Lexicon: '§', Timeline: '⧗', Species: '❖', Bestiary: '☠',
};
const catIcon = (c) => CAT_ICONS[c] || '◇';

// Scans current paragraph & document for titles/aliases present in the connected external wiki.
export function useMentionMatcher() {
  const { wikiPages } = useApp();
  return useMemo(() => {
    if (!wikiPages.length) return () => [];
    const names = [];
    for (const p of wikiPages) {
      for (const n of [p.title, ...(p.aliases || [])]) if (n && n.length >= 3) names.push([n, p]);
    }
    names.sort((a, b) => b[0].length - a[0].length);
    if (!names.length) return () => [];
    const byName = new Map(names.map(([n, p]) => [n.toLowerCase(), p]));
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(${names.map(([n]) => esc(n)).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
    return (text) => {
      const found = new Map();
      for (const m of String(text || '').matchAll(re)) {
        const p = byName.get(m[1].toLowerCase());
        if (!p) continue;
        const f = found.get(p.id) || { p, count: 0, as: m[1] };
        f.count++;
        found.set(p.id, f);
      }
      return [...found.values()];
    };
  }, [wikiPages]);
}

function ContextCard({ p, as, linked, onOpen, onLink, fresh }) {
  const img = p.image && /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(p.image) ? wikiMediaUrl(p.image) : null;
  return (
    <div className={`rounded-md border bg-void-900/90 p-2.5 transition ${fresh ? 'animate-[fadeIn_.4s_ease-out] border-aura-400/60 shadow-aura' : 'border-void-500'}`}>
      <div className="flex gap-2">
        {img && <img src={img} alt="" className="h-11 w-11 shrink-0 rounded border border-void-600 bg-void-950 object-cover" />}
        <div className="min-w-0 flex-1">
          <div className="font-mono text-[9px] uppercase tracking-widest text-brass-400/80">{catIcon(p.category)} {p.category}</div>
          <button onClick={() => onOpen(p.title)} className="block truncate text-left font-display text-[15px] text-brass-100 hover:text-white">{p.title}</button>
        </div>
      </div>
      {p.summary && <p className="mt-1 line-clamp-3 font-serif text-[15px] leading-snug text-parchment-300">{plainLinks(p.summary)}</p>}
      <div className="mt-1.5 flex gap-1">
        <button className="btn btn-sm" onClick={() => onOpen(p.title)}>Read</button>
        {!linked && onLink && <button className="btn btn-sm" title={`Link “${as}” in this paragraph`} onClick={() => onLink(as, p.title)}>[[ Link “{as}”</button>}
        {linked && <span className="self-center font-mono text-[10px] text-verdigris-300">linked ✓</span>}
      </div>
    </div>
  );
}

function MiniInfobox({ page }) {
  const rows = Object.entries(page.infobox || {}).filter(([, v]) => String(v ?? '').trim() !== '');
  const img = page.image && /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(page.image) ? wikiMediaUrl(page.image) : null;
  if (!rows.length && !img) return null;
  return (
    <aside className="infobox">
      <div className="border-b border-brass-500/20 bg-aura-800/30 px-2.5 py-1.5 text-center">
        <div className="font-mono text-[9px] uppercase tracking-widest text-aether-400/80">{catIcon(page.category)} {page.category}</div>
        <div className="font-display text-sm text-brass-100">{page.title}</div>
      </div>
      {img && <img src={img} alt={page.title} className="mx-auto max-h-44 w-full border-b border-brass-500/20 bg-void-950/60 object-contain p-1.5" />}
      {rows.length > 0 && (
        <table className="w-full"><tbody>
          {rows.map(([k, v]) => (
            <tr key={k}><th>{k}</th><td>{plainLinks(typeof v === 'object' ? JSON.stringify(v) : String(v))}</td></tr>
          ))}
        </tbody></table>
      )}
    </aside>
  );
}

export default function WikiColumn({ context, reader, setReader, onInsert, onLinkMention }) {
  const { config, saveConfig, wikiStatus, wikiPages, refreshWiki, resolveWiki, notify } = useApp();
  const match = useMentionMatcher();
  const [tab, setTab] = useState('context');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [page, setPage] = useState(null);
  const [seen, setSeen] = useState(new Set());
  const [editingHook, setEditingHook] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [enabledInput, setEnabledInput] = useState(true);

  useEffect(() => {
    setUrlInput(config?.wikiUrl || 'http://localhost:4747');
    setEnabledInput(config?.wikiEnabled ?? true);
  }, [config?.wikiUrl, config?.wikiEnabled]);

  const categories = useMemo(() => {
    const s = new Set();
    for (const p of wikiPages) if (p.category) s.add(p.category);
    return [...s].sort();
  }, [wikiPages]);

  const here = useMemo(() => {
    if (!context || !wikiPages.length) return [];
    const m = match(context.paragraph);
    for (const t of context.links || []) {
      const p = resolveWiki(t);
      if (p && !m.some((x) => x.p.id === p.id)) m.push({ p, count: 1, as: t, linked: true });
    }
    return m.map((x) => ({
      ...x,
      linked: x.linked || (context.links || []).some((t) => t.toLowerCase() === x.p.title.toLowerCase()),
    })).slice(0, 8);
  }, [context, match, wikiPages, resolveWiki]);

  const whole = useMemo(() => {
    if (!context || !wikiPages.length) return { list: [], missing: [] };
    const m = match(context.text);
    const linked = new Set((context.allLinks || []).map((t) => t.toLowerCase()));
    for (const t of context.allLinks || []) {
      const p = resolveWiki(t);
      if (p && !m.some((x) => x.p.id === p.id)) m.push({ p, count: 0 });
    }
    const missing = (context.allLinks || []).filter((t) => !resolveWiki(t));
    return {
      list: m.map((x) => ({ ...x, linked: linked.has(x.p.title.toLowerCase()) })).sort((a, b) => b.count - a.count),
      missing,
    };
  }, [context, match, wikiPages, resolveWiki]);

  useEffect(() => {
    const t = setTimeout(() => setSeen((s) => new Set([...s, ...here.map((h) => h.p.id)])), 1500);
    return () => clearTimeout(t);
  }, [here]);

  useEffect(() => {
    if (!reader) return;
    if (reader.search !== undefined) { setTab('browse'); setQ(reader.search); setPage(null); return; }
    if (!wikiStatus.connected) { setTab('browse'); setPage({ offline: reader.title }); return; }
    const p = resolveWiki(reader.title);
    setTab('browse');
    if (!p) { setPage({ missing: reader.title }); return; }
    api.wikiPage(p.id).then(setPage).catch(() => setPage({ missing: reader.title }));
  }, [reader, wikiStatus.connected, resolveWiki]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return wikiPages
      .filter((p) => (!cat || p.category === cat) && (!s || `${p.title} ${(p.aliases || []).join(' ')} ${p.summary || ''} ${(p.tags || []).join(' ')}`.toLowerCase().includes(s)))
      .sort((a, b) => a.title.localeCompare(b.title))
      .slice(0, 80);
  }, [q, cat, wikiPages]);

  const open = (title) => setReader({ title, at: Date.now() });

  const externalPageHref = (p) => {
    if (!wikiStatus.url || !p?.id) return '#';
    const parts = p.id.split('/').map(encodeURIComponent).join('/');
    return `${wikiStatus.url}/p/${parts}`;
  };

  const renderedBody = useMemo(() => (page?.body ? renderWikiMarkdown(page.body, resolveWiki) : ''), [page?.body, resolveWiki]);

  const saveHook = async (e) => {
    e.preventDefault();
    try {
      await saveConfig({ wikiUrl: urlInput.trim(), wikiEnabled: enabledInput });
      setEditingHook(false);
      notify('External wiki hook updated.');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* External wiki connection strip */}
      <div className="flex items-center justify-between gap-1.5 border-b border-void-600 bg-void-950/60 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={`h-2 w-2 shrink-0 rounded-full ${wikiStatus.connected ? 'bg-verdigris-400 shadow-[0_0_6px_#4bbf94]' : 'bg-void-500'}`} />
          <span className="truncate font-mono text-[10px] uppercase tracking-wider text-parchment-300">
            {wikiStatus.connected ? `Wiki · ${wikiPages.length.toLocaleString()}` : 'Wiki Hook Offline'}
          </span>
        </div>
        <div className="flex shrink-0 gap-0.5">
          <button type="button" className="btn-ghost px-1.5 py-0.5 text-xs" title="Reconnect to external wiki" onClick={() => refreshWiki().then((s) => notify(s?.connected ? `Connected to ${s.url}` : 'External wiki not reachable.'))}>⟳</button>
          <button type="button" className="btn-ghost px-1.5 py-0.5 text-xs" title="Configure external wiki URL" onClick={() => setEditingHook(!editingHook)}>⚙</button>
        </div>
      </div>

      {editingHook && (
        <form onSubmit={saveHook} className="space-y-2 border-b border-void-600 bg-void-950/90 p-2.5 text-xs">
          <div className="font-mono text-[10px] uppercase tracking-widest text-brass-300">External Local Wiki Hook</div>
          <label className="flex items-center gap-2 text-parchment-300">
            <input type="checkbox" className="accent-aura-500" checked={enabledInput} onChange={(e) => setEnabledInput(e.target.checked)} />
            Enable live wiki hook
          </label>
          <input className="input py-1 font-mono text-xs" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="http://localhost:4747" />
          <p className="text-[11px] text-parchment-400">Saved locally in ~/.zoadra-docuwriter/config.json — never stored inside your public repo or manuscript repo.</p>
          <div className="flex justify-end gap-1">
            <button type="button" className="btn btn-sm" onClick={() => setEditingHook(false)}>Cancel</button>
            <button className="btn-primary btn-sm">Save &amp; Connect</button>
          </div>
        </form>
      )}

      {!wikiStatus.connected ? (
        <div className="flex flex-1 flex-col items-center justify-center p-5 text-center">
          <div className="font-display text-base text-brass-200">External Wiki Disconnected</div>
          <p className="mt-1.5 text-xs leading-relaxed text-parchment-400">
            Start your local reference wiki{wikiStatus.url ? ` at ${wikiStatus.url}` : ''} to surface live lore cards, mentions, and inline previews while you write.
          </p>
          <div className="mt-3 flex gap-1.5">
            <button type="button" className="btn-primary btn-sm" onClick={() => refreshWiki()}>⟳ Retry</button>
            <button type="button" className="btn btn-sm" onClick={() => setEditingHook(true)}>⚙ Configure URL</button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex border-b border-void-600">
            {[['context', 'Supporting'], ['browse', 'Wiki browser']].map(([id, l]) => (
              <button key={id} onClick={() => setTab(id)} className={`flex-1 px-2 py-2 font-mono text-[10px] uppercase tracking-[0.2em] ${tab === id ? 'border-b-2 border-aether-400 text-aether-200' : 'text-parchment-400 hover:text-parchment-200'}`}>{l}</button>
            ))}
          </div>

          {tab === 'context' ? (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
              <section>
                <div className="hud-title mb-2">Near your cursor</div>
                {here.length === 0 ? (
                  <p className="text-xs text-parchment-400/75">As you write, pages from your external wiki that you name or link appear here automatically.</p>
                ) : (
                  <div className="space-y-2">
                    {here.map((h) => <ContextCard key={h.p.id} {...h} fresh={!seen.has(h.p.id)} onOpen={open} onLink={onLinkMention} />)}
                  </div>
                )}
              </section>
              {whole.list?.length > 0 && (
                <section>
                  <div className="hud-title mb-2">In this scene</div>
                  <ul className="space-y-0.5">
                    {whole.list.map(({ p, count, linked }) => (
                      <li key={p.id} className="flex items-baseline justify-between gap-2 text-sm">
                        <button onClick={() => open(p.title)} className="truncate text-left text-parchment-200 hover:text-aether-200">
                          <span className="mr-1 text-brass-400">{catIcon(p.category)}</span>{p.title}
                        </button>
                        <span className="shrink-0 font-mono text-[10px] text-parchment-400">{linked ? '⛓ ' : ''}{count || ''}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {whole.missing?.length > 0 && (
                <section>
                  <div className="hud-title mb-2">Linked (not in wiki)</div>
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-ember-300">
                    {whole.missing.map((t) => <span key={t}>{t}</span>)}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {page ? (
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                  <div className="mb-2 flex flex-wrap gap-1">
                    <button className="btn btn-sm" onClick={() => setPage(null)}>← Back</button>
                    {!page.missing && !page.offline && <button className="btn-primary btn-sm" onClick={() => onInsert(page.title)}>[[ Link</button>}
                    {!page.missing && !page.offline && <a className="btn btn-sm" href={externalPageHref(page)} target="_blank" rel="noreferrer">Open ↗</a>}
                  </div>
                  {page.missing ? (
                    <div className="rounded border border-dashed border-ember-500/50 p-3 text-xs text-parchment-300">
                      No page called “{page.missing}” found on the connected wiki.
                    </div>
                  ) : page.offline ? (
                    <div className="rounded border border-dashed border-void-500 p-3 text-xs text-parchment-300">
                      External wiki is offline; could not load “{page.offline}”.
                    </div>
                  ) : (
                    <>
                      <div className="font-mono text-[9px] uppercase tracking-widest text-brass-400">{catIcon(page.category)} {page.category}</div>
                      <h3 className="font-display text-lg text-brass-100">{page.title}</h3>
                      {page.summary && <p className="mb-2 font-serif text-[15px] italic text-parchment-300">{plainLinks(page.summary)}</p>}
                      <MiniInfobox page={page} />
                      <div
                        className="article"
                        onClick={(e) => {
                          const a = e.target.closest('a[data-wiki-ref]');
                          if (a) { e.preventDefault(); open(a.getAttribute('data-wiki-ref')); }
                        }}
                        dangerouslySetInnerHTML={{ __html: renderedBody }}
                      />
                    </>
                  )}
                </div>
              ) : (
                <>
                  <div className="space-y-2 border-b border-void-600 p-2.5">
                    <input className="input text-xs" placeholder="Search external wiki…" value={q} onChange={(e) => setQ(e.target.value)} />
                    <select className="input text-xs" value={cat} onChange={(e) => setCat(e.target.value)}>
                      <option value="">All sections ({wikiPages.length.toLocaleString()})</option>
                      {categories.map((c) => <option key={c} value={c}>{catIcon(c)} {c}</option>)}
                    </select>
                  </div>
                  <ul className="min-h-0 flex-1 overflow-y-auto p-2">
                    {results.map((p) => (
                      <li key={p.id}>
                        <button onClick={() => open(p.title)} className="w-full rounded px-2 py-1.5 text-left hover:bg-void-700/70">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm text-brass-100">{p.title}</span>
                            <span className="shrink-0 text-[10px] text-brass-400">{catIcon(p.category)}</span>
                          </div>
                          {p.summary && <div className="line-clamp-1 text-xs text-parchment-400">{plainLinks(p.summary)}</div>}
                        </button>
                      </li>
                    ))}
                    {results.length === 0 && <li className="p-2 text-xs text-parchment-400">Nothing matches.</li>}
                  </ul>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
