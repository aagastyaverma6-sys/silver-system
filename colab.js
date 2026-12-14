// NebulaX v3.0 — Real Jupyter / Colab Tunnel Runtime & Built-in Browser Python (Pyodide)
(function () {
  const PYODIDE_CDN = 'https://cdn.jsdelivr.net/pyodide/v0.27.0/full/';

  const state = {
    url: localStorage.getItem('nebula_colab_url') || '',
    token: localStorage.getItem('nebula_colab_token') || '',
    useProxy: localStorage.getItem('nebula_colab_use_proxy') === 'true',
    connected: false,
    kernelId: null,
    sessionId: null,
    ws: null,
    remoteTerminalMode: false,
    remoteCwd: '',
    pendingExecs: new Map(),
    pyodideActive: localStorage.getItem('nebula_pyodide_active') === 'true',
    pyodideInstance: null,
    pyodideLoading: null
  };

  function getCorsProxy() {
    return (
      sessionStorage.getItem('nebula_ai_proxy') ||
      localStorage.getItem('nebula_ai_proxy') ||
      ''
    ).trim();
  }

  function parseJupyterUrlInput(rawUrl, rawToken) {
    let url = (rawUrl || '').trim();
    let token = (rawToken || '').trim();
    if (!url) return { url: '', token };
    try {
      const parsed = new URL(url);
      const urlToken = parsed.searchParams.get('token');
      if (urlToken && !token) token = urlToken;
      parsed.searchParams.delete('token');
      url = parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch {
      url = url.replace(/\/+$/, '');
    }
    return { url, token };
  }

  function buildUrl(path, withToken = true) {
    const base = state.url.replace(/\/+$/, '');
    const sep = path.includes('?') ? '&' : '?';
    const raw = withToken && state.token
      ? `${base}${path}${sep}token=${encodeURIComponent(state.token)}`
      : `${base}${path}`;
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
    // Avoid sending Authorization header through public CORS proxies if token is already in query string,
    // since Authorization triggers stricter CORS preflights on many tunnels.
    if (state.token && !state.useProxy) {
      h['Authorization'] = `token ${state.token}`;
    }
    return h;
  }

  function updateColabUI() {
    const badge = document.getElementById('colab-status-pill');
    const sbPill = document.getElementById('status-colab');
    const connectBtn = document.getElementById('colab-connect-btn');
    const disconnectBtn = document.getElementById('colab-disconnect-btn');
    const termToggle = document.getElementById('colab-term-mode-btn');
    const pyodideBtn = document.getElementById('pyodide-toggle-btn');

    if (badge) {
      if (state.connected) {
        badge.textContent = `Jupyter (${state.kernelId?.slice(0, 8) || 'kernel'})`;
        badge.className = 'colab-pill connected';
      } else if (state.pyodideActive) {
        badge.textContent = state.pyodideInstance ? 'Browser Python Ready' : 'Browser Python (Lazy)';
        badge.className = 'colab-pill connected';
      } else {
        badge.textContent = 'Disconnected (Judge0)';
        badge.className = 'colab-pill disconnected';
      }
    }
    if (sbPill) {
      if (state.connected) {
        sbPill.textContent = 'Runtime: Jupyter';
        sbPill.classList.add('active');
      } else if (state.pyodideActive) {
        sbPill.textContent = 'Runtime: Pyodide';
        sbPill.classList.add('active');
      } else {
        sbPill.textContent = 'Colab: OFF';
        sbPill.classList.remove('active');
      }
    }
    if (connectBtn) connectBtn.style.display = state.connected ? 'none' : 'inline-flex';
    if (disconnectBtn) disconnectBtn.style.display = state.connected ? 'inline-flex' : 'none';
    if (termToggle) {
      termToggle.disabled = !state.connected;
      termToggle.textContent = state.remoteTerminalMode ? 'Terminal: Remote Machine' : 'Terminal: Local VFS';
      termToggle.classList.toggle('accent', state.remoteTerminalMode);
    }
    if (pyodideBtn) {
      pyodideBtn.textContent = state.pyodideActive ? 'Browser Python: ON' : 'Enable Browser Python (Pyodide)';
      pyodideBtn.classList.toggle('accent', state.pyodideActive);
    }
    const settingPy = document.getElementById('setting-pyodide');
    if (settingPy) settingPy.checked = !!state.pyodideActive;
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

  // --- Built-in Browser Python (Pyodide WebAssembly) ---
  function loadPyodideScript() {
    if (window.loadPyodide) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `${PYODIDE_CDN}pyodide.js`;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Failed to load Pyodide from CDN.'));
      document.head.appendChild(s);
    });
  }

  const pyodideInstalledPkgs = new Set();
  let micropipLoaded = false;

  async function ensureMicropip(py, onOutput) {
    if (micropipLoaded) return;
    onOutput?.('[pip] Loading micropip...\n', false);
    await py.loadPackage('micropip');
    micropipLoaded = true;
  }

  function syncWorkspaceToPyodide(py) {
    try {
      const files = window.getWorkspaceFiles ? window.getWorkspaceFiles() : [];
      const activeName = window.getActiveFileName ? window.getActiveFileName() : '';
      const activeCode = window.editor ? window.editor.getValue() : null;
      py.FS.mkdirTree('/workspace');
      for (const f of files) {
        if (!f || f.isFolder) continue;
        const fullPath = '/workspace/' + f.name.replace(/^\/+/, '');
        const dir = fullPath.slice(0, fullPath.lastIndexOf('/'));
        if (dir) py.FS.mkdirTree(dir);
        const content = (f.name === activeName && activeCode !== null) ? activeCode : (f.content || '');
        py.FS.writeFile(fullPath, content);
      }
      py.runPython(`import sys, os\nif '/workspace' not in sys.path: sys.path.insert(0, '/workspace')\nos.chdir('/workspace')`);
    } catch {}
  }

  window.installPyodidePackage = async (spec, onOutput, opts = {}) => {
    const py = await ensurePyodide(onOutput);
    await ensureMicropip(py, onOutput);
    const pkgBase = spec.split(/[=<>!~]/)[0].trim();
    if (!opts.upgrade && pyodideInstalledPkgs.has(spec)) return true;

    if (opts.noDeps) {
      await py.runPythonAsync(`import micropip\nawait micropip.install(${JSON.stringify(spec)}, deps=False)`);
      pyodideInstalledPkgs.add(spec);
      pyodideInstalledPkgs.add(pkgBase);
      return true;
    }

    try {
      await py.runPythonAsync(`import micropip\nawait micropip.install(${JSON.stringify(spec)})`);
      pyodideInstalledPkgs.add(spec);
      pyodideInstalledPkgs.add(pkgBase);
      return true;
    } catch (primaryErr) {
      // 1. Check if Pyodide has a built-in WASM package for pkgBase
      try {
        await py.loadPackage(pkgBase);
        pyodideInstalledPkgs.add(spec);
        pyodideInstalledPkgs.add(pkgBase);
        return true;
      } catch {}

      // 2. Retry installing the package itself with deps=False (handles strict pins like numpy>=2.1 or mixed pure/native deps)
      try {
        await py.runPythonAsync(`import micropip\nawait micropip.install(${JSON.stringify(spec)}, deps=False)`);
      } catch {
        // Neither built-in WASM nor pure-Python wheel exists for this package
        throw primaryErr;
      }

      // 3. Resolve its pure-Python & Pyodide-bundled dependencies best-effort
      const skipped = [];
      try {
        const r = await fetch(`https://pypi.org/pypi/${encodeURIComponent(pkgBase)}/json`);
        if (r.ok) {
          const d = await r.json();
          const reqs = (d.info?.requires_dist || [])
            .filter(req => !/;\s*extra\s*==/i.test(req))
            .map(req => req.split(/[;(\s=<>!~[]/)[0].trim())
            .filter(Boolean);
          const uniqueDeps = [...new Set(reqs)];
          for (const dep of uniqueDeps) {
            if (pyodideInstalledPkgs.has(dep)) continue;
            let depOk = false;
            try {
              await py.loadPackage(dep);
              depOk = true;
            } catch {}
            if (!depOk) {
              try {
                await py.runPythonAsync(`import micropip\nawait micropip.install(${JSON.stringify(dep)}, deps=False)`);
                depOk = true;
              } catch {}
            }
            if (depOk) pyodideInstalledPkgs.add(dep);
            else skipped.push(dep);
          }
        }
      } catch {}

      pyodideInstalledPkgs.add(spec);
      pyodideInstalledPkgs.add(pkgBase);
      if (skipped.length) {
        onOutput?.(`[pip] Installed ${pkgBase} in Browser Python (skipped native/unavailable deps: ${skipped.slice(0, 8).join(', ')}${skipped.length > 8 ? '...' : ''})`, false);
      }
      return true;
    }
  };

  async function ensurePyodide(onOutput) {
    if (state.pyodideInstance) return state.pyodideInstance;
    if (state.pyodideLoading) return state.pyodideLoading;

    state.pyodideLoading = (async () => {
      onOutput?.('[Pyodide] Loading Python 3 WebAssembly runtime...\n', false);
      window.printTerminal?.('[Pyodide] Loading Python 3 WebAssembly runtime (first load may take a few seconds)...', 'info');
      await loadPyodideScript();
      const py = await window.loadPyodide({ indexURL: PYODIDE_CDN });
      state.pyodideInstance = py;
      updateColabUI();
      window.printTerminal?.('[Pyodide] Browser Python 3 ready!', 'success');
      return py;
    })();

    try {
      return await state.pyodideLoading;
    } catch (e) {
      state.pyodideLoading = null;
      throw e;
    }
  }

  window.executeOnPyodide = async (code, onOutput, stdinText = '') => {
    const py = await ensurePyodide(onOutput);

    // Sync workspace files into /workspace & sys.path so local imports work!
    syncWorkspaceToPyodide(py);

    // Prepare stdin queue from terminal stdin if provided, else prompt() synchronously
    const presetLines = stdinText ? String(stdinText).split('\n') : [];
    let stdinIdx = 0;

    py.setStdout({
      batched: (txt) => onOutput?.(txt + '\n', false)
    });
    py.setStderr({
      batched: (txt) => onOutput?.(txt + '\n', true)
    });
    py.setStdin({
      stdin: () => {
        if (stdinIdx < presetLines.length) {
          return presetLines[stdinIdx++];
        }
        const ans = window.prompt('Python input():');
        return ans === null ? '' : ans;
      }
    });

    // Ensure active venv packages are installed in Pyodide
    const venvPkgs = window.NebulaPackages?.getActiveVenvPackages?.() || {};
    const pendingPkgs = Object.entries(venvPkgs).filter(([k]) => !pyodideInstalledPkgs.has(k));
    if (pendingPkgs.length) {
      try {
        await ensureMicropip(py, onOutput);
        for (const [name, ver] of pendingPkgs) {
          const spec = ver && ver !== 'latest' ? `${name}==${ver}` : name;
          onOutput?.(`[venv:${window.NebulaPackages.getActiveVenv()}] Installing ${spec}...\n`, false);
          try {
            await py.runPythonAsync(`import micropip\nawait micropip.install(${JSON.stringify(spec)})`);
            pyodideInstalledPkgs.add(name);
          } catch {}
        }
      } catch {}
    }

    try {
      await py.loadPackagesFromImports(code);
    } catch {
      // Ignore optional package auto-load errors; Python execution will report if missing
    }

    let execCode = code;
    if (!stdinText && /\binput\s*\(/.test(code) && window.__nebulaRequestLine) {
      py.globals.set('__nebula_js_readline', (promptStr) => window.__nebulaRequestLine(promptStr || ''));
      await py.runPythonAsync(`
import ast as _nebula_ast, sys as _nebula_sys

async def __nebula_input(prompt=""):
    _nebula_sys.stdout.flush()
    val = await __nebula_js_readline("" if prompt is None else str(prompt))
    if val is None:
        raise KeyboardInterrupt("Input cancelled")
    return str(val)

def _nebula_transform_input(src):
    try:
        tree = _nebula_ast.parse(src)
    except SyntaxError:
        return src
    async_funcs = set()
    class _InputFinder(_nebula_ast.NodeVisitor):
        def __init__(self): self.cur = None
        def visit_FunctionDef(self, node):
            prev, self.cur = self.cur, node.name
            self.generic_visit(node)
            self.cur = prev
        def visit_AsyncFunctionDef(self, node):
            prev, self.cur = self.cur, node.name
            self.generic_visit(node)
            self.cur = prev
        def visit_Call(self, node):
            if isinstance(node.func, _nebula_ast.Name) and node.func.id == "input" and self.cur:
                async_funcs.add(self.cur)
            self.generic_visit(node)
    _InputFinder().visit(tree)
    changed = True
    while changed:
        changed = False
        class _CallFinder(_nebula_ast.NodeVisitor):
            def __init__(self): self.cur = None
            def visit_FunctionDef(self, node):
                prev, self.cur = self.cur, node.name
                self.generic_visit(node)
                self.cur = prev
            def visit_AsyncFunctionDef(self, node):
                prev, self.cur = self.cur, node.name
                self.generic_visit(node)
                self.cur = prev
            def visit_Call(self, node):
                nonlocal changed
                if isinstance(node.func, _nebula_ast.Name) and node.func.id in async_funcs and self.cur:
                    if self.cur not in async_funcs:
                        async_funcs.add(self.cur)
                        changed = True
                self.generic_visit(node)
        _CallFinder().visit(tree)
    class _Rewriter(_nebula_ast.NodeTransformer):
        def visit_FunctionDef(self, node):
            self.generic_visit(node)
            if node.name in async_funcs:
                return _nebula_ast.copy_location(_nebula_ast.AsyncFunctionDef(
                    name=node.name, args=node.args, body=node.body,
                    decorator_list=node.decorator_list, returns=node.returns,
                    type_comment=getattr(node, "type_comment", None)
                ), node)
            return node
        def visit_Call(self, node):
            self.generic_visit(node)
            if isinstance(node.func, _nebula_ast.Name):
                if node.func.id == "input":
                    call = _nebula_ast.Call(func=_nebula_ast.Name(id="__nebula_input", ctx=_nebula_ast.Load()), args=node.args, keywords=node.keywords)
                    return _nebula_ast.copy_location(_nebula_ast.Await(value=call), node)
                if node.func.id in async_funcs:
                    return _nebula_ast.copy_location(_nebula_ast.Await(value=node), node)
            return node
    new_tree = _Rewriter().visit(tree)
    _nebula_ast.fix_missing_locations(new_tree)
    return _nebula_ast.unparse(new_tree)
`);
      execCode = py.globals.get('_nebula_transform_input')(code);
    }

    const result = await py.runPythonAsync(execCode);
    if (result !== undefined && result !== null) {
      const str = typeof result.toString === 'function' ? result.toString() : String(result);
      if (str && str !== 'None') {
        onOutput?.(str + '\n', false);
      }
      if (typeof result.destroy === 'function') {
        try { result.destroy(); } catch {}
      }
    }
  };

  window.setBrowserPython = (enabled) => {
    state.pyodideActive = !!enabled;
    localStorage.setItem('nebula_pyodide_active', String(state.pyodideActive));
    updateColabUI();
    window.showToast?.(
      state.pyodideActive ? 'Browser Python (Pyodide) enabled' : 'Browser Python disabled',
      'info'
    );
    window.printTerminal?.(
      state.pyodideActive
        ? '[RUNTIME] Browser Python (Pyodide WASM) enabled for .py and Cell Mode.'
        : '[RUNTIME] Browser Python disabled (using selected Code Runner API).',
      'info'
    );
  };

  window.toggleBrowserPython = () => {
    window.setBrowserPython(!state.pyodideActive);
  };

  // --- Real Remote Jupyter / Colab Tunnel Runtime ---
  function rejectAllPending(reason) {
    for (const [, job] of state.pendingExecs.entries()) {
      try { job.reject(new Error(reason)); } catch {}
    }
    state.pendingExecs.clear();
  }

  function openKernelWebSocket(kernelId) {
    return new Promise((resolve, reject) => {
      const base = state.url.replace(/\/+$/, '').replace(/^http/i, 'ws');
      const sessionId = state.sessionId || (crypto.randomUUID ? crypto.randomUUID() : `nebula_${Date.now()}`);
      state.sessionId = sessionId;

      const params = new URLSearchParams({ session_id: sessionId });
      if (state.token) params.set('token', state.token);
      const wsUrl = `${base}/api/kernels/${kernelId}/channels?${params.toString()}`;

      let settled = false;
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch {}
          reject(new Error('WebSocket connection timeout (8s)'));
        }
      }, 8000);

      ws.onopen = () => {
        clearTimeout(timer);
        settled = true;
        state.ws = ws;
        resolve(ws);
      };

      ws.onerror = () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error('WebSocket connection error (check wss:// / CORS / tunnel)'));
        }
      };

      ws.onclose = () => {
        clearTimeout(timer);
        rejectAllPending('Kernel WebSocket closed');
        if (state.connected) {
          state.connected = false;
          state.remoteTerminalMode = false;
          state.ws = null;
          updateColabUI();
          window.printTerminal?.('[JUPYTER] Kernel WebSocket closed.', 'warn');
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
          else window.printTerminal?.(text.replace(/\n$/, ''), isErr ? 'error' : 'default');
        } else if (msg.msg_type === 'execute_result' || msg.msg_type === 'display_data') {
          const text = msg.content?.data?.['text/plain'] || '';
          if (text) {
            if (job?.onOutput) job.onOutput(text + '\n', false);
            else window.printTerminal?.(text, 'success');
          }
        } else if (msg.msg_type === 'error') {
          const tb = (msg.content?.traceback || []).join('\n').replace(/\x1b\[[0-9;]*m/g, '');
          const errText = tb || `${msg.content?.ename || 'Error'}: ${msg.content?.evalue || ''}`;
          if (job?.onOutput) job.onOutput(errText + '\n', true);
          else window.printTerminal?.(errText, 'error');
        } else if (msg.msg_type === 'input_request') {
          const promptStr = msg.content?.prompt || 'Input:';
          const answer = window.__nebulaRequestLine
            ? (await window.__nebulaRequestLine(promptStr)) ?? ''
            : await window.promptRuntimeInput(promptStr);
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({
              header: {
                msg_id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
                username: 'nebula',
                session: state.sessionId,
                msg_type: 'input_reply',
                version: '5.3'
              },
              parent_header: msg.header,
              metadata: {},
              channel: 'stdin',
              content: { value: answer }
            }));
          }
        } else if (msg.msg_type === 'execute_reply') {
          if (job) {
            state.pendingExecs.delete(parentId);
            if (msg.content?.status === 'error' && msg.content?.evalue) {
              job.resolve(msg.content);
            } else {
              job.resolve(msg.content);
            }
          }
        }
      };
    });
  }

  window.connectColab = async () => {
    const urlInput = document.getElementById('colab-url');
    const tokenInput = document.getElementById('colab-token');
    const proxyCheck = document.getElementById('colab-use-proxy');

    const parsed = parseJupyterUrlInput(
      urlInput ? urlInput.value : state.url,
      tokenInput ? tokenInput.value : state.token
    );
    state.url = parsed.url;
    state.token = parsed.token;
    if (proxyCheck) state.useProxy = proxyCheck.checked;

    if (urlInput) urlInput.value = state.url;
    if (tokenInput) tokenInput.value = state.token;

    localStorage.setItem('nebula_colab_url', state.url);
    localStorage.setItem('nebula_colab_token', state.token);
    localStorage.setItem('nebula_colab_use_proxy', String(state.useProxy));

    if (!state.url) {
      window.showToast?.('Enter a Jupyter / Tunnel Server URL or enable Browser Python', 'error');
      return;
    }

    if (/colab\.research\.google\.com/i.test(state.url)) {
      const msg = 'Google Colab web URLs do not expose an external API or API key. Use "Browser Python (Pyodide)" or run the Colab Tunnel Setup cell in Colab and paste the tunnel URL.';
      window.printTerminal?.(`[JUPYTER] ${msg}`, 'warn');
      window.showToast?.('Colab web URLs have no public API — see Terminal for real setup', 'error');
      return;
    }

    window.printTerminal?.(`[JUPYTER] Connecting to ${state.url}${state.useProxy ? ' (REST via CORS proxy)' : ''}...`, 'info');
    window.showToast?.('Connecting to Jupyter runtime...', 'info');

    try {
      const resp = await fetch(buildUrl('/api/kernels'), {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: 'python3' })
      });

      if (!resp.ok) {
        const txt = await resp.text();
        if (resp.status === 403) {
          throw new Error('HTTP 403 Forbidden (Check token or start Jupyter with --ServerApp.disable_check_xsrf=True --ServerApp.allow_origin="*")');
        }
        throw new Error(`HTTP ${resp.status}: ${txt.slice(0, 140)}`);
      }

      const kernel = await resp.json();
      state.kernelId = kernel.id;
      await openKernelWebSocket(kernel.id);
      state.connected = true;
      state.remoteCwd = '';
      updateColabUI();
      window.printTerminal?.(`[JUPYTER] Connected! Kernel ID: ${kernel.id}`, 'success');
      window.showToast?.('Jupyter Runtime Connected!', 'success');
    } catch (err) {
      state.connected = false;
      updateColabUI();
      window.printTerminal?.(`[JUPYTER ERR] ${err.message}`, 'error');
      window.printTerminal?.('[HINT] Start Jupyter with CORS enabled, or use "Browser Python (Pyodide)" for zero-setup Python.', 'info');
      window.showToast?.('Jupyter connection failed', 'error');
    }
  };

  window.disconnectColab = () => {
    rejectAllPending('Disconnected by user');
    try { state.ws?.close(); } catch {}
    state.ws = null;
    state.kernelId = null;
    state.connected = false;
    state.remoteTerminalMode = false;
    updateColabUI();
    window.printTerminal?.('[JUPYTER] Disconnected.', 'info');
    window.showToast?.('Jupyter disconnected', 'info');
  };

  window.toggleRemoteTerminalMode = () => {
    if (!state.connected) {
      window.showToast?.('Connect a Jupyter runtime first', 'error');
      return;
    }
    state.remoteTerminalMode = !state.remoteTerminalMode;
    updateColabUI();
    window.printTerminal?.(
      state.remoteTerminalMode
        ? '[SHELL] Switched to REAL REMOTE MACHINE terminal! Commands now run on Jupyter host.'
        : '[SHELL] Switched to Local VFS terminal.',
      'info'
    );
  };

  window.executeOnColab = (code, onOutput) => {
    return new Promise((resolve, reject) => {
      if (!state.connected || !state.ws || state.ws.readyState !== 1) {
        reject(new Error('Jupyter kernel not connected'));
        return;
      }
      const msgId = crypto.randomUUID ? crypto.randomUUID() : `msg_${Date.now()}_${Math.random()}`;
      state.pendingExecs.set(msgId, { resolve, reject, onOutput });

      state.ws.send(JSON.stringify({
        header: {
          msg_id: msgId,
          username: 'nebula',
          session: state.sessionId || 'nebula-v3',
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
      window.printTerminal?.('[ERR] Jupyter runtime not connected. Open Colab / Python Runtime sidebar to connect.', 'error');
      return;
    }
    const cdMatch = cmd.trim().match(/^cd(?:\s+(.*))?$/);
    if (cdMatch) {
      const target = (cdMatch[1] || '~').trim();
      const pyCd = `import os\nos.chdir(os.path.expanduser(${JSON.stringify(target)}))\nprint(os.getcwd())`;
      await window.executeOnColab(pyCd, (txt, isErr) => {
        if (!isErr) state.remoteCwd = txt.trim();
        window.printTerminal?.(txt.replace(/\n$/, ''), isErr ? 'error' : 'info');
      });
      return;
    }

    const pyWrapper = `import subprocess, sys\n_r = subprocess.run(${JSON.stringify(cmd)}, shell=True, capture_output=True, text=True)\nif _r.stdout: print(_r.stdout, end='')\nif _r.stderr: print(_r.stderr, file=sys.stderr, end='')`;
    await window.executeOnColab(pyWrapper, (txt, isErr) => {
      window.printTerminal?.(txt.replace(/\n$/, ''), isErr ? 'error' : 'default');
    });
  };

  window.syncColabFiles = async (action = 'list', path = '', content = '') => {
    if (!state.connected) {
      window.printTerminal?.('[ERR] Connect Jupyter runtime first.', 'error');
      return null;
    }
    const cleanPath = (path || '').replace(/^\/+/, '');
    try {
      if (action === 'list') {
        const r = await fetch(buildUrl(`/api/contents/${cleanPath}`), { headers: authHeaders() });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        if (Array.isArray(data.content)) {
          if (!data.content.length) window.printTerminal?.('(empty directory)', 'muted');
          data.content.forEach(item => {
            window.printTerminal?.(`${item.type === 'directory' ? '[DIR] ' : '[FILE]'} ${item.path}`, item.type === 'directory' ? 'info' : 'default');
          });
        }
        return data;
      }
      if (action === 'pull') {
        const r = await fetch(buildUrl(`/api/contents/${cleanPath}`), { headers: authHeaders() });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        let text = data.content;
        if (data.format === 'base64' && typeof text === 'string') {
          try { text = decodeURIComponent(escape(atob(text))); } catch {}
        }
        if (typeof text === 'string') {
          window.vfsWriteFile?.(cleanPath, text);
          window.vfsOpenFile?.(cleanPath);
          window.printTerminal?.(`[JUPYTER] Pulled ${cleanPath} into workspace.`, 'success');
        } else {
          window.printTerminal?.(`[JUPYTER] ${cleanPath} is not a text file.`, 'warn');
        }
        return data;
      }
      if (action === 'push') {
        const r = await fetch(buildUrl(`/api/contents/${cleanPath}`), {
          method: 'PUT',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ type: 'file', format: 'text', content })
        });
        if (r.ok) window.printTerminal?.(`[JUPYTER] Pushed ${cleanPath} to remote machine.`, 'success');
        else window.printTerminal?.(`[JUPYTER ERR] Failed to push ${cleanPath} (HTTP ${r.status})`, 'error');
      }
    } catch (err) {
      window.printTerminal?.(`[JUPYTER ERR] ${err.message}`, 'error');
    }
    return null;
  };

  window.copyColabBridgeSnippet = async () => {
    const snippet = [
      '# Run this cell inside Google Colab to expose a real Jupyter Server via Cloudflare Tunnel:',
      '!pip install -q jupyter_server',
      '!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared && chmod +x /usr/local/bin/cloudflared',
      'import subprocess, time, re',
      'subprocess.Popen(["jupyter", "server", "--ip=0.0.0.0", "--port=8888", "--no-browser", "--ServerApp.allow_origin=*", "--ServerApp.disable_check_xsrf=True", "--ServerApp.token=nebula", "--allow-root"])',
      'p = subprocess.Popen(["cloudflared", "tunnel", "--url", "http://localhost:8888"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)',
      'for line in p.stdout:',
      '    m = re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com", line)',
      '    if m:',
      '        print("NebulaX URL:", m.group(0))',
      '        print("NebulaX Token: nebula")',
      '        break'
    ].join('\n');

    try {
      await navigator.clipboard.writeText(snippet);
      window.showToast?.('Colab Tunnel setup copied to clipboard!', 'success');
    } catch {
      window.printTerminal?.(snippet, 'info');
      window.showToast?.('Colab Tunnel setup printed to Terminal', 'info');
    }
  };

  window.NebulaColab = {
    isConnected: () => state.connected,
    isRemoteConnected: () => state.connected,
    isPyodideActive: () => state.pyodideActive,
    isRemoteTerminal: () => state.connected && state.remoteTerminalMode,
    executePython: async (code, onOutput) => {
      if (state.connected) {
        return window.executeOnColab(code, onOutput);
      }
      return window.executeOnPyodide(code, onOutput);
    },
    saveConfig: () => {
      const urlInput = document.getElementById('colab-url');
      const tokenInput = document.getElementById('colab-token');
      const proxyCheck = document.getElementById('colab-use-proxy');
      const parsed = parseJupyterUrlInput(
        urlInput ? urlInput.value : state.url,
        tokenInput ? tokenInput.value : state.token
      );
      state.url = parsed.url;
      state.token = parsed.token;
      if (urlInput) urlInput.value = state.url;
      if (tokenInput) tokenInput.value = state.token;
      if (proxyCheck) state.useProxy = proxyCheck.checked;
      localStorage.setItem('nebula_colab_url', state.url);
      localStorage.setItem('nebula_colab_token', state.token);
      localStorage.setItem('nebula_colab_use_proxy', String(state.useProxy));
      window.showToast?.('Jupyter config saved in browser', 'success');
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
