import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';

const AppCtx = createContext(null);

export function AppProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [presence, setPresence] = useState({ platform: '', available: false, biometry: 'none', reason: '' });
  const [wikiStatus, setWikiStatus] = useState({ enabled: false, url: '', connected: false, version: 0, pageCount: 0, categories: [] });
  const [wikiPages, setWikiPages] = useState([]);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const notify = useCallback((msg, kind = 'info') => {
    clearTimeout(toastTimer.current);
    setToast({ msg, kind });
    toastTimer.current = setTimeout(() => setToast(null), 4200);
  }, []);

  const refreshWiki = useCallback(async () => {
    try {
      const st = await api.wikiStatus();
      setWikiStatus(st);
      if (st.connected) {
        const pr = await api.wikiPages();
        setWikiPages(pr.pages || []);
        setWikiStatus((old) => ({ ...old, pageCount: pr.pages?.length ?? old.pageCount }));
      } else {
        setWikiPages([]);
      }
      return st;
    } catch {
      setWikiStatus((old) => ({ ...old, connected: false }));
      setWikiPages([]);
      return null;
    }
  }, []);

  const refreshConfig = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([
        api.config(),
        api.presenceStatus().catch(() => null),
      ]);
      setConfig(c);
      if (p) setPresence(p);
      return c;
    } catch {
      return null;
    }
  }, []);

  const saveConfig = useCallback(async (patch) => {
    const c = await api.saveConfig(patch);
    setConfig(c);
    api.presenceStatus().then(setPresence).catch(() => {});
    await refreshWiki();
    return c;
  }, [refreshWiki]);

  useEffect(() => {
    refreshConfig().then(() => refreshWiki());
  }, [refreshConfig, refreshWiki]);

  // Periodically check external wiki connection when enabled (lightweight 30s heartbeat).
  useEffect(() => {
    if (!config?.wikiEnabled) return undefined;
    const id = setInterval(() => {
      api.wikiStatus().then((st) => {
        setWikiStatus((prev) => {
          if (st.connected && (!prev.connected || st.version !== prev.version)) {
            api.wikiPages().then((pr) => setWikiPages(pr.pages || [])).catch(() => {});
          } else if (!st.connected && prev.connected) {
            setWikiPages([]);
          }
          return st;
        });
      }).catch(() => {});
    }, 30000);
    return () => clearInterval(id);
  }, [config?.wikiEnabled]);

  const byTitle = useMemo(() => {
    const m = new Map();
    for (const p of wikiPages) {
      m.set(p.title.toLowerCase(), p);
      for (const a of p.aliases || []) m.set(String(a).toLowerCase(), p);
    }
    return m;
  }, [wikiPages]);

  const resolveWiki = useCallback((title) => {
    if (!title) return null;
    return byTitle.get(String(title).trim().toLowerCase()) || null;
  }, [byTitle]);

  const value = useMemo(() => ({
    config,
    presence,
    refreshConfig,
    saveConfig,
    wikiStatus,
    wikiPages,
    refreshWiki,
    resolveWiki,
    toast,
    notify,
  }), [config, presence, refreshConfig, saveConfig, wikiStatus, wikiPages, refreshWiki, resolveWiki, toast, notify]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export const useApp = () => useContext(AppCtx);
