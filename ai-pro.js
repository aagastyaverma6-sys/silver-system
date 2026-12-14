// NebulaX v3.0 — Multi-Provider AI Copilot, Markdown Chat, Custom Models & Ghost Engine
let originalCode = '';
let ghostDecorations = [];

function stripCodeFences(text) {
  const t = String(text || '').trim();
  const m = t.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)```$/);
  return m ? m[1].trim() : t;
}

function escapeHtmlAI(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Rich, safe Markdown renderer for AI Copilot & Agent chats
window.renderAIMarkdown = (mdText) => {
  const raw = String(mdText || '');
  const codeBlocks = [];

  // 1. Extract fenced code blocks first
  const withPlaceholders = raw.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang: lang || 'text', code: code.replace(/\n$/, '') });
    return `\x00CODEBLOCK_${idx}\x00`;
  });

  // 2. Escape remaining HTML
  let html = escapeHtmlAI(withPlaceholders);

  // 3. Inline formatting
  html = html
    .replace(/`([^`\n]+)`/g, '<code class="ai-inline-code">$1</code>')
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a class="ai-md-link" href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // 4. Block-level elements (headings, lists, blockquotes, hr)
  const lines = html.split('\n');
  const out = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };

  for (const line of lines) {
    if (line.includes('\x00CODEBLOCK_')) {
      closeLists();
      out.push(line);
      continue;
    }
    const h3 = line.match(/^###\s+(.+)$/);
    const h2 = line.match(/^##\s+(.+)$/);
    const h1 = line.match(/^#\s+(.+)$/);
    const ul = line.match(/^\s*[-*]\s+(.+)$/);
    const ol = line.match(/^\s*\d+\.\s+(.+)$/);
    const bq = line.match(/^&gt;\s?(.*)$/);

    if (h1) { closeLists(); out.push(`<h4 class="ai-md-h">${h1[1]}</h4>`); }
    else if (h2) { closeLists(); out.push(`<h5 class="ai-md-h">${h2[1]}</h5>`); }
    else if (h3) { closeLists(); out.push(`<h6 class="ai-md-h">${h3[1]}</h6>`); }
    else if (/^---+$/.test(line.trim())) { closeLists(); out.push('<hr class="nx-divider" />'); }
    else if (bq) { closeLists(); out.push(`<blockquote class="ai-md-quote">${bq[1]}</blockquote>`); }
    else if (ul) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) { out.push('<ul class="ai-md-list">'); inUl = true; }
      out.push(`<li>${ul[1]}</li>`);
    } else if (ol) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) { out.push('<ol class="ai-md-list">'); inOl = true; }
      out.push(`<li>${ol[1]}</li>`);
    } else if (!line.trim()) {
      closeLists();
      out.push('<div class="ai-md-spacer"></div>');
    } else {
      closeLists();
      out.push(`<p class="ai-md-p">${line}</p>`);
    }
  }
  closeLists();

  let rendered = out.join('');

  // 5. Restore fenced code blocks with Copy & Apply buttons
  rendered = rendered.replace(/\x00CODEBLOCK_(\d+)\x00/g, (_, idxStr) => {
    const blk = codeBlocks[Number(idxStr)];
    if (!blk) return '';
    const encoded = encodeURIComponent(blk.code);
    return `
      <div class="ai-code-block">
        <div class="ai-code-head">
          <span>${escapeHtmlAI(blk.lang)}</span>
          <div class="ai-code-actions">
            <button class="ai-code-btn" onclick="navigator.clipboard?.writeText(decodeURIComponent('${encoded}')); window.showToast?.('Copied code', 'success');">Copy</button>
            <button class="ai-code-btn" onclick="if(window.editor){ const s=window.editor.getSelection(); window.editor.executeEdits('ai-apply',[{range:s,text:decodeURIComponent('${encoded}'),forceMoveMarkers:true}]); window.showToast?.('Inserted into editor','success'); }">Insert</button>
          </div>
        </div>
        <pre><code>${escapeHtmlAI(blk.code)}</code></pre>
      </div>
    `;
  });

  return rendered;
};

// =========================================================================
// MULTI-PROVIDER MODEL REGISTRY & KEY MANAGEMENT
// =========================================================================
const DEFAULT_MODELS = [
  { group: 'Google Gemini', provider: 'gemini', id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite (Recommended)' },
  { group: 'Google Gemini', provider: 'gemini', id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { group: 'Google Gemini', provider: 'gemini', id: 'gemini-hydrogen-4', label: 'Gemini Hydrogen 4' },
  { group: 'Google Gemini', provider: 'gemini', id: 'gemini-argon-4', label: 'Gemini Argon 4' },
  { group: 'Google Gemini', provider: 'gemini', id: 'gemini-carbon-4', label: 'Gemini Carbon 4' },
  { group: 'Google Gemini', provider: 'gemini', id: 'gemini-neon-4', label: 'Gemini Neon 4' },
  { group: 'OpenRouter API', provider: 'openrouter', id: 'anthropic/claude-3.7-sonnet', label: 'OpenRouter: Claude 3.7 Sonnet' },
  { group: 'OpenRouter API', provider: 'openrouter', id: 'openai/gpt-4o', label: 'OpenRouter: GPT-4o' },
  { group: 'OpenRouter API', provider: 'openrouter', id: 'deepseek/deepseek-r1', label: 'OpenRouter: DeepSeek R1' },
  { group: 'OpenRouter API', provider: 'openrouter', id: 'meta-llama/llama-3.3-70b-instruct', label: 'OpenRouter: Llama 3.3 70B' },
  { group: 'OpenAI API', provider: 'openai', id: 'gpt-4o', label: 'OpenAI: GPT-4o' },
  { group: 'OpenAI API', provider: 'openai', id: 'gpt-4o-mini', label: 'OpenAI: GPT-4o Mini' },
  { group: 'OpenAI API', provider: 'openai', id: 'o3-mini', label: 'OpenAI: o3-mini' },
  { group: 'Anthropic Claude API', provider: 'claude', id: 'claude-3-7-sonnet-20250219', label: 'Claude 3.7 Sonnet' },
  { group: 'Anthropic Claude API', provider: 'claude', id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku' }
];

const KEY_STORAGE = {
  gemini: 'nebula_key',
  openrouter: 'nebula_openrouter_key',
  openai: 'nebula_openai_key',
  claude: 'nebula_claude_key'
};

function getProviderKey(provider) {
  const k = KEY_STORAGE[provider] || 'nebula_key';
  return (sessionStorage.getItem(k) || localStorage.getItem(k) || '').trim();
}

function setProviderKey(provider, val) {
  const k = KEY_STORAGE[provider];
  if (!k) return;
  const clean = (val || '').trim();
  if (!clean) {
    sessionStorage.removeItem(k);
    localStorage.removeItem(k);
  } else {
    sessionStorage.setItem(k, clean);
    localStorage.setItem(k, clean);
  }
}

function getCustomModels() {
  try {
    const raw = localStorage.getItem('nebula_custom_models_v3');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCustomModels(list) {
  try { localStorage.setItem('nebula_custom_models_v3', JSON.stringify(list)); } catch {}
}

function parseModelValue(rawVal) {
  const s = String(rawVal || 'gemini:gemini-3.5-flash-lite');
  if (s.includes(':')) {
    const idx = s.indexOf(':');
    return { provider: s.slice(0, idx), id: s.slice(idx + 1) };
  }
  return { provider: 'gemini', id: s };
}

function getActiveModelSpec() {
  const domModel = document.getElementById('ai-model-select')?.value || document.getElementById('agent-model-select')?.value;
  const stored = sessionStorage.getItem('nebula_ai_model') || localStorage.getItem('nebula_ai_model') || 'gemini:gemini-3.5-flash-lite';
  return parseModelValue(domModel || stored);
}

function populateModelSelects() {
  const custom = getCustomModels().map(m => ({ ...m, group: 'Custom Models' }));
  const all = [...DEFAULT_MODELS, ...custom];
  const groups = new Map();
  all.forEach(m => {
    if (!groups.has(m.group)) groups.set(m.group, []);
    groups.get(m.group).push(m);
  });

  const selects = [
    document.getElementById('ai-model-select'),
    document.getElementById('agent-model-select')
  ].filter(Boolean);

  let saved = sessionStorage.getItem('nebula_ai_model') || localStorage.getItem('nebula_ai_model') || 'gemini:gemini-3.5-flash-lite';
  if (saved === 'gemini-2.5-flash') saved = 'gemini:gemini-3.5-flash-lite';
  if (!saved.includes(':')) saved = `gemini:${saved}`;

  selects.forEach(sel => {
    sel.innerHTML = '';
    for (const [groupName, items] of groups.entries()) {
      const og = document.createElement('optgroup');
      og.label = groupName;
      items.forEach(it => {
        const opt = document.createElement('option');
        opt.value = `${it.provider}:${it.id}`;
        opt.textContent = it.label || `${it.provider}: ${it.id}`;
        og.appendChild(opt);
      });
      sel.appendChild(og);
    }
    if (Array.from(sel.options).some(o => o.value === saved)) {
      sel.value = saved;
    } else {
      sel.value = 'gemini:gemini-3.5-flash-lite';
    }
  });
}

function renderCustomModelsList() {
  const listEl = document.getElementById('ai-custom-models-list');
  if (!listEl) return;
  const custom = getCustomModels();
  if (!custom.length) {
    listEl.innerHTML = '<div class="colab-hint">No custom models added yet. Add any OpenRouter, OpenAI, Claude, or Gemini model above.</div>';
    return;
  }
  listEl.innerHTML = custom.map((m, i) => `
    <div class="pkg-row">
      <span class="pkg-ver">${escapeHtmlAI(m.provider)}</span>
      <span class="pkg-name" title="${escapeHtmlAI(m.id)}">${escapeHtmlAI(m.label || m.id)}</span>
      <button class="icon-btn-sm" title="Remove" onclick="window.NebulaAI.removeCustomModel(${i})">&times;</button>
    </div>
  `).join('');
}

window.openAISettingsModal = () => {
  window.closeAllModals?.();
  const overlay = document.getElementById('ai-settings-overlay');
  if (!overlay) return;
  overlay.style.display = 'flex';
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
  setVal('ai-set-gemini-key', getProviderKey('gemini'));
  setVal('ai-set-openrouter-key', getProviderKey('openrouter'));
  setVal('ai-set-openai-key', getProviderKey('openai'));
  setVal('ai-set-claude-key', getProviderKey('claude'));
  setVal('ai-set-proxy', sessionStorage.getItem('nebula_ai_proxy') || localStorage.getItem('nebula_ai_proxy') || '');
  renderCustomModelsList();
};

function saveAISettingsFromModal() {
  const g = id => document.getElementById(id)?.value || '';
  setProviderKey('gemini', g('ai-set-gemini-key'));
  setProviderKey('openrouter', g('ai-set-openrouter-key'));
  setProviderKey('openai', g('ai-set-openai-key'));
  setProviderKey('claude', g('ai-set-claude-key'));

  const proxy = g('ai-set-proxy').trim();
  if (!proxy) {
    sessionStorage.removeItem('nebula_ai_proxy');
    localStorage.removeItem('nebula_ai_proxy');
  } else {
    sessionStorage.setItem('nebula_ai_proxy', proxy);
    localStorage.setItem('nebula_ai_proxy', proxy);
  }
  window.showToast?.('AI API Keys & Proxy saved', 'success');
  printTerminal('[SYS] AI Provider Keys & CORS Proxy updated.', 'success');
}

function addCustomModelFromModal() {
  const provider = document.getElementById('ai-custom-provider')?.value || 'openrouter';
  const id = (document.getElementById('ai-custom-model-id')?.value || '').trim();
  const label = (document.getElementById('ai-custom-model-label')?.value || '').trim() || `${provider}: ${id}`;
  if (!id) {
    window.showToast?.('Enter a Model ID first', 'error');
    return;
  }
  const list = getCustomModels();
  list.push({ provider, id, label });
  saveCustomModels(list);
  populateModelSelects();
  renderCustomModelsList();

  // Auto-select the newly added model
  const fullVal = `${provider}:${id}`;
  sessionStorage.setItem('nebula_ai_model', fullVal);
  localStorage.setItem('nebula_ai_model', fullVal);
  ['ai-model-select', 'agent-model-select'].forEach(selId => {
    const el = document.getElementById(selId);
    if (el) el.value = fullVal;
  });

  document.getElementById('ai-custom-model-id').value = '';
  document.getElementById('ai-custom-model-label').value = '';
  window.showToast?.(`Added & selected ${label}`, 'success');
}

function removeCustomModel(idx) {
  const list = getCustomModels();
  list.splice(idx, 1);
  saveCustomModels(list);
  populateModelSelects();
  renderCustomModelsList();
}

function hasActiveKey() {
  const spec = getActiveModelSpec();
  return !!getProviderKey(spec.provider);
}

// =========================================================================
// UNIFIED MULTI-PROVIDER REQUEST ENGINE
// =========================================================================
window.ask = async (prompt) => {
  const { provider, id: model } = getActiveModelSpec();
  const key = getProviderKey(provider);
  if (!key) {
    printTerminal(`[ERR] ${provider.toUpperCase()} API Key missing. Click the AI Settings gear icon to add it.`, 'error');
    window.showToast?.(`${provider.toUpperCase()} API key missing`, 'error');
    throw new Error('key_missing');
  }

  const proxyBase = (sessionStorage.getItem('nebula_ai_proxy') || localStorage.getItem('nebula_ai_proxy') || '').trim();
  const withProxy = (url) => {
    if (!proxyBase) return [{ label: 'direct', url }];
    const sep = proxyBase.includes('?') ? '' : '?';
    return [{ label: 'direct', url }, { label: 'proxy', url: `${proxyBase}${sep}${encodeURIComponent(url)}` }];
  };

  let targetUrl = '';
  let headers = { 'Content-Type': 'application/json' };
  let body = '';

  if (provider === 'gemini') {
    targetUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });
  } else if (provider === 'openrouter') {
    targetUrl = 'https://openrouter.ai/api/v1/chat/completions';
    headers['Authorization'] = `Bearer ${key}`;
    headers['HTTP-Referer'] = window.location.origin || 'https://nebulax.ide';
    headers['X-Title'] = 'NebulaX v3.0';
    body = JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] });
  } else if (provider === 'openai') {
    targetUrl = 'https://api.openai.com/v1/chat/completions';
    headers['Authorization'] = `Bearer ${key}`;
    body = JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] });
  } else if (provider === 'claude') {
    targetUrl = 'https://api.anthropic.com/v1/messages';
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    body = JSON.stringify({ model, max_tokens: 4096, messages: [{ role: 'user', content: prompt }] });
  }

  for (const endpoint of withProxy(targetUrl)) {
    try {
      const r = await fetch(endpoint.url, { method: 'POST', headers, body });
      if (!r.ok) {
        const details = await r.text();
        printTerminal(`[ERR] ${provider} "${model}" failed via ${endpoint.label} (${r.status}).`, 'error');
        if (details) printTerminal(details.slice(0, 240), 'error');
        continue;
      }
      const d = await r.json();
      if (provider === 'gemini') return d?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      if (provider === 'openrouter' || provider === 'openai') return d?.choices?.[0]?.message?.content || '';
      if (provider === 'claude') return d?.content?.[0]?.text || '';
    } catch (e) {
      printTerminal(`[WARN] ${provider} ${endpoint.label} failed (${e?.message || 'network error'}).`, 'info');
    }
  }

  printTerminal('[ERR] All AI endpoints failed.', 'error');
  return '';
};

window.runAITransform = async (instruction, replaceSelectionOnly = true) => {
  if (!window.editor) return;
  const selection = window.editor.getSelection();
  const current = window.editor.getModel().getValueInRange(selection);
  const source = current.trim() ? current : window.editor.getValue();
  if (!source.trim()) {
    printTerminal('[WARN] Empty source for AI operation.', 'info');
    return;
  }

  printTerminal('[AI] Processing transformation...', 'info');
  window.showToast?.('AI processing...', 'info');
  const output = await window.ask(`${instruction}\n\n${source}`);
  if (!output) return;

  if (replaceSelectionOnly && current.trim()) {
    window.editor.executeEdits('ai-transform', [{ range: selection, text: stripCodeFences(output), forceMoveMarkers: true }]);
  } else if (replaceSelectionOnly) {
    window.editor.setValue(stripCodeFences(output));
  } else {
    printTerminal(`[AI RESULT]\n${output}`, 'success');
    appendAIChatMessage('assistant', output);
    window.switchSidebarView?.('ai');
  }
};

window.fixCodeWithAI = async () => {
  if (!window.editor) return;
  const code = window.editor.getValue();
  printTerminal('[AI] Requesting Ghost Fix...', 'info');
  window.showToast?.('Generating Ghost Fix...', 'info');
  const suggestion = await window.ask(`Act as an expert. Fix this code. Return ONLY code, no markdown fences:\n\n${code}`);
  if (!suggestion) return;
  originalCode = code;
  const ghostUi = document.getElementById('ghost-ui');
  if (ghostUi) ghostUi.style.display = 'flex';
  window.editor.setValue(stripCodeFences(suggestion));
  const lineCount = window.editor.getModel().getLineCount();
  ghostDecorations = window.editor.deltaDecorations([], [{
    range: new monaco.Range(1, 1, lineCount, 1),
    options: { isWholeLine: true, inlineClassName: 'ghost-text-decoration' }
  }]);
  printTerminal('[AI] Ghost Suggestion Loaded. Accept or Discard.', 'success');
};

window.summarizeCodeWithAI = async () => {
  await window.runAITransform('Summarize this code in short bullet points for a senior engineer:', false);
};

window.generateTestsWithAI = async () => {
  await window.runAITransform('Generate practical unit tests for this code. Return only the test code.', true);
};

window.acceptGhostCode = () => {
  if (window.editor) ghostDecorations = window.editor.deltaDecorations(ghostDecorations, []);
  const ghostUi = document.getElementById('ghost-ui');
  if (ghostUi) ghostUi.style.display = 'none';
  printTerminal('[SYS] Ghost suggestion accepted.', 'success');
  window.showToast?.('Ghost code accepted', 'success');
};

window.discardGhostCode = () => {
  if (window.editor) {
    window.editor.setValue(originalCode);
    ghostDecorations = window.editor.deltaDecorations(ghostDecorations, []);
  }
  const ghostUi = document.getElementById('ghost-ui');
  if (ghostUi) ghostUi.style.display = 'none';
  printTerminal('[SYS] Ghost suggestion discarded.', 'info');
};

window.openPromptLibrary = () => {
  const el = document.getElementById('prompt-overlay');
  if (el) el.style.display = 'flex';
};

window.applySuggestedPrompt = async (text) => {
  const el = document.getElementById('prompt-overlay');
  if (el) el.style.display = 'none';
  printTerminal(`[AI] Generating: ${text}`, 'info');
  const res = await window.ask(`Task: ${text}. Return ONLY code, no markdown fences.`);
  if (!res || !window.editor) return;
  const selection = window.editor.getSelection();
  window.editor.executeEdits('ai-insert', [{ range: selection, text: stripCodeFences(res), forceMoveMarkers: true }]);
};

function appendAIChatMessage(role, text) {
  const log = document.getElementById('ai-chat-log');
  if (!log) return;
  const msg = document.createElement('div');
  msg.className = `ai-msg ai-msg-${role}`;
  if (role === 'assistant') {
    msg.innerHTML = window.renderAIMarkdown(text);
  } else {
    msg.textContent = text;
  }
  log.appendChild(msg);
  log.scrollTop = log.scrollHeight;
}

window.sendAIChat = async () => {
  const input = document.getElementById('ai-chat-input');
  if (!input) return;
  const q = input.value.trim();
  if (!q) return;
  input.value = '';
  appendAIChatMessage('user', q);

  const activeCode = window.editor ? window.editor.getValue().slice(0, 4000) : '';
  const fullPrompt = activeCode
    ? `User question: ${q}\n\nContext (active editor file):\n${activeCode}`
    : q;

  try {
    const ans = await window.ask(fullPrompt);
    if (ans) appendAIChatMessage('assistant', ans);
    else appendAIChatMessage('assistant', 'No response returned. Check Terminal for details.');
  } catch {
    appendAIChatMessage('assistant', 'Configure your API key in the **AI Settings** (gear icon at top-right) first.');
  }
};

function initAIControls() {
  populateModelSelects();

  const modelSelects = [
    document.getElementById('ai-model-select'),
    document.getElementById('agent-model-select')
  ].filter(Boolean);

  modelSelects.forEach(sel => {
    sel.addEventListener('change', (e) => {
      const next = e.target.value;
      sessionStorage.setItem('nebula_ai_model', next);
      localStorage.setItem('nebula_ai_model', next);
      modelSelects.forEach(other => {
        if (other !== e.target) other.value = next;
      });
      printTerminal(`[AI] Model switched to ${next}`, 'info');
      window.showToast?.(`Model: ${next}`, 'info');
    });
  });

  const chatInput = document.getElementById('ai-chat-input');
  if (chatInput) {
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        window.sendAIChat();
      }
    });
  }
}

window.NebulaAI = {
  saveAISettingsFromModal,
  addCustomModelFromModal,
  removeCustomModel,
  hasActiveKey,
  getActiveModelSpec,
  populateModelSelects
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAIControls);
else initAIControls();
