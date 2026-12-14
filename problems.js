// NebulaX v3.0 — VS Code-Grade Error Catcher, Problems Panel, Code Actions & Auto-Fixer
(function () {
  const PY_STDLIB = new Set([
    'abc', 'argparse', 'array', 'ast', 'asyncio', 'base64', 'bisect', 'builtins', 'calendar',
    'cmath', 'collections', 'concurrent', 'contextlib', 'copy', 'csv', 'ctypes', 'dataclasses',
    'datetime', 'decimal', 'difflib', 'email', 'enum', 'errno', 'faulthandler', 'fcntl',
    'fileinput', 'fnmatch', 'fractions', 'ftplib', 'functools', 'gc', 'getopt', 'getpass',
    'glob', 'gzip', 'hashlib', 'heapq', 'hmac', 'html', 'http', 'imaplib', 'importlib',
    'inspect', 'io', 'ipaddress', 'itertools', 'json', 'keyword', 'linecache', 'locale',
    'logging', 'lzma', 'math', 'mimetypes', 'mmap', 'multiprocessing', 'numbers', 'operator',
    'os', 'pathlib', 'pickle', 'platform', 'plistlib', 'pprint', 'profile', 'pstats', 'queue',
    'random', 're', 'readline', 'reprlib', 'resource', 'secrets', 'select', 'selectors',
    'shelve', 'shlex', 'shutil', 'signal', 'site', 'smtplib', 'socket', 'socketserver',
    'sqlite3', 'ssl', 'stat', 'statistics', 'string', 'struct', 'subprocess', 'sys',
    'tarfile', 'tempfile', 'textwrap', 'threading', 'time', 'timeit', 'tkinter', 'token',
    'tokenize', 'trace', 'traceback', 'tracemalloc', 'tty', 'turtle', 'types', 'typing',
    'unicodedata', 'unittest', 'urllib', 'uuid', 'venv', 'warnings', 'wave', 'weakref',
    'webbrowser', 'xml', 'zipfile', 'zipimport', 'zlib', 'micropip', 'js', 'pyodide'
  ]);

  const TYPOS_JS = {
    'console.lg': 'console.log',
    'consol.log': 'console.log',
    'documnet': 'document',
    'windwo': 'window',
    'reutrn': 'return',
    'functoin': 'function',
    'cosnt': 'const',
    'lenght': 'length'
  };

  const TYPOS_PY = {
    'pritn': 'print',
    'prnit': 'print',
    'improt': 'import',
    'treu': 'True',
    'flase': 'False',
    'retrun': 'return',
    'lenght': 'len'
  };

  let allProblems = [];
  let runtimeProblems = [];
  let currentFilter = 'all'; // 'all' | 'error' | 'warning'
  let providersRegistered = false;

  function getExt(name) {
    return (name.split('.').pop() || '').toLowerCase();
  }

  function makeProblem(file, line, col, endCol, severity, message, fix = null, source = 'nebulax') {
    return {
      id: `${file}:${line}:${col}:${message.slice(0, 24)}`,
      file,
      line: Math.max(1, line),
      col: Math.max(1, col),
      endCol: Math.max(col + 1, endCol),
      severity, // 'error' | 'warning'
      message,
      fix,      // { label, type, data }
      source
    };
  }

  // =========================================================================
  // 1. MULTI-LANGUAGE STATIC ANALYZER
  // =========================================================================
  function analyzeBrackets(file, text, isPython) {
    const out = [];
    const stack = [];
    const pairs = { '(': ')', '[': ']', '{': '}' };
    const closeToOpen = { ')': '(', ']': '[', '}': '{' };
    const lines = text.split('\n');

    for (let ln = 0; ln < lines.length; ln++) {
      const line = lines[ln];
      let inStr = null;
      for (let col = 0; col < line.length; col++) {
        const ch = line[col];
        if (ch === '\\') { col++; continue; }
        if (!inStr && (ch === '"' || ch === "'" || (!isPython && ch === '`'))) { inStr = ch; continue; }
        if (inStr === ch) { inStr = null; continue; }
        if (inStr) continue;
        if (!isPython && ch === '/' && line[col + 1] === '/') break;
        if (isPython && ch === '#') break;

        if (pairs[ch]) stack.push({ ch, ln: ln + 1, col: col + 1 });
        else if (closeToOpen[ch]) {
          const top = stack[stack.length - 1];
          if (!top || top.ch !== closeToOpen[ch]) {
            out.push(makeProblem(file, ln + 1, col + 1, col + 2, 'error', `Unexpected closing '${ch}'`, {
              label: `Remove unexpected '${ch}'`,
              type: 'remove-char',
              data: { line: ln + 1, col: col + 1 }
            }));
          } else {
            stack.pop();
          }
        }
      }
    }
    if (stack.length) {
      const u = stack[stack.length - 1];
      const closer = pairs[u.ch];
      out.push(makeProblem(file, u.ln, u.col, u.col + 1, 'error', `Unclosed '${u.ch}' (missing '${closer}')`, {
        label: `Insert missing '${closer}'`,
        type: 'append-eol',
        data: { line: lines.length, text: closer }
      }));
    }
    return out;
  }

  function analyzeFile(fileName, content, vfsFiles) {
    const ext = getExt(fileName);
    const text = content || '';
    const lines = text.split('\n');
    const probs = [];

    // --- JSON ---
    if (ext === 'json') {
      if (text.trim()) {
        try {
          JSON.parse(text);
        } catch (e) {
          const msg = e.message || 'Invalid JSON';
          let line = 1, col = 1;
          const posM = msg.match(/position\s+(\d+)/i);
          if (posM) {
            const pos = Number(posM[1]);
            const before = text.slice(0, pos);
            line = before.split('\n').length;
            col = pos - before.lastIndexOf('\n');
          }
          const hasTrailing = /,\s*[}\]]/.test(text);
          probs.push(makeProblem(fileName, line, col, col + 1, 'error', msg, hasTrailing ? {
            label: 'Fix trailing commas in JSON',
            type: 'fix-json-commas'
          } : {
            label: 'Repair & Format JSON with AI',
            type: 'ai-fix'
          }));
        }
      }
      return probs;
    }

    // --- JAVASCRIPT / TYPESCRIPT ---
    if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'].includes(ext)) {
      probs.push(...analyzeBrackets(fileName, text, false));

      // Real JS syntax check (strip import/export statements for Function check)
      if (['js', 'mjs', 'cjs'].includes(ext) && text.trim()) {
        const sanitized = text
          .replace(/^\s*import\s+.*$/gm, '')
          .replace(/^\s*export\s+(?:default\s+)?/gm, '');
        try {
          new Function(sanitized);
        } catch (e) {
          if (e instanceof SyntaxError) {
            // Avoid duplicate if bracket check already caught it
            if (!probs.some(p => p.severity === 'error')) {
              probs.push(makeProblem(fileName, 1, 1, 2, 'error', `SyntaxError: ${e.message}`, {
                label: 'Fix SyntaxError with AI',
                type: 'ai-fix'
              }));
            }
          }
        }
      }

      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        const lnNum = i + 1;

        // Accidental assignment in if (x = y)
        const assignM = ln.match(/\bif\s*\(\s*([A-Za-z_$][\w$]*)\s*=\s*([^=].*?)\)/);
        if (assignM) {
          const col = ln.indexOf('=') + 1;
          probs.push(makeProblem(fileName, lnNum, col, col + 1, 'warning', `Assignment '=' inside if() condition (did you mean '==='?)`, {
            label: `Change '=' to '==='`,
            type: 'replace-line-sub',
            data: { line: lnNum, from: /\bif\s*\(\s*([A-Za-z_$][\w$]*)\s*=\s*/, to: 'if ($1 === ' }
          }));
        }

        // var -> const
        if (/^\s*var\s+[A-Za-z_$]/.test(ln)) {
          const col = ln.indexOf('var') + 1;
          probs.push(makeProblem(fileName, lnNum, col, col + 3, 'warning', `Prefer 'const' or 'let' instead of 'var'`, {
            label: `Convert 'var' to 'const'`,
            type: 'replace-line-sub',
            data: { line: lnNum, from: /\bvar\b/, to: 'const' }
          }));
        }

        // Common typos
        for (const [bad, good] of Object.entries(TYPOS_JS)) {
          const idx = ln.indexOf(bad);
          if (idx !== -1 && new RegExp(`\\b${bad.replace('.', '\\.')}\\b`).test(ln)) {
            probs.push(makeProblem(fileName, lnNum, idx + 1, idx + bad.length + 1, 'error', `Possible typo '${bad}' (did you mean '${good}'?)`, {
              label: `Replace '${bad}' with '${good}'`,
              type: 'replace-exact',
              data: { line: lnNum, col: idx + 1, len: bad.length, text: good }
            }));
          }
        }

        // await outside async function
        if (/\bawait\b/.test(ln) && !/^\s*(\/\/|\*)/.test(ln)) {
          const lookback = lines.slice(Math.max(0, i - 25), i + 1).join('\n');
          if (/\bfunction\b/.test(lookback) && !/\basync\b/.test(lookback)) {
            const col = ln.indexOf('await') + 1;
            probs.push(makeProblem(fileName, lnNum, col, col + 5, 'error', `'await' used inside a non-async function`, {
              label: `Mark enclosing function as 'async'`,
              type: 'make-async',
              data: { line: lnNum }
            }));
          }
        }
      }
      return probs;
    }

    // --- PYTHON ---
    if (ext === 'py') {
      probs.push(...analyzeBrackets(fileName, text, true));
      const installedPy = window.NebulaPackages?.getAllInstalledImportNames?.()?.python || [];
      const pyModules = new Set(vfsFiles.filter(f => f.name.endsWith('.py')).map(f => f.name.replace(/\.py$/, '').split('/')[0]));

      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        const t = ln.trim();
        const lnNum = i + 1;
        if (!t || t.startsWith('#')) continue;

        // Mixed tab indentation
        if (/^\t+ /.test(ln) || /^ +\t/.test(ln)) {
          probs.push(makeProblem(fileName, lnNum, 1, 4, 'warning', `Mixed tabs and spaces in indentation`, {
            label: `Convert tabs to 4 spaces`,
            type: 'tabs-to-spaces',
            data: { line: lnNum }
          }));
        }

        // Missing ':' on block header
        if (/^(?:def|class|if|elif|else|for|while|try|except|finally|with)\b.*[^:]$/.test(t) && !t.endsWith('\\')) {
          probs.push(makeProblem(fileName, lnNum, 1, ln.length + 1, 'error', `SyntaxError: expected ':' at end of block header`, {
            label: `Add ':' at end of line`,
            type: 'append-eol',
            data: { line: lnNum, text: ':' }
          }));
        }

        // Python 2 print "..."
        if (/^print\s+["']/.test(t)) {
          probs.push(makeProblem(fileName, lnNum, 1, ln.length + 1, 'error', `Missing parentheses in call to 'print' (Python 3)`, {
            label: `Wrap print() arguments in parentheses`,
            type: 'py3-print',
            data: { line: lnNum }
          }));
        }

        // Assignment in if x = y:
        if (/^(?:if|elif)\s+[A-Za-z_]\w*\s*=\s*[^=]/.test(t)) {
          const col = ln.indexOf('=') + 1;
          probs.push(makeProblem(fileName, lnNum, col, col + 1, 'error', `Cannot use '=' in condition (did you mean '=='?)`, {
            label: `Change '=' to '=='`,
            type: 'replace-line-sub',
            data: { line: lnNum, from: /\b(if|elif)\s+([A-Za-z_]\w*)\s*=\s*/, to: '$1 $2 == ' }
          }));
        }

        // Typos
        for (const [bad, good] of Object.entries(TYPOS_PY)) {
          const re = new RegExp(`\\b${bad}\\b`);
          const m = ln.match(re);
          if (m) {
            probs.push(makeProblem(fileName, lnNum, m.index + 1, m.index + bad.length + 1, 'error', `NameError: '${bad}' is not defined (did you mean '${good}'?)`, {
              label: `Replace '${bad}' with '${good}'`,
              type: 'replace-exact',
              data: { line: lnNum, col: m.index + 1, len: bad.length, text: good }
            }));
          }
        }

        // Missing pip package check
        const impM = t.match(/^(?:import|from)\s+([A-Za-z_]\w*)/);
        if (impM) {
          const mod = impM[1];
          if (!PY_STDLIB.has(mod) && !pyModules.has(mod) && !installedPy.includes(mod)) {
            probs.push(makeProblem(fileName, lnNum, 1, ln.length + 1, 'warning', `Module '${mod}' is not installed in active venv`, {
              label: `pip install ${mod}`,
              type: 'pip-install',
              data: { pkg: mod }
            }));
          }
        }
      }
      return probs;
    }

    // --- HTML ---
    if (ext === 'html' || ext === 'htm') {
      const seenIds = new Map();
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        const lnNum = i + 1;

        for (const m of ln.matchAll(/<(?:script[^>]+src|link[^>]+href)=["']([^"']+)["']/gi)) {
          const ref = m[1].replace(/^\.\//, '');
          if (!/^(https?:|data:|blob:|\/\/|#)/i.test(ref)) {
            const exists = vfsFiles.some(f => f.name === ref || f.name.endsWith('/' + ref));
            if (!exists) {
              probs.push(makeProblem(fileName, lnNum, m.index + 1, m.index + m[0].length + 1, 'warning', `Referenced asset '${ref}' not found in workspace`, {
                label: `Create missing file '${ref}'`,
                type: 'create-file',
                data: { name: ref }
              }));
            }
          }
        }

        for (const m of ln.matchAll(/\bid=["']([^"']+)["']/gi)) {
          if (seenIds.has(m[1])) {
            probs.push(makeProblem(fileName, lnNum, m.index + 1, m.index + m[0].length + 1, 'warning', `Duplicate id "${m[1]}" (first seen at line ${seenIds.get(m[1])})`));
          } else {
            seenIds.set(m[1], lnNum);
          }
        }

        if (/<img\b(?![^>]*\balt=)[^>]*>/i.test(ln)) {
          const col = ln.search(/<img\b/i) + 1;
          probs.push(makeProblem(fileName, lnNum, col, col + 4, 'warning', `<img> tag is missing 'alt' attribute`, {
            label: `Add alt="" attribute`,
            type: 'replace-line-sub',
            data: { line: lnNum, from: /<img\b/i, to: '<img alt=""' }
          }));
        }
      }
      return probs;
    }

    // --- CSS ---
    if (ext === 'css' || ext === 'scss') {
      probs.push(...analyzeBrackets(fileName, text, false));
      return probs;
    }

    return probs;
  }

  // =========================================================================
  // 2. APPLY QUICK FIXES (Deterministic + AI)
  // =========================================================================
  async function applyFix(prob) {
    if (!prob || !prob.fix) return false;
    const { type, data } = prob.fix;

    if (type === 'pip-install' && data?.pkg) {
      window.switchBottomTab?.('terminal');
      await window.NebulaPackages?.pipInstall(data.pkg);
      scanWorkspaceProblems();
      return true;
    }

    if (type === 'create-file' && data?.name) {
      window.vfsWriteFile?.(data.name, `/* Created by NebulaX Quick Fix */\n`);
      window.showToast?.(`Created ${data.name}`, 'success');
      scanWorkspaceProblems();
      return true;
    }

    if (type === 'ai-fix') {
      await window.openFileAndJump?.(prob.file, prob.line, prob.col);
      setTimeout(() => window.fixCodeWithAI?.(), 80);
      return true;
    }

    // Ensure file is open in editor or mutate VFS directly
    const activeName = window.getActiveFileName?.();
    let text = '';
    if (activeName === prob.file && window.editor) {
      text = window.editor.getValue();
    } else {
      const f = (window.getWorkspaceFiles?.() || []).find(x => !x.isFolder && x.name === prob.file);
      if (!f) return false;
      text = f.content || '';
    }

    const lines = text.split('\n');
    let updated = text;

    if (type === 'append-eol' && data?.line >= 1 && data.line <= lines.length) {
      lines[data.line - 1] = lines[data.line - 1].replace(/\s*$/, '') + data.text;
      updated = lines.join('\n');
    } else if (type === 'remove-char' && data?.line >= 1 && data.line <= lines.length) {
      const ln = lines[data.line - 1];
      const idx = data.col - 1;
      lines[data.line - 1] = ln.slice(0, idx) + ln.slice(idx + 1);
      updated = lines.join('\n');
    } else if (type === 'replace-exact' && data?.line >= 1 && data.line <= lines.length) {
      const ln = lines[data.line - 1];
      const idx = data.col - 1;
      lines[data.line - 1] = ln.slice(0, idx) + data.text + ln.slice(idx + data.len);
      updated = lines.join('\n');
    } else if (type === 'replace-line-sub' && data?.line >= 1 && data.line <= lines.length) {
      lines[data.line - 1] = lines[data.line - 1].replace(data.from, data.to);
      updated = lines.join('\n');
    } else if (type === 'tabs-to-spaces' && data?.line >= 1 && data.line <= lines.length) {
      lines[data.line - 1] = lines[data.line - 1].replace(/\t/g, '    ');
      updated = lines.join('\n');
    } else if (type === 'py3-print' && data?.line >= 1 && data.line <= lines.length) {
      lines[data.line - 1] = lines[data.line - 1].replace(/^(\s*)print\s+(.+)$/, '$1print($2)');
      updated = lines.join('\n');
    } else if (type === 'make-async' && data?.line >= 1) {
      for (let i = data.line - 1; i >= Math.max(0, data.line - 30); i--) {
        if (/\bfunction\b/.test(lines[i]) && !/\basync\b/.test(lines[i])) {
          lines[i] = lines[i].replace(/\bfunction\b/, 'async function');
          break;
        }
      }
      updated = lines.join('\n');
    } else if (type === 'fix-json-commas') {
      updated = text.replace(/,\s*([}\]])/g, '$1');
    }

    if (updated !== text) {
      if (activeName === prob.file && window.editor) {
        window.editor.setValue(updated);
      } else {
        window.vfsWriteFile?.(prob.file, updated);
      }
      window.showToast?.(`Applied Fix: ${prob.fix.label}`, 'success');
      scanWorkspaceProblems();
      return true;
    }
    return false;
  }

  async function fixAllAutoFixable() {
    const fixable = allProblems.filter(p => p.fix && p.fix.type !== 'ai-fix' && p.fix.type !== 'pip-install');
    if (!fixable.length) {
      window.showToast?.('No deterministic auto-fixes available (use AI Fix on remaining items).', 'info');
      return;
    }
    let count = 0;
    for (const p of fixable) {
      if (await applyFix(p)) count++;
    }
    window.showToast?.(`Fixed ${count} problem(s)!`, 'success');
  }

  // =========================================================================
  // 3. WORKSPACE SCAN, MONACO MARKERS & PROBLEMS PANEL UI
  // =========================================================================
  function syncMonacoMarkersForActiveFile() {
    if (!window.monaco || !window.editor) return;
    const model = window.editor.getModel();
    const activeName = window.getActiveFileName?.();
    if (!model || !activeName) return;

    const combined = [...allProblems, ...runtimeProblems].filter(p => p.file === activeName);
    const markers = combined.map(p => ({
      severity: p.severity === 'error' ? window.monaco.MarkerSeverity.Error : window.monaco.MarkerSeverity.Warning,
      message: p.message,
      source: p.source || 'NebulaX',
      startLineNumber: p.line,
      startColumn: p.col,
      endLineNumber: p.line,
      endColumn: p.endCol
    }));
    window.monaco.editor.setModelMarkers(model, 'nebulax-lint', markers);
  }

  function renderProblemsUI() {
    const combined = [...allProblems, ...runtimeProblems];
    const errCount = combined.filter(p => p.severity === 'error').length;
    const warnCount = combined.filter(p => p.severity === 'warning').length;

    const tabBadge = document.getElementById('problems-tab-badge');
    if (tabBadge) {
      const total = errCount + warnCount;
      tabBadge.textContent = total;
      tabBadge.style.display = total ? 'inline-block' : 'none';
      tabBadge.className = `problems-badge ${errCount > 0 ? 'err' : 'warn'}`;
    }

    const sbEl = document.getElementById('status-problems');
    if (sbEl) {
      sbEl.innerHTML = `<span class="${errCount ? 'sb-err' : ''}">⊗ ${errCount}</span> <span class="${warnCount ? 'sb-warn' : ''}">⚠ ${warnCount}</span>`;
    }

    const listEl = document.getElementById('problems-list');
    if (!listEl) return;

    const filtered = combined.filter(p => currentFilter === 'all' || p.severity === currentFilter);
    if (!filtered.length) {
      listEl.innerHTML = `<div class="term-line term-muted" style="padding:10px;">No problems have been detected in the workspace.</div>`;
      return;
    }

    listEl.innerHTML = '';
    filtered.forEach(p => {
      const row = document.createElement('div');
      row.className = `problem-row problem-${p.severity}`;

      const icon = p.severity === 'error' ? '⊗' : '⚠';
      const left = document.createElement('div');
      left.className = 'problem-main';
      left.innerHTML = `
        <span class="problem-sev">${icon}</span>
        <span class="problem-msg">${escapeHtml(p.message)}</span>
        <span class="problem-loc">${escapeHtml(p.file)}:${p.line}:${p.col}</span>
      `;
      left.onclick = () => window.openFileAndJump?.(p.file, p.line, p.col);

      const actions = document.createElement('div');
      actions.className = 'problem-actions';

      if (p.fix) {
        const fixBtn = document.createElement('button');
        fixBtn.className = 'nx-btn-sm accent';
        fixBtn.textContent = p.fix.label;
        fixBtn.onclick = (e) => { e.stopPropagation(); applyFix(p); };
        actions.appendChild(fixBtn);
      }

      const aiBtn = document.createElement('button');
      aiBtn.className = 'nx-btn-sm';
      aiBtn.textContent = 'AI Fix';
      aiBtn.onclick = (e) => {
        e.stopPropagation();
        window.openFileAndJump?.(p.file, p.line, p.col);
        setTimeout(() => window.fixCodeWithAI?.(), 80);
      };
      actions.appendChild(aiBtn);

      row.appendChild(left);
      row.appendChild(actions);
      listEl.appendChild(row);
    });
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function scanWorkspaceProblems() {
    const vfsFiles = (window.getWorkspaceFiles?.() || []).filter(f => !f.isFolder);
    const activeName = window.getActiveFileName?.();
    const activeCode = window.editor ? window.editor.getValue() : null;

    const results = [];
    for (const f of vfsFiles) {
      const content = (f.name === activeName && activeCode !== null) ? activeCode : (f.content || '');
      results.push(...analyzeFile(f.name, content, vfsFiles));
    }
    allProblems = results;
    syncMonacoMarkersForActiveFile();
    renderProblemsUI();
  }

  function reportRuntimeError(rawErrorText, fileName) {
    const text = String(rawErrorText || '').trim();
    if (!text) return;
    const targetFile = fileName || window.getActiveFileName?.() || 'main';
    let line = 1, col = 1;

    // Python traceback: File "...", line 12
    const pyM = text.match(/line\s+(\d+)/i);
    // C/C++/Rust/Go/TS: file.cpp:12:5
    const gccM = text.match(/:(\d+):(\d+)/);
    if (gccM) { line = Number(gccM[1]); col = Number(gccM[2]); }
    else if (pyM) { line = Number(pyM[1]); }

    const firstLine = text.split('\n').filter(Boolean).pop() || text.slice(0, 140);
    runtimeProblems.push(makeProblem(targetFile, line, col, col + 1, 'error', `[Runtime] ${firstLine}`, {
      label: 'Fix with AI',
      type: 'ai-fix'
    }, 'runtime'));
    if (runtimeProblems.length > 25) runtimeProblems.shift();

    syncMonacoMarkersForActiveFile();
    renderProblemsUI();
  }

  function clearRuntimeErrors() {
    runtimeProblems = [];
    syncMonacoMarkersForActiveFile();
    renderProblemsUI();
  }

  function setFilter(f) {
    currentFilter = f || 'all';
    renderProblemsUI();
  }

  // =========================================================================
  // 4. MONACO LIGHTBULB CODE ACTION PROVIDER (Ctrl+.)
  // =========================================================================
  function registerCodeActions() {
    if (providersRegistered || !window.monaco) return;
    providersRegistered = true;
    const monaco = window.monaco;

    const langs = ['javascript', 'typescript', 'python', 'html', 'css', 'json', 'cpp', 'c', 'rust', 'go', 'java'];
    langs.forEach(lang => {
      monaco.languages.registerCodeActionProvider(lang, {
        provideCodeActions: (model, range, context) => {
          const actions = [];
          const activeName = window.getActiveFileName?.();
          const lineNum = range.startLineNumber;

          // Match our problems on this line
          const matching = [...allProblems, ...runtimeProblems].filter(p => p.file === activeName && p.line === lineNum);
          for (const p of matching) {
            if (p.fix && p.fix.type !== 'ai-fix') {
              actions.push({
                title: `Quick Fix: ${p.fix.label}`,
                kind: 'quickfix',
                isPreferred: true,
                command: {
                  id: 'nebulax.applyProblemFix',
                  title: p.fix.label,
                  arguments: [p]
                }
              });
            }
          }

          if (context.markers?.length || matching.length) {
            actions.push({
              title: '✨ Fix Error with NebulaX AI',
              kind: 'quickfix',
              command: { id: 'nebulax.aiFix', title: 'Fix with AI' }
            });
          }

          return { actions, dispose: () => {} };
        }
      });
    });

    if (monaco.editor?.registerCommand) {
      monaco.editor.registerCommand('nebulax.applyProblemFix', (_, prob) => applyFix(prob));
      monaco.editor.registerCommand('nebulax.aiFix', () => window.fixCodeWithAI?.());
    }
  }

  function init(editor) {
    registerCodeActions();
    scanWorkspaceProblems();
    const ed = editor || window.editor;
    if (ed) {
      let timer = null;
      ed.onDidChangeModelContent(() => {
        clearTimeout(timer);
        timer = setTimeout(scanWorkspaceProblems, 350);
      });
    }
  }

  window.NebulaProblems = {
    scanWorkspaceProblems,
    reportRuntimeError,
    clearRuntimeErrors,
    fixAllAutoFixable,
    setFilter,
    init
  };
})();
