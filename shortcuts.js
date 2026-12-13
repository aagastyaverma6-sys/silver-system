// NebulaX v3.0 — Comprehensive Keyboard Shortcut Engine
(function () {
  const isMac = /Mac|iPod|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

  const SHORTCUTS = [
    // General & Navigation
    { id: 'cmd-palette', keys: 'Ctrl+Shift+P', mac: 'Cmd+Shift+P', altKey: 'F1', category: 'General', label: 'Open Command Palette', run: () => window.openCommandPalette?.('>') },
    { id: 'quick-open', keys: 'Ctrl+P', mac: 'Cmd+P', category: 'General', label: 'Quick Open File', run: () => window.openCommandPalette?.('') },
    { id: 'toggle-sidebar', keys: 'Ctrl+B', mac: 'Cmd+B', category: 'General', label: 'Toggle Sidebar', run: () => window.toggleSidebar?.() },
    { id: 'toggle-terminal', keys: 'Ctrl+J', mac: 'Cmd+J', category: 'General', label: 'Toggle Bottom Terminal Panel', run: () => window.toggleTerminalPanel?.() },
    { id: 'focus-terminal', keys: 'Ctrl+`', mac: 'Ctrl+`', category: 'General', label: 'Focus Terminal Input', run: () => window.focusTerminal?.() },
    { id: 'toggle-preview', keys: 'Ctrl+\\', mac: 'Cmd+\\', category: 'General', label: 'Toggle Live Preview Pane', run: () => window.togglePreview?.() },
    { id: 'zen-mode', keys: 'Alt+Z', mac: 'Alt+Z', category: 'General', label: 'Toggle Zen Mode', run: () => window.toggleZenMode?.() },
    { id: 'settings-modal', keys: 'Ctrl+,', mac: 'Cmd+,', category: 'General', label: 'Open Settings & Themes', run: () => window.openSettingsModal?.() },
    { id: 'shortcuts-modal', keys: 'Alt+K', mac: 'Alt+K', category: 'General', label: 'Open Keyboard Shortcuts Reference', run: () => window.openShortcutsModal?.() },
    { id: 'reset-layout', keys: 'Ctrl+Alt+R', mac: 'Cmd+Alt+R', category: 'General', label: 'Reset IDE Layout', run: () => window.resetLayout?.() },
    { id: 'escape-modals', keys: 'Escape', mac: 'Escape', category: 'General', label: 'Close Active Modal / Discard Ghost', run: () => window.closeAllModals?.() },

    // Sidebar Views
    { id: 'view-explorer', keys: 'Ctrl+Shift+E', mac: 'Cmd+Shift+E', category: 'Sidebar', label: 'Show Explorer Sidebar', run: () => window.switchSidebarView?.('explorer') },
    { id: 'view-search', keys: 'Ctrl+Shift+F', mac: 'Cmd+Shift+F', category: 'Sidebar', label: 'Show Global Search', run: () => window.switchSidebarView?.('search') },
    { id: 'view-ai', keys: 'Ctrl+Shift+A', mac: 'Cmd+Shift+A', category: 'Sidebar', label: 'Show AI Copilot Panel', run: () => window.switchSidebarView?.('ai') },
    { id: 'view-agent', keys: 'Ctrl+Shift+Y', mac: 'Cmd+Shift+Y', category: 'Sidebar', label: 'Show Autonomous AI Agent Panel', run: () => window.switchSidebarView?.('agent') },
    { id: 'view-tools', keys: 'Ctrl+Shift+X', mac: 'Cmd+Shift+X', category: 'Sidebar', label: 'Show Power Tools Panel', run: () => window.switchSidebarView?.('tools') },

    // File Operations
    { id: 'save-file', keys: 'Ctrl+S', mac: 'Cmd+S', category: 'Files', label: 'Save Workspace', run: () => window.saveWorkspace?.() },
    { id: 'export-file', keys: 'Ctrl+Shift+S', mac: 'Cmd+Shift+S', category: 'Files', label: 'Export Active File', run: () => window.runToolById?.('export-active-file') },
    { id: 'new-file', keys: 'Alt+N', mac: 'Alt+N', category: 'Files', label: 'Create New File', run: () => window.createNewFilePrompt?.() },
    { id: 'new-folder', keys: 'Alt+Shift+N', mac: 'Alt+Shift+N', category: 'Files', label: 'Create New Folder', run: () => window.createNewFolderPrompt?.() },
    { id: 'rename-file', keys: 'F2', mac: 'F2', category: 'Files', label: 'Rename Active File', run: () => window.renameActiveFilePrompt?.() },
    { id: 'duplicate-file', keys: 'Ctrl+Shift+D', mac: 'Cmd+Shift+D', category: 'Files', label: 'Duplicate Active File', run: () => window.runToolById?.('duplicate-active-file') },
    { id: 'delete-file', keys: 'Alt+Backspace', mac: 'Alt+Backspace', category: 'Files', label: 'Delete Active File', run: () => window.deleteActiveFilePrompt?.() },
    { id: 'close-tab', keys: 'Alt+W', mac: 'Alt+W', category: 'Files', label: 'Close Active Tab', run: () => window.closeActiveTab?.() },
    { id: 'next-tab', keys: 'Alt+Right', mac: 'Alt+Right', category: 'Files', label: 'Next Editor Tab', run: () => window.cycleTab?.(1) },
    { id: 'prev-tab', keys: 'Alt+Left', mac: 'Alt+Left', category: 'Files', label: 'Previous Editor Tab', run: () => window.cycleTab?.(-1) },

    // Run & Build
    { id: 'run-code', keys: 'F5', mac: 'F5', category: 'Run & Preview', label: 'Deploy & Run Active Code', run: () => document.getElementById('run-btn-main')?.click() },
    { id: 'run-code-enter', keys: 'Ctrl+Enter', mac: 'Cmd+Enter', category: 'Run & Preview', label: 'Run Code (Quick)', run: () => document.getElementById('run-btn-main')?.click() },
    { id: 'reload-preview', keys: 'Ctrl+Shift+R', mac: 'Cmd+Shift+R', category: 'Run & Preview', label: 'Reload Live Preview', run: () => window.reloadPreview?.() },
    { id: 'switch-panel-term', keys: 'Alt+1', mac: 'Alt+1', category: 'Run & Preview', label: 'Switch to Terminal Tab', run: () => window.switchBottomTab?.('terminal') },
    { id: 'switch-panel-console', keys: 'Alt+2', mac: 'Alt+2', category: 'Run & Preview', label: 'Switch to Web Console Tab', run: () => window.switchBottomTab?.('console') },
    { id: 'switch-panel-output', keys: 'Alt+3', mac: 'Alt+3', category: 'Run & Preview', label: 'Switch to Runtime Output Tab', run: () => window.switchBottomTab?.('output') },

    // Editor & Code Manipulation
    { id: 'format-doc', keys: 'Shift+Alt+F', mac: 'Shift+Alt+F', category: 'Editor', label: 'Format Document', run: () => window.runToolById?.('format-document') },
    { id: 'toggle-comment', keys: 'Ctrl+/', mac: 'Cmd+/', category: 'Editor', label: 'Toggle Line Comment', monacoNative: true },
    { id: 'find-in-file', keys: 'Ctrl+F', mac: 'Cmd+F', category: 'Editor', label: 'Find in File', monacoNative: true },
    { id: 'replace-in-file', keys: 'Ctrl+H', mac: 'Cmd+H', category: 'Editor', label: 'Find & Replace in File', monacoNative: true },
    { id: 'select-next-occ', keys: 'Ctrl+D', mac: 'Cmd+D', category: 'Editor', label: 'Select Next Occurrence', monacoNative: true },
    { id: 'move-line-up', keys: 'Alt+Up', mac: 'Alt+Up', category: 'Editor', label: 'Move Line Up', monacoNative: true },
    { id: 'move-line-down', keys: 'Alt+Down', mac: 'Alt+Down', category: 'Editor', label: 'Move Line Down', monacoNative: true },
    { id: 'dup-line', keys: 'Shift+Alt+Down', mac: 'Shift+Alt+Down', category: 'Editor', label: 'Duplicate Line Down', monacoNative: true },
    { id: 'delete-line', keys: 'Ctrl+Shift+K', mac: 'Cmd+Shift+K', category: 'Editor', label: 'Delete Current Line', monacoNative: true },
    { id: 'toggle-wrap', keys: 'Alt+R', mac: 'Alt+R', category: 'Editor', label: 'Toggle Word Wrap', run: () => window.runToolById?.('word-wrap') },
    { id: 'toggle-minimap', keys: 'Ctrl+M', mac: 'Cmd+M', category: 'Editor', label: 'Toggle Editor Minimap', run: () => window.toggleMinimap?.() },
    { id: 'zoom-in', keys: 'Ctrl+=', mac: 'Cmd+=', category: 'Editor', label: 'Increase Editor Font Size', run: () => window.adjustFontSize?.(1) },
    { id: 'zoom-out', keys: 'Ctrl+-', mac: 'Cmd+-', category: 'Editor', label: 'Decrease Editor Font Size', run: () => window.adjustFontSize?.(-1) },
    { id: 'zoom-reset', keys: 'Ctrl+0', mac: 'Cmd+0', category: 'Editor', label: 'Reset Editor Font Size', run: () => window.adjustFontSize?.(0, true) },
    { id: 'uppercase', keys: 'Ctrl+Shift+U', mac: 'Cmd+Shift+U', category: 'Editor', label: 'Uppercase Selection', run: () => window.runToolById?.('uppercase') },
    { id: 'lowercase', keys: 'Ctrl+Shift+L', mac: 'Cmd+Shift+L', category: 'Editor', label: 'Lowercase Selection', run: () => window.runToolById?.('lowercase') },
    { id: 'sort-lines', keys: 'Ctrl+Alt+S', mac: 'Cmd+Alt+S', category: 'Editor', label: 'Sort Selected Lines', run: () => window.runToolById?.('sort-lines') },
    { id: 'prettify-json', keys: 'Ctrl+Shift+J', mac: 'Cmd+Shift+J', category: 'Editor', label: 'Prettify JSON Selection', run: () => window.runToolById?.('json-prettify') },
    { id: 'trim-trailing', keys: 'Ctrl+Alt+T', mac: 'Cmd+Alt+T', category: 'Editor', label: 'Trim Trailing Whitespace', run: () => window.runToolById?.('trim-trailing') },

    // AI Engine
    { id: 'ai-fix', keys: 'Ctrl+Shift+G', mac: 'Cmd+Shift+G', category: 'AI Engine', label: 'AI Fix Ghost', run: () => window.fixCodeWithAI?.() },
    { id: 'ai-explain', keys: 'Ctrl+Shift+I', mac: 'Cmd+Shift+I', category: 'AI Engine', label: 'AI Explain Selection', run: () => window.runToolById?.('ai-explain') },
    { id: 'ai-optimize', keys: 'Ctrl+Shift+O', mac: 'Cmd+Shift+O', category: 'AI Engine', label: 'AI Optimize Code', run: () => window.runToolById?.('ai-optimize') },
    { id: 'ai-tests', keys: 'Ctrl+Shift+T', mac: 'Cmd+Shift+T', category: 'AI Engine', label: 'AI Generate Tests', run: () => window.generateTestsWithAI?.() },
    { id: 'ai-summary', keys: 'Ctrl+Shift+M', mac: 'Cmd+Shift+M', category: 'AI Engine', label: 'AI Summarize File', run: () => window.summarizeCodeWithAI?.() },
    { id: 'ai-prompts', keys: 'Alt+P', mac: 'Alt+P', category: 'AI Engine', label: 'Open AI Prompt Library', run: () => window.openPromptLibrary?.() },

    // Terminal
    { id: 'term-clear', keys: 'Ctrl+L', mac: 'Ctrl+L', category: 'Terminal', label: 'Clear Terminal (when focused)', monacoNative: true },
    { id: 'term-cancel', keys: 'Ctrl+C', mac: 'Ctrl+C', category: 'Terminal', label: 'Interrupt / Cancel Input (when focused)', monacoNative: true },
    { id: 'term-tab', keys: 'Tab', mac: 'Tab', category: 'Terminal', label: 'Autocomplete Command / Path', monacoNative: true },
    { id: 'term-new', keys: 'Ctrl+Shift+`', mac: 'Cmd+Shift+`', category: 'Terminal', label: 'New Terminal Session', run: () => window.newTerminalSession?.() }
  ];

  function normalizeCombo(e) {
    const parts = [];
    const ctrl = isMac ? e.metaKey : e.ctrlKey;
    if (ctrl || (isMac && e.ctrlKey && e.key === '`')) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');

    let k = e.key;
    if (k === ' ') k = 'Space';
    else if (k === 'ArrowRight') k = 'Right';
    else if (k === 'ArrowLeft') k = 'Left';
    else if (k === 'ArrowUp') k = 'Up';
    else if (k === 'ArrowDown') k = 'Down';
    else if (k.length === 1) k = k.toUpperCase();

    if (!['Control', 'Meta', 'Shift', 'Alt'].includes(k)) {
      parts.push(k);
    }
    return parts.join('+');
  }

  function matchShortcut(e) {
    const combo = normalizeCombo(e);
    return SHORTCUTS.find(s => !s.monacoNative && (s.keys === combo || s.altKey === e.key));
  }

  document.addEventListener('keydown', (e) => {
    // Allow Escape everywhere
    if (e.key === 'Escape') {
      window.closeAllModals?.();
      return;
    }

    const match = matchShortcut(e);
    if (!match || !match.run) return;

    // Don't hijack typing in normal inputs unless Ctrl/Cmd/Alt/F-key is pressed
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const isInput = tag === 'input' || tag === 'textarea' || tag === 'select';
    const hasMod = e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key);
    if (isInput && !hasMod) return;

    // Let Ctrl+Enter inside AI chat input submit chat instead of running code
    if (document.activeElement?.id === 'ai-chat-input' && match.id === 'run-code-enter') return;

    e.preventDefault();
    e.stopPropagation();
    match.run();
  }, true);

  function formatKeysHtml(keysStr) {
    const display = isMac ? keysStr.replace(/Ctrl/g, 'Cmd') : keysStr;
    return display.split('+').map(k => `<kbd class="nx-kbd">${k}</kbd>`).join('<span class="nx-kbd-plus">+</span>');
  }

  function renderShortcutsModal(filter = '') {
    const container = document.getElementById('shortcuts-list');
    if (!container) return;
    const q = filter.toLowerCase().trim();
    const filtered = SHORTCUTS.filter(s =>
      s.label.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q) ||
      s.keys.toLowerCase().includes(q)
    );

    const groups = {};
    filtered.forEach(s => {
      if (!groups[s.category]) groups[s.category] = [];
      groups[s.category].push(s);
    });

    if (filtered.length === 0) {
      container.innerHTML = `<div class="nx-empty-state">No shortcuts match "${filter}"</div>`;
      return;
    }

    container.innerHTML = Object.entries(groups).map(([cat, items]) => `
      <div class="nx-shortcut-group">
        <div class="nx-shortcut-cat">${cat} <span class="nx-badge">${items.length}</span></div>
        <div class="nx-shortcut-rows">
          ${items.map(s => `
            <div class="nx-shortcut-row" ${s.run ? `onclick="window.NebulaShortcuts.trigger('${s.id}')"` : ''}>
              <span class="nx-shortcut-label">${s.label}</span>
              <span class="nx-shortcut-keys">${formatKeysHtml(s.keys)}${s.altKey ? ` <span class="nx-kbd-or">or</span> ${formatKeysHtml(s.altKey)}` : ''}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `).join('');
  }

  window.NebulaShortcuts = {
    list: SHORTCUTS,
    formatKeysHtml,
    renderShortcutsModal,
    getById: (id) => SHORTCUTS.find(s => s.id === id),
    trigger: (id) => {
      const s = SHORTCUTS.find(x => x.id === id);
      if (s?.run) {
        window.closeAllModals?.();
        s.run();
      }
    }
  };
})();
