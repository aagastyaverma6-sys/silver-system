// NebulaX v3.0 — Next-Gen Codebase-Aware IntelliSense & Predictive Ghost-Text Engine
// Features:
//  - Native Monaco Ghost-Text Inline Completions (0ms local intent predictor + optional Gemini FIM)
//  - Workspace AST-like Indexer (functions, classes, methods, props, objects, CSS/HTML, imports)
//  - Chained Member & Local Scope Type Inference (e.g. el.classList., arr.filter().)
//  - Automatic Cross-File Imports via additionalTextEdits
//  - Cross-File HTML <-> CSS <-> JS & File Path Autocomplete
//  - Dynamic Hover Docs, Signature Help, Go-to-Definition, Document Outline, Code Actions & Live Diagnostics
(function () {
  const STORAGE_KEY = 'nebula_intellisense_v3';

  const DEFAULTS = {
    autocomplete: true,
    inlineSuggest: true,
    aiInline: true,
    autoImport: true,
    quickSuggestions: true,
    parameterHints: true,
    hoverDocs: true,
    snippets: true,
    autoClose: true,
    linkedEditing: true,
    bracketColors: true,
    indentGuides: true,
    formatOnPaste: true,
    inlayHints: true,
    vfsSymbols: true,
    tabCompletion: true
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
    } catch {
      return { ...DEFAULTS };
    }
  }

  let settings = loadSettings();
  let providersRegistered = false;
  let diagTimer = null;
  let aiAbort = null;

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch {}
  }

  function applyToEditor(editor) {
    const ed = editor || window.editor;
    if (!ed) return;
    const ac = !!settings.autocomplete;
    ed.updateOptions({
      quickSuggestions: ac && settings.quickSuggestions ? { other: true, comments: false, strings: true } : false,
      suggestOnTriggerCharacters: ac,
      inlineSuggest: { enabled: ac && !!settings.inlineSuggest, mode: 'subwordSmart' },
      wordBasedSuggestions: ac ? 'currentDocument' : 'off',
      acceptSuggestionOnEnter: ac ? 'smart' : 'off',
      tabCompletion: 'off',
      snippetSuggestions: ac && settings.snippets ? 'bottom' : 'none',
      parameterHints: { enabled: ac && !!settings.parameterHints },
      hover: { enabled: !!settings.hoverDocs },
      autoClosingBrackets: settings.autoClose ? 'always' : 'never',
      autoClosingQuotes: settings.autoClose ? 'always' : 'never',
      autoSurround: settings.autoClose ? 'languageDefined' : 'never',
      linkedEditing: !!settings.linkedEditing,
      bracketPairColorization: { enabled: !!settings.bracketColors },
      guides: { indentation: !!settings.indentGuides, bracketPairs: !!settings.bracketColors },
      formatOnPaste: !!settings.formatOnPaste,
      formatOnType: false,
      trimAutoWhitespace: true,
      inlayHints: { enabled: settings.inlayHints ? 'on' : 'off' },
      'semanticHighlighting.enabled': true,
      suggest: {
        localityBonus: true,
        shareSuggestSelections: true,
        showKeywords: ac,
        showSnippets: ac && settings.snippets,
        showClasses: ac,
        showFunctions: ac,
        showVariables: ac,
        showMethods: ac,
        showProperties: ac,
        showWords: ac,
        preview: ac
      }
    });
  }

  function setSetting(key, value) {
    settings[key] = !!value;
    persist();
    applyToEditor();
  }

  function getSettings() {
    return { ...settings };
  }

  // =========================================================================
  // 1. CODEBASE INDEXER
  // =========================================================================
  function getLineNumber(text, index) {
    let line = 1;
    for (let i = 0; i < index && i < text.length; i++) {
      if (text.charCodeAt(i) === 10) line++;
    }
    return line;
  }

  function extractPrecedingDoc(lines, lineIdx) {
    const collected = [];
    for (let i = lineIdx - 1; i >= Math.max(0, lineIdx - 8); i--) {
      const t = lines[i].trim();
      if (!t) break;
      if (t.startsWith('//') || t.startsWith('#') || t.startsWith('*') || t.startsWith('/**') || t.endsWith('*/')) {
        const cleaned = t.replace(/^\/\*\*?|\*\/$|^\/\/\s?|^#\s?|^\*\s?/g, '').trim();
        if (cleaned) collected.unshift(cleaned);
      } else break;
    }
    return collected.join(' ');
  }

  function inferJsExprType(rhs) {
    const s = (rhs || '').trim();
    if (!s) return 'any';
    if (s.startsWith('[')) return 'Array';
    if (s.startsWith('"') || s.startsWith("'") || s.startsWith('`')) return 'String';
    if (/^\d+(\.\d+)?$/.test(s)) return 'Number';
    if (s === 'true' || s === 'false') return 'Boolean';
    if (s.startsWith('{')) return 'Object';
    const newMatch = s.match(/^new\s+([A-Za-z_$][\w$]*)/);
    if (newMatch) return newMatch[1];
    if (/\.classList$/.test(s)) return 'DOMTokenList';
    if (/\.style$/.test(s)) return 'CSSStyleDeclaration';
    if (/document\.querySelector\b|document\.getElementById\b|document\.createElement\b/.test(s)) return 'Element';
    if (/document\.querySelectorAll\b|getElementsBy/.test(s)) return 'Array';
    if (/await\s+fetch\s*\(/.test(s)) return 'Response';
    if (/^fetch\s*\(/.test(s)) return 'Promise';
    if (/\.json\s*\(/.test(s) || /^JSON\.parse/.test(s)) return 'Object';
    if (/\.split\s*\(|\.map\s*\(|\.filter\s*\(|Array\.from/.test(s)) return 'Array';
    if (/\.trim\s*\(|\.toLowerCase|\.toUpperCase|\.slice\s*\(/.test(s)) return 'String';
    return 'any';
  }

  function inferPyExprType(rhs) {
    const s = (rhs || '').trim();
    if (!s) return 'any';
    if (s.startsWith('[')) return 'py_list';
    if (s.startsWith('{') && s.includes(':')) return 'py_dict';
    if (s.startsWith('{')) return 'py_set';
    if (s.startsWith('"') || s.startsWith("'") || s.startsWith('f"') || s.startsWith("f'")) return 'py_str';
    const clsMatch = s.match(/^([A-Z][A-Za-z0-9_]*)\s*\(/);
    if (clsMatch) return clsMatch[1];
    return 'any';
  }

  function parseObjectKeys(text, startIdx) {
    const slice = text.slice(startIdx, startIdx + 1500);
    const keys = [];
    let depth = 0, buf = '';
    for (let i = 0; i < slice.length; i++) {
      const ch = slice[i];
      if (ch === '{' || ch === '[' || ch === '(') {
        depth++;
        if (depth === 1 && ch === '{') continue;
      } else if (ch === '}' || ch === ']' || ch === ')') {
        depth--;
        if (depth === 0) break;
      }
      if (depth === 1) buf += ch;
    }
    for (const m of buf.matchAll(/(?:^|,|\n)\s*([A-Za-z_$][\w$]*)\s*(?::|\()/g)) {
      if (!keys.includes(m[1])) keys.push(m[1]);
    }
    return keys;
  }

  function indexWorkspace(currentFileName, currentContent) {
    const activeName = currentFileName || window.getActiveFileName?.() || '';
    const vfsFiles = (typeof window.vfsListFiles === 'function' ? window.vfsListFiles() : []) || [];

    const index = {
      files: [],
      symbols: [],
      classes: {},
      varTypes: {},
      objectKeys: {},
      cssClasses: new Map(),
      cssIds: new Map(),
      byName: new Map(),
      localVarsOrder: []
    };

    const fileMap = new Map();
    for (const f of vfsFiles) {
      if (!f || f.isFolder) continue;
      index.files.push(f.name);
      fileMap.set(f.name, f.content || '');
    }
    if (activeName && typeof currentContent === 'string') {
      if (!fileMap.has(activeName)) index.files.push(activeName);
      fileMap.set(activeName, currentContent);
    }

    for (const [fname, content] of fileMap.entries()) {
      if (!settings.vfsSymbols && fname !== activeName) continue;
      const isLocal = fname === activeName;
      const text = (content || '').slice(0, 60000);
      const lines = text.split('\n');
      const ext = (fname.split('.').pop() || '').toLowerCase();

      if (ext === 'css' || ext === 'scss' || ext === 'html' || ext === 'htm') {
        for (const m of text.matchAll(/\.([a-zA-Z_-][\w-]{1,40})(?=[\s,{:.])/g)) {
          if (!index.cssClasses.has(m[1])) index.cssClasses.set(m[1], { file: fname, line: getLineNumber(text, m.index) });
        }
        for (const m of text.matchAll(/#([a-zA-Z_-][\w-]{1,40})(?=[\s,{:.])/g)) {
          if (!index.cssIds.has(m[1])) index.cssIds.set(m[1], { file: fname, line: getLineNumber(text, m.index) });
        }
      }
      if (ext === 'html' || ext === 'htm') {
        for (const m of text.matchAll(/\bclass\s*=\s*["']([^"']+)["']/g)) {
          const ln = getLineNumber(text, m.index);
          m[1].split(/\s+/).forEach(c => { if (c && !index.cssClasses.has(c)) index.cssClasses.set(c, { file: fname, line: ln }); });
        }
        for (const m of text.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) {
          if (m[1] && !index.cssIds.has(m[1])) index.cssIds.set(m[1], { file: fname, line: getLineNumber(text, m.index) });
        }
      }

      if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'].includes(ext)) {
        for (const m of text.matchAll(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g)) {
          const line = getLineNumber(text, m.index);
          const sym = { name: m[1], kind: 'Function', params: m[2].trim(), doc: extractPrecedingDoc(lines, line - 1), file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(sym.name)) index.byName.set(sym.name, sym);
        }
        for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?\(([^)]*)\)\s*=>/g)) {
          const line = getLineNumber(text, m.index);
          const sym = { name: m[1], kind: 'Function', params: m[2].trim(), doc: extractPrecedingDoc(lines, line - 1), file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(sym.name)) index.byName.set(sym.name, sym);
        }
        for (const m of text.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+[A-Za-z_$][\w$]*)?\s*\{/g)) {
          const clsName = m[1];
          const line = getLineNumber(text, m.index);
          const bodySlice = text.slice(m.index, m.index + 6000);
          const methods = [], props = [];
          for (const mm of bodySlice.matchAll(/^\s+(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/gm)) {
            if (!['if', 'for', 'while', 'switch', 'catch'].includes(mm[1])) methods.push({ name: mm[1], params: mm[2].trim() });
          }
          for (const pm of bodySlice.matchAll(/this\.([A-Za-z_$][\w$]*)\s*=/g)) {
            if (!props.includes(pm[1])) props.push(pm[1]);
          }
          index.classes[clsName] = { name: clsName, file: fname, line, doc: extractPrecedingDoc(lines, line - 1), methods, props };
          const sym = { name: clsName, kind: 'Class', params: '', doc: index.classes[clsName].doc, file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(clsName)) index.byName.set(clsName, sym);
        }
        for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^\n;]+)/g)) {
          const vName = m[1], rhs = m[2];
          if (/^(?:async\s+)?\([^)]*\)\s*=>/.test(rhs.trim())) continue;
          const line = getLineNumber(text, m.index);
          const inferred = inferJsExprType(rhs);
          if (isLocal) {
            index.varTypes[vName] = inferred;
            index.localVarsOrder.push({ name: vName, type: inferred, line });
          }
          if (rhs.trim().startsWith('{')) {
            const keys = parseObjectKeys(text, m.index + m[0].indexOf('{'));
            if (isLocal) index.objectKeys[vName] = keys;
          }
          const sym = { name: vName, kind: 'Variable', params: '', type: inferred, doc: '', file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(vName)) index.byName.set(vName, sym);
        }
      }

      if (ext === 'py' || ext === 'ipynb') {
        for (const m of text.matchAll(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm)) {
          const line = getLineNumber(text, m.index);
          const sym = { name: m[1], kind: 'Function', params: m[2].replace(/\bself\s*,?\s*/, '').trim(), doc: extractPrecedingDoc(lines, line - 1), file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(sym.name)) index.byName.set(sym.name, sym);
        }
        for (const m of text.matchAll(/^\s*class\s+([A-Za-z_]\w*)(?:\([^)]*\))?\s*:/gm)) {
          const clsName = m[1];
          const line = getLineNumber(text, m.index);
          const bodySlice = text.slice(m.index, m.index + 6000);
          const methods = [], props = [];
          for (const mm of bodySlice.matchAll(/^\s+def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm)) {
            if (mm[1] !== '__init__') methods.push({ name: mm[1], params: mm[2].replace(/\bself\s*,?\s*/, '').trim() });
          }
          for (const pm of bodySlice.matchAll(/self\.([A-Za-z_]\w*)\s*=/g)) {
            if (!props.includes(pm[1])) props.push(pm[1]);
          }
          index.classes[clsName] = { name: clsName, file: fname, line, doc: '', methods, props };
          const sym = { name: clsName, kind: 'Class', params: '', doc: '', file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(clsName)) index.byName.set(clsName, sym);
        }
        for (const m of text.matchAll(/^([A-Za-z_]\w*)\s*=\s*([^\n]+)/gm)) {
          const vName = m[1], inferred = inferPyExprType(m[2]);
          const line = getLineNumber(text, m.index);
          if (isLocal) {
            index.varTypes[vName] = inferred;
            index.localVarsOrder.push({ name: vName, type: inferred, line });
          }
          const sym = { name: vName, kind: 'Variable', params: '', type: inferred, doc: '', file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(vName)) index.byName.set(vName, sym);
        }
      }

      if (['rs', 'go', 'c', 'cpp', 'cc', 'java', 'kt', 'swift', 'zig', 'cs'].includes(ext)) {
        for (const m of text.matchAll(/\b(?:fn|func|void|int|double|float|bool|String|auto|public\s+\w+)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/g)) {
          if (['if', 'for', 'while', 'switch', 'return'].includes(m[1])) continue;
          const line = getLineNumber(text, m.index);
          const sym = { name: m[1], kind: 'Function', params: m[2].trim(), doc: extractPrecedingDoc(lines, line - 1), file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(sym.name)) index.byName.set(sym.name, sym);
        }
        for (const m of text.matchAll(/\b(?:struct|class|enum|interface|trait)\s+([A-Za-z_]\w*)/g)) {
          const line = getLineNumber(text, m.index);
          const sym = { name: m[1], kind: 'Struct', params: '', doc: '', file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(sym.name)) index.byName.set(sym.name, sym);
        }
      }
    }

    return index;
  }

  // =========================================================================
  // 2. MEMBER TABLES (Including Chained Types)
  // =========================================================================
  const MEMBERS = {
    console: [
      { n: 'log', k: 'Method', p: '...data', d: 'Log output to console' },
      { n: 'warn', k: 'Method', p: '...data', d: 'Log warning' },
      { n: 'error', k: 'Method', p: '...data', d: 'Log error' },
      { n: 'table', k: 'Method', p: 'tabularData', d: 'Display table' },
      { n: 'time', k: 'Method', p: 'label', d: 'Start timer' },
      { n: 'timeEnd', k: 'Method', p: 'label', d: 'End timer' }
    ],
    document: [
      { n: 'querySelector', k: 'Method', p: 'selector', d: 'First matching Element', ret: 'Element' },
      { n: 'querySelectorAll', k: 'Method', p: 'selector', d: 'All matching Elements', ret: 'Array' },
      { n: 'getElementById', k: 'Method', p: 'id', d: 'Element by id', ret: 'Element' },
      { n: 'createElement', k: 'Method', p: 'tagName', d: 'Create HTML element', ret: 'Element' },
      { n: 'addEventListener', k: 'Method', p: 'type, listener', d: 'Attach event listener' },
      { n: 'body', k: 'Property', d: 'Document <body>', ret: 'Element' },
      { n: 'head', k: 'Property', d: 'Document <head>', ret: 'Element' }
    ],
    localStorage: [
      { n: 'getItem', k: 'Method', p: 'key', d: 'Get item', ret: 'String' },
      { n: 'setItem', k: 'Method', p: 'key, value', d: 'Set item' },
      { n: 'removeItem', k: 'Method', p: 'key', d: 'Remove item' },
      { n: 'clear', k: 'Method', p: '', d: 'Clear storage' }
    ],
    Math: [
      { n: 'max', k: 'Method', p: '...values', d: 'Maximum value' },
      { n: 'min', k: 'Method', p: '...values', d: 'Minimum value' },
      { n: 'floor', k: 'Method', p: 'x', d: 'Round down' },
      { n: 'ceil', k: 'Method', p: 'x', d: 'Round up' },
      { n: 'round', k: 'Method', p: 'x', d: 'Round nearest' },
      { n: 'random', k: 'Method', p: '', d: 'Random [0, 1)' },
      { n: 'abs', k: 'Method', p: 'x', d: 'Absolute value' },
      { n: 'sqrt', k: 'Method', p: 'x', d: 'Square root' },
      { n: 'PI', k: 'Constant', d: '3.141592653589793' }
    ],
    JSON: [
      { n: 'parse', k: 'Method', p: 'text', d: 'Parse JSON string', ret: 'Object' },
      { n: 'stringify', k: 'Method', p: 'value, replacer?, space?', d: 'Serialize to JSON', ret: 'String' }
    ],
    Object: [
      { n: 'keys', k: 'Method', p: 'obj', d: 'Array of keys', ret: 'Array' },
      { n: 'values', k: 'Method', p: 'obj', d: 'Array of values', ret: 'Array' },
      { n: 'entries', k: 'Method', p: 'obj', d: 'Array of [k, v]', ret: 'Array' },
      { n: 'assign', k: 'Method', p: 'target, ...sources', d: 'Merge objects', ret: 'Object' }
    ],
    Promise: [
      { n: 'all', k: 'Method', p: 'iterable', d: 'Resolve all promises' },
      { n: 'allSettled', k: 'Method', p: 'iterable', d: 'Settle all promises' },
      { n: 'race', k: 'Method', p: 'iterable', d: 'First settled' }
    ],
    Array: [
      { n: 'map', k: 'Method', p: '(item, i) => {}', d: 'Transform elements', ret: 'Array' },
      { n: 'filter', k: 'Method', p: '(item, i) => {}', d: 'Filter elements', ret: 'Array' },
      { n: 'reduce', k: 'Method', p: '(acc, item) => {}, init', d: 'Reduce to value' },
      { n: 'forEach', k: 'Method', p: '(item, i) => {}', d: 'Iterate elements' },
      { n: 'find', k: 'Method', p: '(item) => {}', d: 'Find first match' },
      { n: 'some', k: 'Method', p: '(item) => {}', d: 'Any matches?' },
      { n: 'every', k: 'Method', p: '(item) => {}', d: 'All match?' },
      { n: 'includes', k: 'Method', p: 'value', d: 'Contains value?' },
      { n: 'push', k: 'Method', p: '...items', d: 'Append items' },
      { n: 'pop', k: 'Method', p: '', d: 'Pop last item' },
      { n: 'slice', k: 'Method', p: 'start?, end?', d: 'Copy subarray', ret: 'Array' },
      { n: 'join', k: 'Method', p: 'separator', d: 'Join to string', ret: 'String' },
      { n: 'sort', k: 'Method', p: '(a, b) => a - b', d: 'Sort in place', ret: 'Array' },
      { n: 'length', k: 'Property', d: 'Array length' }
    ],
    String: [
      { n: 'trim', k: 'Method', p: '', d: 'Trim whitespace', ret: 'String' },
      { n: 'split', k: 'Method', p: 'separator', d: 'Split into array', ret: 'Array' },
      { n: 'replace', k: 'Method', p: 'search, replace', d: 'Replace match', ret: 'String' },
      { n: 'replaceAll', k: 'Method', p: 'search, replace', d: 'Replace all', ret: 'String' },
      { n: 'includes', k: 'Method', p: 'search', d: 'Contains substring?' },
      { n: 'startsWith', k: 'Method', p: 'prefix', d: 'Starts with prefix?' },
      { n: 'endsWith', k: 'Method', p: 'suffix', d: 'Ends with suffix?' },
      { n: 'toLowerCase', k: 'Method', p: '', d: 'Lowercase', ret: 'String' },
      { n: 'toUpperCase', k: 'Method', p: '', d: 'Uppercase', ret: 'String' },
      { n: 'slice', k: 'Method', p: 'start, end?', d: 'Substring', ret: 'String' },
      { n: 'length', k: 'Property', d: 'String length' }
    ],
    Element: [
      { n: 'addEventListener', k: 'Method', p: 'type, listener', d: 'Attach event listener' },
      { n: 'classList', k: 'Property', d: 'DOMTokenList', ret: 'DOMTokenList' },
      { n: 'innerHTML', k: 'Property', d: 'HTML content', ret: 'String' },
      { n: 'textContent', k: 'Property', d: 'Text content', ret: 'String' },
      { n: 'value', k: 'Property', d: 'Input value', ret: 'String' },
      { n: 'style', k: 'Property', d: 'Inline CSSStyleDeclaration', ret: 'CSSStyleDeclaration' },
      { n: 'setAttribute', k: 'Method', p: 'name, value', d: 'Set attribute' },
      { n: 'getAttribute', k: 'Method', p: 'name', d: 'Get attribute', ret: 'String' },
      { n: 'appendChild', k: 'Method', p: 'node', d: 'Append child node' },
      { n: 'remove', k: 'Method', p: '', d: 'Remove from DOM' }
    ],
    DOMTokenList: [
      { n: 'add', k: 'Method', p: '...tokens', d: 'Add CSS class(es)' },
      { n: 'remove', k: 'Method', p: '...tokens', d: 'Remove CSS class(es)' },
      { n: 'toggle', k: 'Method', p: 'token, force?', d: 'Toggle CSS class' },
      { n: 'contains', k: 'Method', p: 'token', d: 'Check if class exists' }
    ],
    CSSStyleDeclaration: [
      { n: 'display', k: 'Property', d: 'CSS display' },
      { n: 'color', k: 'Property', d: 'Text color' },
      { n: 'background', k: 'Property', d: 'Background' },
      { n: 'transform', k: 'Property', d: 'CSS transform' },
      { n: 'opacity', k: 'Property', d: 'Opacity 0..1' }
    ],
    Response: [
      { n: 'json', k: 'Method', p: '', d: 'Parse JSON body (Promise)', ret: 'Promise' },
      { n: 'text', k: 'Method', p: '', d: 'Read text body (Promise)', ret: 'Promise' },
      { n: 'ok', k: 'Property', d: 'True if status 200-299' },
      { n: 'status', k: 'Property', d: 'HTTP status code' }
    ],
    py_list: [
      { n: 'append', k: 'Method', p: 'x', d: 'Append item' },
      { n: 'extend', k: 'Method', p: 'iterable', d: 'Extend list' },
      { n: 'pop', k: 'Method', p: 'i=-1', d: 'Pop item' },
      { n: 'sort', k: 'Method', p: 'key=None, reverse=False', d: 'Sort in place' },
      { n: 'reverse', k: 'Method', p: '', d: 'Reverse in place' }
    ],
    py_dict: [
      { n: 'get', k: 'Method', p: 'key, default=None', d: 'Get value safely' },
      { n: 'keys', k: 'Method', p: '', d: 'Keys view' },
      { n: 'values', k: 'Method', p: '', d: 'Values view' },
      { n: 'items', k: 'Method', p: '', d: '(key, value) pairs' },
      { n: 'update', k: 'Method', p: 'other', d: 'Merge dict' }
    ],
    py_str: [
      { n: 'strip', k: 'Method', p: 'chars=None', d: 'Strip whitespace', ret: 'py_str' },
      { n: 'split', k: 'Method', p: 'sep=None', d: 'Split to list', ret: 'py_list' },
      { n: 'join', k: 'Method', p: 'iterable', d: 'Join strings', ret: 'py_str' },
      { n: 'replace', k: 'Method', p: 'old, new', d: 'Replace substring', ret: 'py_str' },
      { n: 'lower', k: 'Method', p: '', d: 'Lowercase', ret: 'py_str' },
      { n: 'upper', k: 'Method', p: '', d: 'Uppercase', ret: 'py_str' }
    ],
    os: [
      { n: 'path', k: 'Module', d: 'os.path utilities' },
      { n: 'getenv', k: 'Method', p: 'key, default=None', d: 'Env variable' },
      { n: 'listdir', k: 'Method', p: 'path="."', d: 'List directory' },
      { n: 'makedirs', k: 'Method', p: 'name, exist_ok=False', d: 'Create dirs' }
    ],
    json: [
      { n: 'loads', k: 'Method', p: 's', d: 'Parse JSON string' },
      { n: 'dumps', k: 'Method', p: 'obj, indent=None', d: 'Serialize to JSON' }
    ]
  };

  // Resolve chained expressions like `document.querySelector('.btn').classList` -> `DOMTokenList`
  function resolveChainType(chainStr, idx) {
    const parts = chainStr.split('.').map(p => p.replace(/\(.*\)$/, '').trim()).filter(Boolean);
    if (!parts.length) return null;
    let cur = parts[0];
    let curType = MEMBERS[cur] ? cur : (idx.varTypes[cur] || (idx.classes[cur] ? cur : null));
    for (let i = 1; i < parts.length; i++) {
      const prop = parts[i];
      if (curType && MEMBERS[curType]) {
        const hit = MEMBERS[curType].find(m => m.n === prop);
        if (hit && hit.ret) { curType = hit.ret; continue; }
      }
      return null;
    }
    return curType;
  }

  function toCompletionKind(monaco, kindName) {
    const K = monaco.languages.CompletionItemKind;
    return K[kindName] || K.Property;
  }

  function buildSnippetForParams(name, paramsStr) {
    if (!paramsStr) return `${name}()`;
    const parts = paramsStr.split(',').map(p => p.trim().split('=')[0].split(':')[0].trim()).filter(Boolean);
    if (!parts.length) return `${name}()`;
    return `${name}(${parts.map((p, i) => `\${${i + 1}:${p}}`).join(', ')})`;
  }

  // =========================================================================
  // 3. INSANE PREDICTIVE GHOST-TEXT ENGINE (0ms Local Intent + Optional Gemini FIM)
  // =========================================================================
  function getEnclosingFunctionParams(model, lineNumber) {
    const maxLookback = Math.max(1, lineNumber - 40);
    for (let ln = lineNumber; ln >= maxLookback; ln--) {
      const txt = model.getLineContent(ln);
      const m = txt.match(/(?:function\s+[A-Za-z_$][\w$]*|\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*(?:async\s+)?|\bdef\s+[A-Za-z_]\w*)\s*\(([^)]*)\)/);
      if (m) {
        return m[1].split(',').map(p => p.trim().split('=')[0].split(':')[0].trim()).filter(Boolean);
      }
    }
    return [];
  }

  function getNearestVar(idx, lineNumber, filterType) {
    let best = null;
    for (const v of idx.localVarsOrder) {
      if (v.line < lineNumber && (!filterType || v.type === filterType)) {
        best = v;
      }
    }
    return best;
  }

  function singularize(name) {
    if (name.endsWith('ies')) return name.slice(0, -3) + 'y';
    if (name.endsWith('s') && name.length > 2) return name.slice(0, -1);
    return 'item';
  }

  function predictFunctionBody(fnName, params, lang, indent, unit = '  ', closeBraceTail = `\n${indent}}`) {
    const low = fnName.toLowerCase();
    const p1 = params[0] || 'data';
    const p2 = params[1] || 'options';
    const isPy = lang === 'python';
    const ind = indent + (isPy ? (unit === '\t' ? '\t' : '    ') : unit);

    if (/^(fetch|get|load)/.test(low) && !isPy) {
      return `\n${ind}const res = await fetch(${p1});\n${ind}if (!res.ok) throw new Error(\`HTTP \${res.status}\`);\n${ind}return await res.json();${closeBraceTail}`;
    }
    if (/^(post|send|create|save)/.test(low) && !isPy) {
      return `\n${ind}const res = await fetch(${p1}, {\n${ind}${unit}method: 'POST',\n${ind}${unit}headers: { 'Content-Type': 'application/json' },\n${ind}${unit}body: JSON.stringify(${p2})\n${ind}});\n${ind}return await res.json();${closeBraceTail}`;
    }
    if (/^(sum|total|add)/.test(low)) {
      if (isPy) return `\n${ind}return sum(${p1})`;
      return params.length >= 2 ? `\n${ind}return ${p1} + ${p2};${closeBraceTail}` : `\n${ind}return ${p1}.reduce((acc, n) => acc + n, 0);${closeBraceTail}`;
    }
    if (/^(avg|average|mean)/.test(low)) {
      return isPy ? `\n${ind}return sum(${p1}) / len(${p1}) if ${p1} else 0` : `\n${ind}return ${p1}.length ? ${p1}.reduce((a, b) => a + b, 0) / ${p1}.length : 0;${closeBraceTail}`;
    }
    if (/^(debounce)/.test(low) && !isPy) {
      return `\n${ind}let timer;\n${ind}return (...args) => {\n${ind}${unit}clearTimeout(timer);\n${ind}${unit}timer = setTimeout(() => ${p1}(...args), ${params[1] || '300'});\n${ind}};${closeBraceTail}`;
    }
    if (/^(sleep|delay|wait)/.test(low)) {
      return isPy ? `\n${ind}await asyncio.sleep(${p1})` : `\n${ind}return new Promise((resolve) => setTimeout(resolve, ${p1}));${closeBraceTail}`;
    }
    if (/^(clamp)/.test(low)) {
      const min = params[1] || 'min', max = params[2] || 'max';
      return isPy ? `\n${ind}return max(${min}, min(${p1}, ${max}))` : `\n${ind}return Math.max(${min}, Math.min(${p1}, ${max}));${closeBraceTail}`;
    }
    if (/^(unique|dedupe)/.test(low)) {
      return isPy ? `\n${ind}return list(dict.fromkeys(${p1}))` : `\n${ind}return [...new Set(${p1})];${closeBraceTail}`;
    }
    if (/^(greet|hello)/.test(low)) {
      return isPy ? `\n${ind}return f"Hello, {${p1}}!"` : `\n${ind}return \`Hello, \${${p1}}!\`;${closeBraceTail}`;
    }
    if (/^(validate.*email|isemail)/.test(low)) {
      return isPy ? `\n${ind}return bool(re.match(r"^[\\w.-]+@[\\w.-]+\\.\\w+$", ${p1}))` : `\n${ind}return /^[\\w.-]+@[\\w.-]+\\.\\w+$/.test(${p1});${closeBraceTail}`;
    }
    if (/^(palindrome|ispalindrome)/.test(low)) {
      return isPy ? `\n${ind}s = str(${p1}).lower()\n${ind}return s == s[::-1]` : `\n${ind}const s = String(${p1}).toLowerCase().replace(/[^a-z0-9]/g, '');\n${ind}return s === s.split('').reverse().join('');${closeBraceTail}`;
    }
    return null;
  }

  function predictFromComment(commentText, lang, indent, unit = '  ') {
    const c = commentText.toLowerCase();
    const isPy = lang === 'python';
    const pyUnit = unit === '\t' ? '\t' : '    ';
    if (/fetch|api|request|get json/.test(c)) {
      return isPy
        ? `import urllib.request, json\n${indent}data = json.loads(urllib.request.urlopen("https://api.example.com/data").read())`
        : `const res = await fetch('https://api.example.com/data');\n${indent}const data = await res.json();`;
    }
    if (/debounce/.test(c) && !isPy) {
      return `const debounce = (fn, ms = 300) => {\n${indent}${unit}let t;\n${indent}${unit}return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };\n${indent}};`;
    }
    if (/sort/.test(c)) {
      return isPy ? `items.sort(key=lambda x: x, reverse=False)` : `items.sort((a, b) => a - b);`;
    }
    if (/read file/.test(c) && isPy) {
      return `with open("data.txt", "r", encoding="utf-8") as f:\n${indent}${pyUnit}content = f.read()`;
    }
    return null;
  }

  function predictInstantGhost(model, position, idx) {
    const lang = model.getLanguageId();
    const line = model.getLineContent(position.lineNumber);
    const before = line.slice(0, position.column - 1);
    const after = line.slice(position.column - 1).trim();
    if (after.length > 0 && after !== '}' && after !== ')') return null;

    const mOpts = model.getOptions ? model.getOptions() : {};
    const unit = mOpts.insertSpaces === false ? '\t' : ' '.repeat(mOpts.indentSize || mOpts.tabSize || 2);
    const indent = (line.match(/^(\s*)/) || ['', ''])[1];
    const trimmed = before.trim();

    const nextLine = position.lineNumber < model.getLineCount()
      ? model.getLineContent(position.lineNumber + 1).trim()
      : '';
    const closeBraceTail = after.startsWith('}')
      ? `\n${indent}`
      : (nextLine.startsWith('}') ? '' : `\n${indent}}`);
    const hasClosingParen = after.startsWith(')');

    // 1. Comment-to-code on next blank line (only when line is empty or pure auto-indent after a matching comment)
    if (!trimmed && position.lineNumber > 1) {
      const prev = model.getLineContent(position.lineNumber - 1).trim();
      if (prev.startsWith('//') || prev.startsWith('#')) {
        const pred = predictFromComment(prev.replace(/^\/\/\s*|^#\s*/, ''), lang, indent, unit);
        if (pred) return pred;
      }
      return null;
    }

    // 2. Function header -> full body prediction
    const jsFnMatch = trimmed.match(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{$/);
    const jsArrowMatch = trimmed.match(/^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?\(([^)]*)\)\s*=>\s*\{$/);
    const pyFnMatch = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:$/);

    const fnM = jsFnMatch || jsArrowMatch || pyFnMatch;
    if (fnM && (!after || after === '}')) {
      const fnName = fnM[1];
      const params = fnM[2].split(',').map(p => p.trim().split('=')[0].split(':')[0].trim()).filter(Boolean);
      const body = predictFunctionBody(fnName, params, lang, indent, unit, closeBraceTail);
      if (body) return body;
    }

    // 3. try { / try:
    if (trimmed === 'try {' && (lang === 'javascript' || lang === 'typescript') && (!after || after === '}')) {
      return `\n${indent}${unit}\n${indent}} catch (err) {\n${indent}${unit}console.error(err);${closeBraceTail}`;
    }
    if (trimmed === 'try:' && lang === 'python' && !after) {
      const pyUnit = unit === '\t' ? '\t' : '    ';
      return `\n${indent}${pyUnit}pass\n${indent}except Exception as e:\n${indent}${pyUnit}print(f"Error: {e}")`;
    }

    // 4. Smart `for (` using nearest array variable in file
    if (trimmed === 'for (' && (lang === 'javascript' || lang === 'typescript') && !after) {
      const arrVar = getNearestVar(idx, position.lineNumber, 'Array');
      if (arrVar) {
        const item = singularize(arrVar.name);
        return `const ${item} of ${arrVar.name}) {\n${indent}${unit}\n${indent}}`;
      }
      return `let i = 0; i < items.length; i++) {\n${indent}${unit}\n${indent}}`;
    }

    // 5. Smart `if (!` after fetch
    if (trimmed === 'if (!' && (lang === 'javascript' || lang === 'typescript') && !after) {
      const resVar = getNearestVar(idx, position.lineNumber, 'Response');
      if (resVar) return `${resVar.name}.ok) throw new Error(\`HTTP \${${resVar.name}.status}\`);`;
    }

    // 6. Smart `console.log(` / `print(` using nearest variable
    if (trimmed === 'console.log(' && (lang === 'javascript' || lang === 'typescript') && (!after || hasClosingParen)) {
      const lastVar = getNearestVar(idx, position.lineNumber);
      if (lastVar) return hasClosingParen ? `'${lastVar.name}:', ${lastVar.name}` : `'${lastVar.name}:', ${lastVar.name});`;
    }
    if (trimmed === 'print(' && lang === 'python' && (!after || hasClosingParen)) {
      const lastVar = getNearestVar(idx, position.lineNumber);
      if (lastVar) return hasClosingParen ? `f"${lastVar.name}={${lastVar.name}}"` : `f"${lastVar.name}={${lastVar.name}}")`;
    }

    // 7. Smart `const { ` destructuring from nearest object
    if (/^(?:const|let)\s*\{\s*$/.test(trimmed) && (lang === 'javascript' || lang === 'typescript') && (!after || after === '}')) {
      const keysEntries = Object.entries(idx.objectKeys);
      if (keysEntries.length) {
        const [objName, keys] = keysEntries[keysEntries.length - 1];
        if (keys.length) return after === '}' ? `${keys.slice(0, 4).join(', ')} ` : `${keys.slice(0, 4).join(', ')} } = ${objName};`;
      }
    }

    // 8. Smart HTML <link / <script using actual workspace CSS/JS files
    if (lang === 'html' && !after) {
      if (trimmed === '<link') {
        const cssFile = idx.files.find(f => f.endsWith('.css'));
        if (cssFile) return ` rel="stylesheet" href="${cssFile}" />`;
      }
      if (trimmed === '<script') {
        const jsFile = idx.files.find(f => f.endsWith('.js'));
        if (jsFile) return ` src="${jsFile}"></script>`;
      }
      if (trimmed === '!') {
        return `<!DOCTYPE html>\n<html lang="en">\n<head>\n${unit}<meta charset="UTF-8" />\n${unit}<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n${unit}<title>NebulaX App</title>\n</head>\n<body>\n${unit}\n</body>\n</html>`.slice(1);
      }
    }

    // 9. Smart `import ` from workspace files
    if (trimmed === 'import ' && (lang === 'javascript' || lang === 'typescript') && !after) {
      const otherSym = idx.symbols.find(s => !s.isLocal && (s.kind === 'Function' || s.kind === 'Class'));
      if (otherSym) {
        return `{ ${otherSym.name} } from './${otherSym.file}';`;
      }
    }

    return null;
  }

  async function predictAiGhost(model, position, token) {
    if (!settings.aiInline) return null;
    const key = sessionStorage.getItem('nebula_key') || localStorage.getItem('nebula_key');
    if (!key) return null;

    const line = model.getLineContent(position.lineNumber);
    const before = line.slice(0, position.column - 1);
    const after = line.slice(position.column - 1).trim();
    // Never hijack Tab indentation on whitespace-only lines or predict mid-line
    if (before.trim() === '') return null;
    if (after.length > 0 && after !== '}' && after !== ')') return null;

    // Debounce 420ms so we don't fire on every fast keystroke
    await new Promise(r => setTimeout(r, 420));
    if (token.isCancellationRequested) return null;

    if (aiAbort) aiAbort.abort();
    aiAbort = new AbortController();
    token.onCancellationRequested(() => aiAbort?.abort());

    const offset = model.getOffsetAt(position);
    const full = model.getValue();
    const prefix = full.slice(Math.max(0, offset - 1200), offset);
    const suffix = full.slice(offset, offset + 400);
    if (prefix.trim().length < 8) return null;

    const modelName = sessionStorage.getItem('nebula_ai_model') || localStorage.getItem('nebula_ai_model') || 'gemini-3.5-flash-lite';
    const proxyBase = (sessionStorage.getItem('nebula_ai_proxy') || localStorage.getItem('nebula_ai_proxy') || '').trim().replace(/\/+$/, '');
    const url = proxyBase
      ? `${proxyBase}/v1beta/models/${encodeURIComponent(modelName)}:generateContent`
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(key)}`;

    const prompt = `Complete the code at <CURSOR>. Return ONLY the raw code to insert at <CURSOR> (no markdown, no backticks, no explanation, max 5 lines).\nLanguage: ${model.getLanguageId()}\n\n${prefix}<CURSOR>${suffix}`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: aiAbort.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.15, maxOutputTokens: 120 }
        })
      });
      if (!res.ok || token.isCancellationRequested) return null;
      const data = await res.json();
      let text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      text = text.replace(/^```[\w]*\n?/, '').replace(/\n?```$/, '');
      text = text.replace(/^\n{2,}/, '\n').replace(/\n+$/, '');

      const indent = (line.match(/^(\s*)/) || ['', ''])[1];
      const nextLine = position.lineNumber < model.getLineCount()
        ? model.getLineContent(position.lineNumber + 1).trim()
        : '';
      if (after.startsWith('}') && /\n\s*\}$/.test(text)) {
        text = text.replace(/\n\s*\}$/, `\n${indent}`);
      } else if (nextLine.startsWith('}') && /\n\s*\}$/.test(text)) {
        text = text.replace(/\n\s*\}$/, '');
      }

      if (!text.trim()) return null;
      return text;
    } catch {
      return null;
    }
  }

  // =========================================================================
  // 4. CONTEXT DETECTION & HOVER/SNIPPETS/DIAGNOSTICS
  // =========================================================================
  function getCursorContext(model, position) {
    const line = model.getLineContent(position.lineNumber);
    const before = line.slice(0, position.column - 1);
    const trimmed = before.trim();

    if (/^\s*(\/\/|#)/.test(before) || /\s+\/\/\s/.test(before)) return { kind: 'comment' };

    let inSingle = false, inDouble = false, inBacktick = false;
    for (let i = 0; i < before.length; i++) {
      const ch = before[i];
      if (ch === '\\') { i++; continue; }
      if (ch === "'" && !inDouble && !inBacktick) inSingle = !inSingle;
      else if (ch === '"' && !inSingle && !inBacktick) inDouble = !inDouble;
      else if (ch === '`' && !inSingle && !inDouble) inBacktick = !inBacktick;
    }

    if (inSingle || inDouble || inBacktick) {
      if (/(?:import\s+.*from|from|require\s*\(|src\s*=|href\s*=)\s*["'`][^"'`]*$/.test(before)) return { kind: 'filepath' };
      if (/(?:class\s*=|getElementsByClassName\s*\()\s*["'`][^"'`]*$/.test(before) || /querySelector(?:All)?\s*\(\s*["'`]\.[^"'`]*$/.test(before)) return { kind: 'css_class' };
      if (/(?:id\s*=|getElementById\s*\()\s*["'`][^"'`]*$/.test(before) || /querySelector(?:All)?\s*\(\s*["'`]#[^"'`]*$/.test(before)) return { kind: 'css_id' };
      return { kind: 'string' };
    }

    // Chained or simple dot access: `a.b.c.` or `a.b`
    const chainMatch = before.match(/([A-Za-z_$][\w$]*(?:\([^)]*\))?(?:\.[A-Za-z_$][\w$]*(?:\([^)]*\))?)*)\.\s*([A-Za-z_$][\w$]*)?$/);
    if (chainMatch) return { kind: 'member', chain: chainMatch[1], prefix: chainMatch[2] || '' };

    if (trimmed.endsWith('.') || /\.[A-Za-z_-][\w-]*$/.test(before)) return { kind: 'css_dot_or_member', raw: before };

    return { kind: 'identifier', before };
  }

  const STD_HOVER = {
    console: '**console** — Browser/Node debugging console (`log`, `warn`, `error`, `table`).',
    fetch: '**fetch(input, init?)** → `Promise<Response>` — Asynchronous HTTP request.',
    Promise: '**Promise<T>** — Represents eventual completion or failure of an async operation.',
    localStorage: '**localStorage** — Persistent key/value browser storage (`getItem`, `setItem`).',
    document: '**document** — DOM entry point (`querySelector`, `getElementById`, `createElement`).',
    print: '**print(*objects, sep=" ", end="\\n")** — Print objects to stdout.',
    len: '**len(s)** → `int` — Return number of items in a container.',
    range: '**range(start, stop[, step])** — Immutable sequence of integers.'
  };

  function makeLangSnippets(monaco, lang) {
    const K = monaco.languages.CompletionItemKind;
    const R = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
    const list = [];
    const add = (label, insertText, detail) => {
      list.push({ label, kind: K.Snippet, insertText, insertTextRules: R, detail, sortText: '3_' + label });
    };
    if (lang === 'javascript' || lang === 'typescript') {
      add('clg', 'console.log(${1:value});', 'Console log');
      add('asyncfn', 'async function ${1:name}(${2:args}) {\n\t${3}\n}', 'Async function');
      add('trycatch', 'try {\n\t${1}\n} catch (${2:err}) {\n\tconsole.error(${2:err});\n}', 'Try / Catch');
      add('fetchget', 'const res = await fetch(${1:\'/api/data\'});\nconst data = await res.json();', 'Fetch GET JSON');
    } else if (lang === 'python') {
      add('def', 'def ${1:func_name}(${2:args}):\n\t${3:pass}', 'Function definition');
      add('ifmain', 'if __name__ == "__main__":\n\t${1:main()}', 'Main entrypoint');
      add('withopen', 'with open(${1:"file.txt"}, ${2:"r"}, encoding="utf-8") as f:\n\t${3:data = f.read()}', 'Open file');
    } else if (lang === 'html') {
      add('!', '<!DOCTYPE html>\n<html lang="en">\n<head>\n\t<meta charset="UTF-8" />\n\t<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n\t<title>${1:Document}</title>\n</head>\n<body>\n\t${2}\n</body>\n</html>', 'HTML5 Boilerplate');
    }
    return list;
  }

  function refreshDiagnostics(model) {
    if (!window.monaco || !window.editor) return;
    const m = model || window.editor.getModel();
    if (!m) return;
    const lang = m.getLanguageId();
    const text = m.getValue();
    const markers = [];

    if (lang === 'json') {
      try { if (text.trim()) JSON.parse(text); }
      catch (e) {
        markers.push({ severity: window.monaco.MarkerSeverity.Error, message: e.message || 'Invalid JSON', startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 });
      }
    }

    if (['javascript', 'typescript', 'python', 'cpp', 'c', 'rust', 'go', 'java', 'css'].includes(lang)) {
      const stack = [], pairs = { '(': ')', '[': ']', '{': '}' }, closeToOpen = { ')': '(', ']': '[', '}': '{' };
      const lines = text.split('\n');
      for (let ln = 0; ln < lines.length; ln++) {
        const line = lines[ln];
        let inStr = null;
        for (let col = 0; col < line.length; col++) {
          const ch = line[col];
          if (ch === '\\') { col++; continue; }
          if (!inStr && (ch === '"' || ch === "'" || ch === '`')) { inStr = ch; continue; }
          if (inStr === ch) { inStr = null; continue; }
          if (inStr) continue;
          if (!inStr && lang !== 'python' && ch === '/' && line[col + 1] === '/') break;
          if (!inStr && lang === 'python' && ch === '#') break;
          if (pairs[ch]) stack.push({ ch, ln: ln + 1, col: col + 1 });
          else if (closeToOpen[ch]) {
            const top = stack[stack.length - 1];
            if (!top || top.ch !== closeToOpen[ch]) {
              markers.push({ severity: window.monaco.MarkerSeverity.Error, message: `Unexpected '${ch}'`, startLineNumber: ln + 1, startColumn: col + 1, endLineNumber: ln + 1, endColumn: col + 2 });
            } else stack.pop();
          }
        }
      }
      if (stack.length) {
        const unclosed = stack[stack.length - 1];
        markers.push({ severity: window.monaco.MarkerSeverity.Error, message: `Unclosed '${unclosed.ch}'`, startLineNumber: unclosed.ln, startColumn: unclosed.col, endLineNumber: unclosed.ln, endColumn: unclosed.col + 1 });
      }
    }

    if (lang === 'python') {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (/^(?:def|class|if|elif|else|for|while|try|except|finally|with)\b.*[^:]$/.test(t) && !t.startsWith('#') && !t.endsWith('\\')) {
          markers.push({ severity: window.monaco.MarkerSeverity.Warning, message: 'Expected ":" at end of Python block header', startLineNumber: i + 1, startColumn: 1, endLineNumber: i + 1, endColumn: lines[i].length + 1 });
        }
      }
    }

    window.monaco.editor.setModelMarkers(m, 'nebulax-lint', markers);
  }

  // =========================================================================
  // 5. REGISTER ALL MONACO PROVIDERS
  // =========================================================================
  function registerProviders() {
    if (providersRegistered || !window.monaco) return;
    providersRegistered = true;
    const monaco = window.monaco;
    const R = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;

    // 0. Native Ghost-Text Inline Completions across ALL languages!
    monaco.languages.registerInlineCompletionsProvider('*', {
      provideInlineCompletions: async (model, position, context, token) => {
        if (!settings.autocomplete || !settings.inlineSuggest) return { items: [] };
        const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());

        let insertText = predictInstantGhost(model, position, idx);
        if (!insertText && settings.aiInline) {
          insertText = await predictAiGhost(model, position, token);
        }
        if (!insertText || token.isCancellationRequested) return { items: [] };

        return {
          items: [{
            insertText,
            range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column)
          }]
        };
      },
      freeInlineCompletions: () => {}
    });

    const targetLangs = ['javascript', 'typescript', 'python', 'html', 'css', 'cpp', 'c', 'rust', 'go', 'java', 'sql', 'shell'];

    targetLangs.forEach(lang => {
      // A. Context-Aware, Chained & Auto-Importing Completion
      monaco.languages.registerCompletionItemProvider(lang, {
        triggerCharacters: ['.', ':', '<', '"', "'", '/', '#', '@'],
        provideCompletionItems: (model, position) => {
          if (!settings.autocomplete) return { suggestions: [] };
          const ctx = getCursorContext(model, position);
          if (ctx.kind === 'comment' || ctx.kind === 'string') return { suggestions: [] };

          const word = model.getWordUntilPosition(position);
          const isImportLine = /^\s*(?:import|from)\s+/.test(ctx.before || '');
          if (ctx.kind === 'identifier' && word.word === '' && /\s$/.test(ctx.before || '') && !isImportLine) {
            return { suggestions: [] };
          }
          const range = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: word.endColumn
          };

          const fullText = model.getValue();
          const idx = indexWorkspace(window.getActiveFileName?.(), fullText);
          const suggestions = [];

          if (ctx.kind === 'filepath') {
            for (const f of idx.files) {
              suggestions.push({ label: f, kind: monaco.languages.CompletionItemKind.File, insertText: f, detail: 'Workspace file', sortText: '0_' + f, range });
            }
            const installedJs = window.NebulaPackages?.getAllInstalledImportNames?.()?.js || [];
            for (const pkg of installedJs) {
              suggestions.push({ label: pkg, kind: monaco.languages.CompletionItemKind.Module, insertText: pkg, detail: 'Installed npm package', sortText: '0_' + pkg, range });
            }
            return { suggestions };
          }
          if (lang === 'python' && /^\s*(?:import|from)\s+[A-Za-z0-9_]*$/.test(ctx.before || '')) {
            const installedPy = window.NebulaPackages?.getAllInstalledImportNames?.()?.python || [];
            for (const pkg of installedPy) {
              suggestions.push({ label: pkg, kind: monaco.languages.CompletionItemKind.Module, insertText: pkg, detail: `Installed in ${window.NebulaPackages?.getActiveVenv?.() || 'venv'}`, sortText: '00_' + pkg, range });
            }
            for (const f of idx.files) {
              if (f.endsWith('.py')) {
                const mod = f.replace(/\.py$/, '').replace(/\//g, '.');
                suggestions.push({ label: mod, kind: monaco.languages.CompletionItemKind.Module, insertText: mod, detail: `Workspace module (${f})`, sortText: '00_' + mod, range });
              }
            }
          }
          if (ctx.kind === 'css_class') {
            for (const [cls, loc] of idx.cssClasses.entries()) {
              suggestions.push({ label: cls, kind: monaco.languages.CompletionItemKind.Property, insertText: cls, detail: `CSS class (${loc.file}:${loc.line})`, sortText: '0_' + cls, range });
            }
            return { suggestions };
          }
          if (ctx.kind === 'css_id') {
            for (const [id, loc] of idx.cssIds.entries()) {
              suggestions.push({ label: id, kind: monaco.languages.CompletionItemKind.Property, insertText: id, detail: `CSS #id (${loc.file}:${loc.line})`, sortText: '0_' + id, range });
            }
            return { suggestions };
          }

          if (ctx.kind === 'member') {
            const chain = ctx.chain;
            const addMember = (m) => {
              const isMethod = m.k === 'Method';
              suggestions.push({
                label: m.n,
                kind: toCompletionKind(monaco, m.k),
                insertText: isMethod && settings.snippets ? buildSnippetForParams(m.n, m.p) : m.n,
                insertTextRules: isMethod && settings.snippets ? R : undefined,
                detail: m.p !== undefined ? `(${m.p})` : m.k,
                documentation: m.d || undefined,
                sortText: '0_' + m.n,
                range
              });
            };

            const resolvedType = resolveChainType(chain, idx);
            if (resolvedType && MEMBERS[resolvedType]) {
              MEMBERS[resolvedType].forEach(addMember);
              return { suggestions };
            }
            if (idx.objectKeys[chain]) {
              idx.objectKeys[chain].forEach(k => {
                suggestions.push({ label: k, kind: monaco.languages.CompletionItemKind.Field, insertText: k, detail: `Property of ${chain}`, sortText: '0_' + k, range });
              });
              return { suggestions };
            }
            const cls = idx.classes[resolvedType] || idx.classes[chain];
            if (cls) {
              cls.methods.forEach(m => addMember({ n: m.name, k: 'Method', p: m.params, d: `${cls.name}.${m.name}` }));
              cls.props.forEach(p => addMember({ n: p, k: 'Property', d: `${cls.name}.${p}` }));
              return { suggestions };
            }
            return { suggestions: [] };
          }

          if (lang === 'css' && ctx.kind === 'css_dot_or_member') {
            for (const [cls, loc] of idx.cssClasses.entries()) {
              suggestions.push({ label: cls, kind: monaco.languages.CompletionItemKind.Class, insertText: cls, detail: `Used in ${loc.file}:${loc.line}`, sortText: '0_' + cls, range });
            }
          }

          // Enclosing function parameters get highest priority (`00_`)
          const scopeParams = getEnclosingFunctionParams(model, position.lineNumber);
          const seen = new Set();
          for (const p of scopeParams) {
            seen.add(p);
            suggestions.push({ label: p, kind: monaco.languages.CompletionItemKind.Variable, insertText: p, detail: 'Parameter (current scope)', sortText: '00_' + p, range });
          }

          for (const sym of idx.symbols) {
            if (seen.has(sym.name)) continue;
            seen.add(sym.name);
            const isFn = sym.kind === 'Function';
            const rank = sym.isLocal ? '0_' : '1_';

            // Auto-import from other workspace files
            let additionalTextEdits;
            if (!sym.isLocal && settings.autoImport && (lang === 'javascript' || lang === 'typescript') && !fullText.includes(sym.name)) {
              additionalTextEdits = [{
                range: new monaco.Range(1, 1, 1, 1),
                text: `import { ${sym.name} } from './${sym.file}';\n`
              }];
            }

            suggestions.push({
              label: sym.name,
              kind: toCompletionKind(monaco, sym.kind),
              insertText: isFn && settings.snippets ? buildSnippetForParams(sym.name, sym.params) : sym.name,
              insertTextRules: isFn && settings.snippets ? R : undefined,
              detail: `${sym.type || sym.kind} • ${sym.file}:${sym.line}${additionalTextEdits ? ' (auto-import)' : ''}`,
              documentation: sym.doc || (isFn ? `${sym.name}(${sym.params})` : undefined),
              additionalTextEdits,
              sortText: rank + sym.name,
              range
            });
          }

          if (settings.snippets) {
            for (const snip of makeLangSnippets(monaco, lang)) {
              suggestions.push({ ...snip, range });
            }
          }

          return { suggestions };
        }
      });

      // B. Hover Docs
      monaco.languages.registerHoverProvider(lang, {
        provideHover: (model, position) => {
          if (!settings.hoverDocs) return null;
          const word = model.getWordAtPosition(position);
          if (!word) return null;
          const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());
          const sym = idx.byName.get(word.word);
          const contents = [];
          if (sym) {
            const sig = sym.kind === 'Function' ? `function ${sym.name}(${sym.params})` : `${sym.type || sym.kind} ${sym.name}`;
            contents.push({ value: `\`\`\`${lang}\n${sig}\n\`\`\`` });
            contents.push({ value: `Defined in \`${sym.file}:${sym.line}\`${sym.doc ? `\n\n${sym.doc}` : ''}` });
          } else if (STD_HOVER[word.word]) {
            contents.push({ value: STD_HOVER[word.word] });
          } else return null;

          return { range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn), contents };
        }
      });

      // C. Go to Definition
      monaco.languages.registerDefinitionProvider(lang, {
        provideDefinition: (model, position) => {
          const word = model.getWordAtPosition(position);
          if (!word) return null;
          const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());
          const sym = idx.byName.get(word.word);
          if (!sym) return null;
          if (sym.isLocal) return { uri: model.uri, range: new monaco.Range(sym.line, 1, sym.line, 1) };
          if (window.openFileAndJump) setTimeout(() => window.openFileAndJump(sym.file, sym.line, 1), 10);
          return null;
        }
      });

      // D. Document Symbols Outline
      monaco.languages.registerDocumentSymbolProvider(lang, {
        provideDocumentSymbols: (model) => {
          const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());
          return idx.symbols.filter(s => s.isLocal).map(s => ({
            name: s.name,
            detail: s.params ? `(${s.params})` : (s.type || s.kind),
            kind: monaco.languages.SymbolKind[s.kind] || monaco.languages.SymbolKind.Variable,
            range: new monaco.Range(s.line, 1, s.line, 1),
            selectionRange: new monaco.Range(s.line, 1, s.line, 1)
          }));
        }
      });
    });

    // E. Inlay Type Hints for JS/TS/Python
    ['javascript', 'typescript', 'python'].forEach(lang => {
      monaco.languages.registerInlayHintsProvider(lang, {
        provideInlayHints: (model, range) => {
          if (!settings.inlayHints) return { hints: [], dispose: () => {} };
          const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());
          const hints = [];
          for (const v of idx.localVarsOrder) {
            if (v.line < range.startLineNumber || v.line > range.endLineNumber) continue;
            if (!v.type || v.type === 'any') continue;
            const lineTxt = model.getLineContent(v.line);
            const col = lineTxt.indexOf(v.name);
            if (col === -1) continue;
            hints.push({
              kind: monaco.languages.InlayHintKind.Type,
              position: { lineNumber: v.line, column: col + v.name.length + 1 },
              label: `: ${v.type.replace('py_', '')}`,
              paddingLeft: false,
              paddingRight: true
            });
          }
          return { hints, dispose: () => {} };
        }
      });
    });

    // F. Signature Help
    ['javascript', 'typescript', 'python', 'cpp', 'c', 'rust', 'go', 'java'].forEach(lang => {
      monaco.languages.registerSignatureHelpProvider(lang, {
        signatureHelpTriggerCharacters: ['(', ','],
        provideSignatureHelp: (model, position) => {
          if (!settings.autocomplete || !settings.parameterHints) return null;
          const before = model.getValueInRange({ startLineNumber: position.lineNumber, startColumn: 1, endLineNumber: position.lineNumber, endColumn: position.column });
          const m = before.match(/([A-Za-z_$][\w$]*)\s*\(([^()]*)$/);
          if (!m) return null;
          const fnName = m[1], activeParam = (m[2].match(/,/g) || []).length;
          const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());
          const sym = idx.byName.get(fnName);
          if (sym && sym.kind === 'Function') {
            const params = sym.params ? sym.params.split(',').map(p => p.trim()).filter(Boolean) : [];
            return {
              dispose: () => {},
              value: {
                signatures: [{ label: `${sym.name}(${sym.params})`, documentation: sym.doc || `Defined in ${sym.file}:${sym.line}`, parameters: params.map(p => ({ label: p })) }],
                activeSignature: 0,
                activeParameter: Math.min(activeParam, Math.max(0, params.length - 1))
              }
            };
          }
          return null;
        }
      });
    });
  }

  function init(editor) {
    registerProviders();
    applyToEditor(editor);
  }

  window.NebulaIntelliSense = {
    getSettings,
    setSetting,
    applyToEditor,
    refreshDiagnostics,
    init
  };
})();
