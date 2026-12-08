import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, STATUSES } from '../api.js';

const fmtStamp = (s) => {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(s);
  return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : s;
};

export default function Inspector({ project, doc, patch, onRestore, notify, words }) {
  const [snaps, setSnaps] = useState(null);
  const [view, setView] = useState(null);
  const [name, setName] = useState('');
  useEffect(() => { setSnaps(null); setView(null); }, [doc?.path]);
  if (!doc) {
    return <div className="p-4 text-center text-xs text-parchment-400">Open a .md scene to edit its synopsis, status, word target, and snapshots.</div>;
  }
  const loadSnaps = async () => { try { setSnaps(await api.snapshots(project, doc.path)); } catch (e) { notify(e.message, 'error'); } };
  const take = async () => {
    try { await patch({ snapshot: true, snapshotName: name || undefined }, true); setName(''); notify('Snapshot taken.'); loadSnaps(); } catch (e) { notify(e.message, 'error'); }
  };
  const target = Number(doc.target || 0);

  return (
    <div className="space-y-3 p-3 text-sm">
      <div className="rounded border border-void-600 bg-void-950/60 px-2.5 py-1.5 font-mono text-[10px] text-parchment-400 break-all">
        File: <span className="text-aether-300">{doc.path}</span>
      </div>
      <div>
        <label className="label">Synopsis (index card)</label>
        <textarea className="input h-20 resize-y font-serif text-[15px]" value={doc.synopsis || ''} onChange={(e) => patch({ synopsis: e.target.value })} placeholder="What happens in this scene." />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label">Status</label>
          <select className="input text-xs" value={doc.status || 'To do'} onChange={(e) => patch({ status: e.target.value })}>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Label</label>
          <input className="input text-xs" value={doc.label || ''} onChange={(e) => patch({ label: e.target.value })} placeholder="POV, arc…" />
        </div>
      </div>
      <div>
        <label className="label">Word target</label>
        <input className="input text-xs" type="number" min="0" value={doc.target || ''} onChange={(e) => patch({ target: Number(e.target.value) || 0 })} placeholder="e.g. 3000" />
        {target > 0 && (
          <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-void-700">
            <div className="h-full bg-gradient-to-r from-aura-500 to-aether-400" style={{ width: `${Math.min(100, (words / target) * 100)}%` }} />
          </div>
        )}
      </div>
      <div>
        <label className="label">Private notes</label>
        <textarea className="input h-24 resize-y text-xs" value={doc.notes || ''} onChange={(e) => patch({ notes: e.target.value })} placeholder="Revision notes for this chapter or scene." />
      </div>
      <div>
        <label className="label">Local snapshots (.snapshots — gitignored)</label>
        <p className="mb-1.5 text-[11px] text-parchment-400">Saved automatically every 15 minutes of work, separate from your Git commit log.</p>
        <div className="flex gap-1">
          <input className="input text-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder="Label (optional)" />
          <button className="btn btn-sm shrink-0" onClick={take}>📷 Take</button>
        </div>
        {snaps === null ? <button className="btn-ghost mt-1 text-xs" onClick={loadSnaps}>Show snapshots…</button> : (
          <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
            {snaps.length === 0 && <li className="text-xs text-parchment-400">None yet.</li>}
            {snaps.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-1 text-xs">
                <button className="truncate text-left text-aether-300 hover:text-aether-100" onClick={async () => setView({ ...(await api.snapshot(project, doc.path, s.id)), id: s.id })}>
                  {fmtStamp(s.stamp)}{s.label ? ` · ${s.label}` : ''}
                </button>
                <span className="shrink-0 font-mono text-[10px] text-parchment-400">{s.words}w</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {view && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-void-950/80 p-6 backdrop-blur-sm" onClick={() => setView(null)}>
          <div className="panel hud flex max-h-[85vh] w-full max-w-3xl flex-col p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <div className="hud-title flex-1">Snapshot · {fmtStamp(view.id)}</div>
              <div className="flex gap-1">
                <button className="btn-primary btn-sm" onClick={() => { onRestore(view); setView(null); }}>Restore</button>
                <button className="btn btn-sm" onClick={() => setView(null)}>Close</button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto rounded bg-parchment-50 p-6 font-serif text-[17px] text-void-900 [&_h1]:text-2xl [&_h1]:font-bold [&_p]:mb-3" dangerouslySetInnerHTML={{ __html: view.html || '' }} />
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
