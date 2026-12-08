// Client API for Zoadra Docuwriter: manuscripts, Markdown docs, Git provenance, and optional external wiki proxy.
async function req(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error(data?.error || `${res.status} ${res.statusText}`);
    if (data?.code) err.code = data.code;
    throw err;
  }
  return data;
}
const q = (o) => new URLSearchParams(o).toString();

export const api = {
  // App & local config (~/.zoadra-docuwriter/config.json)
  config: () => req('GET', '/api/config'),
  saveConfig: (body) => req('PUT', '/api/config', body),
  openFolder: (which) => req('POST', '/api/open-folder', { which }),
  presenceStatus: () => req('GET', '/api/presence/status'),
  presenceTest: (body = {}) => req('POST', '/api/presence/test', body),

  // Manuscripts & native .md documents
  projects: () => req('GET', '/api/write/projects'),
  createProject: (body) => req('POST', '/api/write/projects', body),
  updateProject: (project, body) => req('PUT', `/api/write/project?${q({ project })}`, body),
  tree: (project) => req('GET', `/api/write/tree?${q({ project })}`),
  doc: (project, path) => req('GET', `/api/write/doc?${q({ project, path })}`),
  createDoc: (project, body) => req('POST', `/api/write/doc?${q({ project })}`, body),
  saveDoc: (project, path, body) => req('PUT', `/api/write/doc?${q({ project, path })}`, body),
  saveDocBeacon: (project, path, body) => {
    try {
      fetch(`/api/write/doc?${q({ project, path })}`, {
        method: 'PUT',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch { /* closing */ }
  },
  createFolder: (project, parent, name) => req('POST', `/api/write/folder?${q({ project })}`, { parent, name }),
  move: (project, from, toFolder, newName) => req('POST', `/api/write/move?${q({ project })}`, { from, toFolder, newName }),
  remove: (project, path) => req('DELETE', `/api/write/item?${q({ project, path })}`),
  snapshots: (project, path) => req('GET', `/api/write/snapshots?${q({ project, path })}`),
  snapshot: (project, path, id) => req('GET', `/api/write/snapshot?${q({ project, path, id })}`),

  // Per-manuscript Git & GitHub provenance
  gitStatus: (project, includeGh = false) => req('GET', `/api/git/status?${q({ project, ...(includeGh ? { gh: '1' } : {}) })}`),
  gitInit: (project, body = {}) => req('POST', `/api/git/init?${q({ project })}`, body),
  gitIdentity: (project, body) => req('POST', `/api/git/identity?${q({ project })}`, body),
  gitDiff: (project, path = '', staged = false) => req('GET', `/api/git/diff?${q({ project, ...(path ? { path } : {}), ...(staged ? { staged: '1' } : {}) })}`),
  gitStage: (project, paths = [], all = false) => req('POST', `/api/git/stage?${q({ project })}`, { paths, all }),
  gitUnstage: (project, paths = [], all = false) => req('POST', `/api/git/unstage?${q({ project })}`, { paths, all }),
  gitCommit: (project, body) => req('POST', `/api/git/commit?${q({ project })}`, body),
  gitLog: (project, limit = 40) => req('GET', `/api/git/log?${q({ project, limit: String(limit) })}`),
  gitShowCommit: (project, hash) => req('GET', `/api/git/commit?${q({ project, hash })}`),
  gitSetRemote: (project, url, name = 'origin') => req('POST', `/api/git/remote?${q({ project })}`, { url, name }),
  gitPush: (project) => req('POST', `/api/git/push?${q({ project })}`),
  gitCreatePrivateGithub: (project, body) => req('POST', `/api/git/github-private?${q({ project })}`, body),
  gitSshKeys: () => req('GET', '/api/git/ssh-keys'),
  gitSshKeygen: (body = {}) => req('POST', '/api/git/ssh-keygen', body),
  gitSshRegisterGithub: (body = {}) => req('POST', '/api/git/ssh-register-github', body),
  gitSigning: (project, body) => req('POST', `/api/git/signing?${q({ project })}`, body),
  gitTimestamp: (project, hash = 'HEAD') => req('POST', `/api/git/timestamp?${q({ project })}`, { hash }),

  // Optional external wiki proxy hook
  wikiStatus: () => req('GET', '/api/wiki/status'),
  wikiPages: () => req('GET', '/api/wiki/pages'),
  wikiPage: (idOrTitle) => {
    const isId = String(idOrTitle || '').includes('/');
    return req('GET', `/api/wiki/page?${q(isId ? { id: idOrTitle } : { title: idOrTitle })}`);
  },
  wikiMediaList: () => req('GET', '/api/wiki/media-list'),
  wikiPublish: (body) => req('POST', '/api/wiki/publish', body),
};

export async function downloadFrom(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    let msg = `${res.status}`;
    try { msg = (await res.json()).error || msg; } catch { /* binary */ }
    throw new Error(msg);
  }
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : 'export';
  const savedTo = decodeURIComponent(res.headers.get('X-Saved-To') || '');
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return { name, savedTo };
}

export function downloadText(name, text, type = 'text/markdown; charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export const STATUSES = ['To do', 'In progress', 'First draft', 'Revised', 'Final', 'Cut'];
export const STATUS_COLORS = {
  'To do': '#636b9a',
  'In progress': '#3fd4f5',
  'First draft': '#a77bff',
  Revised: '#e6c77a',
  Final: '#4bbf94',
  Cut: '#e5483c',
};
export const STAGE_BLURBS = {
  '1 Inspiration': 'Sparks, themes, scenes, fragments.',
  '2 Research & Notes': 'World notes, reference material, timelines.',
  '3 Outline': 'Structure, acts, chapter beats.',
  '4 First Draft': 'Get the prose on the page.',
  '5 Revision': 'Rewrite, restructure, deepen.',
  '6 Editing & Polish': 'Line edits, cadence, continuity.',
  '7 Final Manuscript': 'Submission-ready chapters for Manuscript DOCX.',
};
