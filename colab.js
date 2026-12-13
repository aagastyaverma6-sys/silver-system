// NebulaX v3.0 — Colab / Remote Machine BYOK Runtime & Interactive Stdin Engine
(function () {
  const state = {
    url: localStorage.getItem('nebula_colab_url') || '',
    token: localStorage.getItem('nebula_colab_token') || '',
    useProxy: localStorage.getItem('nebula_colab_use_proxy') === 'true',
    connected: false,
    kernelId: null,
    ws: null,
    remoteTerminalMode: false,
    pendingExecs: new Map()
  };

  function getCorsProxy() {
    return (
      sessionStorage.getItem('nebula_ai_proxy') ||
      localStorage.getItem('nebula_ai_proxy') ||
      ''
    ).trim();
  }

  function buildUrl(path, withToken = true) {
    const base = state.url.replace(/\/+$/, '');
    const sep = path.includes('?') ? '&' : '?';
    const raw = withToken && state.token ? `${base}${path}${sep}token=${encodeURIComponent(state.token)}` : `${base}${path}`;
    if (state.useProxy) {
      const proxy = getCorsProxy();
      if (proxy) {
        const pSep = proxy.includes('?') ? '' : '?';
        return `${proxy}${pSep}${encodeURIComponent(raw)}`;
      }
    }
    return raw;
  }

  function authHeaders(extra = {}) {
    const h = { ...extra };
    if (state.token) h['Authorization'] = `token ${state.token}`;
    return h;
  }

  function updateColabUI() {
    const badge = document.getElementById('colab-status-pill');
    const sbPill = document.getElementById('status-colab');
    const connectBtn = document.getElementById('colab-connect-btn');
    const disconnectBtn = document.getElementById('colab-disconnect-btn');
    const termToggle = document.getElementById('colab-term-mode-btn');

    if (badge) {
      badge.textContent = state.connected ? `Connected (${state.kernelId?.slice(0, 8) || 'kernel'})` : 'Disconnected (Local/Judge0)';
      badge.className = `colab-pill ${state.connected ? 'connected' : 'disconnected'}`;
    }
    if (sbPill) {
      sbPill.textContent = state.connected ? 'Colab: ON' : 'Colab: OFF';
      sbPill.classList.toggle('active', state.connected);
    }
    if (connectBtn) connectBtn.style.display = state.connected ? 'none' : 'inline-flex';
    if (disconnectBtn) disconnectBtn.style.display = state.connected ? 'inline-flex' : 'none';
    if (termToggle) {
      termToggle.disabled = !state.connected;
      termToggle.textContent = state.remoteTerminalMode ? 'Terminal: Remote Machine' : 'Terminal: Local VFS';
      termToggle.classList.toggle('accent', state.remoteTerminalMode);
    }
  }

  // Interactive Input Prompt (Works WITH and WITHOUT Colab!)
  window.promptRuntimeInput = (promptText = 'Program is waiting for input (stdin):') => {
    return new Promise((resolve) => {
      const overlay = document.getElementById('stdin-overlay');
      const label = document.getElementById('stdin-prompt-label');
      const input = document.getElementById('stdin-modal-input');
      const submitBtn = document.getElementById('stdin-modal-submit');
      const cancelBtn = document.getElementById('stdin-modal-cancel');

      if (!overlay || !input || !submitBtn) {
        resolve(window.prompt(promptText) || '');
        return;
      }

      if (label) label.textContent = promptText || 'Enter input:';
      input.value = '';
      overlay.style.display = 'flex';
      setTimeout(() => input.focus(), 30);

      const cleanup = (val) => {
        overlay.style.display = 'none';
        submitBtn.onclick = null;
        cancelBtn.onclick = null;
        input.onkeydown = null;
        resolve(val);
      };

      submitBtn.onclick = () => cleanup(input.value);
      cancelBtn.onclick = () => cleanup('');
      input.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          cleanup(input.value);
        } else if (e.key === 'Escape') {
          cleanup('');
        }
      };
    });
  };

  window.getRuntimeStdin = async (code, langVal) => {
    const box = document.getElementById('runtime-stdin');
    const preset = box ? box.value : '';
    if (preset.trim()) return preset;

    const needsInput = /\b(input|raw_input|scanf|cin\s*>>|Scanner|readline|gets|read_line)\b/.test(code || '');
    if (!needsInput) return '';

    const val = await window.promptRuntimeInput('Code reads stdin. Enter input lines (optional):');
    if (box && val) box.value = val;
    return val;
  };

  function openKernelWebSocket(kernelId) {
    return new Promise((resolve, reject) => {
      const base = state.url.replace(/\/+$/, '').replace(/^http/i, 'ws');
      const wsUrl = `${base}/api/kernels/${kernelId}/channels${state.token ? `?token=${encodeURIComponent(state.token)}` : ''}`;
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('WebSocket timeout'));
      }, 8000);

      ws.onopen = () => {
        clearTimeout(timer);
        state.ws = ws;
        resolve(ws);
      };

      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('WebSocket connection error'));
      };

      ws.onclose = () => {
        if (state.connected) {
          state.connected = false;
          state.remoteTerminalMode = false;
          state.ws = null;
          updateColabUI();
          printTerminal('[COLAB] Kernel WebSocket closed.', 'warn');
        }
      };

      ws.onmessage = async (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        const parentId = msg.parent_header?.msg_id;
        const job = parentId ? state.pendingExecs.get(parentId) : null;

        if (msg.msg_type === 'stream') {
          const text = msg.content?.text || '';
          const isErr = msg.content?.name === 'stderr';
          if (job?.onOutput) job.onOutput(text, isErr);
          else printTerminal(text.replace(/\n$/, ''), isErr ? 'error' : 'default');
        } else if (msg.msg_type === 'execute_result' || msg.msg_type === 'display_data') {
          const text = msg.content?.data?.['text/plain'] || '';
          if (text) {
            if (job?.onOutput) job.onOutput(text + '\n', false);
            else printTerminal(text, 'success');
          }
        } else if (msg.msg_type === 'error') {
          const tb = (msg.content?.traceback || []).join('\n').replace(/\x1b\[[0-9;]*m/g, '');
          const errText = tb || `${msg.content?.ename}: ${msg.content?.evalue}`;
          if (job?.onOutput) job.onOutput(errText + '\n', true);
          else printTerminal(errText, 'error');
        } else if (msg.msg_type === 'input_request') {
          const promptStr = msg.content?.prompt || 'Input:';
          const answer = await window.promptRuntimeInput(promptStr);
          ws.send(JSON.stringify({
            header: {
              msg_id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
              username: 'nebula',
              session: 'nebula-v3',
              msg_type: 'input_reply',
              version: '5.3'
            },
            parent_header: msg.header,
            metadata: {},
            channel: 'stdin',
            content: { value: answer }
          }));
        } else if (msg.msg_type === 'execute_reply') {
          if (job) {
            state.pendingExecs.delete(parentId);
            job.resolve(msg.content);
          }
        }
      };
    });
  }

  window.connectColab = async () => {
    const urlInput = document.getElementById('colab-url');
    const tokenInput = document.getElementById('colab-token');
    const proxyCheck = document.getElementById('colab-use-proxy');

    if (urlInput) state.url = urlInput.value.trim();
    if (tokenInput) state.token = tokenInput.value.trim();
    if (proxyCheck) state.useProxy = proxyCheck.checked;

    localStorage.setItem('nebula_colab_url', state.url);
    localStorage.setItem('nebula_colab_token', state.token);
    localStorage.setItem('nebula_colab_use_proxy', String(state.useProxy));

    if (!state.url) {
      window.showToast?.('Enter Colab / Jupyter Runtime URL first', 'error');
      return;
    }

    printTerminal(`[COLAB] Connecting to ${state.url}${state.useProxy ? ' (via CORS proxy)' : ''}...`, 'info');
    window.showToast?.('Connecting to Colab runtime...', 'info');

    try {
      const resp = await fetch(buildUrl('/api/kernels'), {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: 'python3' })
      });

      if (!resp.ok) {
        const txt = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${txt.slice(0, 120)}`);
      }

      const kernel = await resp.json();
      state.kernelId = kernel.id;
      await openKernelWebSocket(kernel.id);
      state.connected = true;
      updateColabUI();
      printTerminal(`[COLAB] Connected! Kernel ID: ${kernel.id}`, 'success');
      window.showToast?.('Colab Runtime Connected!', 'success');
    } catch (err) {
      state.connected = false;
      updateColabUI();
      printTerminal(`[COLAB ERR] ${err.message}`, 'error');
      printTerminal('[HINT] Ensure Colab/Jupyter server allows CORS or enable "Use Same CORS Proxy".', 'info');
      window.showToast?.('Colab connection failed', 'error');
    }
  };

  window.disconnectColab = () => {
    try { state.ws?.close(); } catch {}
    state.ws = null;
    state.kernelId = null;
    state.connected = false;
    state.remoteTerminalMode = false;
    updateColabUI();
    printTerminal('[COLAB] Disconnected. Switched back to Local/Judge0 mode.', 'info');
    window.showToast?.('Colab disconnected', 'info');
  };

  window.toggleRemoteTerminalMode = () => {
    if (!state.connected) {
      window.showToast?.('Connect Colab runtime first', 'error');
      return;
    }
    state.remoteTerminalMode = !state.remoteTerminalMode;
    updateColabUI();
    printTerminal(
      state.remoteTerminalMode
        ? '[SHELL] Switched to REAL REMOTE MACHINE terminal! Commands now run on Colab/Jupyter host.'
        : '[SHELL] Switched to Local VFS terminal.',
      'info'
    );
  };

  window.executeOnColab = (code, onOutput) => {
    return new Promise((resolve, reject) => {
      if (!state.connected || !state.ws || state.ws.readyState !== 1) {
        reject(new Error('Colab kernel not connected'));
        return;
      }
      const msgId = crypto.randomUUID ? crypto.randomUUID() : `msg_${Date.now()}_${Math.random()}`;
      state.pendingExecs.set(msgId, { resolve, reject, onOutput });

      state.ws.send(JSON.stringify({
        header: {
          msg_id: msgId,
          username: 'nebula',
          session: 'nebula-v3',
          msg_type: 'execute_request',
          version: '5.3'
        },
        parent_header: {},
        metadata: {},
        channel: 'shell',
        content: {
          code,
          silent: false,
          store_history: true,
          user_expressions: {},
          allow_stdin: true,
          stop_on_error: false
        }
      }));
    });
  };

  window.runRemoteShell = async (cmd) => {
    if (!state.connected) {
      printTerminal('[ERR] Colab runtime not connected. Open Colab Runtime sidebar to connect.', 'error');
      return;
    }
    const pyWrapper = `import subprocess, os\n_r = subprocess.run(${JSON.stringify(cmd)}, shell=True, capture_output=True, text=True)\nif _r.stdout: print(_r.stdout, end='')\nif _r.stderr: import sys; print(_r.stderr, file=sys.stderr, end='')`;
    await window.executeOnColab(pyWrapper, (txt, isErr) => {
      printTerminal(txt.replace(/\n$/, ''), isErr ? 'error' : 'default');
    });
  };

  window.syncColabFiles = async (action = 'list', path = '', content = '') => {
    if (!state.connected) {
      printTerminal('[ERR] Connect Colab runtime first.', 'error');
      return null;
    }
    const cleanPath = path.replace(/^\/+/, '');
    if (action === 'list') {
      const r = await fetch(buildUrl(`/api/contents/${cleanPath}`), { headers: authHeaders() });
      const data = await r.json();
      if (Array.isArray(data.content)) {
        data.content.forEach(item => {
          printTerminal(`${item.type === 'directory' ? '[DIR] ' : '[FILE]'} ${item.path}`, item.type === 'directory' ? 'info' : 'default');
        });
      }
      return data;
    }
    if (action === 'pull') {
      const r = await fetch(buildUrl(`/api/contents/${cleanPath}`), { headers: authHeaders() });
      const data = await r.json();
      if (typeof data.content === 'string') {
        window.vfsWriteFile?.(cleanPath, data.content);
        window.vfsOpenFile?.(cleanPath);
        printTerminal(`[COLAB] Pulled ${cleanPath} into workspace.`, 'success');
      }
      return data;
    }
    if (action === 'push') {
      const r = await fetch(buildUrl(`/api/contents/${cleanPath}`), {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ type: 'file', format: 'text', content })
      });
      if (r.ok) printTerminal(`[COLAB] Pushed ${cleanPath} to remote machine.`, 'success');
      else printTerminal(`[COLAB ERR] Failed to push ${cleanPath}`, 'error');
    }
  };

  window.NebulaColab = {
    isConnected: () => state.connected,
    isRemoteTerminal: () => state.connected && state.remoteTerminalMode,
    saveConfig: () => {
      const urlInput = document.getElementById('colab-url');
      const tokenInput = document.getElementById('colab-token');
      const proxyCheck = document.getElementById('colab-use-proxy');
      if (urlInput) state.url = urlInput.value.trim();
      if (tokenInput) state.token = tokenInput.value.trim();
      if (proxyCheck) state.useProxy = proxyCheck.checked;
      localStorage.setItem('nebula_colab_url', state.url);
      localStorage.setItem('nebula_colab_token', state.token);
      localStorage.setItem('nebula_colab_use_proxy', String(state.useProxy));
      window.showToast?.('Colab BYOK config saved in browser', 'success');
    }
  };

  function initColabUI() {
    const urlInput = document.getElementById('colab-url');
    const tokenInput = document.getElementById('colab-token');
    const proxyCheck = document.getElementById('colab-use-proxy');
    if (urlInput) urlInput.value = state.url;
    if (tokenInput) tokenInput.value = state.token;
    if (proxyCheck) proxyCheck.checked = state.useProxy;
    updateColabUI();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initColabUI);
  else initColabUI();
})();
