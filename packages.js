// NebulaX v3.0 — Package Manager, pip, venv, npm, cargo & go Library Engine
(function () {
  const STORAGE_KEY = 'nebula_packages_v3';

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!parsed.venvs) parsed.venvs = { default: { packages: {} } };
        if (!parsed.activeVenv) parsed.activeVenv = 'default';
        if (!parsed.npmPackages) parsed.npmPackages = {};
        if (!parsed.cargoPackages) parsed.cargoPackages = {};
        if (!parsed.goPackages) parsed.goPackages = {};
        return parsed;
      }
    } catch {}
    return {
      activeVenv: 'default',
      venvs: { default: { packages: {} } },
      npmPackages: {},
      cargoPackages: {},
      goPackages: {}
    };
  }

  let state = loadState();
  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  }

  function getVfsFile(name) {
    const files = window.getWorkspaceFiles?.() || [];
    return files.find(f => !f.isFolder && f.name === name);
  }

  function writeVfsFile(name, content) {
    if (typeof window.vfsWriteFile === 'function') {
      window.vfsWriteFile(name, content);
    }
  }

  function logOut(logFn, msg, type = 'default') {
    if (typeof logFn === 'function') logFn(msg, type);
    else window.printTerminal?.(msg, type);
  }

  // =========================================================================
  // 1. PYTHON VIRTUAL ENVIRONMENTS (venv)
  // =========================================================================
  function createVenv(name = '.venv', logFn) {
    const clean = (name || '.venv').trim().replace(/^\/+|\/+$/g, '') || '.venv';
    if (!state.venvs[clean]) {
      state.venvs[clean] = { packages: {}, createdAt: new Date().toISOString() };
    }
    state.activeVenv = clean;
    persist();
    writeVfsFile(`${clean}/pyvenv.cfg`, `home = /usr/local/bin\ninclude-system-site-packages = false\nversion = 3.12.1\nprompt = (${clean})\n`);
    renderPackagesUI();
    window.updateTerminalPrompt?.();
    logOut(logFn, `[venv] Created & activated virtual environment "${clean}"`, 'success');
    return clean;
  }

  function activateVenv(name = '.venv', logFn) {
    const clean = (name || '.venv').trim().replace(/^\/+|\/+$/g, '');
    if (!state.venvs[clean]) {
      logOut(logFn, `[venv] Environment "${clean}" not found. Run: python -m venv ${clean}`, 'error');
      return false;
    }
    state.activeVenv = clean;
    persist();
    renderPackagesUI();
    window.updateTerminalPrompt?.();
    logOut(logFn, `[venv] Activated "${clean}"`, 'success');
    return true;
  }

  function deactivateVenv(logFn) {
    state.activeVenv = 'default';
    persist();
    renderPackagesUI();
    window.updateTerminalPrompt?.();
    logOut(logFn, `[venv] Deactivated (switched to global default)`, 'info');
  }

  function getActiveVenv() {
    return state.activeVenv || 'default';
  }

  function getActiveVenvPackages() {
    const v = state.venvs[getActiveVenv()] || state.venvs.default;
    return { ...(v?.packages || {}) };
  }

  function syncRequirementsTxt() {
    const pkgs = getActiveVenvPackages();
    const lines = Object.entries(pkgs).map(([k, v]) => (v && v !== 'latest' ? `${k}==${v}` : k));
    if (lines.length) {
      writeVfsFile('requirements.txt', lines.join('\n') + '\n');
    }
  }

  // =========================================================================
  // 2. PYTHON PIP (PyPI + Pyodide micropip + Jupyter)
  // =========================================================================
  async function fetchPyPiMeta(pkgName) {
    try {
      const r = await fetch(`https://pypi.org/pypi/${encodeURIComponent(pkgName)}/json`);
      if (!r.ok) return null;
      const d = await r.json();
      return {
        name: d.info?.name || pkgName,
        version: d.info?.version || 'latest',
        summary: d.info?.summary || ''
      };
    } catch {
      return null;
    }
  }

  async function pipInstall(rawSpecs, logFn) {
    const specs = Array.isArray(rawSpecs) ? rawSpecs : String(rawSpecs || '').trim().split(/\s+/).filter(Boolean);
    if (!specs.length) {
      logOut(logFn, 'Usage: pip install <package> [package2 ...] | pip install -r requirements.txt', 'info');
      return false;
    }

    // Handle -r requirements.txt
    if (specs[0] === '-r' && specs[1]) {
      const reqFile = getVfsFile(specs[1]);
      if (!reqFile) {
        logOut(logFn, `ERROR: Could not open requirements file: ${specs[1]}`, 'error');
        return false;
      }
      const reqLines = (reqFile.content || '')
        .split('\n')
        .map(l => l.split('#')[0].trim())
        .filter(Boolean);
      if (!reqLines.length) {
        logOut(logFn, `[pip] ${specs[1]} is empty.`, 'warn');
        return true;
      }
      return pipInstall(reqLines, logFn);
    }

    const envName = getActiveVenv();
    if (!state.venvs[envName]) state.venvs[envName] = { packages: {} };

    for (const spec of specs) {
      if (spec.startsWith('-')) continue;
      const pkgName = spec.split(/[=<>!~]/)[0].trim();
      const pinnedVer = spec.includes('==') ? spec.split('==')[1].trim() : null;
      logOut(logFn, `[pip:${envName}] Collecting ${spec}...`, 'info');

      const meta = await fetchPyPiMeta(pkgName);
      const version = pinnedVer || meta?.version || 'latest';

      // Install in remote Jupyter if connected
      if (window.NebulaColab?.isRemoteConnected?.()) {
        try {
          await window.executeOnColab(`!pip install -q ${spec}`, (txt, isErr) => {
            if (txt.trim()) logOut(logFn, txt.replace(/\n$/, ''), isErr ? 'error' : 'default');
          });
        } catch (e) {
          logOut(logFn, `[pip] Remote Jupyter install warning: ${e.message}`, 'warn');
        }
      } else if (window.installPyodidePackage) {
        // Install immediately in Pyodide if active or loaded
        try {
          await window.installPyodidePackage(spec, (msg, isErr) => {
            logOut(logFn, msg, isErr ? 'error' : 'info');
          });
        } catch (e) {
          logOut(logFn, `[pip] Pyodide micropip note: ${e.message} (saved to ${envName} manifest)`, 'warn');
        }
      }

      state.venvs[envName].packages[pkgName] = version;
      persist();
      logOut(logFn, `[pip:${envName}] Successfully installed ${meta?.name || pkgName}-${version}`, 'success');
    }

    syncRequirementsTxt();
    renderPackagesUI();
    return true;
  }

  function pipUninstall(pkgName, logFn) {
    const envName = getActiveVenv();
    const pkgs = state.venvs[envName]?.packages;
    if (!pkgs || !pkgs[pkgName]) {
      logOut(logFn, `[pip] Package "${pkgName}" is not installed in ${envName}.`, 'warn');
      return false;
    }
    delete pkgs[pkgName];
    persist();
    syncRequirementsTxt();
    renderPackagesUI();
    logOut(logFn, `[pip:${envName}] Uninstalled ${pkgName}`, 'success');
    return true;
  }

  function pipList(logFn, freeze = false) {
    const envName = getActiveVenv();
    const pkgs = getActiveVenvPackages();
    const entries = Object.entries(pkgs);
    if (!entries.length) {
      logOut(logFn, `[pip:${envName}] (no packages installed)`, 'muted');
      return;
    }
    if (freeze) {
      entries.forEach(([k, v]) => logOut(logFn, v && v !== 'latest' ? `${k}==${v}` : k));
    } else {
      logOut(logFn, `Package                 Version   (${envName})`, 'info');
      logOut(logFn, `----------------------- ---------`, 'muted');
      entries.forEach(([k, v]) => logOut(logFn, `${k.padEnd(24)}${v || 'latest'}`));
    }
  }

  async function pipShow(pkgName, logFn) {
    const meta = await fetchPyPiMeta(pkgName);
    const localVer = getActiveVenvPackages()[pkgName];
    if (!meta && !localVer) {
      logOut(logFn, `WARNING: Package(s) not found: ${pkgName}`, 'warn');
      return;
    }
    logOut(logFn, `Name: ${meta?.name || pkgName}\nVersion: ${localVer || meta?.version || 'latest'}\nSummary: ${meta?.summary || 'Python package'}\nLocation: /${getActiveVenv()}/lib/site-packages`, 'info');
  }

  // =========================================================================
  // 3. JAVASCRIPT / TYPESCRIPT NPM LIBRARIES (npm + esm.sh)
  // =========================================================================
  async function fetchNpmMeta(pkgName) {
    try {
      const r = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkgName)}/latest`);
      if (!r.ok) return null;
      const d = await r.json();
      return { name: d.name || pkgName, version: d.version || 'latest', description: d.description || '' };
    } catch {
      return null;
    }
  }

  function syncPackageJson() {
    let pkgObj = { name: 'nebulax-app', version: '1.0.0', type: 'module', dependencies: {} };
    const existing = getVfsFile('package.json');
    if (existing) {
      try { pkgObj = JSON.parse(existing.content || '{}'); } catch {}
    }
    pkgObj.dependencies = pkgObj.dependencies || {};
    for (const [name, info] of Object.entries(state.npmPackages)) {
      pkgObj.dependencies[name] = `^${info.version || 'latest'}`;
    }
    writeVfsFile('package.json', JSON.stringify(pkgObj, null, 2) + '\n');
  }

  async function npmInstall(rawSpecs, logFn) {
    const specs = Array.isArray(rawSpecs) ? rawSpecs : String(rawSpecs || '').trim().split(/\s+/).filter(Boolean);
    if (!specs.length) {
      // Install from package.json
      const pj = getVfsFile('package.json');
      if (pj) {
        try {
          const parsed = JSON.parse(pj.content || '{}');
          const deps = Object.keys(parsed.dependencies || {});
          if (deps.length) return npmInstall(deps, logFn);
        } catch {}
      }
      logOut(logFn, 'Usage: npm install <package> [package2 ...]', 'info');
      return false;
    }

    for (const spec of specs) {
      if (spec.startsWith('-')) continue;
      const pkgName = spec.startsWith('@') ? '@' + spec.slice(1).split('@')[0] : spec.split('@')[0];
      logOut(logFn, `[npm] Fetching ${pkgName} from registry...`, 'info');
      const meta = await fetchNpmMeta(pkgName);
      const version = meta?.version || 'latest';
      const cdnUrl = `https://esm.sh/${pkgName}${version !== 'latest' ? '@' + version : ''}`;
      state.npmPackages[pkgName] = { version, url: cdnUrl, description: meta?.description || '' };
      persist();
      logOut(logFn, `[npm] + ${pkgName}@${version} (ESM: ${cdnUrl})`, 'success');
    }
    syncPackageJson();
    renderPackagesUI();
    return true;
  }

  function npmUninstall(pkgName, logFn) {
    if (!state.npmPackages[pkgName]) {
      logOut(logFn, `[npm] "${pkgName}" is not installed.`, 'warn');
      return false;
    }
    delete state.npmPackages[pkgName];
    persist();
    const existing = getVfsFile('package.json');
    if (existing) {
      try {
        const obj = JSON.parse(existing.content || '{}');
        if (obj.dependencies) delete obj.dependencies[pkgName];
        writeVfsFile('package.json', JSON.stringify(obj, null, 2) + '\n');
      } catch {}
    }
    renderPackagesUI();
    logOut(logFn, `[npm] Removed ${pkgName}`, 'success');
    return true;
  }

  function npmList(logFn) {
    const entries = Object.entries(state.npmPackages);
    if (!entries.length) {
      logOut(logFn, '[npm] (no dependencies installed)', 'muted');
      return;
    }
    entries.forEach(([k, v]) => logOut(logFn, `├── ${k}@${v.version || 'latest'}`));
  }

  // =========================================================================
  // 4. RUST (cargo) & GO (go get)
  // =========================================================================
  async function cargoAdd(crateName, logFn) {
    const name = (crateName || '').trim();
    if (!name) return false;
    logOut(logFn, `[cargo] Adding crate "${name}"...`, 'info');
    let version = '0.1.0';
    try {
      const r = await fetch(`https://crates.io/api/v1/crates/${encodeURIComponent(name)}`);
      if (r.ok) {
        const d = await r.json();
        version = d.crate?.max_version || version;
      }
    } catch {}
    state.cargoPackages[name] = version;
    persist();

    const depsLines = Object.entries(state.cargoPackages).map(([k, v]) => `${k} = "${v}"`).join('\n');
    writeVfsFile('Cargo.toml', `[package]\nname = "nebulax_app"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n${depsLines}\n`);
    renderPackagesUI();
    logOut(logFn, `[cargo] Added ${name} = "${version}" to Cargo.toml`, 'success');
    return true;
  }

  function cargoRemove(crateName, logFn) {
    delete state.cargoPackages[crateName];
    persist();
    const depsLines = Object.entries(state.cargoPackages).map(([k, v]) => `${k} = "${v}"`).join('\n');
    writeVfsFile('Cargo.toml', `[package]\nname = "nebulax_app"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n${depsLines}\n`);
    renderPackagesUI();
    logOut(logFn, `[cargo] Removed ${crateName}`, 'success');
  }

  function goGet(modName, logFn) {
    const name = (modName || '').trim();
    if (!name) return false;
    state.goPackages[name] = 'latest';
    persist();
    const reqs = Object.entries(state.goPackages).map(([k, v]) => `\t${k} ${v}`).join('\n');
    writeVfsFile('go.mod', `module nebulax_app\n\ngo 1.22\n\nrequire (\n${reqs}\n)\n`);
    renderPackagesUI();
    logOut(logFn, `[go] Added ${name} to go.mod`, 'success');
    return true;
  }

  function goRemove(modName, logFn) {
    delete state.goPackages[modName];
    persist();
    renderPackagesUI();
    logOut(logFn, `[go] Removed ${modName}`, 'success');
  }

  // =========================================================================
  // 5. BROWSER JS MODULE & IMPORT RESOLVER
  // =========================================================================
  function getNpmCdnMap() {
    const map = {};
    for (const [k, v] of Object.entries(state.npmPackages || {})) {
      map[k] = v.url || `https://esm.sh/${k}`;
    }
    return map;
  }

  function getAllInstalledImportNames() {
    return {
      python: Object.keys(getActiveVenvPackages()),
      js: Object.keys(state.npmPackages || {}),
      rust: Object.keys(state.cargoPackages || {}),
      go: Object.keys(state.goPackages || {})
    };
  }

  // =========================================================================
  // 6. SIDEBAR PACKAGES & VENV UI
  // =========================================================================
  function renderPackagesUI() {
    const venvSel = document.getElementById('pkg-venv-select');
    const venvBadge = document.getElementById('pkg-venv-badge');
    const listEl = document.getElementById('pkg-installed-list');
    const ecoSel = document.getElementById('pkg-eco-select');
    const quickWrap = document.getElementById('pkg-quick-chips');
    if (!listEl) return;

    const activeVenv = getActiveVenv();
    if (venvBadge) {
      venvBadge.textContent = activeVenv === 'default' ? 'global' : `(${activeVenv})`;
      venvBadge.className = `colab-pill ${activeVenv === 'default' ? 'disconnected' : 'connected'}`;
    }
    if (venvSel) {
      venvSel.innerHTML = Object.keys(state.venvs).map(v =>
        `<option value="${v}" ${v === activeVenv ? 'selected' : ''}>${v === 'default' ? 'default (global)' : v}</option>`
      ).join('');
    }

    const eco = ecoSel ? ecoSel.value : 'pip';
    if (quickWrap) {
      const presets = eco === 'pip'
        ? ['numpy', 'pandas', 'matplotlib', 'scipy', 'sympy', 'requests', 'scikit-learn']
        : eco === 'npm'
        ? ['lodash', 'dayjs', 'axios', 'zod', 'uuid']
        : eco === 'cargo'
        ? ['serde', 'tokio', 'rand', 'clap']
        : ['github.com/gin-gonic/gin', 'github.com/google/uuid'];
      quickWrap.innerHTML = presets.map(p =>
        `<button class="agent-chip" onclick="window.NebulaPackages.uiInstall('${p}')">+ ${p}</button>`
      ).join('');
    }

    let items = [];
    if (eco === 'pip') {
      items = Object.entries(getActiveVenvPackages()).map(([name, ver]) => ({ name, ver }));
    } else if (eco === 'npm') {
      items = Object.entries(state.npmPackages).map(([name, info]) => ({ name, ver: info.version }));
    } else if (eco === 'cargo') {
      items = Object.entries(state.cargoPackages).map(([name, ver]) => ({ name, ver }));
    } else if (eco === 'go') {
      items = Object.entries(state.goPackages).map(([name, ver]) => ({ name, ver }));
    }

    if (!items.length) {
      listEl.innerHTML = `<div class="colab-hint">No ${eco} packages installed yet. Type a package name above or click a quick-install chip.</div>`;
      return;
    }

    listEl.innerHTML = items.map(it => `
      <div class="pkg-row">
        <span class="pkg-name">${it.name}</span>
        <span class="pkg-ver">${it.ver || 'latest'}</span>
        <button class="icon-btn-sm" title="Uninstall ${it.name}" onclick="window.NebulaPackages.uiUninstall('${it.name}')">&times;</button>
      </div>
    `).join('');
  }

  async function uiInstall(pkgOverride) {
    const eco = document.getElementById('pkg-eco-select')?.value || 'pip';
    const input = document.getElementById('pkg-name-input');
    const raw = pkgOverride || input?.value?.trim();
    if (!raw) return;
    if (!pkgOverride && input) input.value = '';
    window.switchBottomTab?.('terminal');
    if (eco === 'pip') await pipInstall(raw);
    else if (eco === 'npm') await npmInstall(raw);
    else if (eco === 'cargo') await cargoAdd(raw);
    else if (eco === 'go') goGet(raw);
  }

  function uiUninstall(name) {
    const eco = document.getElementById('pkg-eco-select')?.value || 'pip';
    if (eco === 'pip') pipUninstall(name);
    else if (eco === 'npm') npmUninstall(name);
    else if (eco === 'cargo') cargoRemove(name);
    else if (eco === 'go') goRemove(name);
  }

  function initUI() {
    document.getElementById('pkg-eco-select')?.addEventListener('change', renderPackagesUI);
    document.getElementById('pkg-venv-select')?.addEventListener('change', (e) => activateVenv(e.target.value));
    document.getElementById('pkg-name-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') uiInstall();
    });
    renderPackagesUI();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUI);
  else initUI();

  window.NebulaPackages = {
    createVenv,
    activateVenv,
    deactivateVenv,
    getActiveVenv,
    getActiveVenvPackages,
    pipInstall,
    pipUninstall,
    pipList,
    pipShow,
    npmInstall,
    npmUninstall,
    npmList,
    cargoAdd,
    cargoRemove,
    goGet,
    goRemove,
    getNpmCdnMap,
    getAllInstalledImportNames,
    renderPackagesUI,
    uiInstall,
    uiUninstall
  };
})();
