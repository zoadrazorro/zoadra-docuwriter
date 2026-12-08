import { Navigate, Route, Routes, Link } from 'react-router-dom';
import { AppProvider, useApp } from './store.jsx';
import WriteSplash from './components/WriteSplash.jsx';
import WriteStudio from './components/WriteStudio.jsx';

function Shell() {
  const { toast, wikiStatus } = useApp();
  return (
    <div className="relative min-h-screen bg-void-950 text-parchment-200">
      <div className="starfield" aria-hidden />
      <div className="relative z-10 flex min-h-screen flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-brass-500/20 bg-void-900/90 px-3 py-1.5 backdrop-blur-md">
          <Link to="/" className="flex items-center gap-2">
            <img src="/quill.svg" alt="" className="h-6 w-6" />
            <span className="bg-gradient-to-b from-brass-100 to-brass-500 bg-clip-text font-display text-sm font-bold tracking-[0.28em] text-transparent sm:text-base">
              ZOADRA DOCUWRITER
            </span>
          </Link>
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
            <span
              title={wikiStatus.connected ? `External wiki connected at ${wikiStatus.url}` : 'External reference wiki offline or disabled'}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 ${
                wikiStatus.connected
                  ? 'border-verdigris-400/50 bg-verdigris-500/10 text-verdigris-300'
                  : 'border-void-500 bg-void-800/70 text-parchment-400'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${wikiStatus.connected ? 'bg-verdigris-400 shadow-[0_0_6px_#4bbf94]' : 'bg-void-500'}`} />
              <span className="hidden sm:inline">{wikiStatus.connected ? `Wiki Hook · ${wikiStatus.pageCount.toLocaleString()} pages` : 'Standalone Mode'}</span>
              <span className="sm:hidden">{wikiStatus.connected ? 'Wiki On' : 'Offline'}</span>
            </span>
          </div>
        </header>

        <main className="min-h-0 flex-1 px-2 py-2 sm:px-3">
          <Routes>
            <Route path="/" element={<WriteSplash />} />
            <Route path="/m/:project" element={<WriteStudio />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>

      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-md border px-4 py-2 text-sm shadow-panel ${toast.kind === 'error' ? 'border-ember-500/60 bg-rust-700/95 text-ember-300' : 'border-aether-400/50 bg-void-800/95 text-aether-100'}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
