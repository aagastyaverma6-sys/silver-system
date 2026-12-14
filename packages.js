// NebulaX v3.0 — Universal Multi-Language Package Manager (pip, venv, npm, cargo, go, maven, gem, composer, nuget, pub, cdnjs)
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
        if (!parsed.mavenPackages) parsed.mavenPackages = {};
        if (!parsed.gemPackages) parsed.gemPackages = {};
        if (!parsed.composerPackages) parsed.composerPackages = {};
        if (!parsed.nugetPackages) parsed.nugetPackages = {};
        if (!parsed.pubPackages) parsed.pubPackages = {};
        if (!parsed.cdnjsPackages) parsed.cdnjsPackages = {};
        return parsed;
      }
    } catch {}
    return {
      activeVenv: 'default',
      venvs: { default: { packages: {} } },
      npmPackages: {},
      cargoPackages: {},
      goPackages: {},
      mavenPackages: {},
      gemPackages: {},
      composerPackages: {},
      nugetPackages: {},
      pubPackages: {},
      cdnjsPackages: {}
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

  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
  let topPyPiCache = null;
  async function loadTopPyPiList() {
    if (topPyPiCache) return topPyPiCache;
    try {
      const r = await fetch('https://hugovk.github.io/top-pypi-packages/top-pypi-packages-30-days.min.json');
      if (r.ok) {
        const d = await r.json();
        topPyPiCache = (d.rows || []).map(x => x.project).filter(Boolean);
        return topPyPiCache;
      }
    } catch {}
    topPyPiCache = [
      'numpy', 'pandas', 'matplotlib', 'scipy', 'sympy', 'requests', 'scikit-learn',
      'flask', 'fastapi', 'django', 'beautifulsoup4', 'pillow', 'pydantic', 'aiohttp',
      'httpx', 'rich', 'pytest', 'black', 'sqlalchemy', 'pyyaml', 'tqdm', 'networkx',
      'seaborn', 'plotly', 'opencv-python', 'torch', 'tensorflow', 'transformers', 'openai'
    ];
    return topPyPiCache;
  }

  async function fetchPyPiMeta(pkgName) {
    try {
      const r = await fetch(`https://pypi.org/pypi/${encodeURIComponent(pkgName)}/json`);
      if (!r.ok) return null;
      const d = await r.json();
      return {
        name: d.info?.name || pkgName,
        version: d.info?.version || 'latest',
        summary: d.info?.summary || '',
        homepage: d.info?.home_page || d.info?.project_url || '',
        license: d.info?.license || ''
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

    if (specs[0] === '-r' && specs[1]) {
      const reqFile = getVfsFile(specs[1]);
      if (!reqFile) {
        logOut(logFn, `ERROR: Could not open requirements file: ${specs[1]}`, 'error');
        return false;
      }
      const reqLines = (reqFile.content || '').split('\n').map(l => l.split('#')[0].trim()).filter(Boolean);
      if (!reqLines.length) {
        logOut(logFn, `[pip] ${specs[1]} is empty.`, 'warn');
        return true;
      }
      return pipInstall(reqLines, logFn);
    }

    const envName = getActiveVenv();
    if (!state.venvs[envName]) state.venvs[envName] = { packages: {} };

    const noDeps = specs.includes('--no-deps');
    const upgrade = specs.includes('-U') || specs.includes('--upgrade');

    for (const spec of specs) {
      if (spec.startsWith('-')) continue;
      const pkgName = spec.split(/[=<>!~]/)[0].trim();
      const pinnedVer = spec.includes('==') ? spec.split('==')[1].trim() : null;
      logOut(logFn, `[pip:${envName}] Collecting ${spec}...`, 'info');

      const meta = await fetchPyPiMeta(pkgName);
      const version = pinnedVer || meta?.version || 'latest';

      let installedOk = true;
      if (window.NebulaColab?.isRemoteConnected?.()) {
        try {
          await window.executeOnColab(`!pip install ${upgrade ? '-U ' : ''}${noDeps ? '--no-deps ' : ''}-q ${spec}`, (txt, isErr) => {
            if (txt.trim()) logOut(logFn, txt.replace(/\n$/, ''), isErr ? 'error' : 'default');
          });
        } catch (e) {
          installedOk = false;
          logOut(logFn, `[pip] Remote Jupyter install failed: ${e.message}`, 'error');
        }
      } else if (window.installPyodidePackage) {
        try {
          await window.installPyodidePackage(spec, (msg, isErr) => {
            logOut(logFn, msg, isErr ? 'error' : 'info');
          }, { noDeps, upgrade });
        } catch (e) {
          installedOk = false;
          const lines = String(e?.message || e).split('\n').map(l => l.trim()).filter(Boolean);
          const shortErr = lines.find(l => /^(ValueError|RuntimeError|ModuleNotFoundError|Exception|Error):/.test(l)) || lines[lines.length - 1] || 'Unsupported wheel';
          logOut(logFn, `[pip:${envName}] Could not install "${spec}" in Browser Python (Pyodide): ${shortErr}`, 'error');
          logOut(logFn, `[pip] Why: Browser Python (WebAssembly) only supports pure-Python wheels or Pyodide-built WASM packages. "${pkgName}" requires native C/system dependencies — connect Remote Colab (☁) to run "!pip install ${spec}".`, 'warn');
        }
      }

      if (installedOk) {
        state.venvs[envName].packages[pkgName] = version;
        persist();
        logOut(logFn, `[pip:${envName}] Successfully installed ${meta?.name || pkgName}-${version}`, 'success');
      }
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
      let pkgName = spec;
      let pinned = null;
      if (spec.startsWith('@')) {
        const idx = spec.indexOf('@', 1);
        if (idx > 0) { pkgName = spec.slice(0, idx); pinned = spec.slice(idx + 1); }
      } else if (spec.includes('@')) {
        const parts = spec.split('@');
        pkgName = parts[0];
        pinned = parts[1];
      }
      logOut(logFn, `[npm] Fetching ${pkgName} from registry...`, 'info');
      const meta = await fetchNpmMeta(pkgName);
      const version = pinned || meta?.version || 'latest';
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
  // 4. RUST (cargo), GO (go), MAVEN, GEM, COMPOSER, NUGET, PUB, CDNJS
  // =========================================================================
  async function cargoAdd(crateName, logFn) {
    const name = (crateName || '').trim().split('@')[0];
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

  async function goGet(modName, logFn) {
    const name = (modName || '').trim().split('@')[0];
    if (!name) return false;
    let ver = 'latest';
    try {
      const r = await fetch(`https://proxy.golang.org/${name}/@latest`);
      if (r.ok) {
        const d = await r.json();
        ver = d.Version || ver;
      }
    } catch {}
    state.goPackages[name] = ver;
    persist();
    const reqs = Object.entries(state.goPackages).map(([k, v]) => `\t${k} ${v}`).join('\n');
    writeVfsFile('go.mod', `module nebulax_app\n\ngo 1.22\n\nrequire (\n${reqs}\n)\n`);
    renderPackagesUI();
    logOut(logFn, `[go] Added ${name} (${ver}) to go.mod`, 'success');
    return true;
  }

  function goRemove(modName, logFn) {
    delete state.goPackages[modName];
    persist();
    renderPackagesUI();
    logOut(logFn, `[go] Removed ${modName}`, 'success');
  }

  function syncPomXml() {
    const deps = Object.entries(state.mavenPackages).map(([coord, ver]) => {
      const [g, a] = coord.includes(':') ? coord.split(':') : ['com.example', coord];
      return `    <dependency>\n      <groupId>${g}</groupId>\n      <artifactId>${a}</artifactId>\n      <version>${ver || '1.0.0'}</version>\n    </dependency>`;
    }).join('\n');
    writeVfsFile('pom.xml', `<project>\n  <modelVersion>4.0.0</modelVersion>\n  <groupId>com.nebulax</groupId>\n  <artifactId>app</artifactId>\n  <version>1.0.0</version>\n  <dependencies>\n${deps}\n  </dependencies>\n</project>\n`);
  }

  async function mavenAdd(coord, logFn) {
    const [rawCoord, pinned] = String(coord || '').trim().split('@');
    if (!rawCoord) return false;
    let ver = pinned || 'latest';
    try {
      const q = rawCoord.includes(':') ? `g:"${rawCoord.split(':')[0]}" AND a:"${rawCoord.split(':')[1]}"` : rawCoord;
      const r = await fetch(`https://search.maven.org/solrsearch/select?q=${encodeURIComponent(q)}&rows=1&wt=json`);
      if (r.ok) {
        const d = await r.json();
        const doc = d.response?.docs?.[0];
        if (doc) ver = pinned || doc.latestVersion || ver;
      }
    } catch {}
    state.mavenPackages[rawCoord] = ver;
    persist();
    syncPomXml();
    renderPackagesUI();
    logOut(logFn, `[maven] Added ${rawCoord}:${ver} to pom.xml`, 'success');
    return true;
  }

  function mavenRemove(coord, logFn) {
    delete state.mavenPackages[coord];
    persist();
    syncPomXml();
    renderPackagesUI();
    logOut(logFn, `[maven] Removed ${coord}`, 'success');
  }

  async function gemInstall(name, logFn) {
    const clean = String(name || '').trim();
    if (!clean) return false;
    let ver = 'latest';
    try {
      const r = await fetch(`https://rubygems.org/api/v1/gems/${encodeURIComponent(clean)}.json`);
      if (r.ok) {
        const d = await r.json();
        ver = d.version || ver;
      }
    } catch {}
    state.gemPackages[clean] = ver;
    persist();
    const lines = Object.entries(state.gemPackages).map(([k, v]) => `gem "${k}", "~> ${v}"`).join('\n');
    writeVfsFile('Gemfile', `source "https://rubygems.org"\n\n${lines}\n`);
    renderPackagesUI();
    logOut(logFn, `[gem] Installed ${clean} (${ver}) -> Gemfile`, 'success');
    return true;
  }

  function gemUninstall(name, logFn) {
    delete state.gemPackages[name];
    persist();
    renderPackagesUI();
    logOut(logFn, `[gem] Removed ${name}`, 'success');
  }

  async function composerRequire(name, logFn) {
    const clean = String(name || '').trim();
    if (!clean) return false;
    let ver = 'latest';
    try {
      const r = await fetch(`https://repo.packagist.org/p2/${clean}.json`);
      if (r.ok) {
        const d = await r.json();
        const latest = d.packages?.[clean]?.[0];
        if (latest?.version) ver = latest.version;
      }
    } catch {}
    state.composerPackages[clean] = ver;
    persist();
    writeVfsFile('composer.json', JSON.stringify({ name: 'nebulax/app', require: state.composerPackages }, null, 2) + '\n');
    renderPackagesUI();
    logOut(logFn, `[composer] Required ${clean} (${ver}) -> composer.json`, 'success');
    return true;
  }

  function composerRemove(name, logFn) {
    delete state.composerPackages[name];
    persist();
    writeVfsFile('composer.json', JSON.stringify({ name: 'nebulax/app', require: state.composerPackages }, null, 2) + '\n');
    renderPackagesUI();
    logOut(logFn, `[composer] Removed ${name}`, 'success');
  }

  async function nugetInstall(name, logFn) {
    const clean = String(name || '').trim();
    if (!clean) return false;
    let ver = 'latest';
    try {
      const r = await fetch(`https://azuresearch-usnc.nuget.org/query?q=${encodeURIComponent(clean)}&take=1`);
      if (r.ok) {
        const d = await r.json();
        ver = d.data?.[0]?.version || ver;
      }
    } catch {}
    state.nugetPackages[clean] = ver;
    persist();
    const lines = Object.entries(state.nugetPackages).map(([k, v]) => `  <package id="${k}" version="${v}" />`).join('\n');
    writeVfsFile('packages.config', `<?xml version="1.0" encoding="utf-8"?>\n<packages>\n${lines}\n</packages>\n`);
    renderPackagesUI();
    logOut(logFn, `[nuget] Installed ${clean} (${ver}) -> packages.config`, 'success');
    return true;
  }

  function nugetRemove(name, logFn) {
    delete state.nugetPackages[name];
    persist();
    renderPackagesUI();
    logOut(logFn, `[nuget] Removed ${name}`, 'success');
  }

  async function pubAdd(name, logFn) {
    const clean = String(name || '').trim();
    if (!clean) return false;
    let ver = 'latest';
    try {
      const r = await fetch(`https://pub.dev/api/packages/${encodeURIComponent(clean)}`);
      if (r.ok) {
        const d = await r.json();
        ver = d.latest?.version || ver;
      }
    } catch {}
    state.pubPackages[clean] = ver;
    persist();
    const deps = Object.entries(state.pubPackages).map(([k, v]) => `  ${k}: ^${v}`).join('\n');
    writeVfsFile('pubspec.yaml', `name: nebulax_app\nenvironment:\n  sdk: '>=3.0.0 <4.0.0'\ndependencies:\n${deps}\n`);
    renderPackagesUI();
    logOut(logFn, `[pub] Added ${clean} (^${ver}) -> pubspec.yaml`, 'success');
    return true;
  }

  function pubRemove(name, logFn) {
    delete state.pubPackages[name];
    persist();
    renderPackagesUI();
    logOut(logFn, `[pub] Removed ${name}`, 'success');
  }

  async function cdnjsInstall(name, logFn) {
    const clean = String(name || '').trim();
    if (!clean) return false;
    let ver = 'latest';
    let latestUrl = `https://cdnjs.cloudflare.com/ajax/libs/${clean}`;
    try {
      const r = await fetch(`https://api.cdnjs.com/libraries/${encodeURIComponent(clean)}?fields=name,version,latest`);
      if (r.ok) {
        const d = await r.json();
        ver = d.version || ver;
        latestUrl = d.latest || latestUrl;
      }
    } catch {}
    state.cdnjsPackages[clean] = { version: ver, url: latestUrl };
    persist();
    renderPackagesUI();
    logOut(logFn, `[cdnjs] Added ${clean}@${ver} (${latestUrl})`, 'success');
    return true;
  }

  function cdnjsRemove(name, logFn) {
    delete state.cdnjsPackages[name];
    persist();
    renderPackagesUI();
    logOut(logFn, `[cdnjs] Removed ${name}`, 'success');
  }

  // =========================================================================
  // 5. LIVE WORLD REGISTRY SEARCH ACROSS ALL 10 ECOSYSTEMS
  // =========================================================================
  async function searchRegistry(eco, query) {
    const q = (query || '').trim();
    if (!q) return [];

    try {
      if (eco === 'pip') {
        const results = [];
        const exact = await fetchPyPiMeta(q);
        if (exact) {
          results.push({ name: exact.name, version: exact.version, desc: exact.summary || 'PyPI package' });
        }
        const topList = await loadTopPyPiList();
        const low = q.toLowerCase();
        const matches = topList.filter(p => p.toLowerCase().includes(low) && p.toLowerCase() !== low).slice(0, 12);
        for (const m of matches) {
          results.push({ name: m, version: 'PyPI', desc: 'Popular Python package' });
        }
        return results;
      }

      if (eco === 'npm') {
        const r = await fetch(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(q)}&size=15`);
        if (!r.ok) return [];
        const d = await r.json();
        return (d.objects || []).map(o => ({
          name: o.package.name,
          version: o.package.version,
          desc: o.package.description || ''
        }));
      }

      if (eco === 'cargo') {
        const r = await fetch(`https://crates.io/api/v1/crates?q=${encodeURIComponent(q)}&per_page=15`);
        if (!r.ok) return [];
        const d = await r.json();
        return (d.crates || []).map(c => ({
          name: c.name,
          version: c.max_version,
          desc: c.description || ''
        }));
      }

      if (eco === 'go') {
        const r = await fetch(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}+language:go&per_page=12`);
        if (!r.ok) return [];
        const d = await r.json();
        return (d.items || []).map(repo => ({
          name: `github.com/${repo.full_name}`,
          version: 'latest',
          desc: repo.description || ''
        }));
      }

      if (eco === 'maven') {
        const r = await fetch(`https://search.maven.org/solrsearch/select?q=${encodeURIComponent(q)}&rows=15&wt=json`);
        if (!r.ok) return [];
        const d = await r.json();
        return (d.response?.docs || []).map(doc => ({
          name: `${doc.g}:${doc.a}`,
          version: doc.latestVersion || 'latest',
          desc: `Maven (${doc.p || 'jar'})`
        }));
      }

      if (eco === 'gem') {
        const r = await fetch(`https://rubygems.org/api/v1/search.json?query=${encodeURIComponent(q)}`);
        if (!r.ok) return [];
        const d = await r.json();
        return (Array.isArray(d) ? d.slice(0, 15) : []).map(g => ({
          name: g.name,
          version: g.version,
          desc: g.info || ''
        }));
      }

      if (eco === 'composer') {
        const r = await fetch(`https://packagist.org/search.json?q=${encodeURIComponent(q)}&per_page=15`);
        if (!r.ok) return [];
        const d = await r.json();
        return (d.results || []).map(p => ({
          name: p.name,
          version: 'packagist',
          desc: p.description || ''
        }));
      }

      if (eco === 'nuget') {
        const r = await fetch(`https://azuresearch-usnc.nuget.org/query?q=${encodeURIComponent(q)}&take=15`);
        if (!r.ok) return [];
        const d = await r.json();
        return (d.data || []).map(p => ({
          name: p.id,
          version: p.version,
          desc: p.description || ''
        }));
      }

      if (eco === 'pub') {
        const r = await fetch(`https://pub.dev/api/search?q=${encodeURIComponent(q)}`);
        if (!r.ok) return [];
        const d = await r.json();
        return (d.packages || []).slice(0, 15).map(p => ({
          name: p.package,
          version: 'pub.dev',
          desc: 'Dart / Flutter package'
        }));
      }

      if (eco === 'cdnjs') {
        const r = await fetch(`https://api.cdnjs.com/libraries?search=${encodeURIComponent(q)}&fields=version,description&limit=15`);
        if (!r.ok) return [];
        const d = await r.json();
        return (d.results || []).map(lib => ({
          name: lib.name,
          version: lib.version || 'latest',
          desc: lib.description || ''
        }));
      }
    } catch {}
    return [];
  }

  async function installByEco(eco, spec, logFn) {
    if (eco === 'pip') return pipInstall(spec, logFn);
    if (eco === 'npm') return npmInstall(spec, logFn);
    if (eco === 'cargo') return cargoAdd(spec, logFn);
    if (eco === 'go') return goGet(spec, logFn);
    if (eco === 'maven') return mavenAdd(spec, logFn);
    if (eco === 'gem') return gemInstall(spec, logFn);
    if (eco === 'composer') return composerRequire(spec, logFn);
    if (eco === 'nuget') return nugetInstall(spec, logFn);
    if (eco === 'pub') return pubAdd(spec, logFn);
    if (eco === 'cdnjs') return cdnjsInstall(spec, logFn);
  }

  function uninstallByEco(eco, name, logFn) {
    if (eco === 'pip') return pipUninstall(name, logFn);
    if (eco === 'npm') return npmUninstall(name, logFn);
    if (eco === 'cargo') return cargoRemove(name, logFn);
    if (eco === 'go') return goRemove(name, logFn);
    if (eco === 'maven') return mavenRemove(name, logFn);
    if (eco === 'gem') return gemUninstall(name, logFn);
    if (eco === 'composer') return composerRemove(name, logFn);
    if (eco === 'nuget') return nugetRemove(name, logFn);
    if (eco === 'pub') return pubRemove(name, logFn);
    if (eco === 'cdnjs') return cdnjsRemove(name, logFn);
  }

  // =========================================================================
  // 6. BROWSER JS MODULE & IMPORT RESOLVER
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
  // 7. SIDEBAR PACKAGES & VENV UI
  // =========================================================================
  let searchTimer = null;
  let lastSearchResults = [];

  function renderSearchResults(results, eco) {
    const wrap = document.getElementById('pkg-search-results');
    if (!wrap) return;
    if (!results.length) {
      wrap.innerHTML = '';
      wrap.style.display = 'none';
      return;
    }
    wrap.style.display = 'flex';
    wrap.innerHTML = results.map(r => `
      <div class="pkg-search-card">
        <div class="pkg-search-top">
          <span class="pkg-name">${escHtml(r.name)}</span>
          <span class="pkg-ver">${escHtml(r.version || '')}</span>
          <button class="nx-btn-sm accent" onclick="window.NebulaPackages.uiInstall('${escHtml(r.name)}')">Install</button>
        </div>
        ${r.desc ? `<div class="pkg-search-desc">${escHtml(r.desc.slice(0, 95))}</div>` : ''}
      </div>
    `).join('');
  }

  async function uiSearch() {
    const eco = document.getElementById('pkg-eco-select')?.value || 'pip';
    const q = document.getElementById('pkg-name-input')?.value?.trim() || '';
    const wrap = document.getElementById('pkg-search-results');
    if (!q) {
      lastSearchResults = [];
      renderSearchResults([], eco);
      return;
    }
    if (wrap) {
      wrap.style.display = 'flex';
      wrap.innerHTML = `<div class="colab-hint">Searching ${eco} registry for "${escHtml(q)}"...</div>`;
    }
    lastSearchResults = await searchRegistry(eco, q);
    renderSearchResults(lastSearchResults, eco);
  }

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
      const presetsMap = {
        pip: ['numpy', 'pandas', 'matplotlib', 'scipy', 'sympy', 'requests', 'scikit-learn', 'fastapi'],
        npm: ['lodash', 'dayjs', 'axios', 'zod', 'canvas-confetti', 'three', 'marked'],
        cargo: ['serde', 'tokio', 'rand', 'clap', 'reqwest'],
        go: ['github.com/gin-gonic/gin', 'github.com/google/uuid'],
        maven: ['com.google.code.gson:gson', 'org.junit.jupiter:junit-jupiter'],
        gem: ['rails', 'rspec', 'httparty', 'nokogiri'],
        composer: ['guzzlehttp/guzzle', 'monolog/monolog', 'symfony/console'],
        nuget: ['Newtonsoft.Json', 'Serilog', 'Dapper'],
        pub: ['http', 'provider', 'dio', 'intl'],
        cdnjs: ['three.js', 'Chart.js', 'gsap', 'd3', 'tailwindcss']
      };
      const presets = presetsMap[eco] || [];
      quickWrap.innerHTML = presets.map(p =>
        `<button class="agent-chip" onclick="window.NebulaPackages.uiInstall('${p}')">+ ${p}</button>`
      ).join('');
    }

    let items = [];
    if (eco === 'pip') items = Object.entries(getActiveVenvPackages()).map(([name, ver]) => ({ name, ver }));
    else if (eco === 'npm') items = Object.entries(state.npmPackages).map(([name, info]) => ({ name, ver: info.version }));
    else if (eco === 'cargo') items = Object.entries(state.cargoPackages).map(([name, ver]) => ({ name, ver }));
    else if (eco === 'go') items = Object.entries(state.goPackages).map(([name, ver]) => ({ name, ver }));
    else if (eco === 'maven') items = Object.entries(state.mavenPackages).map(([name, ver]) => ({ name, ver }));
    else if (eco === 'gem') items = Object.entries(state.gemPackages).map(([name, ver]) => ({ name, ver }));
    else if (eco === 'composer') items = Object.entries(state.composerPackages).map(([name, ver]) => ({ name, ver }));
    else if (eco === 'nuget') items = Object.entries(state.nugetPackages).map(([name, ver]) => ({ name, ver }));
    else if (eco === 'pub') items = Object.entries(state.pubPackages).map(([name, ver]) => ({ name, ver }));
    else if (eco === 'cdnjs') items = Object.entries(state.cdnjsPackages).map(([name, info]) => ({ name, ver: info.version }));

    if (!items.length) {
      listEl.innerHTML = `<div class="colab-hint">No ${eco} packages installed yet. Search any library above or click a quick-install chip.</div>`;
      return;
    }

    listEl.innerHTML = items.map(it => `
      <div class="pkg-row">
        <span class="pkg-name" title="${escHtml(it.name)}">${escHtml(it.name)}</span>
        <span class="pkg-ver">${escHtml(it.ver || 'latest')}</span>
        <button class="icon-btn-sm" title="Upgrade ${escHtml(it.name)}" onclick="window.NebulaPackages.uiInstall('${escHtml(it.name)}')">&#8593;</button>
        <button class="icon-btn-sm" title="Uninstall ${escHtml(it.name)}" onclick="window.NebulaPackages.uiUninstall('${escHtml(it.name)}')">&times;</button>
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
    await installByEco(eco, raw);
  }

  function uiUninstall(name) {
    const eco = document.getElementById('pkg-eco-select')?.value || 'pip';
    uninstallByEco(eco, name);
  }

  function initUI() {
    document.getElementById('pkg-eco-select')?.addEventListener('change', () => {
      renderPackagesUI();
      if (document.getElementById('pkg-name-input')?.value?.trim()) uiSearch();
    });
    document.getElementById('pkg-venv-select')?.addEventListener('change', (e) => activateVenv(e.target.value));
    const input = document.getElementById('pkg-name-input');
    input?.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(uiSearch, 320);
    });
    input?.addEventListener('keydown', (e) => {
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
    mavenAdd,
    mavenRemove,
    gemInstall,
    gemUninstall,
    composerRequire,
    composerRemove,
    nugetInstall,
    nugetRemove,
    pubAdd,
    pubRemove,
    cdnjsInstall,
    cdnjsRemove,
    searchRegistry,
    installByEco,
    uninstallByEco,
    getNpmCdnMap,
    getAllInstalledImportNames,
    renderPackagesUI,
    uiSearch,
    uiInstall,
    uiUninstall
  };
})();
