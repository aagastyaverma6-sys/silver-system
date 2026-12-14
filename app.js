// NebulaX v3.0 — Core IDE Workbench Controller
(function () {
  const DEFAULT_FILES = [
    {
      id: 1,
      name: 'index.html',
      content: window.starterSnippets?.html || '<h1>NebulaX v3.0 Ready</h1>'
    },
    {
      id: 2,
      name: 'src/app.js',
      content: `// NebulaX v3.0 — JavaScript Starter\nconst greet = (name) => {\n  return \`Welcome to \${name}!\`;\n};\n\nconsole.log(greet('NebulaX v3.0'));\n`
    },
    {
      id: 3,
      name: 'src/styles.css',
      content: `/* NebulaX v3.0 Stylesheet */\n:root {\n  --brand: #58a6ff;\n}\n\nbody {\n  font-family: system-ui, sans-serif;\n}\n`
    },
    {
      id: 4,
      name: 'notebook.ipynb',
      content: JSON.stringify({
        nbformat: 4,
        nbformat_minor: 5,
        metadata: { kernelspec: { display_name: 'Python 3', name: 'python3' } },
        cells: [
          { cell_type: 'markdown', metadata: {}, source: ['# NebulaX v3.0 Cell Notebook\n', 'Run Python or JS cells with **Shift+Enter**, or edit any normal file in **Code** mode!'] },
          { cell_type: 'code', metadata: { language: 'python' }, execution_count: null, outputs: [], source: ['print("Hello from NebulaX v3.0 Cell Mode!")'] }
        ]
      }, null, 2)
    },
    {
      id: 5,
      name: 'README.md',
      content: `# NebulaX v3.0 Workspace\n\n- Press \`Ctrl+Shift+P\` or \`F1\` for Command Palette\n- Press \`Alt+K\` for 55+ Keyboard Shortcuts\n- Press \`F5\` or \`Ctrl+Enter\` to Run & Deploy\n`
    }
  ];

  function safeJsonParse(raw, fallback) {
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
  }

  function loadInitialFiles() {
    const v3 = safeJsonParse(localStorage.getItem('nebula_v3_files'), null);
    if (Array.isArray(v3) && v3.length) return v3;
    const v2 = safeJsonParse(localStorage.getItem('nebula_v2_files'), null);
    if (Array.isArray(v2) && v2.length) return v2;
    return DEFAULT_FILES;
  }

  let __files = loadInitialFiles();
  let __openTabIds = __files.filter(f => !f.isFolder).slice(0, 3).map(f => f.id);
  let __activeId = __openTabIds[0] || __files[0]?.id || null;
  let __dirtyIds = new Set();
  let __collapsedFolders = new Set();
  let __liveAutoReload = true;
  let __autoSaveTimer = null;

  const layoutDefaults = {
    sidebarWidth: 260,
    sidebarVisible: true,
    sidebarView: 'explorer',
    previewWidth: 44,
    previewVisible: false,
    terminalHeight: 210,
    terminalVisible: true,
    bottomTab: 'terminal',
    zenMode: false,
    minimap: true,
    wordWrap: 'on',
    fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
    fontSize: 14,
    fontWeight: '400',
    lineHeight: 0,
    letterSpacing: 0,
    fontLigatures: true,
    tabSize: 2,
    autoSave: true,
    theme: 'nebula-midnight'
  };

  const layoutState = {
    ...layoutDefaults,
    ...(safeJsonParse(localStorage.getItem('nebula_layout_v3'), {}))
  };

  const persistLayout = () => localStorage.setItem('nebula_layout_v3', JSON.stringify(layoutState));
  const persistFiles = () => localStorage.setItem('nebula_v3_files', JSON.stringify(__files));

  const extensionToMode = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
    ts: 'typescript', tsx: 'typescript',
    py: 'python', java: 'java', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', c: 'c', h: 'c',
    cs: 'csharp', rs: 'rust', go: 'go', php: 'php', rb: 'ruby',
    html: 'html', htm: 'html', css: 'css', scss: 'scss', json: 'json', md: 'markdown',
    xml: 'xml', yml: 'yaml', yaml: 'yaml', sh: 'shell', sql: 'sql', txt: 'plaintext'
  };

  const judgeToMonacoMode = {
    html: 'html', 63: 'javascript', 71: 'python', 54: 'cpp', 62: 'java', 51: 'csharp',
    73: 'rust', 60: 'go', 50: 'c', 68: 'php', 72: 'ruby', 74: 'typescript',
    80: 'r', 78: 'sql', 45: 'asm', 47: 'vb', 59: 'fortran'
  };

  // Toast Notifications
  window.showToast = (message, type = 'info') => {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `nx-toast nx-toast-${type}`;
    const iconName = type === 'success' ? 'check' : type === 'error' ? 'x' : 'info';
    toast.innerHTML = `${window.NebulaIcons?.getIcon(iconName, 14) || ''}<span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 220);
    }, 2600);
  };

  function setStatus(text) {
    const el = document.getElementById('status-msg');
    if (el) el.textContent = text;
  }

  // Theme Engine
  function registerMonacoThemes() {
    if (!window.monaco) return;
    monaco.editor.defineTheme('nebula-midnight', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#0b0e14',
        'editor.lineHighlightBackground': '#131926',
        'editorGutter.background': '#0b0e14',
        'editorLineNumber.foreground': '#475569'
      }
    });
    monaco.editor.defineTheme('tokyo-night', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#1a1b26',
        'editor.lineHighlightBackground': '#24283b',
        'editorGutter.background': '#1a1b26'
      }
    });
    monaco.editor.defineTheme('dracula', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#282a36',
        'editor.lineHighlightBackground': '#343746',
        'editorGutter.background': '#282a36'
      }
    });
    monaco.editor.defineTheme('github-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': '#0d1117',
        'editor.lineHighlightBackground': '#161b22',
        'editorGutter.background': '#0d1117'
      }
    });
  }

  window.applyTheme = (themeName) => {
    const valid = ['nebula-midnight', 'tokyo-night', 'dracula', 'github-dark', 'light-pro'];
    const t = valid.includes(themeName) ? themeName : 'nebula-midnight';
    layoutState.theme = t;
    document.documentElement.dataset.theme = t;
    if (window.monaco) {
      monaco.editor.setTheme(t === 'light-pro' ? 'vs' : t);
    }
    const sel = document.getElementById('setting-theme');
    if (sel) sel.value = t;
    const statusTheme = document.getElementById('status-theme');
    if (statusTheme) statusTheme.textContent = t;
    persistLayout();
  };

  // Layout Controls
  function applyLayoutState() {
    const sidebar = document.getElementById('sidebar');
    const sidebarResizer = document.getElementById('sidebar-resizer');
    const preview = document.getElementById('preview-panel');
    const vResizer = document.getElementById('vertical-resizer');
    const bottomPanel = document.getElementById('bottom-panel');
    const hResizer = document.getElementById('horizontal-resizer');

    if (sidebar) {
      sidebar.style.width = `${layoutState.sidebarWidth}px`;
      sidebar.classList.toggle('collapsed', !layoutState.sidebarVisible);
    }
    if (sidebarResizer) sidebarResizer.classList.toggle('collapsed', !layoutState.sidebarVisible);

    if (preview) {
      preview.style.width = `${layoutState.previewWidth}%`;
      preview.classList.toggle('preview-hidden', !layoutState.previewVisible);
    }
    if (vResizer) vResizer.classList.toggle('preview-hidden', !layoutState.previewVisible);

    if (bottomPanel) {
      bottomPanel.style.height = `${layoutState.terminalHeight}px`;
      bottomPanel.classList.toggle('collapsed', !layoutState.terminalVisible);
    }
    if (hResizer) hResizer.classList.toggle('collapsed', !layoutState.terminalVisible);

    document.body.classList.toggle('zen-mode', !!layoutState.zenMode);

    // Sync activity bar
    document.querySelectorAll('.activity-btn[data-view]').forEach(btn => {
      btn.classList.toggle('active', layoutState.sidebarVisible && btn.dataset.view === layoutState.sidebarView);
    });
    document.querySelectorAll('.sidebar-view').forEach(v => {
      v.classList.toggle('active', v.id === `view-${layoutState.sidebarView}`);
    });

    if (window.editor) {
      window.editor.updateOptions({
        minimap: { enabled: !!layoutState.minimap },
        wordWrap: layoutState.wordWrap,
        fontFamily: layoutState.fontFamily || layoutDefaults.fontFamily,
        fontSize: Number(layoutState.fontSize) || 14,
        fontWeight: String(layoutState.fontWeight || '400'),
        lineHeight: Number(layoutState.lineHeight) || 0,
        letterSpacing: Number(layoutState.letterSpacing) || 0,
        fontLigatures: layoutState.fontLigatures !== false,
        tabSize: Number(layoutState.tabSize) || 2
      });
      if (window.monaco?.editor?.remeasureFonts) {
        window.monaco.editor.remeasureFonts();
      }
      window.editor.layout();
    }
  }

  window.switchSidebarView = (viewId) => {
    if (layoutState.sidebarVisible && layoutState.sidebarView === viewId) {
      layoutState.sidebarVisible = false;
    } else {
      layoutState.sidebarVisible = true;
      layoutState.sidebarView = viewId;
    }
    applyLayoutState();
    persistLayout();
    if (viewId === 'search' && layoutState.sidebarVisible) {
      setTimeout(() => document.getElementById('global-search-input')?.focus(), 50);
    }
  };

  window.toggleSidebar = () => {
    layoutState.sidebarVisible = !layoutState.sidebarVisible;
    applyLayoutState();
    persistLayout();
  };

  window.toggleTerminalPanel = () => {
    layoutState.terminalVisible = !layoutState.terminalVisible;
    applyLayoutState();
    persistLayout();
  };

  window.switchBottomTab = (tabName) => {
    if (!layoutState.terminalVisible) {
      layoutState.terminalVisible = true;
      applyLayoutState();
      persistLayout();
    }
    layoutState.bottomTab = tabName;
    document.querySelectorAll('.bottom-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.bottom-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${tabName}`));
  };

  window.togglePreview = (forceOpen) => {
    const next = typeof forceOpen === 'boolean' ? forceOpen : !layoutState.previewVisible;
    layoutState.previewVisible = next;
    applyLayoutState();
    persistLayout();
    if (next && typeof forceOpen !== 'boolean') {
      window.renderHtmlPreview?.(false);
    }
    setStatus(layoutState.previewVisible ? 'Preview opened' : 'Preview hidden');
  };

  window.toggleZenMode = () => {
    layoutState.zenMode = !layoutState.zenMode;
    applyLayoutState();
    persistLayout();
    window.showToast(layoutState.zenMode ? 'Zen Mode enabled (Alt+Z to exit)' : 'Zen Mode disabled', 'info');
  };

  window.toggleMinimap = () => {
    layoutState.minimap = !layoutState.minimap;
    applyLayoutState();
    persistLayout();
    setStatus(layoutState.minimap ? 'Minimap enabled' : 'Minimap disabled');
  };

  window.resetLayout = () => {
    const theme = layoutState.theme;
    Object.assign(layoutState, layoutDefaults, { theme });
    applyLayoutState();
    persistLayout();
    window.showToast('Layout reset to defaults', 'info');
  };

  window.adjustFontSize = (delta, reset = false) => {
    layoutState.fontSize = reset ? 14 : Math.max(10, Math.min(26, layoutState.fontSize + delta));
    applyLayoutState();
    persistLayout();
    const sel = document.getElementById('setting-fontsize');
    if (sel) sel.value = layoutState.fontSize;
    setStatus(`Font size: ${layoutState.fontSize}px`);
  };

  // Resizers
  function initResizers() {
    const sbRes = document.getElementById('sidebar-resizer');
    const vRes = document.getElementById('vertical-resizer');
    const hRes = document.getElementById('horizontal-resizer');
    const editorRow = document.querySelector('.editor-container');

    if (sbRes) {
      sbRes.onmousedown = (e) => {
        e.preventDefault();
        sbRes.classList.add('active');
        document.body.classList.add('is-resizing');
        const onMove = (ev) => {
          layoutState.sidebarWidth = Math.max(180, Math.min(480, ev.clientX - 48));
          applyLayoutState();
        };
        const onUp = () => {
          sbRes.classList.remove('active');
          document.body.classList.remove('is-resizing');
          persistLayout();
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      };
    }

    if (vRes && editorRow) {
      vRes.onmousedown = (e) => {
        e.preventDefault();
        vRes.classList.add('active');
        document.body.classList.add('is-resizing');
        const rect = editorRow.getBoundingClientRect();
        const onMove = (ev) => {
          const pct = ((rect.right - ev.clientX) / rect.width) * 100;
          layoutState.previewWidth = Math.max(22, Math.min(68, pct));
          applyLayoutState();
        };
        const onUp = () => {
          vRes.classList.remove('active');
          document.body.classList.remove('is-resizing');
          persistLayout();
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      };
    }

    if (hRes) {
      hRes.onmousedown = (e) => {
        e.preventDefault();
        hRes.classList.add('active');
        document.body.classList.add('is-resizing');
        const onMove = (ev) => {
          const h = window.innerHeight - ev.clientY - 24;
          layoutState.terminalHeight = Math.max(110, Math.min(480, h));
          applyLayoutState();
        };
        const onUp = () => {
          hRes.classList.remove('active');
          document.body.classList.remove('is-resizing');
          persistLayout();
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      };
    }
  }

  // File & VFS Operations
  const getActiveFile = () => __files.find(x => x.id === __activeId && !x.isFolder);
  const getModeForFile = (name) => extensionToMode[(name.split('.').pop() || '').toLowerCase()] || 'plaintext';

  function saveActiveToMemory() {
    const f = getActiveFile();
    if (f && window.editor) {
      f.content = window.editor.getValue();
    }
  }

  window.saveWorkspace = () => {
    saveActiveToMemory();
    __dirtyIds.clear();
    persistFiles();
    renderTabs();
    setStatus('Workspace saved');
    window.showToast('Workspace saved', 'success');
  };

  function openFileById(id) {
    const f = __files.find(x => x.id === id && !x.isFolder);
    if (!f) return;
    saveActiveToMemory();
    if (!__openTabIds.includes(id)) __openTabIds.push(id);
    __activeId = id;
    loadActiveToEditor();
    renderTabs();
    renderExplorer();
    updateBreadcrumbs();
  }

  window.closeActiveTab = () => {
    if (!__activeId) return;
    closeTabById(__activeId);
  };

  function closeTabById(id) {
    const idx = __openTabIds.indexOf(id);
    if (idx === -1) return;
    saveActiveToMemory();
    __openTabIds.splice(idx, 1);
    if (__activeId === id) {
      __activeId = __openTabIds[Math.max(0, idx - 1)] || null;
      loadActiveToEditor();
    }
    renderTabs();
    renderExplorer();
    updateBreadcrumbs();
  }

  window.cycleTab = (dir) => {
    if (__openTabIds.length < 2) return;
    const idx = __openTabIds.indexOf(__activeId);
    const next = (__openTabIds.length + idx + dir) % __openTabIds.length;
    openFileById(__openTabIds[next]);
  };

  window.getActiveFileName = () => getActiveFile()?.name || '';
  window.openFileAndJump = (fileName, line = 1, col = 1) => {
    const f = __files.find(x => !x.isFolder && x.name === fileName);
    if (!f) return false;
    openFileById(f.id);
    setTimeout(() => {
      if (window.editor) {
        window.editor.revealLineInCenter(line);
        window.editor.setPosition({ lineNumber: line, column: col });
        window.editor.focus();
      }
    }, 30);
    return true;
  };

  function resolveLangFromExt(ext) {
    if (!ext) return null;
    if (window.NEBULA_LANGS) {
      for (const [key, info] of Object.entries(window.NEBULA_LANGS)) {
        if (info.exts && info.exts.includes(ext)) return key;
      }
    }
    const fallback = { html: 'html', htm: 'html', md: 'md', py: 'python', ipynb: 'python', js: 'javascript', ts: 'typescript', cpp: 'cpp', c: 'c', java: 'java', rs: 'rust', go: 'go', cs: 'csharp', php: 'php', rb: 'ruby', r: 'r', sql: 'sql' };
    return fallback[ext] || null;
  }

  function loadActiveToEditor() {
    if (!window.editor) return;
    const f = getActiveFile();
    if (!f) {
      window.editor.setValue('// No file open. Select or create a file in the Explorer.');
      monaco.editor.setModelLanguage(window.editor.getModel(), 'plaintext');
      return;
    }
    window.editor.setValue(f.content || '');
    const mode = getModeForFile(f.name);
    monaco.editor.setModelLanguage(window.editor.getModel(), mode);
    const statusLang = document.getElementById('status-lang');
    if (statusLang) statusLang.textContent = mode.toUpperCase();

    const ext = (f.name.split('.').pop() || '').toLowerCase();
    const langSel = document.getElementById('lang-select');
    const resolved = resolveLangFromExt(ext);
    if (langSel && resolved) {
      langSel.value = resolved;
    }

    window.NebulaNotebook?.onFileLoaded(f.name, f.content || '');
    window.NebulaProblems?.scanWorkspaceProblems?.();
    setStatus(`Opened ${f.name}`);
  }

  function updateBreadcrumbs() {
    const bc = document.getElementById('breadcrumbs');
    if (!bc) return;
    const f = getActiveFile();
    if (!f) {
      bc.innerHTML = `<span class="bc-item">workspace</span>`;
      return;
    }
    const parts = f.name.split('/');
    bc.innerHTML = `<span class="bc-item">workspace</span>` + parts.map((p, i) => {
      const isLast = i === parts.length - 1;
      const icon = isLast ? window.NebulaIcons.getFileIcon(p, 13) : window.NebulaIcons.getIcon('folder', 13);
      return `<span class="bc-sep">/</span><span class="bc-item ${isLast ? 'active' : ''}">${icon}<span>${p}</span></span>`;
    }).join('');
  }

  function renderTabs() {
    const wrap = document.getElementById('file-tabs');
    if (!wrap) return;
    wrap.innerHTML = '';
    __openTabIds.forEach(id => {
      const f = __files.find(x => x.id === id);
      if (!f) return;
      const el = document.createElement('div');
      el.className = `file-tab ${f.id === __activeId ? 'active' : ''}`;
      const baseName = f.name.split('/').pop();
      const dirty = __dirtyIds.has(f.id) ? '<span class="tab-dirty">●</span>' : '';
      el.innerHTML = `
        ${window.NebulaIcons.getFileIcon(f.name, 14)}
        <span class="tab-name" title="${f.name}">${baseName}</span>
        ${dirty}
        <button class="tab-close" title="Close (Alt+W)">${window.NebulaIcons.getIcon('x', 12)}</button>
      `;
      el.onclick = (e) => {
        if (e.target.closest('.tab-close')) {
          e.stopPropagation();
          closeTabById(f.id);
          return;
        }
        openFileById(f.id);
      };
      el.onauxclick = (e) => {
        if (e.button === 1) { e.preventDefault(); closeTabById(f.id); }
      };
      wrap.appendChild(el);
    });
  }

  // Hierarchical Explorer Tree
  function renderExplorer() {
    const treeEl = document.getElementById('file-tree');
    if (!treeEl) return;

    const root = { dirs: {}, files: [] };
    __files.forEach(f => {
      const parts = f.name.split('/').filter(Boolean);
      let node = root;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;
        if (isLast && !f.isFolder) {
          node.files.push({ name: part, file: f });
        } else {
          const fullPath = parts.slice(0, i + 1).join('/');
          if (!node.dirs[part]) node.dirs[part] = { path: fullPath, dirs: {}, files: [] };
          node = node.dirs[part];
        }
      }
    });

    function buildHtml(node, depth = 0) {
      let html = '';
      const dirKeys = Object.keys(node.dirs).sort();
      for (const dk of dirKeys) {
        const d = node.dirs[dk];
        const collapsed = __collapsedFolders.has(d.path);
        const chev = window.NebulaIcons.getIcon(collapsed ? 'chevronRight' : 'chevronDown', 13);
        const fld = window.NebulaIcons.getIcon('folder', 14, '', '#e2b86b');
        html += `
          <div class="tree-row tree-folder" style="padding-left:${10 + depth * 14}px" data-folder="${d.path}">
            ${chev}${fld}<span class="tree-label">${dk}</span>
          </div>
        `;
        if (!collapsed) html += buildHtml(d, depth + 1);
      }

      const sortedFiles = [...node.files].sort((a, b) => a.name.localeCompare(b.name));
      for (const item of sortedFiles) {
        const f = item.file;
        const active = f.id === __activeId ? 'active' : '';
        html += `
          <div class="tree-row tree-file ${active}" style="padding-left:${24 + depth * 14}px" data-id="${f.id}">
            ${window.NebulaIcons.getFileIcon(f.name, 14)}
            <span class="tree-label">${item.name}</span>
            <span class="tree-actions">
              <button class="tree-act-btn" data-act="rename" data-id="${f.id}" title="Rename (F2)">${window.NebulaIcons.getIcon('edit', 12)}</button>
              <button class="tree-act-btn" data-act="delete" data-id="${f.id}" title="Delete">${window.NebulaIcons.getIcon('trash', 12)}</button>
            </span>
          </div>
        `;
      }
      return html;
    }

    treeEl.innerHTML = buildHtml(root) || '<div class="nx-empty-state">Empty workspace</div>';

    treeEl.querySelectorAll('.tree-folder').forEach(el => {
      el.onclick = () => {
        const p = el.dataset.folder;
        if (__collapsedFolders.has(p)) __collapsedFolders.delete(p);
        else __collapsedFolders.add(p);
        renderExplorer();
      };
    });

    treeEl.querySelectorAll('.tree-file').forEach(el => {
      el.onclick = (e) => {
        const actBtn = e.target.closest('.tree-act-btn');
        const id = Number(el.dataset.id);
        if (actBtn) {
          e.stopPropagation();
          if (actBtn.dataset.act === 'rename') renameFileById(id);
          if (actBtn.dataset.act === 'delete') deleteFileById(id);
          return;
        }
        openFileById(id);
      };
    });
  }

  // File CRUD Prompts
  window.createNewFilePrompt = () => {
    const name = prompt('New file path (e.g. src/utils.js):');
    if (!name || !name.trim()) return;
    const clean = name.trim().replace(/^\/+/, '');
    if (__files.some(f => f.name === clean && !f.isFolder)) {
      window.showToast('File already exists', 'error');
      return;
    }
    const id = Date.now();
    __files.push({ id, name: clean, content: '' });
    persistFiles();
    openFileById(id);
    window.showToast(`Created ${clean}`, 'success');
  };

  window.createNewFolderPrompt = () => {
    const name = prompt('New folder path (e.g. components):');
    if (!name || !name.trim()) return;
    const clean = name.trim().replace(/^\/+|\/+$/g, '');
    window.vfsCreateFolder(clean);
    window.showToast(`Created folder ${clean}/`, 'success');
  };

  function renameFileById(id) {
    const f = __files.find(x => x.id === id);
    if (!f) return;
    const next = prompt('Rename file:', f.name);
    if (!next || !next.trim()) return;
    f.name = next.trim().replace(/^\/+/, '');
    persistFiles();
    renderTabs();
    renderExplorer();
    updateBreadcrumbs();
    if (f.id === __activeId) loadActiveToEditor();
  }

  window.renameActiveFilePrompt = () => {
    if (__activeId) renameFileById(__activeId);
  };

  function deleteFileById(id) {
    const nonFolders = __files.filter(f => !f.isFolder);
    if (nonFolders.length <= 1) {
      window.showToast('Keep at least one file in workspace', 'error');
      return;
    }
    const f = __files.find(x => x.id === id);
    if (!f || !confirm(`Delete ${f.name}?`)) return;
    __files = __files.filter(x => x.id !== id);
    persistFiles();
    closeTabById(id);
    renderExplorer();
    window.showToast(`Deleted ${f.name}`, 'info');
  }

  window.deleteActiveFilePrompt = () => {
    if (__activeId) deleteFileById(__activeId);
  };

  // VFS API for Terminal
  window.getWorkspaceFiles = () => __files;
  window.vfsCreateFolder = (rel) => {
    if (!__files.some(f => f.name === rel)) {
      __files.push({ id: Date.now(), name: rel, isFolder: true, content: '' });
      persistFiles();
      renderExplorer();
    }
  };
  window.vfsTouchFile = (rel) => {
    const existing = __files.find(f => f.name === rel && !f.isFolder);
    if (existing) return existing;
    const f = { id: Date.now(), name: rel, content: '' };
    __files.push(f);
    persistFiles();
    renderExplorer();
    return f;
  };
  window.vfsWriteFile = (rel, content) => {
    let f = __files.find(x => x.name === rel && !x.isFolder);
    if (!f) {
      f = { id: Date.now(), name: rel, content };
      __files.push(f);
    } else {
      f.content = content;
      if (f.id === __activeId && window.editor) window.editor.setValue(content);
    }
    persistFiles();
    renderExplorer();
    renderTabs();
  };
  window.vfsDeletePath = (rel) => {
    const idx = __files.findIndex(f => f.name === rel);
    if (idx === -1) return false;
    const id = __files[idx].id;
    __files.splice(idx, 1);
    persistFiles();
    closeTabById(id);
    renderExplorer();
    return true;
  };
  window.vfsRenamePath = (src, dst) => {
    const f = __files.find(x => x.name === src);
    if (!f) return false;
    f.name = dst;
    persistFiles();
    renderExplorer();
    renderTabs();
    updateBreadcrumbs();
    return true;
  };
  window.vfsOpenFile = (rel) => {
    const f = __files.find(x => x.name === rel && !x.isFolder);
    if (!f) return false;
    openFileById(f.id);
    return true;
  };

  // Global Search
  function runGlobalSearch(query) {
    const out = document.getElementById('global-search-results');
    if (!out) return;
    const q = query.trim().toLowerCase();
    if (!q) {
      out.innerHTML = '<div class="nx-empty-state">Type to search across all workspace files</div>';
      return;
    }
    saveActiveToMemory();
    const matches = [];
    __files.filter(f => !f.isFolder).forEach(f => {
      const lines = (f.content || '').split('\n');
      lines.forEach((line, i) => {
        if (line.toLowerCase().includes(q)) {
          matches.push({ file: f, lineNum: i + 1, line: line.trim() });
        }
      });
    });

    if (!matches.length) {
      out.innerHTML = `<div class="nx-empty-state">No matches for "${query}"</div>`;
      return;
    }

    out.innerHTML = matches.slice(0, 80).map(m => `
      <div class="search-hit" data-id="${m.file.id}" data-line="${m.lineNum}">
        <div class="search-hit-file">${window.NebulaIcons.getFileIcon(m.file.name, 13)}<span>${m.file.name}:${m.lineNum}</span></div>
        <div class="search-hit-line">${m.line.replace(/</g, '&lt;').slice(0, 90)}</div>
      </div>
    `).join('');

    out.querySelectorAll('.search-hit').forEach(el => {
      el.onclick = () => {
        openFileById(Number(el.dataset.id));
        const ln = Number(el.dataset.line);
        if (window.editor) {
          window.editor.revealLineInCenter(ln);
          window.editor.setPosition({ lineNumber: ln, column: 1 });
          window.editor.focus();
        }
      };
    });
  }

  // Power Tools with Proper Icons & Shortcut Badges
  const getSelectionText = () => window.editor?.getModel()?.getValueInRange(window.editor.getSelection()) || '';
  const replaceSelection = (text) => window.editor?.executeEdits('tool-edit', [{ range: window.editor.getSelection(), text, forceMoveMarkers: true }]);
  const replaceDocument = (text) => window.editor?.setValue(text);

  const toolDefs = [
    { id: 'format-document', name: 'Format Document', cat: 'Editor', icon: 'format', shortcutId: 'format-doc', run: () => window.editor?.getAction('editor.action.formatDocument')?.run() },
    { id: 'sort-lines', name: 'Sort Selected Lines', cat: 'Editor', icon: 'sort', shortcutId: 'sort-lines', run: () => replaceSelection(getSelectionText().split('\n').sort().join('\n')) },
    { id: 'uppercase', name: 'Uppercase Selection', cat: 'Transform', icon: 'type', shortcutId: 'uppercase', run: () => replaceSelection(getSelectionText().toUpperCase()) },
    { id: 'lowercase', name: 'Lowercase Selection', cat: 'Transform', icon: 'type', shortcutId: 'lowercase', run: () => replaceSelection(getSelectionText().toLowerCase()) },
    { id: 'trim-trailing', name: 'Trim Trailing Spaces', cat: 'Editor', icon: 'zap', shortcutId: 'trim-trailing', run: () => replaceDocument(window.editor.getValue().replace(/[ \t]+$/gm, '')) },
    { id: 'duplicate-line', name: 'Duplicate Current Line', cat: 'Editor', icon: 'copy', shortcutId: 'dup-line', run: () => window.editor?.getAction('editor.action.copyLinesDownAction')?.run() },
    { id: 'toggle-comment', name: 'Toggle Line Comment', cat: 'Editor', icon: 'comment', shortcutId: 'toggle-comment', run: () => window.editor?.getAction('editor.action.commentLine')?.run() },
    { id: 'word-wrap', name: 'Toggle Word Wrap', cat: 'Editor', icon: 'wrap', shortcutId: 'toggle-wrap', run: () => window.editor?.getAction('editor.action.toggleWordWrap')?.run() },
    { id: 'json-prettify', name: 'Prettify JSON Selection', cat: 'Transform', icon: 'braces', shortcutId: 'prettify-json', run: () => { try { replaceSelection(JSON.stringify(JSON.parse(getSelectionText()), null, 2)); } catch { window.showToast('Invalid JSON selection', 'error'); } } },
    { id: 'json-minify', name: 'Minify JSON Selection', cat: 'Transform', icon: 'braces', run: () => { try { replaceSelection(JSON.stringify(JSON.parse(getSelectionText()))); } catch { window.showToast('Invalid JSON selection', 'error'); } } },
    { id: 'html-minify-lite', name: 'Minify HTML (Lite)', cat: 'Transform', icon: 'code', run: () => replaceDocument(window.editor.getValue().replace(/>\s+</g, '><').trim()) },
    { id: 'timestamp-now', name: 'Insert ISO Timestamp', cat: 'Snippets', icon: 'clock', run: () => replaceSelection(new Date().toISOString()) },
    { id: 'insert-console-log', name: 'Insert Console Log', cat: 'Snippets', icon: 'terminal', run: () => replaceSelection('console.log("debug:", value);') },
    { id: 'insert-fetch-template', name: 'Insert Fetch API Template', cat: 'Snippets', icon: 'send', run: () => replaceSelection('fetch("/api")\n  .then(r => r.json())\n  .then(console.log)\n  .catch(console.error);') },
    { id: 'insert-react-component', name: 'Insert React Component', cat: 'Snippets', icon: 'layers', run: () => replaceSelection('export default function Component() {\n  return <div>Hello NebulaX v3</div>;\n}') },
    { id: 'insert-node-server', name: 'Insert Node HTTP Server', cat: 'Snippets', icon: 'cpu', run: () => replaceSelection('const http = require("http");\nhttp.createServer((req, res) => res.end("ok")).listen(3000);') },
    { id: 'insert-python-main', name: 'Insert Python Main Guard', cat: 'Snippets', icon: 'code', run: () => replaceSelection('def main():\n    print("NebulaX v3")\n\nif __name__ == "__main__":\n    main()') },
    { id: 'insert-todo', name: 'Insert TODO Comment', cat: 'Snippets', icon: 'hash', run: () => replaceSelection('// TODO: implement') },
    { id: 'insert-fixme', name: 'Insert FIXME Comment', cat: 'Snippets', icon: 'bug', run: () => replaceSelection('// FIXME: edge cases') },
    { id: 'ai-fix', name: 'AI Fix Ghost', cat: 'AI', icon: 'sparkles', shortcutId: 'ai-fix', run: () => window.fixCodeWithAI?.() },
    { id: 'ai-explain', name: 'AI Explain Selection', cat: 'AI', icon: 'ai', shortcutId: 'ai-explain', run: () => window.runAITransform('Explain this code concisely:', false) },
    { id: 'ai-optimize', name: 'AI Optimize Code', cat: 'AI', icon: 'zap', shortcutId: 'ai-optimize', run: () => window.runAITransform('Optimize this code for performance & clarity. Return code only:', true) },
    { id: 'ai-docstrings', name: 'AI Add Doc Comments', cat: 'AI', icon: 'book', run: () => window.runAITransform('Add concise doc comments. Return code only:', true) },
    { id: 'ai-security', name: 'AI Security Audit', cat: 'AI', icon: 'shield', run: () => window.runAITransform('Audit this code for security risks with severity:', false) },
    { id: 'ai-refactor', name: 'AI Refactor Architecture', cat: 'AI', icon: 'layers', run: () => window.runAITransform('Refactor this code cleanly. Return code only:', true) },
    { id: 'ai-tests', name: 'AI Generate Unit Tests', cat: 'AI', icon: 'bug', shortcutId: 'ai-tests', run: () => window.generateTestsWithAI?.() },
    { id: 'ai-summary', name: 'AI Summarize File', cat: 'AI', icon: 'info', shortcutId: 'ai-summary', run: () => window.summarizeCodeWithAI?.() },
    { id: 'line-stats', name: 'Show Line & Word Stats', cat: 'Workspace', icon: 'barChart', run: () => { const v = window.editor.getValue(); printTerminal(`[STATS] Lines: ${v.split('\n').length}, Words: ${v.trim().split(/\s+/).filter(Boolean).length}, Chars: ${v.length}`, 'info'); } },
    { id: 'export-active-file', name: 'Export Active File', cat: 'Workspace', icon: 'download', shortcutId: 'export-file', run: () => { const f = getActiveFile(); if (!f) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([window.editor.getValue()], { type: 'text/plain' })); a.download = f.name.split('/').pop(); a.click(); window.showToast(`Exported ${f.name}`, 'success'); } },
    { id: 'duplicate-active-file', name: 'Duplicate Active File', cat: 'Workspace', icon: 'copy', shortcutId: 'duplicate-file', run: () => { const f = getActiveFile(); if (!f) return; const dot = f.name.lastIndexOf('.'); const copyName = dot > 0 ? `${f.name.slice(0, dot)}.copy${f.name.slice(dot)}` : `${f.name}.copy`; const clone = { id: Date.now(), name: copyName, content: window.editor.getValue() }; __files.push(clone); persistFiles(); openFileById(clone.id); renderExplorer(); } },
    { id: 'toggle-preview-pane', name: 'Toggle Live Preview', cat: 'View', icon: 'preview', shortcutId: 'toggle-preview', run: () => window.togglePreview() },
    { id: 'zen-mode', name: 'Toggle Zen Mode', cat: 'View', icon: 'zen', shortcutId: 'zen-mode', run: () => window.toggleZenMode() },
    { id: 'toggle-minimap', name: 'Toggle Minimap', cat: 'View', icon: 'minimap', shortcutId: 'toggle-minimap', run: () => window.toggleMinimap() },
    { id: 'reset-layout', name: 'Reset IDE Layout', cat: 'View', icon: 'reset', shortcutId: 'reset-layout', run: () => window.resetLayout() },
    { id: 'open-settings', name: 'Open Settings & Themes', cat: 'View', icon: 'settings', shortcutId: 'settings-modal', run: () => window.openSettingsModal() },
    { id: 'open-shortcuts', name: 'Keyboard Shortcuts Reference', cat: 'View', icon: 'keyboard', shortcutId: 'shortcuts-modal', run: () => window.openShortcutsModal() },
    { id: 'new-terminal', name: 'New Terminal Session', cat: 'View', icon: 'terminal', shortcutId: 'term-new', run: () => window.newTerminalSession?.() }
  ];

  window.runToolById = (id) => {
    const t = toolDefs.find(x => x.id === id);
    if (!t) return;
    t.run();
    setStatus(`Ran: ${t.name}`);
  };

  function renderSidebarTools(query = '') {
    const wrap = document.getElementById('sidebar-tools-list');
    if (!wrap) return;
    const q = query.toLowerCase().trim();
    const filtered = toolDefs.filter(t => t.name.toLowerCase().includes(q) || t.cat.toLowerCase().includes(q));
    wrap.innerHTML = filtered.map(t => {
      const sc = t.shortcutId ? window.NebulaShortcuts?.getById(t.shortcutId) : null;
      return `
        <button class="sidebar-tool-btn" onclick="window.runToolById('${t.id}')">
          <span class="st-left">${window.NebulaIcons.getIcon(t.icon, 15)}<span>${t.name}</span></span>
          ${sc ? `<span class="st-kbd">${sc.keys}</span>` : `<span class="st-cat">${t.cat}</span>`}
        </button>
      `;
    }).join('');
  }

  // Command Palette (Unified > Commands + File Quick Open)
  function renderPalette(raw = '') {
    const list = document.getElementById('palette-list');
    if (!list) return;
    const isCmdMode = raw.startsWith('>') || raw.trim() === '';
    const q = raw.replace(/^>\s*/, '').toLowerCase().trim();
    list.innerHTML = '';

    if (raw.startsWith('>') || !raw.trim()) {
      const items = toolDefs.filter(t => t.name.toLowerCase().includes(q) || t.cat.toLowerCase().includes(q));
      items.forEach(t => {
        const sc = t.shortcutId ? window.NebulaShortcuts?.getById(t.shortcutId) : null;
        const btn = document.createElement('button');
        btn.className = 'palette-item';
        btn.innerHTML = `
          <span class="pi-left">${window.NebulaIcons.getIcon(t.icon, 15)}<span>${t.name}</span><span class="pi-cat">${t.cat}</span></span>
          ${sc ? `<span class="pi-kbd">${window.NebulaShortcuts.formatKeysHtml(sc.keys)}</span>` : ''}
        `;
        btn.onclick = () => { runToolById(t.id); window.closeAllModals(); };
        list.appendChild(btn);
      });
    } else {
      const files = __files.filter(f => !f.isFolder && f.name.toLowerCase().includes(q));
      files.forEach(f => {
        const btn = document.createElement('button');
        btn.className = 'palette-item';
        btn.innerHTML = `<span class="pi-left">${window.NebulaIcons.getFileIcon(f.name, 15)}<span>${f.name}</span></span><span class="pi-cat">File</span>`;
        btn.onclick = () => { openFileById(f.id); window.closeAllModals(); };
        list.appendChild(btn);
      });
    }
  }

  window.openCommandPalette = (prefix = '>') => {
    window.closeAllModals();
    const overlay = document.getElementById('palette-overlay');
    const input = document.getElementById('palette-input');
    if (!overlay || !input) return;
    overlay.style.display = 'flex';
    input.value = prefix;
    renderPalette(prefix);
    input.focus();
  };

  window.openShortcutsModal = () => {
    window.closeAllModals();
    const overlay = document.getElementById('shortcuts-overlay');
    if (!overlay) return;
    overlay.style.display = 'flex';
    window.NebulaShortcuts?.renderShortcutsModal('');
    document.getElementById('shortcuts-search')?.focus();
  };

  window.openSettingsModal = () => {
    window.closeAllModals();
    const overlay = document.getElementById('settings-overlay');
    if (!overlay) return;
    overlay.style.display = 'flex';
    document.getElementById('setting-theme').value = layoutState.theme;
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };

    setVal('setting-fontfamily', layoutState.fontFamily || layoutDefaults.fontFamily);
    setVal('setting-fontsize', layoutState.fontSize);
    setVal('setting-fontweight', String(layoutState.fontWeight || '400'));
    setVal('setting-lineheight', layoutState.lineHeight || 0);
    setVal('setting-letterspacing', layoutState.letterSpacing || 0);
    setChk('setting-ligatures', layoutState.fontLigatures !== false);
    setVal('setting-tabsize', String(layoutState.tabSize || 2));

    setChk('setting-wrap', layoutState.wordWrap === 'on');
    setChk('setting-minimap', layoutState.minimap);
    setChk('setting-autosave', layoutState.autoSave);

    const is = window.NebulaIntelliSense?.getSettings?.() || {};
    setChk('setting-is-autocomplete', is.autocomplete);
    setChk('setting-is-inline', is.inlineSuggest);
    setChk('setting-is-ai-inline', is.aiInline);
    setChk('setting-is-autoimport', is.autoImport);
    setChk('setting-is-quick', is.quickSuggestions);
    setChk('setting-is-params', is.parameterHints);
    setChk('setting-is-hover', is.hoverDocs);
    setChk('setting-is-snippets', is.snippets);
    setChk('setting-is-tab', is.tabCompletion);
    setChk('setting-is-vfs', is.vfsSymbols);
    setChk('setting-is-autoclose', is.autoClose);
    setChk('setting-is-linked', is.linkedEditing);
    setChk('setting-is-brackets', is.bracketColors);
    setChk('setting-is-guides', is.indentGuides);
    setChk('setting-is-format', is.formatOnPaste);
    setChk('setting-is-inlay', is.inlayHints);

    setVal('setting-runner', localStorage.getItem('nebula_runner_engine') || 'auto');
    setChk('setting-pyodide', window.NebulaColab?.isPyodideActive?.());
  };

  window.closeAllModals = () => {
    document.querySelectorAll('.modal-overlay').forEach(m => (m.style.display = 'none'));
    if (document.getElementById('ghost-ui')?.style.display === 'flex') {
      window.discardGhostCode?.();
    }
  };

  function hydrateIcons() {
    document.querySelectorAll('[data-icon]').forEach(el => {
      const name = el.dataset.icon;
      const size = Number(el.dataset.size || 16);
      el.innerHTML = window.NebulaIcons.getIcon(name, size) + (el.dataset.label ? `<span>${el.dataset.label}</span>` : '');
    });
  }

  function initWorkbench() {
    hydrateIcons();
    window.applyTheme(layoutState.theme);
    initResizers();
    renderExplorer();
    renderTabs();
    renderSidebarTools();

    // Wire inputs
    document.getElementById('palette-input')?.addEventListener('input', (e) => renderPalette(e.target.value));
    document.getElementById('tool-search')?.addEventListener('input', (e) => renderSidebarTools(e.target.value));
    document.getElementById('global-search-input')?.addEventListener('input', (e) => runGlobalSearch(e.target.value));
    document.getElementById('shortcuts-search')?.addEventListener('input', (e) => window.NebulaShortcuts?.renderShortcutsModal(e.target.value));

    // Upload local files
    document.getElementById('upload-file-input')?.addEventListener('change', (e) => {
      Array.from(e.target.files || []).forEach(file => {
        const reader = new FileReader();
        reader.onload = () => {
          window.vfsWriteFile(file.name, String(reader.result || ''));
          window.showToast(`Imported ${file.name}`, 'success');
        };
        reader.readAsText(file);
      });
      e.target.value = '';
    });

    // Settings bindings
    document.getElementById('setting-theme')?.addEventListener('change', (e) => window.applyTheme(e.target.value));
    document.getElementById('setting-fontfamily')?.addEventListener('change', (e) => {
      layoutState.fontFamily = e.target.value;
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-fontsize')?.addEventListener('change', (e) => {
      layoutState.fontSize = Math.max(10, Math.min(28, Number(e.target.value) || 14));
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-fontweight')?.addEventListener('change', (e) => {
      layoutState.fontWeight = e.target.value;
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-lineheight')?.addEventListener('change', (e) => {
      layoutState.lineHeight = Math.max(0, Math.min(48, Number(e.target.value) || 0));
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-letterspacing')?.addEventListener('change', (e) => {
      layoutState.letterSpacing = Number(e.target.value) || 0;
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-ligatures')?.addEventListener('change', (e) => {
      layoutState.fontLigatures = e.target.checked;
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-tabsize')?.addEventListener('change', (e) => {
      layoutState.tabSize = Number(e.target.value) || 2;
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-wrap')?.addEventListener('change', (e) => {
      layoutState.wordWrap = e.target.checked ? 'on' : 'off';
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-minimap')?.addEventListener('change', (e) => {
      layoutState.minimap = e.target.checked;
      applyLayoutState();
      persistLayout();
    });
    document.getElementById('setting-autosave')?.addEventListener('change', (e) => {
      layoutState.autoSave = e.target.checked;
      persistLayout();
    });

    const isBindings = {
      'setting-is-autocomplete': 'autocomplete',
      'setting-is-inline': 'inlineSuggest',
      'setting-is-ai-inline': 'aiInline',
      'setting-is-autoimport': 'autoImport',
      'setting-is-quick': 'quickSuggestions',
      'setting-is-params': 'parameterHints',
      'setting-is-hover': 'hoverDocs',
      'setting-is-snippets': 'snippets',
      'setting-is-tab': 'tabCompletion',
      'setting-is-vfs': 'vfsSymbols',
      'setting-is-autoclose': 'autoClose',
      'setting-is-linked': 'linkedEditing',
      'setting-is-brackets': 'bracketColors',
      'setting-is-guides': 'indentGuides',
      'setting-is-format': 'formatOnPaste',
      'setting-is-inlay': 'inlayHints'
    };
    Object.entries(isBindings).forEach(([elId, key]) => {
      document.getElementById(elId)?.addEventListener('change', (e) => {
        window.NebulaIntelliSense?.setSetting(key, e.target.checked);
      });
    });

    document.getElementById('setting-runner')?.addEventListener('change', (e) => {
      localStorage.setItem('nebula_runner_engine', e.target.value);
      window.showToast(`Code Runner Engine: ${e.target.options[e.target.selectedIndex]?.text || e.target.value}`, 'info');
    });
    document.getElementById('setting-pyodide')?.addEventListener('change', (e) => {
      window.setBrowserPython?.(e.target.checked);
    });

    // Auto-reload preview toggle
    document.getElementById('btn-autoreload')?.addEventListener('click', (e) => {
      __liveAutoReload = !__liveAutoReload;
      e.currentTarget.classList.toggle('active', __liveAutoReload);
      window.showToast(__liveAutoReload ? 'Live Auto-Reload ON' : 'Live Auto-Reload OFF', 'info');
    });

    // Language selector
    document.getElementById('lang-select')?.addEventListener('change', (e) => {
      const val = e.target.value;
      const info = window.NEBULA_LANGS?.[val];
      const mode = info?.monaco || judgeToMonacoMode[val] || 'plaintext';
      const snippet = info?.snippet || window.starterSnippets?.[val];
      if (window.editor?.getModel()) {
        monaco.editor.setModelLanguage(window.editor.getModel(), mode);
        if (snippet) window.editor.setValue(snippet);
      }
      setStatus(`Runtime: ${info?.label || val} | Mode: ${mode}`);
    });

    // Click outside modal to close
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('mousedown', (e) => {
        if (e.target === overlay) window.closeAllModals();
      });
    });

    // Init Monaco
    require.config({ paths: { vs: './vs' } });
    require(['vs/editor/editor.main'], function () {
      registerMonacoThemes();
      window.editor = monaco.editor.create(document.getElementById('editor'), {
        theme: layoutState.theme === 'light-pro' ? 'vs' : layoutState.theme,
        automaticLayout: true,
        fontSize: Number(layoutState.fontSize) || 14,
        tabSize: Number(layoutState.tabSize) || 2,
        fontFamily: layoutState.fontFamily || layoutDefaults.fontFamily,
        fontWeight: String(layoutState.fontWeight || '400'),
        lineHeight: Number(layoutState.lineHeight) || 0,
        letterSpacing: Number(layoutState.letterSpacing) || 0,
        fontLigatures: layoutState.fontLigatures !== false,
        minimap: { enabled: !!layoutState.minimap },
        wordWrap: layoutState.wordWrap,
        lightbulb: { enabled: 'on' },
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        cursorSmoothCaretAnimation: 'on',
        padding: { top: 10 }
      });

      window.NebulaIntelliSense?.init(window.editor);
      window.NebulaProblems?.init(window.editor);

      window.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyP, () => window.openCommandPalette(''));
      window.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyP, () => window.openCommandPalette('>'));
      window.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => window.saveWorkspace());

      window.editor.onDidChangeCursorPosition((e) => {
        const el = document.getElementById('status-cursor');
        if (el) el.textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`;
      });

      window.editor.onDidChangeModelContent(() => {
        if (__activeId) {
          __dirtyIds.add(__activeId);
          renderTabs();
        }
        if (layoutState.autoSave) {
          clearTimeout(__autoSaveTimer);
          __autoSaveTimer = setTimeout(() => {
            saveActiveToMemory();
            __dirtyIds.clear();
            persistFiles();
            renderTabs();
          }, 900);
        }
        if (__liveAutoReload && layoutState.previewVisible) {
          clearTimeout(window.__previewTimer);
          window.__previewTimer = setTimeout(() => window.renderHtmlPreview?.(false), 350);
        }
      });

      loadActiveToEditor();
      updateBreadcrumbs();
      applyLayoutState();
      window.switchBottomTab(layoutState.bottomTab || 'terminal');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initWorkbench);
  else initWorkbench();
})();
