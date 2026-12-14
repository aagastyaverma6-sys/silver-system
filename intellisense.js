// NebulaX v3.0 — Pro IntelliSense, Autocomplete, Snippets, Hover Docs, Signature Help & Cross-File VFS Symbols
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

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {}
  }

  function applyToEditor(editor) {
    const ed = editor || window.editor;
    if (!ed) return;
    const ac = !!settings.autocomplete;
    ed.updateOptions({
      quickSuggestions: ac && settings.quickSuggestions ? { other: true, comments: false, strings: true } : false,
      suggestOnTriggerCharacters: ac,
      wordBasedSuggestions: ac ? 'allDocuments' : 'off',
      acceptSuggestionOnEnter: ac ? 'on' : 'off',
      tabCompletion: ac && settings.tabCompletion ? 'on' : 'off',
      snippetSuggestions: ac && settings.snippets ? 'inline' : 'none',
      parameterHints: { enabled: ac && !!settings.parameterHints },
      hover: { enabled: !!settings.hoverDocs },
      autoClosingBrackets: settings.autoClose ? 'always' : 'never',
      autoClosingQuotes: settings.autoClose ? 'always' : 'never',
      autoSurround: settings.autoClose ? 'languageDefined' : 'never',
      linkedEditing: !!settings.linkedEditing,
      bracketPairColorization: { enabled: !!settings.bracketColors },
      guides: {
        indentation: !!settings.indentGuides,
        bracketPairs: !!settings.bracketColors
      },
      formatOnPaste: !!settings.formatOnPaste,
      formatOnType: !!settings.formatOnPaste,
      inlayHints: { enabled: settings.inlayHints ? 'on' : 'off' },
      'semanticHighlighting.enabled': true,
      suggest: {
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

  // Extract symbols across all VFS workspace files
  function getVfsSymbols() {
    if (!settings.vfsSymbols || typeof window.vfsListFiles !== 'function') return [];
    const files = window.vfsListFiles() || [];
    const seen = new Set();
    const out = [];
    const addSym = (name, detail, kind) => {
      if (!name || name.length < 2 || seen.has(name)) return;
      seen.add(name);
      out.push({ name, detail, kind });
    };

    for (const f of files) {
      if (!f || f.isFolder || typeof f.content !== 'string') continue;
      const text = f.content.slice(0, 25000);
      const fname = f.name;
      // JS/TS functions & variables
      for (const m of text.matchAll(/\b(?:function|class)\s+([A-Za-z_$][\w$]*)/g)) {
        addSym(m[1], `Workspace (${fname})`, 'Function');
      }
      for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g)) {
        addSym(m[1], `Variable (${fname})`, 'Variable');
      }
      // Python defs & classes
      for (const m of text.matchAll(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/gm)) {
        addSym(m[1], `Python def (${fname})`, 'Function');
      }
      for (const m of text.matchAll(/^\s*class\s+([A-Za-z_]\w*)/gm)) {
        addSym(m[1], `Python class (${fname})`, 'Class');
      }
      // Rust / Go / C++
      for (const m of text.matchAll(/\b(?:fn|func|struct|enum|trait|interface)\s+([A-Za-z_]\w*)/g)) {
        addSym(m[1], `Symbol (${fname})`, 'Struct');
      }
      // CSS classes & IDs
      if (fname.endsWith('.css') || fname.endsWith('.html')) {
        for (const m of text.matchAll(/\.([a-zA-Z_-][\w-]{1,32})\s*\{/g)) {
          addSym(m[1], `CSS class (${fname})`, 'Property');
        }
      }
    }
    return out.slice(0, 180);
  }

  // Hover Documentation Database
  const HOVER_DOCS = {
    // JS / Web
    console: '**console** — Browser/Node debugging console (`log`, `warn`, `error`, `table`, `time`).',
    fetch: '**fetch(input, init?)** → `Promise<Response>`\n\nStarts an asynchronous HTTP request and resolves to the `Response` object.',
    Promise: '**Promise<T>** — Represents the eventual completion (or failure) of an asynchronous operation.',
    localStorage: '**localStorage** — Persistent key/value web storage scoped to the origin (`getItem`, `setItem`, `removeItem`).',
    document: '**document** — DOM entry point (`querySelector`, `querySelectorAll`, `createElement`, `getElementById`).',
    window: '**window** — Global browser window object.',
    addEventListener: '**addEventListener(type, listener, options?)** — Attaches an event handler to the target.',
    querySelector: '**querySelector(selectors)** → `Element | null`\n\nReturns the first element matching the CSS selector.',
    JSON: '**JSON** — `JSON.parse(text)` & `JSON.stringify(value, replacer?, space?)`.',
    useState: '**useState(initialState)** → `[state, setState]`\n\nReact Hook for local component state.',
    useEffect: '**useEffect(setup, dependencies?)** — React Hook to synchronize with external systems.',
    // Python
    print: '**print(*objects, sep=" ", end="\\n")** — Prints objects to standard output.',
    len: '**len(s)** → `int` — Returns the number of items in a container.',
    range: '**range(start, stop[, step])** — Immutable sequence of numbers.',
    enumerate: '**enumerate(iterable, start=0)** — Yields `(index, value)` pairs.',
    zip: '**zip(*iterables, strict=False)** — Aggregates elements from each iterable.',
    sorted: '**sorted(iterable, key=None, reverse=False)** — Returns a new sorted list.',
    open: '**open(file, mode="r", encoding=None)** — Opens a file and returns a file object.',
    isinstance: '**isinstance(obj, classinfo)** → `bool` — Checks if object is an instance of class/tuple.',
    // Rust / Go / C++
    println: '**println!(fmt, ...)** — Prints formatted text with a newline.',
    fmt: '**fmt** — Go standard formatted I/O package (`Println`, `Printf`, `Sprintf`, `Errorf`).',
    std: '**std** — Standard library namespace.',
    SELECT: '**SELECT** *columns* **FROM** *table* [**WHERE** *condition*] [**ORDER BY** ...] [**LIMIT** *n*];'
  };

  // Signature Help Database
  const SIGNATURES = {
    fetch: {
      label: 'fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>',
      params: [
        { label: 'input', doc: 'URL string or Request object' },
        { label: 'init', doc: 'Optional { method, headers, body, signal, ... }' }
      ]
    },
    addEventListener: {
      label: 'addEventListener(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions)',
      params: [
        { label: 'type', doc: 'Event name (e.g. "click", "input", "keydown")' },
        { label: 'listener', doc: 'Callback receiving the Event object' },
        { label: 'options', doc: 'Optional { capture, once, passive }' }
      ]
    },
    setTimeout: {
      label: 'setTimeout(handler: Function, timeout?: number, ...args): number',
      params: [
        { label: 'handler', doc: 'Function to execute after delay' },
        { label: 'timeout', doc: 'Delay in milliseconds (default 0)' }
      ]
    },
    print: {
      label: 'print(*values, sep=" ", end="\\n", file=sys.stdout, flush=False)',
      params: [
        { label: '*values', doc: 'Values to print' },
        { label: 'sep=" "', doc: 'Separator between values' },
        { label: 'end="\\n"', doc: 'String appended after last value' }
      ]
    },
    range: {
      label: 'range(start: int, stop?: int, step?: int)',
      params: [
        { label: 'start', doc: 'Start value (or stop if 1 arg)' },
        { label: 'stop', doc: 'Exclusive upper bound' },
        { label: 'step', doc: 'Increment step (default 1)' }
      ]
    },
    enumerate: {
      label: 'enumerate(iterable, start=0)',
      params: [
        { label: 'iterable', doc: 'Sequence or iterator' },
        { label: 'start=0', doc: 'Starting index' }
      ]
    },
    open: {
      label: 'open(file, mode="r", encoding="utf-8")',
      params: [
        { label: 'file', doc: 'Path to file' },
        { label: 'mode="r"', doc: '"r", "w", "a", "rb", "wb"' },
        { label: 'encoding="utf-8"', doc: 'Text encoding' }
      ]
    }
  };

  function makeSnippets(monaco, lang) {
    const K = monaco.languages.CompletionItemKind;
    const R = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
    const list = [];
    const add = (label, insertText, detail, kind = K.Snippet) => {
      list.push({ label, kind, insertText, insertTextRules: R, detail });
    };

    if (lang === 'javascript' || lang === 'typescript') {
      add('clg', 'console.log(${1:value});', 'Console log');
      add('arrow', 'const ${1:fn} = (${2:args}) => {\n\t${3}\n};', 'Arrow function');
      add('asyncfn', 'async function ${1:name}(${2:args}) {\n\t${3}\n}', 'Async function');
      add('trycatch', 'try {\n\t${1}\n} catch (${2:err}) {\n\tconsole.error(${2:err});\n}', 'Try / Catch block');
      add('fetchget', 'const res = await fetch(${1:\'/api/data\'});\nconst data = await res.json();', 'Fetch GET JSON');
      add('fetchpost', 'const res = await fetch(${1:\'/api/data\'}, {\n\tmethod: \'POST\',\n\theaders: { \'Content-Type\': \'application/json\' },\n\tbody: JSON.stringify(${2:payload})\n});', 'Fetch POST JSON');
      add('forof', 'for (const ${1:item} of ${2:items}) {\n\t${3}\n}', 'For...of loop');
      add('promise', 'new Promise((resolve, reject) => {\n\t${1}\n})', 'New Promise');
      add('useState', 'const [${1:state}, set${1/(.*)/${1:/capitalize}/}] = useState(${2:initial});', 'React useState Hook');
      add('useEffect', 'useEffect(() => {\n\t${1}\n\treturn () => {${2}};\n}, [${3}]);', 'React useEffect Hook');
      // Builtins
      ['fetch', 'localStorage', 'sessionStorage', 'JSON.stringify', 'JSON.parse', 'Promise.all', 'Promise.allSettled',
       'document.querySelector', 'document.querySelectorAll', 'document.createElement', 'setTimeout', 'setInterval',
       'Array.from', 'Object.entries', 'Object.keys', 'Object.values', 'Math.max', 'Math.min', 'Math.random'].forEach(sym => {
        list.push({ label: sym, kind: K.Function, insertText: sym, detail: 'JS / Web API' });
      });
    } else if (lang === 'python') {
      add('def', 'def ${1:func_name}(${2:args}):\n\t${3:pass}', 'Function definition');
      add('asyncdef', 'async def ${1:func_name}(${2:args}):\n\t${3:pass}', 'Async function');
      add('class', 'class ${1:ClassName}:\n\tdef __init__(self, ${2:args}):\n\t\t${3:pass}', 'Class with __init__');
      add('ifmain', 'if __name__ == "__main__":\n\t${1:main()}', 'Main entrypoint');
      add('withopen', 'with open(${1:"file.txt"}, ${2:"r"}, encoding="utf-8") as f:\n\t${3:data = f.read()}', 'Context manager open()');
      add('tryexcept', 'try:\n\t${1}\nexcept Exception as e:\n\tprint(f"Error: {e}")', 'Try / Except block');
      add('listcomp', '[${1:x} for ${2:x} in ${3:items} if ${4:True}]', 'List comprehension');
      add('dataclass', '@dataclass\nclass ${1:Model}:\n\t${2:name}: str\n\t${3:value}: int = 0', 'Python dataclass');
      ['print', 'len', 'range', 'enumerate', 'zip', 'sorted', 'reversed', 'map', 'filter', 'isinstance', 'open',
       'input', 'sum', 'min', 'max', 'any', 'all', 'dict', 'list', 'set', 'tuple',
       'import json', 'import os', 'import sys', 'import math', 'import random', 'import asyncio',
       'from pathlib import Path', 'from dataclasses import dataclass', 'import numpy as np', 'import pandas as pd'].forEach(sym => {
        list.push({ label: sym, kind: K.Function, insertText: sym, detail: 'Python Stdlib / Builtin' });
      });
    } else if (lang === 'html') {
      add('!', '<!DOCTYPE html>\n<html lang="en">\n<head>\n\t<meta charset="UTF-8" />\n\t<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n\t<title>${1:Document}</title>\n</head>\n<body>\n\t${2}\n</body>\n</html>', 'HTML5 Boilerplate');
      add('linkcss', '<link rel="stylesheet" href="${1:styles.css}" />', 'Link Stylesheet');
      add('scriptsrc', '<script src="${1:app.js}"></script>', 'Script Tag');
      add('flexdiv', '<div style="display: flex; align-items: center; gap: ${1:12px};">\n\t${2}\n</div>', 'Flex Container');
      add('btn', '<button type="${1:button}" class="${2:btn}">${3:Click Me}</button>', 'Button');
      add('form', '<form action="${1:#}" method="${2:post}">\n\t${3}\n</form>', 'Form');
    } else if (lang === 'css') {
      add('flexcenter', 'display: flex;\nalign-items: center;\njustify-content: center;', 'Flexbox Center');
      add('grid', 'display: grid;\ngrid-template-columns: repeat(${1:3}, minmax(0, 1fr));\ngap: ${2:16px};', 'CSS Grid');
      add('glass', 'background: rgba(255, 255, 255, 0.08);\nbackdrop-filter: blur(12px);\nborder: 1px solid rgba(255, 255, 255, 0.14);', 'Glassmorphism');
      add('media', '@media (max-width: ${1:768px}) {\n\t${2}\n}', 'Media Query');
      add('root', ':root {\n\t--${1:primary}: ${2:#58a6ff};\n}', 'CSS Variables');
    } else if (lang === 'cpp' || lang === 'c') {
      add('main', 'int main() {\n\t${1}\n\treturn 0;\n}', 'main() function');
      add('cout', 'std::cout << ${1:"Hello"} << std::endl;', 'std::cout');
      add('fori', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ++${1:i}) {\n\t${3}\n}', 'For loop');
      add('vec', 'std::vector<${1:int}> ${2:v};', 'std::vector');
    } else if (lang === 'rust') {
      add('fn', 'fn ${1:name}(${2}) -> ${3:()} {\n\t${4}\n}', 'Rust function');
      add('println', 'println!("${1:{:?}}", ${2:val});', 'println! macro');
      add('struct', '#[derive(Debug, Clone)]\nstruct ${1:Name} {\n\t${2:field}: ${3:String},\n}', 'Struct with Debug/Clone');
      add('match', 'match ${1:expr} {\n\t${2:pattern} => ${3:expr},\n\t_ => ${4:()},\n}', 'Match expression');
    } else if (lang === 'go') {
      add('main', 'package main\n\nimport "fmt"\n\nfunc main() {\n\t${1:fmt.Println("Hello")}\n}', 'Go main package');
      add('iferr', 'if err != nil {\n\treturn ${1:err}\n}', 'Go error check');
      add('goroutine', 'go func() {\n\t${1}\n}()', 'Goroutine');
    } else if (lang === 'sql') {
      add('select', 'SELECT ${1:*}\nFROM ${2:table_name}\nWHERE ${3:1=1}\nLIMIT ${4:50};', 'SELECT query');
      add('createtable', 'CREATE TABLE ${1:users} (\n\tid INTEGER PRIMARY KEY AUTOINCREMENT,\n\t${2:name} TEXT NOT NULL\n);', 'CREATE TABLE');
    }
    return list;
  }

  function registerProviders() {
    if (providersRegistered || !window.monaco) return;
    providersRegistered = true;
    const monaco = window.monaco;

    const targetLangs = ['javascript', 'typescript', 'python', 'html', 'css', 'cpp', 'c', 'rust', 'go', 'java', 'sql', 'shell'];

    targetLangs.forEach(lang => {
      monaco.languages.registerCompletionItemProvider(lang, {
        triggerCharacters: ['.', ':', '<', '"', "'", '/', '@'],
        provideCompletionItems: (model, position) => {
          if (!settings.autocomplete) return { suggestions: [] };
          const word = model.getWordUntilPosition(position);
          const range = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: word.endColumn
          };

          const suggestions = [];
          if (settings.snippets) {
            for (const item of makeSnippets(monaco, lang)) {
              suggestions.push({ ...item, range });
            }
          }

          // Cross-file VFS symbols
          for (const sym of getVfsSymbols()) {
            const kindMap = {
              Function: monaco.languages.CompletionItemKind.Function,
              Class: monaco.languages.CompletionItemKind.Class,
              Variable: monaco.languages.CompletionItemKind.Variable,
              Struct: monaco.languages.CompletionItemKind.Struct,
              Property: monaco.languages.CompletionItemKind.Property
            };
            suggestions.push({
              label: sym.name,
              kind: kindMap[sym.kind] || monaco.languages.CompletionItemKind.Text,
              insertText: sym.name,
              detail: sym.detail,
              range
            });
          }

          return { suggestions };
        }
      });

      monaco.languages.registerHoverProvider(lang, {
        provideHover: (model, position) => {
          if (!settings.hoverDocs) return null;
          const word = model.getWordAtPosition(position);
          if (!word) return null;
          const doc = HOVER_DOCS[word.word];
          if (!doc) return null;
          return {
            range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
            contents: [{ value: doc }]
          };
        }
      });
    });

    ['javascript', 'typescript', 'python'].forEach(lang => {
      monaco.languages.registerSignatureHelpProvider(lang, {
        signatureHelpTriggerCharacters: ['(', ','],
        provideSignatureHelp: (model, position) => {
          if (!settings.autocomplete || !settings.parameterHints) return null;
          const textBefore = model.getValueInRange({
            startLineNumber: position.lineNumber,
            startColumn: 1,
            endLineNumber: position.lineNumber,
            endColumn: position.column
          });
          const m = textBefore.match(/([A-Za-z_]\w*)\s*\(([^()]*)$/);
          if (!m) return null;
          const sig = SIGNATURES[m[1]];
          if (!sig) return null;
          const activeParam = (m[2].match(/,/g) || []).length;
          return {
            dispose: () => {},
            value: {
              signatures: [{
                label: sig.label,
                parameters: sig.params.map(p => ({ label: p.label, documentation: p.doc }))
              }],
              activeSignature: 0,
              activeParameter: Math.min(activeParam, sig.params.length - 1)
            }
          };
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
    init
  };
})();
