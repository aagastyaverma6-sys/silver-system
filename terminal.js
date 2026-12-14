// NebulaX v3.0 — Real Virtual POSIX Shell & In-Browser Runtime
(function () {
  const sessions = [{ id: 1, name: 'bash-1', cwd: '/', history: [], histIdx: -1, lines: [] }];
  let activeSessionId = 1;
  let sessionCounter = 1;
  const envVars = {
    USER: 'nebula',
    HOST: 'nebulax-v3',
    SHELL: '/bin/nebula-sh',
    HOME: '/',
    NODE_ENV: 'development',
    NEBULA_VERSION: '3.0.0'
  };

  const getSession = () => sessions.find(s => s.id === activeSessionId) || sessions[0];

  function resolvePath(cwd, target) {
    if (!target || target === '~') return '/';
    const base = target.startsWith('/') ? [] : cwd.split('/').filter(Boolean);
    const parts = target.split('/');
    for (const p of parts) {
      if (!p || p === '.') continue;
      if (p === '..') base.pop();
      else base.push(p);
    }
    return '/' + base.join('/');
  }

  function normalizeRel(absPath) {
    return absPath.replace(/^\/+/, '');
  }

  function getFiles() {
    return window.getWorkspaceFiles ? window.getWorkspaceFiles() : [];
  }

  function findFileByPath(absPath) {
    const rel = normalizeRel(absPath);
    return getFiles().find(f => f.name === rel && !f.isFolder);
  }

  function listDirEntries(absDir) {
    const prefix = normalizeRel(absDir);
    const files = getFiles();
    const entries = new Map();

    files.forEach(f => {
      if (prefix && !f.name.startsWith(prefix + '/')) return;
      const rest = prefix ? f.name.slice(prefix.length + 1) : f.name;
      if (!rest) return;
      const parts = rest.split('/');
      const top = parts[0];
      if (parts.length > 1 || f.isFolder) {
        if (!entries.has(top)) entries.set(top, { name: top, isDir: true, size: 0 });
      } else {
        entries.set(top, { name: top, isDir: false, size: (f.content || '').length, file: f });
      }
    });

    return Array.from(entries.values()).sort((a, b) => (b.isDir - a.isDir) || a.name.localeCompare(b.name));
  }

  function renderTerminalOutput() {
    const termContent = document.getElementById('term-content');
    const promptEl = document.getElementById('term-prompt');
    const s = getSession();
    if (!termContent || !s) return;

    termContent.innerHTML = '';
    s.lines.forEach(item => {
      const d = document.createElement('div');
      d.className = `term-line term-${item.type}`;
      d.textContent = item.text;
      termContent.appendChild(d);
    });
    termContent.scrollTop = termContent.scrollHeight;
    if (promptEl) {
      const shortCwd = s.cwd === '/' ? '~' : '~' + s.cwd;
      const venv = window.NebulaPackages?.getActiveVenv?.();
      const venvPrefix = venv && venv !== 'default' ? `(${venv}) ` : '';
      promptEl.textContent = `${venvPrefix}nebula@v3:${shortCwd}$`;
    }
  }
  window.updateTerminalPrompt = renderTerminalOutput;

  function renderSessionTabs() {
    const wrap = document.getElementById('term-sessions');
    if (!wrap) return;
    wrap.innerHTML = '';
    sessions.forEach(s => {
      const btn = document.createElement('button');
      btn.className = `term-session-pill ${s.id === activeSessionId ? 'active' : ''}`;
      btn.innerHTML = `<span>${s.name}</span>${sessions.length > 1 ? `<span class="term-session-close" data-close="${s.id}">&times;</span>` : ''}`;
      btn.onclick = (e) => {
        if (e.target?.dataset?.close) {
          e.stopPropagation();
          closeSession(Number(e.target.dataset.close));
          return;
        }
        activeSessionId = s.id;
        renderSessionTabs();
        renderTerminalOutput();
      };
      wrap.appendChild(btn);
    });
  }

  function closeSession(id) {
    if (sessions.length <= 1) return;
    const idx = sessions.findIndex(s => s.id === id);
    if (idx === -1) return;
    sessions.splice(idx, 1);
    if (activeSessionId === id) activeSessionId = sessions[Math.max(0, idx - 1)].id;
    renderSessionTabs();
    renderTerminalOutput();
  }

  window.newTerminalSession = () => {
    sessionCounter++;
    const s = { id: sessionCounter, name: `bash-${sessionCounter}`, cwd: '/', history: [], histIdx: -1, lines: [] };
    sessions.push(s);
    activeSessionId = s.id;
    printTerminal(`NebulaX v3.0 Shell (${s.name}) — Type "help" for commands.`, 'info');
    renderSessionTabs();
    window.focusTerminal?.();
  };

  window.printTerminal = (text, type = 'default') => {
    const s = getSession();
    if (!s) return;
    const str = String(text ?? '');
    str.split('\n').forEach(line => {
      s.lines.push({ text: line, type });
    });
    if (s.lines.length > 1500) s.lines.splice(0, s.lines.length - 1500);
    renderTerminalOutput();
  };

  window.clearTerminal = () => {
    const s = getSession();
    if (!s) return;
    s.lines = [];
    renderTerminalOutput();
  };

  window.focusTerminal = () => {
    window.switchBottomTab?.('terminal');
    document.getElementById('term-input')?.focus();
  };

  function runInBrowserJS(code) {
    const logs = [];
    const fakeConsole = {
      log: (...a) => logs.push({ t: 'default', m: a.map(formatVal).join(' ') }),
      info: (...a) => logs.push({ t: 'info', m: a.map(formatVal).join(' ') }),
      warn: (...a) => logs.push({ t: 'warn', m: a.map(formatVal).join(' ') }),
      error: (...a) => logs.push({ t: 'error', m: a.map(formatVal).join(' ') })
    };
    try {
      const fn = new Function('console', code);
      const res = fn(fakeConsole);
      logs.forEach(l => printTerminal(l.m, l.t));
      if (res !== undefined) printTerminal(`=> ${formatVal(res)}`, 'success');
    } catch (err) {
      logs.forEach(l => printTerminal(l.m, l.t));
      printTerminal(`Uncaught ${err.name}: ${err.message}`, 'error');
    }
  }

  function formatVal(v) {
    if (typeof v === 'string') return v;
    try { return JSON.stringify(v, null, 2); } catch { return String(v); }
  }

  function tokenize(str) {
    const tokens = [];
    let cur = '';
    let quote = null;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (quote) {
        if (ch === quote) quote = null;
        else cur += ch;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (/\s/.test(ch)) {
        if (cur) { tokens.push(cur); cur = ''; }
      } else {
        cur += ch;
      }
    }
    if (cur) tokens.push(cur);
    return tokens;
  }

  async function execSingle(rawCmd) {
    const s = getSession();
    let redirectMode = null;
    let redirectTarget = null;

    let cmdPart = rawCmd.trim();
    const appendMatch = cmdPart.match(/^(.*)>>\s*(\S+)\s*$/);
    const writeMatch = !appendMatch && cmdPart.match(/^(.*)>\s*(\S+)\s*$/);
    if (appendMatch) {
      cmdPart = appendMatch[1].trim();
      redirectMode = 'append';
      redirectTarget = appendMatch[2];
    } else if (writeMatch) {
      cmdPart = writeMatch[1].trim();
      redirectMode = 'write';
      redirectTarget = writeMatch[2];
    }

    const tokens = tokenize(cmdPart);
    if (!tokens.length) return true;
    const [rawName, ...args] = tokens;
    const cmd = rawName.toLowerCase();

    let captured = [];
    const out = (txt, type = 'default') => {
      if (redirectMode) captured.push(txt);
      else printTerminal(txt, type);
    };

    switch (cmd) {
      case 'help':
        out([
          'NebulaX v3.0 Shell — Available Commands:',
          '  FILES:    ls [-la], cd <dir>, pwd, mkdir <dir>, touch <file>, cat <file>,',
          '            echo <text> [>|>> file], rm <file>, mv <a> <b>, cp <a> <b>,',
          '            grep <pat> [file], head <file>, tail <file>, wc <file>, tree, find',
          '  RUNTIME:  node <file.js>, js <code>, python <file.py>, py <code>, run [file], open <file>',
          '  COLAB:    colab [ls [dir] | pull <file> | push <file> | remote], !<remote_cmd>',
          '  IDE/AI:   ai <prompt>, theme [name], palette, zen, preview, minimap, shortcuts',
          '  SYSTEM:   neofetch, whoami, uname, date, env, export K=V, history, clear'
        ].join('\n'), 'info');
        break;

      case 'pwd':
        out(s.cwd);
        break;

      case 'ls': {
        const showLong = args.some(a => a.includes('l'));
        const targetArg = args.find(a => !a.startsWith('-'));
        const targetDir = targetArg ? resolvePath(s.cwd, targetArg) : s.cwd;
        const entries = listDirEntries(targetDir);
        if (!entries.length) {
          out('(empty directory)', 'muted');
          break;
        }
        if (showLong) {
          entries.forEach(e => {
            const perms = e.isDir ? 'drwxr-xr-x' : '-rw-r--r--';
            const size = String(e.size).padStart(6, ' ');
            out(`${perms}  nebula  ${size}  ${e.isDir ? e.name + '/' : e.name}`, e.isDir ? 'info' : 'default');
          });
        } else {
          out(entries.map(e => (e.isDir ? e.name + '/' : e.name)).join('   '));
        }
        break;
      }

      case 'cd': {
        const target = resolvePath(s.cwd, args[0] || '/');
        if (target === '/' || listDirEntries(target).length > 0 || getFiles().some(f => f.name.startsWith(normalizeRel(target) + '/') || (f.isFolder && f.name === normalizeRel(target)))) {
          s.cwd = target;
          renderTerminalOutput();
        } else {
          out(`cd: ${args[0]}: No such directory`, 'error');
          return false;
        }
        break;
      }

      case 'mkdir': {
        if (!args[0]) { out('mkdir: missing operand', 'error'); return false; }
        const p = normalizeRel(resolvePath(s.cwd, args[0]));
        window.vfsCreateFolder?.(p);
        out(`Created directory ${p}/`, 'success');
        break;
      }

      case 'touch': {
        if (!args[0]) { out('touch: missing file operand', 'error'); return false; }
        const p = normalizeRel(resolvePath(s.cwd, args[0]));
        window.vfsTouchFile?.(p);
        out(`Touched ${p}`, 'success');
        break;
      }

      case 'cat': {
        if (!args[0]) { out('cat: missing file operand', 'error'); return false; }
        const f = findFileByPath(resolvePath(s.cwd, args[0]));
        if (!f) { out(`cat: ${args[0]}: No such file`, 'error'); return false; }
        out(f.content || '');
        break;
      }

      case 'echo': {
        const text = args.map(a => a.startsWith('$') ? (envVars[a.slice(1)] ?? '') : a).join(' ');
        out(text);
        break;
      }

      case 'rm': {
        if (!args[0]) { out('rm: missing operand', 'error'); return false; }
        const rel = normalizeRel(resolvePath(s.cwd, args[0]));
        if (window.vfsDeletePath?.(rel)) out(`Removed ${rel}`, 'success');
        else { out(`rm: cannot remove '${args[0]}': No such file`, 'error'); return false; }
        break;
      }

      case 'mv': {
        if (args.length < 2) { out('mv: missing file operand', 'error'); return false; }
        const src = normalizeRel(resolvePath(s.cwd, args[0]));
        const dst = normalizeRel(resolvePath(s.cwd, args[1]));
        if (window.vfsRenamePath?.(src, dst)) out(`${src} -> ${dst}`, 'success');
        else { out(`mv: cannot stat '${args[0]}': No such file`, 'error'); return false; }
        break;
      }

      case 'cp': {
        if (args.length < 2) { out('cp: missing file operand', 'error'); return false; }
        const src = findFileByPath(resolvePath(s.cwd, args[0]));
        const dst = normalizeRel(resolvePath(s.cwd, args[1]));
        if (!src) { out(`cp: cannot stat '${args[0]}': No such file`, 'error'); return false; }
        window.vfsWriteFile?.(dst, src.content);
        out(`Copied ${src.name} -> ${dst}`, 'success');
        break;
      }

      case 'grep': {
        if (!args[0]) { out('grep: missing pattern', 'error'); return false; }
        const pat = args[0].toLowerCase();
        const target = args[1] ? [findFileByPath(resolvePath(s.cwd, args[1]))].filter(Boolean) : getFiles().filter(f => !f.isFolder);
        let hits = 0;
        target.forEach(f => {
          (f.content || '').split('\n').forEach((line, idx) => {
            if (line.toLowerCase().includes(pat)) {
              out(`${f.name}:${idx + 1}: ${line}`);
              hits++;
            }
          });
        });
        if (!hits) out('(no matches)', 'muted');
        break;
      }

      case 'head':
      case 'tail': {
        const fileArg = args.find(a => !a.startsWith('-'));
        let nArg = 10;
        const nIdx = args.indexOf('-n');
        if (nIdx !== -1 && args[nIdx + 1]) {
          nArg = Math.max(1, parseInt(args[nIdx + 1], 10) || 10);
        } else {
          const compact = args.find(a => /^-n\d+$/.test(a));
          if (compact) nArg = Math.max(1, parseInt(compact.slice(2), 10) || 10);
        }
        const f = fileArg ? findFileByPath(resolvePath(s.cwd, fileArg)) : null;
        if (!f) { out(`${cmd}: file not found`, 'error'); return false; }
        const lines = (f.content || '').split('\n');
        const slice = cmd === 'head' ? lines.slice(0, nArg) : lines.slice(-nArg);
        out(slice.join('\n'));
        break;
      }

      case 'wc': {
        const f = args[0] ? findFileByPath(resolvePath(s.cwd, args[0])) : null;
        if (!f) { out('wc: file not found', 'error'); return false; }
        const c = f.content || '';
        const lines = c.split('\n').length;
        const words = c.trim() ? c.trim().split(/\s+/).length : 0;
        out(`  ${lines}  ${words}  ${c.length} ${f.name}`);
        break;
      }

      case 'find': {
        const q = (args[0] || '').toLowerCase();
        getFiles().filter(f => !q || f.name.toLowerCase().includes(q)).forEach(f => out('./' + f.name));
        break;
      }

      case 'tree': {
        out('.');
        getFiles().forEach(f => out(`├── ${f.name}${f.isFolder ? '/' : ''}`));
        break;
      }

      case 'open':
      case 'edit': {
        if (!args[0]) { out(`${cmd}: specify a filename`, 'error'); return false; }
        const rel = normalizeRel(resolvePath(s.cwd, args[0]));
        if (window.vfsOpenFile?.(rel)) out(`Opened ${rel} in editor`, 'success');
        else { out(`${cmd}: ${args[0]} not found`, 'error'); return false; }
        break;
      }

      case 'node': {
        if (!args[0]) { out('node: specify a .js file or use "js <code>"', 'info'); break; }
        const f = findFileByPath(resolvePath(s.cwd, args[0]));
        if (!f) { out(`Error: Cannot find module '${args[0]}'`, 'error'); return false; }
        runInBrowserJS(f.content || '');
        break;
      }

      case 'js': {
        if (!args.length) { out('Usage: js console.log(1 + 2)', 'info'); break; }
        runInBrowserJS(args.join(' '));
        break;
      }

      case 'python':
      case 'python3':
      case 'py': {
        if (!args.length) { out(`Usage: ${cmd} <file.py | -m venv <dir> | -m pip ... | inline_code>`, 'info'); break; }
        if (args[0] === '-m' && args[1] === 'venv') {
          window.NebulaPackages?.createVenv(args[2] || '.venv', out);
          break;
        }
        if (args[0] === '-m' && args[1] === 'pip') {
          const sub = (args[2] || '').toLowerCase();
          if (sub === 'install') await window.NebulaPackages?.pipInstall(args.slice(3), out);
          else if (sub === 'uninstall') window.NebulaPackages?.pipUninstall(args[3], out);
          else if (sub === 'list') window.NebulaPackages?.pipList(out, false);
          else if (sub === 'freeze') window.NebulaPackages?.pipList(out, true);
          else if (sub === 'show') await window.NebulaPackages?.pipShow(args[3], out);
          else out('Usage: python -m pip [install | uninstall | list | freeze | show]', 'info');
          break;
        }
        const maybeFile = (cmd === 'python' || cmd === 'python3') ? findFileByPath(resolvePath(s.cwd, args[0])) : null;
        const pyCode = maybeFile ? (maybeFile.content || '') : args.join(' ');
        if ((cmd === 'python' || cmd === 'python3') && !maybeFile && /\.py$/i.test(args[0])) {
          out(`python: can't open file '${args[0]}': No such file`, 'error');
          return false;
        }
        try {
          const usesInput = /\binput\s*\(/.test(pyCode);
          if (window.NebulaColab?.isRemoteConnected?.()) {
            await window.executeOnColab(pyCode, (txt, isErr) => out(txt.replace(/\n$/, ''), isErr ? 'error' : 'default'));
          } else if (window.NebulaColab?.isPyodideActive?.() || usesInput) {
            await window.executeOnPyodide(pyCode, (txt, isErr) => out(txt.replace(/\n$/, ''), isErr ? 'error' : 'default'));
          } else {
            try {
              const res = await window.runOnJudge0?.(pyCode, 71, '');
              if (res?.stdout) out(res.stdout.replace(/\n$/, ''), 'success');
              if (res?.stderr) out(res.stderr.replace(/\n$/, ''), 'error');
            } catch {
              await window.executeOnPyodide?.(pyCode, (txt, isErr) => out(txt.replace(/\n$/, ''), isErr ? 'error' : 'default'));
            }
          }
        } catch (err) {
          out(String(err?.message || err), 'error');
          return false;
        }
        break;
      }

      case 'pip':
      case 'pip3': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'install') await window.NebulaPackages?.pipInstall(args.slice(1), out);
        else if (sub === 'uninstall') window.NebulaPackages?.pipUninstall(args[1], out);
        else if (sub === 'list') window.NebulaPackages?.pipList(out, false);
        else if (sub === 'freeze') window.NebulaPackages?.pipList(out, true);
        else if (sub === 'show') await window.NebulaPackages?.pipShow(args[1], out);
        else if (sub === 'search' && args[1]) {
          const res = await window.NebulaPackages?.searchRegistry('pip', args.slice(1).join(' ')) || [];
          if (!res.length) out('No PyPI matches found.', 'muted');
          else res.forEach(r => out(`${r.name} (${r.version}) - ${r.desc}`, 'info'));
        } else out('Usage: pip [install <pkg> | install -r requirements.txt | uninstall <pkg> | list | freeze | show <pkg> | search <query>]', 'info');
        break;
      }

      case 'venv': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'create' || sub === 'new') window.NebulaPackages?.createVenv(args[1] || '.venv', out);
        else if (sub === 'activate') window.NebulaPackages?.activateVenv(args[1] || '.venv', out);
        else if (sub === 'deactivate') window.NebulaPackages?.deactivateVenv(out);
        else out(`Active venv: ${window.NebulaPackages?.getActiveVenv?.() || 'default'}\nUsage: venv [create <name> | activate <name> | deactivate]`, 'info');
        break;
      }

      case 'source':
      case 'activate': {
        const target = (args[0] || '.venv').replace(/\/bin\/activate$/, '').replace(/\/Scripts\/activate$/, '');
        window.NebulaPackages?.activateVenv(target, out);
        break;
      }

      case 'deactivate': {
        window.NebulaPackages?.deactivateVenv(out);
        break;
      }

      case 'npm': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'install' || sub === 'i' || sub === 'add') await window.NebulaPackages?.npmInstall(args.slice(1), out);
        else if (sub === 'uninstall' || sub === 'rm' || sub === 'remove') window.NebulaPackages?.npmUninstall(args[1], out);
        else if (sub === 'list' || sub === 'ls') window.NebulaPackages?.npmList(out);
        else if (sub === 'search' && args[1]) {
          const res = await window.NebulaPackages?.searchRegistry('npm', args.slice(1).join(' ')) || [];
          if (!res.length) out('No npm matches found.', 'muted');
          else res.forEach(r => out(`${r.name}@${r.version} - ${r.desc}`, 'info'));
        } else if (sub === 'init') {
          window.vfsWriteFile?.('package.json', JSON.stringify({ name: 'nebulax-app', version: '1.0.0', type: 'module', dependencies: {} }, null, 2) + '\n');
          out('Wrote package.json', 'success');
        } else out('Usage: npm [install <pkg> | uninstall <pkg> | list | search <query> | init]', 'info');
        break;
      }

      case 'cargo': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'add' && args[1]) await window.NebulaPackages?.cargoAdd(args[1], out);
        else if ((sub === 'remove' || sub === 'rm') && args[1]) window.NebulaPackages?.cargoRemove(args[1], out);
        else if (sub === 'search' && args[1]) {
          const res = await window.NebulaPackages?.searchRegistry('cargo', args.slice(1).join(' ')) || [];
          res.forEach(r => out(`${r.name} = "${r.version}" - ${r.desc}`, 'info'));
        } else out('Usage: cargo [add <crate> | remove <crate> | search <query>]', 'info');
        break;
      }

      case 'go': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'get' && args[1]) await window.NebulaPackages?.goGet(args[1], out);
        else if (sub === 'search' && args[1]) {
          const res = await window.NebulaPackages?.searchRegistry('go', args.slice(1).join(' ')) || [];
          res.forEach(r => out(`${r.name} - ${r.desc}`, 'info'));
        } else out('Usage: go [get <module> | search <query>]', 'info');
        break;
      }

      case 'gem': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'install' && args[1]) await window.NebulaPackages?.gemInstall(args[1], out);
        else if (sub === 'uninstall' && args[1]) window.NebulaPackages?.gemUninstall(args[1], out);
        else if (sub === 'search' && args[1]) {
          const res = await window.NebulaPackages?.searchRegistry('gem', args.slice(1).join(' ')) || [];
          res.forEach(r => out(`${r.name} (${r.version}) - ${r.desc}`, 'info'));
        } else out('Usage: gem [install <gem> | uninstall <gem> | search <query>]', 'info');
        break;
      }

      case 'composer': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'require' && args[1]) await window.NebulaPackages?.composerRequire(args[1], out);
        else if (sub === 'remove' && args[1]) window.NebulaPackages?.composerRemove(args[1], out);
        else if (sub === 'search' && args[1]) {
          const res = await window.NebulaPackages?.searchRegistry('composer', args.slice(1).join(' ')) || [];
          res.forEach(r => out(`${r.name} - ${r.desc}`, 'info'));
        } else out('Usage: composer [require <vendor/pkg> | remove <vendor/pkg> | search <query>]', 'info');
        break;
      }

      case 'mvn':
      case 'maven': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'add' && args[1]) await window.NebulaPackages?.mavenAdd(args[1], out);
        else if (sub === 'remove' && args[1]) window.NebulaPackages?.mavenRemove(args[1], out);
        else if (sub === 'search' && args[1]) {
          const res = await window.NebulaPackages?.searchRegistry('maven', args.slice(1).join(' ')) || [];
          res.forEach(r => out(`${r.name}:${r.version}`, 'info'));
        } else out('Usage: mvn [add <group:artifact> | remove <group:artifact> | search <query>]', 'info');
        break;
      }

      case 'nuget': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'install' && args[1]) await window.NebulaPackages?.nugetInstall(args[1], out);
        else if (sub === 'remove' && args[1]) window.NebulaPackages?.nugetRemove(args[1], out);
        else out('Usage: nuget [install <pkg> | remove <pkg>]', 'info');
        break;
      }

      case 'pub': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'add' && args[1]) await window.NebulaPackages?.pubAdd(args[1], out);
        else if (sub === 'remove' && args[1]) window.NebulaPackages?.pubRemove(args[1], out);
        else out('Usage: pub [add <pkg> | remove <pkg>]', 'info');
        break;
      }

      case 'pkg': {
        const sub = (args[0] || '').toLowerCase();
        const eco = (args[1] || '').toLowerCase();
        const arg = args.slice(2).join(' ');
        if (sub === 'search' && eco && arg) {
          const res = await window.NebulaPackages?.searchRegistry(eco, arg) || [];
          if (!res.length) out(`No matches in ${eco}.`, 'muted');
          else res.forEach(r => out(`${r.name} (${r.version}) - ${r.desc}`, 'info'));
        } else if (sub === 'install' && eco && arg) {
          await window.NebulaPackages?.installByEco(eco, arg, out);
        } else out('Usage: pkg [search|install] <pip|npm|cargo|go|maven|gem|composer|nuget|pub|cdnjs> <name>', 'info');
        break;
      }

      case 'run': {
        if (args[0]) {
          const rel = normalizeRel(resolvePath(s.cwd, args[0]));
          window.vfsOpenFile?.(rel);
        }
        document.getElementById('run-btn-main')?.click();
        break;
      }

      case 'theme': {
        if (!args[0]) {
          out('Themes: nebula-midnight, tokyo-night, dracula, github-dark, light-pro', 'info');
        } else {
          window.applyTheme?.(args[0]);
          out(`Theme set to ${args[0]}`, 'success');
        }
        break;
      }

      case 'neofetch':
        out([
          '   _   _      _           _       __   __         ____  ',
          '  | \\ | | ___| |__  _   _| | __ _ \\ \\ / /  __   _|___ \\ ',
          '  |  \\| |/ _ \\ \'_ \\| | | | |/ _` | \\ V /   \\ \\ / / __) |',
          '  | |\\  |  __/ |_) | |_| | | (_| | / . \\    \\ V / / __/ ',
          '  |_| \\_|\\___|_.__/ \\__,_|_|\\__,_|/_/ \\_\\    \\_/ |_____|',
          '',
          `  OS:      NebulaX WebOS v3.0 (Vercel-Ready)`,
          `  Shell:   nebula-sh 3.0`,
          `  Editor:  Monaco Engine`,
          `  Runtime: Browser JS + Judge0 CE (17+ languages)`,
          `  Files:   ${getFiles().length} workspace items`,
          `  Theme:   ${document.documentElement.dataset.theme || 'nebula-midnight'}`
        ].join('\n'), 'info');
        break;

      case 'whoami': out(envVars.USER); break;
      case 'uname': out('NebulaOS 3.0.0 x86_64 WebAssembly/Browser'); break;
      case 'date': out(new Date().toString()); break;
      case 'env': Object.entries(envVars).forEach(([k, v]) => out(`${k}=${v}`)); break;
      case 'export': {
        const kv = args.join(' ').split('=');
        if (kv.length >= 2) { envVars[kv[0]] = kv.slice(1).join('='); out(`exported ${kv[0]}`, 'success'); }
        break;
      }
      case 'history': s.history.forEach((h, i) => out(`  ${String(i + 1).padStart(3)}  ${h}`)); break;
      case 'clear': clearTerminal(); break;
      case 'palette': window.openCommandPalette?.('>'); break;
      case 'shortcuts': window.openShortcutsModal?.(); break;
      case 'zen': window.toggleZenMode?.(); break;
      case 'preview': window.togglePreview?.(); break;
      case 'minimap': window.toggleMinimap?.(); break;
      case 'resetlayout': window.resetLayout?.(); break;
      case 'colab': {
        const sub = (args[0] || '').toLowerCase();
        if (sub === 'ls') await window.syncColabFiles?.('list', args[1] || '');
        else if (sub === 'pull' && args[1]) await window.syncColabFiles?.('pull', args[1]);
        else if (sub === 'push' && args[1]) {
          const f = findFileByPath(resolvePath(s.cwd, args[1]));
          if (f) await window.syncColabFiles?.('push', args[1], f.content || '');
          else out(`colab push: local file ${args[1]} not found`, 'error');
        } else if (sub === 'remote') window.toggleRemoteTerminalMode?.();
        else out('Usage: colab [ls [dir] | pull <file> | push <file> | remote]', 'info');
        break;
      }
      case 'ai': {
        if (!args.length) { out('Usage: ai <prompt>', 'info'); break; }
        const res = await window.ask?.(args.join(' '));
        if (res) out(`[AI]:\n${res}`, 'success');
        break;
      }
      default:
        out(`nebula-sh: ${cmd}: command not found (type "help")`, 'error');
        return false;
    }

    if (redirectMode && redirectTarget) {
      const rel = normalizeRel(resolvePath(s.cwd, redirectTarget));
      const existing = findFileByPath('/' + rel);
      const textToWrite = captured.join('\n');
      const finalContent = redirectMode === 'append' && existing ? (existing.content + '\n' + textToWrite) : textToWrite;
      window.vfsWriteFile?.(rel, finalContent);
    }
    return true;
  }

  async function executeLine(raw) {
    const s = getSession();
    const shortCwd = s.cwd === '/' ? '~' : '~' + s.cwd;
    const isRemote = window.NebulaColab?.isRemoteTerminal?.();
    printTerminal(`${isRemote ? 'colab@remote' : 'nebula@v3'}:${shortCwd}$ ${raw}`, 'cmd');

    if (raw.startsWith('!')) {
      await window.runRemoteShell?.(raw.slice(1).trim());
      return;
    }

    if (isRemote && raw !== 'clear' && !raw.startsWith('colab ')) {
      await window.runRemoteShell?.(raw);
      return;
    }

    const chains = raw.split('&&');
    for (const part of chains) {
      const semis = part.split(';');
      for (const sub of semis) {
        if (!sub.trim()) continue;
        const ok = await execSingle(sub.trim());
        if (!ok) return;
      }
    }
  }

  window.execTerminalCapture = async (raw) => {
    const s = getSession();
    const startIdx = s ? s.lines.length : 0;
    await executeLine(raw);
    if (!s) return '';
    return s.lines.slice(startIdx + 1).map(l => l.text).join('\n');
  };

  let activeStdinRequest = null;

  window.requestTerminalStdin = (promptLabel = 'Program is waiting for input (stdin)') => {
    if (activeStdinRequest) {
      activeStdinRequest.cancel();
    }
    return new Promise((resolve) => {
      const termInput = document.getElementById('term-input');
      const promptEl = document.getElementById('term-prompt');
      const inputLine = termInput?.closest('.input-line');

      if (!termInput) {
        resolve(window.prompt(promptLabel) ?? '');
        return;
      }

      window.switchBottomTab?.('terminal');
      printTerminal(`[stdin] ${promptLabel} — type input & press Enter (Shift+Enter for more lines, Ctrl+C to cancel)`, 'info');

      const prevPlaceholder = termInput.placeholder;
      if (promptEl) {
        promptEl.textContent = 'stdin>';
        promptEl.classList.add('stdin-prompt');
      }
      if (inputLine) inputLine.classList.add('stdin-active');
      termInput.value = '';
      termInput.placeholder = 'Type program input and press Enter (Shift+Enter for newline)...';
      setTimeout(() => termInput.focus(), 20);

      const lines = [];
      let settled = false;

      const restore = () => {
        activeStdinRequest = null;
        if (promptEl) promptEl.classList.remove('stdin-prompt');
        if (inputLine) inputLine.classList.remove('stdin-active');
        termInput.value = '';
        termInput.placeholder = prevPlaceholder;
        renderTerminalOutput();
      };

      activeStdinRequest = {
        pushLine: () => {
          const val = termInput.value;
          termInput.value = '';
          lines.push(val);
          printTerminal(`stdin> ${val}`, 'cmd');
        },
        finish: (includeCurrent = true) => {
          if (settled) return;
          settled = true;
          if (includeCurrent) {
            const val = termInput.value;
            if (val.length > 0 || lines.length === 0) {
              lines.push(val);
              if (val.length > 0) printTerminal(`stdin> ${val}`, 'cmd');
            }
          }
          const result = lines.join('\n');
          restore();
          resolve(result);
        },
        cancel: () => {
          if (settled) return;
          settled = true;
          restore();
          resolve(null);
        }
      };
    });
  };

  // Real-time single-line interactive prompt (for Python input("...") as it executes!)
  window.__nebulaRequestLine = (promptText = '') => {
    if (activeStdinRequest) {
      activeStdinRequest.cancel();
    }
    return new Promise((resolve) => {
      const termInput = document.getElementById('term-input');
      const promptEl = document.getElementById('term-prompt');
      const inputLine = termInput?.closest('.input-line');

      if (!termInput) {
        resolve(window.prompt(promptText || 'input():'));
        return;
      }

      window.switchBottomTab?.('terminal');

      const displayPrompt = promptText || 'input>';
      const prevPlaceholder = termInput.placeholder;
      if (promptEl) {
        promptEl.textContent = displayPrompt;
        promptEl.classList.add('stdin-prompt');
      }
      if (inputLine) inputLine.classList.add('stdin-active');
      termInput.value = '';
      termInput.placeholder = 'Type input and press Enter...';
      setTimeout(() => termInput.focus(), 10);

      let settled = false;
      const restore = () => {
        activeStdinRequest = null;
        if (promptEl) promptEl.classList.remove('stdin-prompt');
        if (inputLine) inputLine.classList.remove('stdin-active');
        termInput.value = '';
        termInput.placeholder = prevPlaceholder;
        renderTerminalOutput();
      };

      activeStdinRequest = {
        pushLine: () => {
          activeStdinRequest.finish(true);
        },
        finish: () => {
          if (settled) return;
          settled = true;
          const val = termInput.value;
          printTerminal(`${promptText ? promptText : 'input> '}${val}`, 'cmd');
          restore();
          resolve(val);
        },
        cancel: () => {
          if (settled) return;
          settled = true;
          restore();
          resolve(null);
        }
      };
    });
  };

  function initTerminal() {
    const termInput = document.getElementById('term-input');
    if (!termInput) return;

    renderSessionTabs();
    printTerminal('NebulaX v3.0 Real Terminal ready. Type "help" or "neofetch".', 'info');

    const COMMANDS = ['help', 'ls', 'cd', 'pwd', 'mkdir', 'touch', 'cat', 'echo', 'rm', 'mv', 'cp', 'grep', 'head', 'tail', 'wc', 'find', 'tree', 'open', 'node', 'js', 'python', 'py', 'run', 'colab', 'ai', 'theme', 'neofetch', 'whoami', 'uname', 'date', 'env', 'export', 'history', 'clear', 'palette', 'shortcuts', 'zen', 'preview', 'minimap', 'resetlayout'];

    termInput.addEventListener('keydown', async (e) => {
      if (activeStdinRequest) {
        if (e.ctrlKey && e.key.toLowerCase() === 'c') {
          e.preventDefault();
          printTerminal('stdin> ^C', 'error');
          activeStdinRequest.cancel();
          return;
        }
        if (e.ctrlKey && e.key.toLowerCase() === 'd') {
          e.preventDefault();
          activeStdinRequest.finish(false);
          return;
        }
        if (e.key === 'Enter' && e.shiftKey) {
          e.preventDefault();
          activeStdinRequest.pushLine();
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          activeStdinRequest.finish(true);
          return;
        }
        return;
      }

      const s = getSession();

      if (e.ctrlKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        clearTerminal();
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        printTerminal(`^C`, 'error');
        termInput.value = '';
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (s.history.length && s.histIdx < s.history.length - 1) {
          s.histIdx++;
          termInput.value = s.history[s.history.length - 1 - s.histIdx];
        }
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (s.histIdx > 0) {
          s.histIdx--;
          termInput.value = s.history[s.history.length - 1 - s.histIdx];
        } else {
          s.histIdx = -1;
          termInput.value = '';
        }
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const val = termInput.value;
        const parts = val.split(/\s+/);
        const last = parts[parts.length - 1] || '';
        const pool = parts.length <= 1 ? COMMANDS : getFiles().map(f => f.name);
        const matches = pool.filter(x => x.startsWith(last));
        if (matches.length === 1) {
          parts[parts.length - 1] = matches[0];
          termInput.value = parts.join(' ') + (parts.length === 1 ? ' ' : '');
        } else if (matches.length > 1) {
          printTerminal(matches.join('  '), 'info');
        }
        return;
      }
      if (e.key === 'Enter') {
        const raw = termInput.value.trim();
        termInput.value = '';
        if (!raw) return;
        s.history.push(raw);
        s.histIdx = -1;
        await executeLine(raw);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTerminal);
  } else {
    initTerminal();
  }
})();
