// NebulaX v3.0 — Codebase-Aware Pro IntelliSense Engine
// Features: Workspace AST-like Indexer, Type Inference, Context-Aware Completions,
// Cross-File HTML/CSS/JS Awareness, Path Autocomplete, Dynamic Signature Help & Hover,
// Go-to-Definition, Document Symbols Outline, and Live Diagnostics.
(function () {
  const STORAGE_KEY = 'nebula_intellisense_v3';

  const DEFAULTS = {
    autocomplete: true,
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
      wordBasedSuggestions: ac ? 'currentDocument' : 'off',
      acceptSuggestionOnEnter: ac ? 'on' : 'off',
      tabCompletion: ac && settings.tabCompletion ? 'on' : 'off',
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
      formatOnType: !!settings.formatOnPaste,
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
  // 1. CODEBASE INDEXER (Functions, Classes, Objects, Types, CSS, HTML, Paths)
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
      } else {
        break;
      }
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
    if (/document\.querySelector|document\.getElementById|document\.createElement/.test(s)) return 'Element';
    if (/document\.querySelectorAll|getElementsBy/.test(s)) return 'NodeList';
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
    // Extract top-level keys from `{ a: 1, b() {}, ... }`
    const slice = text.slice(startIdx, startIdx + 1500);
    const keys = [];
    let depth = 0;
    let buf = '';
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
      files: [],          // all file paths
      symbols: [],        // { name, kind, params, doc, file, line, isLocal, type, keys }
      classes: {},        // className -> { name, file, line, doc, methods: [], props: [] }
      varTypes: {},       // varName -> typeName (scoped primarily to active file)
      objectKeys: {},     // varName -> [keys]
      cssClasses: new Map(), // className -> { file, line }
      cssIds: new Map(),     // idName -> { file, line }
      byName: new Map()      // name -> symbol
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

      // CSS classes & IDs
      if (ext === 'css' || ext === 'scss' || ext === 'html' || ext === 'htm') {
        for (const m of text.matchAll(/\.([a-zA-Z_-][\w-]{1,40})(?=[\s,{:.])/g)) {
          if (!index.cssClasses.has(m[1])) {
            index.cssClasses.set(m[1], { file: fname, line: getLineNumber(text, m.index) });
          }
        }
        for (const m of text.matchAll(/#([a-zA-Z_-][\w-]{1,40})(?=[\s,{:.])/g)) {
          if (!index.cssIds.has(m[1])) {
            index.cssIds.set(m[1], { file: fname, line: getLineNumber(text, m.index) });
          }
        }
      }
      if (ext === 'html' || ext === 'htm') {
        for (const m of text.matchAll(/\bclass\s*=\s*["']([^"']+)["']/g)) {
          const ln = getLineNumber(text, m.index);
          m[1].split(/\s+/).forEach(c => {
            if (c && !index.cssClasses.has(c)) index.cssClasses.set(c, { file: fname, line: ln });
          });
        }
        for (const m of text.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) {
          const ln = getLineNumber(text, m.index);
          if (m[1] && !index.cssIds.has(m[1])) index.cssIds.set(m[1], { file: fname, line: ln });
        }
      }

      // JS / TS indexing
      if (['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx'].includes(ext)) {
        // Functions: function foo(a, b)
        for (const m of text.matchAll(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/g)) {
          const line = getLineNumber(text, m.index);
          const sym = {
            name: m[1], kind: 'Function', params: m[2].trim(),
            doc: extractPrecedingDoc(lines, line - 1), file: fname, line, isLocal
          };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(sym.name)) index.byName.set(sym.name, sym);
        }
        // Arrow functions: const foo = (a, b) =>
        for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?\(([^)]*)\)\s*=>/g)) {
          const line = getLineNumber(text, m.index);
          const sym = {
            name: m[1], kind: 'Function', params: m[2].trim(),
            doc: extractPrecedingDoc(lines, line - 1), file: fname, line, isLocal
          };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(sym.name)) index.byName.set(sym.name, sym);
        }
        // Classes + methods + this.props
        for (const m of text.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+[A-Za-z_$][\w$]*)?\s*\{/g)) {
          const clsName = m[1];
          const line = getLineNumber(text, m.index);
          const bodySlice = text.slice(m.index, m.index + 6000);
          const methods = [];
          const props = [];
          for (const mm of bodySlice.matchAll(/^\s+(?:async\s+)?([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/gm)) {
            if (!['if', 'for', 'while', 'switch', 'catch'].includes(mm[1])) {
              methods.push({ name: mm[1], params: mm[2].trim() });
            }
          }
          for (const pm of bodySlice.matchAll(/this\.([A-Za-z_$][\w$]*)\s*=/g)) {
            if (!props.includes(pm[1])) props.push(pm[1]);
          }
          index.classes[clsName] = { name: clsName, file: fname, line, doc: extractPrecedingDoc(lines, line - 1), methods, props };
          const sym = { name: clsName, kind: 'Class', params: '', doc: index.classes[clsName].doc, file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(clsName)) index.byName.set(clsName, sym);
        }
        // Variables & Type Inference
        for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^\n;]+)/g)) {
          const vName = m[1];
          const rhs = m[2];
          if (/^(?:async\s+)?\([^)]*\)\s*=>/.test(rhs.trim())) continue; // already indexed as arrow fn
          const line = getLineNumber(text, m.index);
          const inferred = inferJsExprType(rhs);
          if (isLocal) index.varTypes[vName] = inferred;
          if (rhs.trim().startsWith('{')) {
            const keys = parseObjectKeys(text, m.index + m[0].indexOf('{'));
            if (isLocal) index.objectKeys[vName] = keys;
          }
          const sym = { name: vName, kind: 'Variable', params: '', type: inferred, doc: '', file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(vName)) index.byName.set(vName, sym);
        }
      }

      // Python indexing
      if (ext === 'py' || ext === 'ipynb') {
        for (const m of text.matchAll(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm)) {
          const line = getLineNumber(text, m.index);
          const sym = {
            name: m[1], kind: 'Function', params: m[2].replace(/\bself\s*,?\s*/, '').trim(),
            doc: extractPrecedingDoc(lines, line - 1), file: fname, line, isLocal
          };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(sym.name)) index.byName.set(sym.name, sym);
        }
        for (const m of text.matchAll(/^\s*class\s+([A-Za-z_]\w*)(?:\([^)]*\))?\s*:/gm)) {
          const clsName = m[1];
          const line = getLineNumber(text, m.index);
          const bodySlice = text.slice(m.index, m.index + 6000);
          const methods = [];
          const props = [];
          for (const mm of bodySlice.matchAll(/^\s+def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/gm)) {
            if (mm[1] !== '__init__') {
              methods.push({ name: mm[1], params: mm[2].replace(/\bself\s*,?\s*/, '').trim() });
            }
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
          const vName = m[1];
          const inferred = inferPyExprType(m[2]);
          if (isLocal) index.varTypes[vName] = inferred;
          const line = getLineNumber(text, m.index);
          const sym = { name: vName, kind: 'Variable', params: '', type: inferred, doc: '', file: fname, line, isLocal };
          index.symbols.push(sym);
          if (isLocal || !index.byName.has(vName)) index.byName.set(vName, sym);
        }
      }

      // Rust / Go / C++ / Java symbols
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
  // 2. MEMBER TABLES FOR DOT-COMPLETION (obj.)
  // =========================================================================
  const MEMBERS = {
    console: [
      { n: 'log', k: 'Method', p: '...data', d: 'Log output to console' },
      { n: 'warn', k: 'Method', p: '...data', d: 'Log warning message' },
      { n: 'error', k: 'Method', p: '...data', d: 'Log error message' },
      { n: 'table', k: 'Method', p: 'tabularData', d: 'Display array/object as table' },
      { n: 'time', k: 'Method', p: 'label', d: 'Start performance timer' },
      { n: 'timeEnd', k: 'Method', p: 'label', d: 'Stop timer and log elapsed ms' },
      { n: 'clear', k: 'Method', p: '', d: 'Clear console' }
    ],
    document: [
      { n: 'querySelector', k: 'Method', p: 'selector', d: 'First Element matching CSS selector' },
      { n: 'querySelectorAll', k: 'Method', p: 'selector', d: 'NodeList of all matching Elements' },
      { n: 'getElementById', k: 'Method', p: 'id', d: 'Element with matching id' },
      { n: 'createElement', k: 'Method', p: 'tagName', d: 'Create a new HTML Element' },
      { n: 'addEventListener', k: 'Method', p: 'type, listener', d: 'Attach event listener' },
      { n: 'body', k: 'Property', d: 'Document <body> element' },
      { n: 'head', k: 'Property', d: 'Document <head> element' },
      { n: 'title', k: 'Property', d: 'Document title string' }
    ],
    localStorage: [
      { n: 'getItem', k: 'Method', p: 'key', d: 'Read string value for key' },
      { n: 'setItem', k: 'Method', p: 'key, value', d: 'Store key/value string pair' },
      { n: 'removeItem', k: 'Method', p: 'key', d: 'Delete key' },
      { n: 'clear', k: 'Method', p: '', d: 'Clear all keys' }
    ],
    Math: [
      { n: 'max', k: 'Method', p: '...values', d: 'Largest of given numbers' },
      { n: 'min', k: 'Method', p: '...values', d: 'Smallest of given numbers' },
      { n: 'floor', k: 'Method', p: 'x', d: 'Round down to integer' },
      { n: 'ceil', k: 'Method', p: 'x', d: 'Round up to integer' },
      { n: 'round', k: 'Method', p: 'x', d: 'Round to nearest integer' },
      { n: 'random', k: 'Method', p: '', d: 'Random float in [0, 1)' },
      { n: 'abs', k: 'Method', p: 'x', d: 'Absolute value' },
      { n: 'sqrt', k: 'Method', p: 'x', d: 'Square root' },
      { n: 'pow', k: 'Method', p: 'base, exp', d: 'Power base^exp' },
      { n: 'PI', k: 'Constant', d: '3.141592653589793' }
    ],
    JSON: [
      { n: 'parse', k: 'Method', p: 'text', d: 'Parse JSON string to object' },
      { n: 'stringify', k: 'Method', p: 'value, replacer?, space?', d: 'Serialize value to JSON string' }
    ],
    Object: [
      { n: 'keys', k: 'Method', p: 'obj', d: 'Array of own enumerable keys' },
      { n: 'values', k: 'Method', p: 'obj', d: 'Array of own enumerable values' },
      { n: 'entries', k: 'Method', p: 'obj', d: 'Array of [key, value] pairs' },
      { n: 'assign', k: 'Method', p: 'target, ...sources', d: 'Copy properties to target' },
      { n: 'freeze', k: 'Method', p: 'obj', d: 'Make object immutable' }
    ],
    Promise: [
      { n: 'all', k: 'Method', p: 'iterable', d: 'Wait for all promises to resolve' },
      { n: 'allSettled', k: 'Method', p: 'iterable', d: 'Wait for all promises to settle' },
      { n: 'race', k: 'Method', p: 'iterable', d: 'First promise to settle' },
      { n: 'resolve', k: 'Method', p: 'value', d: 'Create resolved Promise' },
      { n: 'reject', k: 'Method', p: 'reason', d: 'Create rejected Promise' }
    ],
    Array: [
      { n: 'map', k: 'Method', p: '(item, i) => {}', d: 'Transform each element' },
      { n: 'filter', k: 'Method', p: '(item, i) => {}', d: 'Keep elements matching predicate' },
      { n: 'reduce', k: 'Method', p: '(acc, item) => {}, init', d: 'Reduce array to single value' },
      { n: 'forEach', k: 'Method', p: '(item, i) => {}', d: 'Iterate over elements' },
      { n: 'find', k: 'Method', p: '(item) => {}', d: 'First matching element' },
      { n: 'some', k: 'Method', p: '(item) => {}', d: 'True if any matches' },
      { n: 'every', k: 'Method', p: '(item) => {}', d: 'True if all match' },
      { n: 'includes', k: 'Method', p: 'value', d: 'Check membership' },
      { n: 'push', k: 'Method', p: '...items', d: 'Append to end' },
      { n: 'pop', k: 'Method', p: '', d: 'Remove last element' },
      { n: 'slice', k: 'Method', p: 'start?, end?', d: 'Shallow copy subarray' },
      { n: 'splice', k: 'Method', p: 'start, deleteCount, ...items', d: 'Modify array in place' },
      { n: 'join', k: 'Method', p: 'separator', d: 'Join elements into string' },
      { n: 'sort', k: 'Method', p: '(a, b) => a - b', d: 'Sort elements' },
      { n: 'length', k: 'Property', d: 'Number of elements' }
    ],
    String: [
      { n: 'trim', k: 'Method', p: '', d: 'Remove leading/trailing whitespace' },
      { n: 'split', k: 'Method', p: 'separator', d: 'Split into array of substrings' },
      { n: 'replace', k: 'Method', p: 'searchValue, replaceValue', d: 'Replace match' },
      { n: 'replaceAll', k: 'Method', p: 'searchValue, replaceValue', d: 'Replace all matches' },
      { n: 'includes', k: 'Method', p: 'searchString', d: 'Check substring' },
      { n: 'startsWith', k: 'Method', p: 'prefix', d: 'Check prefix' },
      { n: 'endsWith', k: 'Method', p: 'suffix', d: 'Check suffix' },
      { n: 'toLowerCase', k: 'Method', p: '', d: 'Convert to lowercase' },
      { n: 'toUpperCase', k: 'Method', p: '', d: 'Convert to uppercase' },
      { n: 'slice', k: 'Method', p: 'start, end?', d: 'Extract substring' },
      { n: 'match', k: 'Method', p: 'regexp', d: 'Match regex' },
      { n: 'length', k: 'Property', d: 'String length' }
    ],
    Element: [
      { n: 'addEventListener', k: 'Method', p: 'type, listener', d: 'Attach event listener' },
      { n: 'classList', k: 'Property', d: 'DOMTokenList (add, remove, toggle, contains)' },
      { n: 'innerHTML', k: 'Property', d: 'HTML content inside element' },
      { n: 'textContent', k: 'Property', d: 'Text content inside element' },
      { n: 'value', k: 'Property', d: 'Input/select value' },
      { n: 'style', k: 'Property', d: 'Inline CSSStyleDeclaration' },
      { n: 'setAttribute', k: 'Method', p: 'name, value', d: 'Set attribute' },
      { n: 'getAttribute', k: 'Method', p: 'name', d: 'Get attribute' },
      { n: 'appendChild', k: 'Method', p: 'node', d: 'Append child node' },
      { n: 'remove', k: 'Method', p: '', d: 'Remove element from DOM' }
    ],
    Response: [
      { n: 'json', k: 'Method', p: '', d: 'Parse response body as JSON (Promise)' },
      { n: 'text', k: 'Method', p: '', d: 'Read response body as text (Promise)' },
      { n: 'ok', k: 'Property', d: 'True if status 200-299' },
      { n: 'status', k: 'Property', d: 'HTTP status code' },
      { n: 'headers', k: 'Property', d: 'Response Headers object' }
    ],
    // Python types & modules
    py_list: [
      { n: 'append', k: 'Method', p: 'x', d: 'Add item to end' },
      { n: 'extend', k: 'Method', p: 'iterable', d: 'Extend list with iterable' },
      { n: 'pop', k: 'Method', p: 'i=-1', d: 'Remove and return item' },
      { n: 'sort', k: 'Method', p: 'key=None, reverse=False', d: 'Sort list in place' },
      { n: 'reverse', k: 'Method', p: '', d: 'Reverse list in place' },
      { n: 'index', k: 'Method', p: 'x', d: 'Find index of x' },
      { n: 'count', k: 'Method', p: 'x', d: 'Count occurrences of x' }
    ],
    py_dict: [
      { n: 'get', k: 'Method', p: 'key, default=None', d: 'Get value or default' },
      { n: 'keys', k: 'Method', p: '', d: 'View of keys' },
      { n: 'values', k: 'Method', p: '', d: 'View of values' },
      { n: 'items', k: 'Method', p: '', d: 'View of (key, value) pairs' },
      { n: 'update', k: 'Method', p: 'other', d: 'Update dict with key/values' },
      { n: 'pop', k: 'Method', p: 'key, default?', d: 'Remove key and return value' }
    ],
    py_str: [
      { n: 'strip', k: 'Method', p: 'chars=None', d: 'Strip whitespace' },
      { n: 'split', k: 'Method', p: 'sep=None', d: 'Split into list' },
      { n: 'join', k: 'Method', p: 'iterable', d: 'Join iterable of strings' },
      { n: 'replace', k: 'Method', p: 'old, new', d: 'Replace substring' },
      { n: 'lower', k: 'Method', p: '', d: 'Lowercase copy' },
      { n: 'upper', k: 'Method', p: '', d: 'Uppercase copy' },
      { n: 'startswith', k: 'Method', p: 'prefix', d: 'Check prefix' },
      { n: 'endswith', k: 'Method', p: 'suffix', d: 'Check suffix' },
      { n: 'format', k: 'Method', p: '*args, **kwargs', d: 'Format string' }
    ],
    os: [
      { n: 'path', k: 'Module', d: 'os.path utilities' },
      { n: 'getenv', k: 'Method', p: 'key, default=None', d: 'Read environment variable' },
      { n: 'listdir', k: 'Method', p: 'path="."', d: 'List directory entries' },
      { n: 'makedirs', k: 'Method', p: 'name, exist_ok=False', d: 'Create directories recursively' },
      { n: 'getcwd', k: 'Method', p: '', d: 'Current working directory' }
    ],
    json: [
      { n: 'loads', k: 'Method', p: 's', d: 'Deserialize JSON string' },
      { n: 'dumps', k: 'Method', p: 'obj, indent=None', d: 'Serialize object to JSON string' },
      { n: 'load', k: 'Method', p: 'fp', d: 'Read JSON from file' },
      { n: 'dump', k: 'Method', p: 'obj, fp, indent=None', d: 'Write JSON to file' }
    ]
  };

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
  // 3. CONTEXT DETECTION
  // =========================================================================
  function getCursorContext(model, position) {
    const line = model.getLineContent(position.lineNumber);
    const before = line.slice(0, position.column - 1);
    const trimmed = before.trim();

    // Inside single-line comment?
    if (/^\s*(\/\/|#)/.test(before) || /\s+\/\/\s/.test(before)) {
      return { kind: 'comment' };
    }

    // Check if inside quotes on this line
    let inSingle = false, inDouble = false, inBacktick = false;
    for (let i = 0; i < before.length; i++) {
      const ch = before[i];
      if (ch === '\\') { i++; continue; }
      if (ch === "'" && !inDouble && !inBacktick) inSingle = !inSingle;
      else if (ch === '"' && !inSingle && !inBacktick) inDouble = !inDouble;
      else if (ch === '`' && !inSingle && !inDouble) inBacktick = !inBacktick;
    }

    if (inSingle || inDouble || inBacktick) {
      if (/(?:import\s+.*from|from|require\s*\(|src\s*=|href\s*=)\s*["'`][^"'`]*$/.test(before)) {
        return { kind: 'filepath' };
      }
      if (/(?:class\s*=|getElementsByClassName\s*\()\s*["'`][^"'`]*$/.test(before) ||
          /querySelector(?:All)?\s*\(\s*["'`]\.[^"'`]*$/.test(before)) {
        return { kind: 'css_class' };
      }
      if (/(?:id\s*=|getElementById\s*\()\s*["'`][^"'`]*$/.test(before) ||
          /querySelector(?:All)?\s*\(\s*["'`]#[^"'`]*$/.test(before)) {
        return { kind: 'css_id' };
      }
      return { kind: 'string' };
    }

    // Dot access: `foo.` or `foo.bar`
    const dotMatch = before.match(/([A-Za-z_$][\w$]*)\.\s*([A-Za-z_$][\w$]*)?$/);
    if (dotMatch) {
      return { kind: 'member', object: dotMatch[1], prefix: dotMatch[2] || '' };
    }

    // CSS class / id trigger in CSS
    if (trimmed.endsWith('.') || /\.[A-Za-z_-][\w-]*$/.test(before)) {
      return { kind: 'css_dot_or_member', raw: before };
    }

    return { kind: 'identifier', before };
  }

  // =========================================================================
  // 4. HOVER DOCS & SNIPPETS
  // =========================================================================
  const STD_HOVER = {
    console: '**console** — Browser/Node debugging console (`log`, `warn`, `error`, `table`).',
    fetch: '**fetch(input, init?)** → `Promise<Response>` — Asynchronous HTTP request.',
    Promise: '**Promise<T>** — Represents eventual completion or failure of an async operation.',
    localStorage: '**localStorage** — Persistent key/value browser storage (`getItem`, `setItem`).',
    document: '**document** — DOM entry point (`querySelector`, `getElementById`, `createElement`).',
    print: '**print(*objects, sep=" ", end="\\n")** — Print objects to stdout.',
    len: '**len(s)** → `int` — Return number of items in a container.',
    range: '**range(start, stop[, step])** — Immutable sequence of integers.',
    enumerate: '**enumerate(iterable, start=0)** — Yield `(index, value)` pairs.'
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
      add('forof', 'for (const ${1:item} of ${2:items}) {\n\t${3}\n}', 'For...of loop');
    } else if (lang === 'python') {
      add('def', 'def ${1:func_name}(${2:args}):\n\t${3:pass}', 'Function definition');
      add('ifmain', 'if __name__ == "__main__":\n\t${1:main()}', 'Main entrypoint');
      add('withopen', 'with open(${1:"file.txt"}, ${2:"r"}, encoding="utf-8") as f:\n\t${3:data = f.read()}', 'Open file');
      add('dataclass', '@dataclass\nclass ${1:Model}:\n\t${2:name}: str\n\t${3:value}: int = 0', 'Dataclass');
    } else if (lang === 'html') {
      add('!', '<!DOCTYPE html>\n<html lang="en">\n<head>\n\t<meta charset="UTF-8" />\n\t<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n\t<title>${1:Document}</title>\n</head>\n<body>\n\t${2}\n</body>\n</html>', 'HTML5 Boilerplate');
    }
    return list;
  }

  // =========================================================================
  // 5. LIVE DIAGNOSTICS (Squiggly Markers)
  // =========================================================================
  function refreshDiagnostics(model) {
    if (!window.monaco || !window.editor) return;
    const m = model || window.editor.getModel();
    if (!m) return;
    const lang = m.getLanguageId();
    const text = m.getValue();
    const markers = [];

    if (lang === 'json') {
      try {
        if (text.trim()) JSON.parse(text);
      } catch (e) {
        const msg = e.message || 'Invalid JSON';
        markers.push({
          severity: window.monaco.MarkerSeverity.Error,
          message: msg,
          startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2
        });
      }
    }

    if (['javascript', 'typescript', 'python', 'cpp', 'c', 'rust', 'go', 'java', 'css'].includes(lang)) {
      // Fast bracket balance check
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
          if (!inStr && (ch === '"' || ch === "'" || ch === '`')) { inStr = ch; continue; }
          if (inStr === ch) { inStr = null; continue; }
          if (inStr) continue;
          if (!inStr && lang !== 'python' && ch === '/' && line[col + 1] === '/') break;
          if (!inStr && lang === 'python' && ch === '#') break;
          if (pairs[ch]) stack.push({ ch, ln: ln + 1, col: col + 1 });
          else if (closeToOpen[ch]) {
            const top = stack[stack.length - 1];
            if (!top || top.ch !== closeToOpen[ch]) {
              markers.push({
                severity: window.monaco.MarkerSeverity.Error,
                message: `Unexpected '${ch}'`,
                startLineNumber: ln + 1, startColumn: col + 1, endLineNumber: ln + 1, endColumn: col + 2
              });
            } else {
              stack.pop();
            }
          }
        }
      }
      if (stack.length) {
        const unclosed = stack[stack.length - 1];
        markers.push({
          severity: window.monaco.MarkerSeverity.Error,
          message: `Unclosed '${unclosed.ch}'`,
          startLineNumber: unclosed.ln, startColumn: unclosed.col, endLineNumber: unclosed.ln, endColumn: unclosed.col + 1
        });
      }
    }

    if (lang === 'python') {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (/^(?:def|class|if|elif|else|for|while|try|except|finally|with)\b.*[^:]$/.test(t) && !t.startsWith('#') && !t.endsWith('\\')) {
          markers.push({
            severity: window.monaco.MarkerSeverity.Warning,
            message: 'Expected ":" at end of Python block header',
            startLineNumber: i + 1, startColumn: 1, endLineNumber: i + 1, endColumn: lines[i].length + 1
          });
        }
      }
    }

    window.monaco.editor.setModelMarkers(m, 'nebulax-lint', markers);
  }

  // =========================================================================
  // 6. REGISTER ALL MONACO PROVIDERS
  // =========================================================================
  function registerProviders() {
    if (providersRegistered || !window.monaco) return;
    providersRegistered = true;
    const monaco = window.monaco;
    const R = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;

    const targetLangs = ['javascript', 'typescript', 'python', 'html', 'css', 'cpp', 'c', 'rust', 'go', 'java', 'sql', 'shell'];

    targetLangs.forEach(lang => {
      // A. Context-Aware & Codebase-Aware Completion
      monaco.languages.registerCompletionItemProvider(lang, {
        triggerCharacters: ['.', ':', '<', '"', "'", '/', '#', '@'],
        provideCompletionItems: (model, position) => {
          if (!settings.autocomplete) return { suggestions: [] };
          const ctx = getCursorContext(model, position);
          if (ctx.kind === 'comment' || ctx.kind === 'string') return { suggestions: [] };

          const word = model.getWordUntilPosition(position);
          const range = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: word.endColumn
          };

          const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());
          const suggestions = [];

          // 1. File path completion
          if (ctx.kind === 'filepath') {
            for (const f of idx.files) {
              suggestions.push({
                label: f,
                kind: monaco.languages.CompletionItemKind.File,
                insertText: f,
                detail: 'Workspace file',
                sortText: '0_' + f,
                range
              });
            }
            return { suggestions };
          }

          // 2. CSS Class / ID completion in HTML & JS
          if (ctx.kind === 'css_class') {
            for (const [cls, loc] of idx.cssClasses.entries()) {
              suggestions.push({
                label: cls,
                kind: monaco.languages.CompletionItemKind.Property,
                insertText: cls,
                detail: `CSS class (${loc.file}:${loc.line})`,
                sortText: '0_' + cls,
                range
              });
            }
            return { suggestions };
          }
          if (ctx.kind === 'css_id') {
            for (const [id, loc] of idx.cssIds.entries()) {
              suggestions.push({
                label: id,
                kind: monaco.languages.CompletionItemKind.Property,
                insertText: id,
                detail: `CSS #id (${loc.file}:${loc.line})`,
                sortText: '0_' + id,
                range
              });
            }
            return { suggestions };
          }

          // 3. Dot Member Completion (obj.)
          if (ctx.kind === 'member') {
            const obj = ctx.object;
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

            // Direct global object (console., document., Math., os., json.)
            if (MEMBERS[obj]) {
              MEMBERS[obj].forEach(addMember);
              return { suggestions };
            }

            // Inferred variable type (arr., str., el., res., user.)
            const inferredType = idx.varTypes[obj];
            if (inferredType && MEMBERS[inferredType]) {
              MEMBERS[inferredType].forEach(addMember);
              return { suggestions };
            }

            // Workspace object literal keys (config.)
            if (idx.objectKeys[obj]) {
              idx.objectKeys[obj].forEach(k => {
                suggestions.push({
                  label: k,
                  kind: monaco.languages.CompletionItemKind.Field,
                  insertText: k,
                  detail: `Property of ${obj}`,
                  sortText: '0_' + k,
                  range
                });
              });
              return { suggestions };
            }

            // Workspace Class instance or Class static (u = new User(); u.)
            const cls = idx.classes[inferredType] || idx.classes[obj];
            if (cls) {
              cls.methods.forEach(m => addMember({ n: m.name, k: 'Method', p: m.params, d: `${cls.name}.${m.name}` }));
              cls.props.forEach(p => addMember({ n: p, k: 'Property', d: `${cls.name}.${p}` }));
              return { suggestions };
            }

            return { suggestions: [] };
          }

          // 4. CSS selector completion inside .css files
          if (lang === 'css' && ctx.kind === 'css_dot_or_member') {
            for (const [cls, loc] of idx.cssClasses.entries()) {
              suggestions.push({
                label: cls,
                kind: monaco.languages.CompletionItemKind.Class,
                insertText: cls,
                detail: `Used in ${loc.file}:${loc.line}`,
                sortText: '0_' + cls,
                range
              });
            }
          }

          // 5. Normal identifier position: Local Symbols -> Workspace Symbols -> Snippets
          const seen = new Set();
          for (const sym of idx.symbols) {
            if (seen.has(sym.name)) continue;
            seen.add(sym.name);
            const isFn = sym.kind === 'Function';
            const rank = sym.isLocal ? '0_' : '1_';
            suggestions.push({
              label: sym.name,
              kind: toCompletionKind(monaco, sym.kind),
              insertText: isFn && settings.snippets ? buildSnippetForParams(sym.name, sym.params) : sym.name,
              insertTextRules: isFn && settings.snippets ? R : undefined,
              detail: `${sym.type || sym.kind} • ${sym.file}:${sym.line}`,
              documentation: sym.doc || (isFn ? `${sym.name}(${sym.params})` : undefined),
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

      // B. Codebase-Aware Hover Documentation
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
          } else {
            return null;
          }

          return {
            range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
            contents
          };
        }
      });

      // C. Codebase-Aware Go to Definition (F12 / Ctrl+Click)
      monaco.languages.registerDefinitionProvider(lang, {
        provideDefinition: (model, position) => {
          const word = model.getWordAtPosition(position);
          if (!word) return null;
          const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());
          const sym = idx.byName.get(word.word);
          if (!sym) return null;
          if (sym.isLocal) {
            return {
              uri: model.uri,
              range: new monaco.Range(sym.line, 1, sym.line, 1)
            };
          }
          // Cross-file jump via NebulaX workbench helper if user triggers F12
          if (window.openFileAndJump) {
            setTimeout(() => window.openFileAndJump(sym.file, sym.line, 1), 10);
          }
          return null;
        }
      });

      // D. Document Symbols Outline (Ctrl+Shift+O)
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

    // E. Codebase-Aware Signature Help (Parameter Hints)
    ['javascript', 'typescript', 'python', 'cpp', 'c', 'rust', 'go', 'java'].forEach(lang => {
      monaco.languages.registerSignatureHelpProvider(lang, {
        signatureHelpTriggerCharacters: ['(', ','],
        provideSignatureHelp: (model, position) => {
          if (!settings.autocomplete || !settings.parameterHints) return null;
          const before = model.getValueInRange({
            startLineNumber: position.lineNumber,
            startColumn: 1,
            endLineNumber: position.lineNumber,
            endColumn: position.column
          });
          const m = before.match(/([A-Za-z_$][\w$]*)\s*\(([^()]*)$/);
          if (!m) return null;

          const fnName = m[1];
          const activeParam = (m[2].match(/,/g) || []).length;
          const idx = indexWorkspace(window.getActiveFileName?.(), model.getValue());
          const sym = idx.byName.get(fnName);

          if (sym && sym.kind === 'Function') {
            const params = sym.params ? sym.params.split(',').map(p => p.trim()).filter(Boolean) : [];
            return {
              dispose: () => {},
              value: {
                signatures: [{
                  label: `${sym.name}(${sym.params})`,
                  documentation: sym.doc || `Defined in ${sym.file}:${sym.line}`,
                  parameters: params.map(p => ({ label: p }))
                }],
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
    const ed = editor || window.editor;
    if (ed) {
      refreshDiagnostics(ed.getModel());
      ed.onDidChangeModelContent(() => {
        clearTimeout(diagTimer);
        diagTimer = setTimeout(() => refreshDiagnostics(ed.getModel()), 450);
      });
      ed.onDidChangeModelLanguage(() => {
        refreshDiagnostics(ed.getModel());
      });
    }
  }

  window.NebulaIntelliSense = {
    getSettings,
    setSetting,
    applyToEditor,
    refreshDiagnostics,
    init
  };
})();
