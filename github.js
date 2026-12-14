// NebulaX v3.0 — GitHub BYOK PAT Integration & Atomic Git Data API
(function () {
  const GH_API = 'https://api.github.com';

  const state = {
    pat: sessionStorage.getItem('nebula_gh_pat') || localStorage.getItem('nebula_gh_pat') || '',
    repo: localStorage.getItem('nebula_gh_repo') || '',
    branch: localStorage.getItem('nebula_gh_branch') || 'main',
    user: null
  };

  function ghHeaders(extra = {}) {
    const h = {
      Accept: 'application/vnd.github+json',
      ...extra
    };
    if (state.pat) h['Authorization'] = `Bearer ${state.pat}`;
    return h;
  }

  async function ghFetch(path, opts = {}) {
    const url = path.startsWith('http') ? path : `${GH_API}${path}`;
    const r = await fetch(url, {
      ...opts,
      headers: ghHeaders(opts.headers || {})
    });
    if (!r.ok) {
      const txt = await r.text();
      let msg = `GitHub HTTP ${r.status}`;
      try {
        const j = JSON.parse(txt);
        if (j.message) msg += `: ${j.message}`;
      } catch {}
      throw new Error(msg);
    }
    return r.json();
  }

  function decodeBase64Utf8(b64) {
    const clean = (b64 || '').replace(/\n/g, '');
    const bin = atob(clean);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function parseRepoSlug(slug) {
    const clean = (slug || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    const parts = clean.split('/');
    if (parts.length < 2) return null;
    return { owner: parts[0], repo: parts[1] };
  }

  function updateGitHubUI() {
    const pill = document.getElementById('gh-status-pill');
    const userBox = document.getElementById('gh-user-info');
    const sbBranch = document.getElementById('sb-git-branch');

    if (pill) {
      pill.textContent = state.user ? `@${state.user.login}` : 'Disconnected';
      pill.className = `colab-pill ${state.user ? 'connected' : 'disconnected'}`;
    }
    if (userBox) {
      userBox.textContent = state.user
        ? `Authenticated as ${state.user.name || state.user.login} (@${state.user.login})`
        : 'Paste a GitHub PAT with repo/contents access to pull & push.';
    }
    if (sbBranch) {
      sbBranch.textContent = state.branch || 'main';
    }
  }

  window.connectGitHub = async () => {
    const patInput = document.getElementById('gh-pat');
    const repoInput = document.getElementById('gh-repo');
    const branchInput = document.getElementById('gh-branch');

    if (patInput) state.pat = patInput.value.trim();
    if (repoInput) state.repo = repoInput.value.trim();
    if (branchInput) state.branch = branchInput.value.trim() || 'main';

    if (state.pat) {
      sessionStorage.setItem('nebula_gh_pat', state.pat);
      localStorage.setItem('nebula_gh_pat', state.pat);
    }
    localStorage.setItem('nebula_gh_repo', state.repo);
    localStorage.setItem('nebula_gh_branch', state.branch);

    if (!state.pat) {
      window.showToast?.('Enter GitHub PAT first', 'error');
      return null;
    }

    try {
      const user = await ghFetch('/user');
      state.user = user;
      updateGitHubUI();
      window.printTerminal?.(`[GITHUB] Connected as @${user.login}`, 'success');
      window.showToast?.(`GitHub connected: @${user.login}`, 'success');
      return user;
    } catch (err) {
      state.user = null;
      updateGitHubUI();
      window.printTerminal?.(`[GITHUB ERR] ${err.message}`, 'error');
      window.showToast?.('GitHub auth failed', 'error');
      return null;
    }
  };

  window.disconnectGitHub = () => {
    state.pat = '';
    state.user = null;
    sessionStorage.removeItem('nebula_gh_pat');
    localStorage.removeItem('nebula_gh_pat');
    const patInput = document.getElementById('gh-pat');
    if (patInput) patInput.value = '';
    updateGitHubUI();
    window.printTerminal?.('[GITHUB] Disconnected & PAT cleared.', 'info');
    window.showToast?.('GitHub disconnected', 'info');
  };

  window.githubPullRepoUI = async () => {
    const repoInput = document.getElementById('gh-repo');
    const branchInput = document.getElementById('gh-branch');
    const slug = repoInput ? repoInput.value.trim() : state.repo;
    const branch = (branchInput ? branchInput.value.trim() : state.branch) || 'main';
    const parsed = parseRepoSlug(slug);
    if (!parsed) {
      window.showToast?.('Enter repo as owner/repo', 'error');
      return;
    }
    localStorage.setItem('nebula_gh_repo', slug);
    localStorage.setItem('nebula_gh_branch', branch);
    state.repo = slug;
    state.branch = branch;

    window.printTerminal?.(`[GITHUB] Pulling ${parsed.owner}/${parsed.repo}@${branch}...`, 'info');
    try {
      const count = await window.NebulaGitHub.importRepo(parsed.owner, parsed.repo, branch);
      window.printTerminal?.(`[GITHUB] Imported ${count} files into workspace.`, 'success');
      window.showToast?.(`Imported ${count} files from ${parsed.repo}`, 'success');
    } catch (err) {
      window.printTerminal?.(`[GITHUB ERR] ${err.message}`, 'error');
      window.showToast?.(err.message, 'error');
    }
  };

  window.githubPushRepoUI = async () => {
    const repoInput = document.getElementById('gh-repo');
    const branchInput = document.getElementById('gh-branch');
    const msgInput = document.getElementById('gh-commit-msg');
    const slug = repoInput ? repoInput.value.trim() : state.repo;
    const branch = (branchInput ? branchInput.value.trim() : state.branch) || 'main';
    const message = (msgInput ? msgInput.value.trim() : '') || 'Update from NebulaX v3.0 IDE';
    const parsed = parseRepoSlug(slug);
    if (!parsed) {
      window.showToast?.('Enter repo as owner/repo', 'error');
      return;
    }
    if (!state.pat) {
      window.showToast?.('Connect GitHub PAT first', 'error');
      return;
    }

    window.printTerminal?.(`[GITHUB] Pushing workspace to ${parsed.owner}/${parsed.repo}@${branch}...`, 'info');
    try {
      const res = await window.NebulaGitHub.commitAndPush(parsed.owner, parsed.repo, branch, message);
      window.printTerminal?.(`[GITHUB] Pushed commit ${res.sha.slice(0, 7)} (${res.filesCount} files) to ${branch}`, 'success');
      window.showToast?.(`Pushed ${res.filesCount} files (${res.sha.slice(0, 7)})`, 'success');
      if (msgInput) msgInput.value = '';
    } catch (err) {
      window.printTerminal?.(`[GITHUB ERR] ${err.message}`, 'error');
      window.showToast?.(err.message, 'error');
    }
  };

  window.NebulaGitHub = {
    isConnected: () => !!state.pat,
    getConfig: () => ({
      hasPat: !!state.pat,
      user: state.user?.login || null,
      repo: state.repo,
      branch: state.branch
    }),
    listRepos: async () => {
      const repos = await ghFetch('/user/repos?sort=updated&per_page=25');
      return repos.map(r => ({
        full_name: r.full_name,
        private: r.private,
        default_branch: r.default_branch
      }));
    },
    readFile: async (owner, repo, path, branch = 'main') => {
      const cleanPath = path.replace(/^\/+/, '');
      const data = await ghFetch(`/repos/${owner}/${repo}/contents/${cleanPath}?ref=${encodeURIComponent(branch)}`);
      if (Array.isArray(data)) {
        return data.map(item => `${item.type === 'dir' ? '[DIR] ' : ''}${item.path}`).join('\n');
      }
      return decodeBase64Utf8(data.content || '');
    },
    importRepo: async (owner, repo, branch = 'main', limit = 50) => {
      const treeData = await ghFetch(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
      const textExt = /\.(html?|css|scss|js|mjs|cjs|jsx|ts|tsx|py|ipynb|json|md|txt|yml|yaml|xml|svg|sh|sql|rs|go|java|cpp|c|h|rb|php)$/i;
      const blobs = (treeData.tree || [])
        .filter(item => item.type === 'blob' && (item.size || 0) < 200000 && textExt.test(item.path) && !item.path.startsWith('vs/'))
        .slice(0, limit);

      let imported = 0;
      for (const item of blobs) {
        const blobData = await ghFetch(`/repos/${owner}/${repo}/git/blobs/${item.sha}`);
        const content = decodeBase64Utf8(blobData.content || '');
        window.vfsWriteFile?.(item.path, content);
        imported++;
      }
      if (blobs.length) {
        window.vfsOpenFile?.(blobs[0].path);
      }
      return imported;
    },
    createBranch: async (owner, repo, newBranch, fromBranch = 'main') => {
      const refData = await ghFetch(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(fromBranch)}`);
      const sha = refData.object.sha;
      await ghFetch(`/repos/${owner}/${repo}/git/refs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: `refs/heads/${newBranch}`, sha })
      });
      state.branch = newBranch;
      localStorage.setItem('nebula_gh_branch', newBranch);
      updateGitHubUI();
      return { branch: newBranch, sha };
    },
    commitAndPush: async (owner, repo, branch = 'main', message = 'Update from NebulaX v3.0', paths = null) => {
      if (!state.pat) throw new Error('GitHub PAT not configured.');
      const allFiles = (window.getWorkspaceFiles ? window.getWorkspaceFiles() : []).filter(f => !f.isFolder);
      const activeName = window.getActiveFileName ? window.getActiveFileName() : '';
      const activeCode = window.editor ? window.editor.getValue() : null;

      const targetFiles = paths && Array.isArray(paths) && paths.length
        ? allFiles.filter(f => paths.includes(f.name))
        : allFiles;

      if (!targetFiles.length) throw new Error('No files to commit.');

      const refData = await ghFetch(`/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
      const latestCommitSha = refData.object.sha;
      const commitData = await ghFetch(`/repos/${owner}/${repo}/git/commits/${latestCommitSha}`);
      const baseTreeSha = commitData.tree.sha;

      const treeEntries = [];
      for (const f of targetFiles) {
        const content = (f.name === activeName && activeCode !== null) ? activeCode : (f.content || '');
        const blob = await ghFetch(`/repos/${owner}/${repo}/git/blobs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content, encoding: 'utf-8' })
        });
        treeEntries.push({
          path: f.name.replace(/^\/+/, ''),
          mode: '100644',
          type: 'blob',
          sha: blob.sha
        });
      }

      const newTree = await ghFetch(`/repos/${owner}/${repo}/git/trees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries })
      });

      const newCommit = await ghFetch(`/repos/${owner}/${repo}/git/commits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          tree: newTree.sha,
          parents: [latestCommitSha]
        })
      });

      await ghFetch(`/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: newCommit.sha })
      });

      return { sha: newCommit.sha, filesCount: treeEntries.length };
    }
  };

  function initGitHubUI() {
    const patInput = document.getElementById('gh-pat');
    const repoInput = document.getElementById('gh-repo');
    const branchInput = document.getElementById('gh-branch');
    if (patInput && state.pat) patInput.value = state.pat;
    if (repoInput && state.repo) repoInput.value = state.repo;
    if (branchInput && state.branch) branchInput.value = state.branch;
    updateGitHubUI();
    if (state.pat) {
      ghFetch('/user').then(u => {
        state.user = u;
        updateGitHubUI();
      }).catch(() => {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initGitHubUI);
  else initGitHubUI();
})();
