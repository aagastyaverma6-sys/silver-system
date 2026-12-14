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
  let previewTargetOverride = null;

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
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || /^(https?:|mailto:|tel:|javascript:)/i.test(href)) return;
    e.preventDefault();
    try { parent.postMessage({ __nebula_nav: href }, '*'); } catch {}
  });
})();
<\/script>`;

  window.addEventListener('message', (e) => {
    if (!e.data) return;
    if (e.data.__nebula_nav) {
      previewTargetOverride = e.data.__nebula_nav.replace(/^\.\//, '').replace(/^\/+/, '');
      window.renderHtmlPreview?.(false);
      return;
    }
    if (!e.data.__nebula_console) return;

    const rawMsg = e.data.args.join(' ');
    const text = `[${e.data.level.toUpperCase()}] ${rawMsg}`;
    window.__nebulaPreviewLogs.push(text);
    if (window.__nebulaPreviewLogs.length > 80) window.__nebulaPreviewLogs.shift();

    if (e.data.level === 'error') {
      const errBar = document.getElementById('preview-error-bar');
      const errMsg = document.getElementById('preview-error-msg');
      if (errBar && errMsg) {
        errMsg.textContent = rawMsg.split('\n')[0];
        errBar.style.display = 'flex';
      }
    }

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
    const errBar = document.getElementById('preview-error-bar');
    if (errBar) errBar.style.display = 'none';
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

  function renderMarkdownPreviewHtml(mdText, title) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const html = esc(mdText)
      .replace(/^### (.*$)/gm, '<h3>$1</h3>')
      .replace(/^## (.*$)/gm, '<h2>$1</h2>')
      .replace(/^# (.*$)/gm, '<h1>$1</h1>')
      .replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/^- (.*$)/gm, '<li>$1</li>')
      .replace(/\n\n/g, '<br/><br/>');
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;max-width:780px;margin:32px auto;padding:0 20px;line-height:1.65;color:#1f2328;background:#fff}
      pre{background:#f6f8fa;padding:12px;border-radius:8px;overflow:auto}
      code{background:#f0f3f6;padding:2px 5px;border-radius:4px;font-family:monospace;font-size:.9em}
      h1,h2,h3{border-bottom:1px solid #eaeef2;padding-bottom:6px}
    </style></head><body>${html}</body></html>`;
  }

  function buildBundledPreviewHtml() {
    const vfs = getVfsSnapshot();
    const activeName = window.getActiveFileName ? window.getActiveFileName() : '';

    if (!previewTargetOverride && /\.md$/i.test(activeName)) {
      const mdFile = vfs.find(f => f.name === activeName);
      return {
        html: CONSOLE_BRIDGE + renderMarkdownPreviewHtml(mdFile?.content || '', activeName),
        sourceName: activeName
      };
    }

    let htmlFile = null;
    if (previewTargetOverride) {
      htmlFile = resolveVfsAsset(vfs, previewTargetOverride);
    }
    if (!htmlFile && /\.html?$/i.test(activeName)) {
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

    // Inline local SVG images <img src="...svg"> from VFS
    code = code.replace(/<img\b([^>]*?)src=["']([^"']+\.svg)["']([^>]*)>/gi, (full, pre, src, post) => {
      const asset = resolveVfsAsset(vfs, src);
      if (!asset) return full;
      const encoded = 'data:image/svg+xml;utf8,' + encodeURIComponent(asset.content);
      return `<img${pre}src="${encoded}"${post}>`;
    });

    const cdnMap = window.NebulaPackages?.getNpmCdnMap?.() || {};
    const importMapTag = Object.keys(cdnMap).length
      ? `<script type="importmap">${JSON.stringify({ imports: cdnMap })}</script>`
      : '';

    const injected = /<\/head>/i.test(code)
      ? code.replace(/<\/head>/i, `${importMapTag}${CONSOLE_BRIDGE}</head>`)
      : `${importMapTag}${CONSOLE_BRIDGE}${code}`;

    return { html: injected, sourceName: htmlFile?.name || activeName || 'preview' };
  }

  window.previewNavigateHome = () => {
    previewTargetOverride = null;
    window.renderHtmlPreview?.(true);
  };

  window.renderHtmlPreview = (openPanel = true) => {
    const iframe = document.getElementById('web-viewer');
    const panel = document.getElementById('preview-panel');
    if (!iframe || !panel) return;

    if (openPanel && panel.classList.contains('preview-hidden')) {
      window.togglePreview?.(true);
    }

    window.clearWebConsole();
    const { html, sourceName } = buildBundledPreviewHtml();
    const urlLabel = document.getElementById('preview-url-text');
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
    const badge = document.getElementById('preview-vp-size');
    if (!iframe) return;
    document.querySelectorAll('.vp-btn').forEach(b => b.classList.toggle('active', b.dataset.vp === mode));
    const width = mode === 'mobile' ? '375px' : mode === 'tablet' ? '768px' : '100%';
    iframe.style.width = width;
    if (badge) badge.textContent = width;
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
      const rawLang = langSelect ? langSelect.value : 'html';
      const langKey = window.resolveLangKey ? window.resolveLangKey(rawLang) : rawLang;
      const engine = localStorage.getItem('nebula_runner_engine') || 'auto';

      printTerminal(`[RUNTIME] Deploying target: ${langKey} (engine: ${engine})`, 'info');

      if (langKey === 'html' || langKey === 'md') {
        window.renderHtmlPreview(true);
        printTerminal(`[RUNTIME] Live ${langKey.toUpperCase()} Preview rendered.`, 'success');
        window.showToast?.('Preview updated', 'success');
        return;
      }

      const out = document.getElementById('output-content');
      if (out) out.innerHTML = '';
      window.switchBottomTab?.('output');
      runBtn.classList.add('is-running');

      const runBrowserJs = async () => {
        const logs = [];
        const fakeConsole = {
          log: (...a) => logs.push(a.map(x => typeof x === 'object' ? JSON.stringify(x, null, 2) : String(x)).join(' ')),
          info: (...a) => logs.push(a.join(' ')),
          warn: (...a) => logs.push('[WARN] ' + a.join(' ')),
          error: (...a) => logs.push('[ERR] ' + a.join(' '))
        };

        const cdnMap = window.NebulaPackages?.getNpmCdnMap?.() || {};
        const vfs = getVfsSnapshot();
        const resolveSpec = (spec) => {
          if (spec.startsWith('./') || spec.startsWith('../')) {
            const clean = spec.replace(/^\.\//, '');
            const f = vfs.find(x => x.name === clean || x.name.endsWith('/' + clean));
            if (f) return URL.createObjectURL(new Blob([f.content || ''], { type: 'application/javascript' }));
          }
          if (cdnMap[spec]) return cdnMap[spec];
          if (/^https?:\/\//.test(spec)) return spec;
          return `https://esm.sh/${spec}`;
        };

        // Transform top-level static `import ... from 'x'` into dynamic `await import(...)` if present
        let transformed = code
          .replace(/^\s*import\s+(\w+)\s+from\s+['"]([^'"]+)['"];?/gm, (_, id, sp) => `const ${id} = (await import(${JSON.stringify(resolveSpec(sp))})).default;`)
          .replace(/^\s*import\s+\*\s+as\s+(\w+)\s+from\s+['"]([^'"]+)['"];?/gm, (_, id, sp) => `const ${id} = await import(${JSON.stringify(resolveSpec(sp))});`)
          .replace(/^\s*import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?/gm, (_, ids, sp) => `const {${ids}} = await import(${JSON.stringify(resolveSpec(sp))});`);

        const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
        const res = await new AsyncFunction('console', transformed)(fakeConsole);
        if (logs.length) {
          printOutputPanel(logs.join('\n'));
          printTerminal(logs.join('\n'), 'success');
        }
        if (res !== undefined) {
          printOutputPanel(String(res));
          printTerminal(String(res), 'success');
        }
      };

      // 1. Remote Jupyter / Colab Tunnel if connected and target is Python
      if (window.NebulaColab?.isRemoteConnected?.() && (langKey === 'python' || langKey === 'colab')) {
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

      // 2. Browser Python (Pyodide) if enabled in Settings/Sidebar, Browser-only engine, or interactive input() in Auto mode
      const pyUsesInput = langKey === 'python' && /\binput\s*\(/.test(code);
      if (langKey === 'python' && (window.NebulaColab?.isPyodideActive?.() || engine === 'browser' || (engine === 'auto' && pyUsesInput))) {
        if (pyUsesInput) window.switchBottomTab?.('terminal');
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

      // 3. Browser-only JS
      if (langKey === 'javascript' && engine === 'browser') {
        printOutputPanel('[Browser JS] Executing locally...');
        try {
          await runBrowserJs();
        } catch (jsErr) {
          printOutputPanel(`[JS ERR] ${jsErr.message}`, true);
          printTerminal(`[JS ERR] ${jsErr.message}`, 'error');
        } finally {
          runBtn.classList.remove('is-running');
        }
        return;
      }

      if (engine === 'browser') {
        printOutputPanel(`[Browser Only] "${langKey}" requires a cloud runner (Auto, Judge0, Piston, or Wandbox). Change Code Runner API in Settings.`, true);
        runBtn.classList.remove('is-running');
        return;
      }

      const stdinText = window.getRuntimeStdin ? await window.getRuntimeStdin(code, langKey) : '';
      if (stdinText === null) {
        printOutputPanel('[RUNTIME] Execution cancelled.');
        runBtn.classList.remove('is-running');
        return;
      }
      printOutputPanel(`[Runner: ${engine.toUpperCase()}] Executing ${langKey}...`);

      window.NebulaProblems?.clearRuntimeErrors?.();
      try {
        const res = await window.runCodeWithEngine(code, langKey, stdinText, engine);
        if (res.compile_output) {
          printTerminal(res.compile_output, 'error');
          printOutputPanel(res.compile_output, true);
          window.NebulaProblems?.reportRuntimeError?.(res.compile_output);
        }
        if (res.stdout) {
          printTerminal(res.stdout, 'success');
          printOutputPanel(res.stdout);
        }
        if (res.stderr) {
          printTerminal(res.stderr, 'error');
          printOutputPanel(res.stderr, true);
          window.NebulaProblems?.reportRuntimeError?.(res.stderr);
          printTerminal("[SYS] Tip: Press Ctrl+Shift+G for AI Fix Ghost or check the Problems tab.", 'info');
        }
        if (res.message) {
          printTerminal(res.message, 'warn');
          printOutputPanel(res.message, true);
        }
        const statusLine = `[${res.engine || 'RUNTIME'}] Status: ${res.status?.description || 'Done'}`;
        printTerminal(statusLine, 'info');
        printOutputPanel(statusLine);
      } catch (e) {
        if (langKey === 'python' && window.executeOnPyodide) {
          printOutputPanel(`[Cloud runner unavailable: ${e.message}] Falling back to Browser Python (Pyodide)...`);
          try {
            await window.executeOnPyodide(code, (txt, isErr) => {
              printOutputPanel(txt.replace(/\n$/, ''), isErr);
              printTerminal(txt.replace(/\n$/, ''), isErr ? 'error' : 'default');
            }, stdinText);
            printOutputPanel('[Browser Python] Execution finished.');
          } catch (pyErr) {
            printOutputPanel(`[PYODIDE ERR] ${pyErr.message}`, true);
            printTerminal(`[PYODIDE ERR] ${pyErr.message}`, 'error');
            window.NebulaProblems?.reportRuntimeError?.(pyErr.message);
          }
        } else if (langKey === 'javascript') {
          printOutputPanel(`[Cloud runner unavailable: ${e.message}] Falling back to Browser JS...`);
          try {
            await runBrowserJs();
          } catch (jsErr) {
            printOutputPanel(`[JS ERR] ${jsErr.message}`, true);
            printTerminal(`[JS ERR] ${jsErr.message}`, 'error');
            window.NebulaProblems?.reportRuntimeError?.(jsErr.message);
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
