// NebulaX v3.0 — Runtime & Live Preview Engine
window.starterSnippets = {
  html: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: system-ui, -apple-system, sans-serif;
      background: radial-gradient(circle at top, #182338, #0b0e14);
      color: #f0f6fc;
    }
    .card {
      padding: 2rem 2.5rem;
      border-radius: 16px;
      background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.12);
      text-align: center;
      box-shadow: 0 20px 50px rgba(0,0,0,0.45);
    }
    h1 { margin: 0 0 0.5rem; font-size: 1.8rem; }
    p { margin: 0; color: #8b949e; }
  </style>
</head>
<body>
  <div class="card">
    <h1>NebulaX v3.0 Ready</h1>
    <p>Edit code on the left — live preview & console on the right.</p>
  </div>
  <script>
    console.log("NebulaX v3.0 preview initialized");
  </script>
</body>
</html>`,
  63: "console.log('Node.js Runtime Ready in NebulaX v3.0');",
  71: "print('Python 3 Runtime Ready in NebulaX v3.0')",
  54: "#include <iostream>\nint main() {\n    std::cout << \"C++ Active in NebulaX v3.0\" << std::endl;\n    return 0;\n}",
  62: "public class Main {\n    public static void main(String[] args) {\n        System.out.println(\"Java Active in NebulaX v3.0\");\n    }\n}",
  73: "fn main() {\n    println!(\"Rust Active in NebulaX v3.0\");\n}",
  47: "PRINT \"BASIC READY\"\nEND"
};

(function () {
  window.__nebulaPreviewLogs = [];

  const CONSOLE_BRIDGE = `<script>
(function(){
  const fmt = (a) => {
    if (a instanceof Error) return a.stack || (a.name + ': ' + a.message);
    if (typeof a === 'object' && a !== null) {
      try { return JSON.stringify(a); } catch { return String(a); }
    }
    return String(a);
  };
  const send = (level, args) => {
    try {
      parent.postMessage({ __nebula_console: true, level, args: Array.from(args).map(fmt) }, '*');
    } catch {}
  };
  ['log','info','warn','error'].forEach(l => {
    const orig = console[l];
    console[l] = function(...a){ send(l, a); orig.apply(console, a); };
  });
  window.addEventListener('error', e => {
    const msg = e.error ? fmt(e.error) : (e.message + ' (line ' + e.lineno + ')');
    send('error', [msg]);
  });
  window.addEventListener('unhandledrejection', e => {
    send('error', ['Unhandled Promise Rejection: ' + fmt(e.reason)]);
  });
})();
<\/script>`;

  window.addEventListener('message', (e) => {
    if (!e.data || !e.data.__nebula_console) return;
    const text = `[${e.data.level.toUpperCase()}] ${e.data.args.join(' ')}`;
    window.__nebulaPreviewLogs.push(text);
    if (window.__nebulaPreviewLogs.length > 80) window.__nebulaPreviewLogs.shift();

    const body = document.getElementById('console-content');
    if (!body) return;
    const row = document.createElement('div');
    row.className = `term-line term-${e.data.level === 'error' ? 'error' : e.data.level === 'warn' ? 'warn' : 'info'}`;
    row.textContent = text;
    body.appendChild(row);
    body.scrollTop = body.scrollHeight;
  });

  window.clearWebConsole = () => {
    window.__nebulaPreviewLogs = [];
    const body = document.getElementById('console-content');
    if (body) body.innerHTML = '';
  };

  function getVfsSnapshot() {
    const files = window.getWorkspaceFiles ? window.getWorkspaceFiles() : [];
    const activeName = window.getActiveFileName ? window.getActiveFileName() : '';
    const activeCode = window.editor ? window.editor.getValue() : null;
    return files
      .filter(f => !f.isFolder)
      .map(f => ({
        name: f.name,
        content: (f.name === activeName && activeCode !== null) ? activeCode : (f.content || '')
      }));
  }

  function resolveVfsAsset(vfsFiles, rawRef) {
    if (!rawRef || /^(https?:|data:|blob:|\/\/)/i.test(rawRef)) return null;
    const clean = rawRef.split('?')[0].split('#')[0].replace(/^\.\//, '').replace(/^\/+/, '');
    return (
      vfsFiles.find(f => f.name === clean) ||
      vfsFiles.find(f => f.name.endsWith('/' + clean)) ||
      null
    );
  }

  function buildBundledPreviewHtml() {
    const vfs = getVfsSnapshot();
    const activeName = window.getActiveFileName ? window.getActiveFileName() : '';
    let htmlFile = null;
    if (/\.html?$/i.test(activeName)) {
      htmlFile = vfs.find(f => f.name === activeName);
    }
    if (!htmlFile) {
      htmlFile = vfs.find(f => /^index\.html?$/i.test(f.name)) || vfs.find(f => /\.html?$/i.test(f.name));
    }

    let code = htmlFile ? htmlFile.content : (window.editor ? window.editor.getValue() : '');

    // Inline local <link rel="stylesheet" href="..."> from VFS
    code = code.replace(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*href=["']([^"']+)["'][^>]*\/?>/gi, (full, href) => {
      const asset = resolveVfsAsset(vfs, href);
      return asset ? `<style data-vfs="${asset.name}">\n${asset.content}\n</style>` : full;
    });
    code = code.replace(/<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']?stylesheet["']?[^>]*\/?>/gi, (full, href) => {
      const asset = resolveVfsAsset(vfs, href);
      return asset ? `<style data-vfs="${asset.name}">\n${asset.content}\n</style>` : full;
    });

    // Inline local <script src="..."></script> from VFS
    code = code.replace(/<script\b[^>]*src=["']([^"']+)["'][^>]*>\s*<\/script>/gi, (full, src) => {
      const asset = resolveVfsAsset(vfs, src);
      if (!asset) return full;
      const safeJs = asset.content.replace(/<\/script>/gi, '<\\/script>');
      return `<script data-vfs="${asset.name}">\n${safeJs}\n<\/script>`;
    });

    const injected = /<\/head>/i.test(code)
      ? code.replace(/<\/head>/i, `${CONSOLE_BRIDGE}</head>`)
      : `${CONSOLE_BRIDGE}${code}`;

    return { html: injected, sourceName: htmlFile?.name || activeName || 'preview' };
  }

  window.renderHtmlPreview = (openPanel = true) => {
    const iframe = document.getElementById('web-viewer');
    const panel = document.getElementById('preview-panel');
    if (!iframe || !panel) return;

    if (openPanel && panel.classList.contains('preview-hidden')) {
      window.togglePreview?.(true);
    }

    window.clearWebConsole();
    const { html, sourceName } = buildBundledPreviewHtml();
    const urlLabel = document.querySelector('.preview-url span:last-child');
    if (urlLabel) urlLabel.textContent = `live://${sourceName}`;

    // Use srcdoc for a clean, isolated browsing context on every render
    iframe.srcdoc = html;
  };

  window.reloadPreview = () => {
    window.renderHtmlPreview(true);
    window.showToast?.('Live Preview reloaded', 'info');
  };

  window.setPreviewViewport = (mode) => {
    const iframe = document.getElementById('web-viewer');
    if (!iframe) return;
    document.querySelectorAll('.vp-btn').forEach(b => b.classList.toggle('active', b.dataset.vp === mode));
    iframe.style.width = mode === 'mobile' ? '375px' : mode === 'tablet' ? '768px' : '100%';
  };

  window.openPreviewExternal = () => {
    const { html } = buildBundledPreviewHtml();
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  function printOutputPanel(htmlText, isError = false) {
    const out = document.getElementById('output-content');
    if (!out) return;
    const d = document.createElement('div');
    d.className = `term-line ${isError ? 'term-error' : 'term-default'}`;
    d.textContent = htmlText;
    out.appendChild(d);
    out.scrollTop = out.scrollHeight;
  }

  function initRunBtn() {
    const runBtn = document.getElementById('run-btn-main');
    if (!runBtn) return;

    runBtn.onclick = async () => {
      if (window.NebulaNotebook?.isCellMode?.()) {
        runBtn.classList.add('is-running');
        try {
          await window.runAllNotebookCells?.();
        } finally {
          runBtn.classList.remove('is-running');
        }
        return;
      }

      const code = window.editor ? window.editor.getValue() : '';
      const langSelect = document.getElementById('lang-select');
      const langVal = langSelect ? langSelect.value : 'html';

      printTerminal(`[RUNTIME] Deploying target: ${langVal}`, 'info');

      if (langVal === 'html') {
        window.renderHtmlPreview(true);
        printTerminal('[RUNTIME] Live HTML Preview rendered.', 'success');
        window.showToast?.('Preview updated', 'success');
        return;
      }

      const out = document.getElementById('output-content');
      if (out) out.innerHTML = '';
      window.switchBottomTab?.('output');
      runBtn.classList.add('is-running');

      // 1. Remote Jupyter / Colab Tunnel if connected and target is Python
      if (window.NebulaColab?.isRemoteConnected?.() && (langVal === '71' || langVal === 'colab')) {
        printOutputPanel('[Jupyter Kernel] Executing on remote machine...');
        try {
          await window.executeOnColab(code, (txt, isErr) => {
            printOutputPanel(txt.replace(/\n$/, ''), isErr);
            printTerminal(txt.replace(/\n$/, ''), isErr ? 'error' : 'default');
          });
          printOutputPanel('[Jupyter Kernel] Execution finished.');
        } catch (e) {
          printOutputPanel(`[JUPYTER ERR] ${e.message}`, true);
          printTerminal(`[JUPYTER ERR] ${e.message}`, 'error');
        } finally {
          runBtn.classList.remove('is-running');
        }
        return;
      }

      // 2. Browser Python (Pyodide) if enabled and target is Python
      if (langVal === '71' && window.NebulaColab?.isPyodideActive?.()) {
        printOutputPanel('[Browser Python] Executing via Pyodide...');
        try {
          await window.executeOnPyodide(code, (txt, isErr) => {
            printOutputPanel(txt.replace(/\n$/, ''), isErr);
            printTerminal(txt.replace(/\n$/, ''), isErr ? 'error' : 'default');
          });
          printOutputPanel('[Browser Python] Execution finished.');
        } catch (e) {
          printOutputPanel(`[PYODIDE ERR] ${e.message}`, true);
          printTerminal(`[PYODIDE ERR] ${e.message}`, 'error');
        } finally {
          runBtn.classList.remove('is-running');
        }
        return;
      }

      const stdinText = window.getRuntimeStdin ? await window.getRuntimeStdin(code, langVal) : '';
      printOutputPanel(`[Judge0 CE] Executing language ID ${langVal}...`);

      try {
        const res = await window.runOnJudge0(code, parseInt(langVal, 10), stdinText);
        if (res.compile_output) {
          printTerminal(res.compile_output, 'error');
          printOutputPanel(res.compile_output, true);
        }
        if (res.stdout) {
          printTerminal(res.stdout, 'success');
          printOutputPanel(res.stdout);
        }
        if (res.stderr) {
          printTerminal(res.stderr, 'error');
          printOutputPanel(res.stderr, true);
          printTerminal("[SYS] Tip: Press Ctrl+Shift+G for AI Fix Ghost.", 'info');
        }
        if (res.message) {
          printTerminal(res.message, 'warn');
          printOutputPanel(res.message, true);
        }
        const statusLine = `[RUNTIME] Status: ${res.status?.description || 'Done'}`;
        printTerminal(statusLine, 'info');
        printOutputPanel(statusLine);
      } catch (e) {
        // Automatic in-browser fallback for Python (Pyodide) and JavaScript
        if (langVal === '71' && window.executeOnPyodide) {
          printOutputPanel(`[Judge0 unavailable: ${e.message}] Falling back to Browser Python (Pyodide)...`);
          try {
            await window.executeOnPyodide(code, (txt, isErr) => {
              printOutputPanel(txt.replace(/\n$/, ''), isErr);
              printTerminal(txt.replace(/\n$/, ''), isErr ? 'error' : 'default');
            });
            printOutputPanel('[Browser Python] Execution finished.');
          } catch (pyErr) {
            printOutputPanel(`[PYODIDE ERR] ${pyErr.message}`, true);
            printTerminal(`[PYODIDE ERR] ${pyErr.message}`, 'error');
          }
        } else if (langVal === '63') {
          printOutputPanel(`[Judge0 unavailable: ${e.message}] Falling back to Browser JS...`);
          try {
            const logs = [];
            const fakeConsole = {
              log: (...a) => logs.push(a.map(x => typeof x === 'object' ? JSON.stringify(x, null, 2) : String(x)).join(' ')),
              info: (...a) => logs.push(a.join(' ')),
              warn: (...a) => logs.push('[WARN] ' + a.join(' ')),
              error: (...a) => logs.push('[ERR] ' + a.join(' '))
            };
            const res = new Function('console', code)(fakeConsole);
            if (logs.length) {
              printOutputPanel(logs.join('\n'));
              printTerminal(logs.join('\n'), 'success');
            }
            if (res !== undefined) {
              printOutputPanel(String(res));
              printTerminal(String(res), 'success');
            }
          } catch (jsErr) {
            printOutputPanel(`[JS ERR] ${jsErr.message}`, true);
            printTerminal(`[JS ERR] ${jsErr.message}`, 'error');
          }
        } else {
          printTerminal(`[ERR] ${e?.message || 'Runtime failure or network blocked.'}`, 'error');
          printOutputPanel(`[ERR] ${e?.message || 'Runtime failure or network blocked.'}`, true);
        }
      } finally {
        runBtn.classList.remove('is-running');
      }
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initRunBtn);
  else initRunBtn();
})();
