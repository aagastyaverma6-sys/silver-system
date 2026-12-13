// NebulaX v3.0 — AI Copilot & Ghost Engine
let originalCode = '';
let ghostDecorations = [];

function stripCodeFences(text) {
  const t = String(text || '').trim();
  const m = t.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)```$/);
  return m ? m[1].trim() : t;
}

window.ask = async (prompt) => {
  const key = sessionStorage.getItem('nebula_key') || localStorage.getItem('nebula_key');
  if (!key) {
    printTerminal('[ERR] AI Key missing. Open AI Copilot sidebar to authenticate.', 'error');
    window.showToast?.('Gemini API key missing', 'error');
    throw new Error('key_missing');
  }

  const domModel = document.getElementById('ai-model-select')?.value || document.getElementById('agent-model-select')?.value;
  const model = domModel || sessionStorage.getItem('nebula_ai_model') || localStorage.getItem('nebula_ai_model') || 'gemini-3.5-flash-lite';
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
  const proxyBase = (sessionStorage.getItem('nebula_ai_proxy') || localStorage.getItem('nebula_ai_proxy') || '').trim();
  const requestBody = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] });

  const endpoints = [{ label: 'direct', url: apiUrl }];
  if (proxyBase) {
    const separator = proxyBase.includes('?') ? '' : '?';
    endpoints.push({
      label: 'proxy',
      url: `${proxyBase}${separator}${encodeURIComponent(apiUrl)}`
    });
  }

  for (const endpoint of endpoints) {
    try {
      const r = await fetch(endpoint.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody
      });

      if (!r.ok) {
        const details = await r.text();
        printTerminal(`[ERR] AI request failed for model "${model}" via ${endpoint.label} (${r.status}).`, 'error');
        if (r.status === 400 || r.status === 401 || r.status === 403) {
          printTerminal('[HINT] Check API key or set an AI proxy URL in AI Copilot.', 'info');
        }
        if (details) printTerminal(details.slice(0, 240), 'error');
        continue;
      }

      const d = await r.json();
      return d?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } catch (e) {
      printTerminal(`[WARN] AI ${endpoint.label} failed (${e?.message || 'network error'}).`, 'info');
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
  msg.textContent = text;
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
    appendAIChatMessage('assistant', 'Configure your Gemini API key above first.');
  }
};

function initAIControls() {
  const saveBtn = document.getElementById('save-key');
  const keyInput = document.getElementById('ai-key');
  const savedKey = sessionStorage.getItem('nebula_key') || localStorage.getItem('nebula_key');
  if (keyInput && savedKey) {
    keyInput.value = savedKey;
    sessionStorage.setItem('nebula_key', savedKey);
  }
  if (saveBtn && keyInput) {
    saveBtn.onclick = () => {
      const val = keyInput.value.trim();
      if (!val) {
        sessionStorage.removeItem('nebula_key');
        localStorage.removeItem('nebula_key');
        printTerminal('[SYS] Gemini API Key cleared.', 'info');
        return;
      }
      sessionStorage.setItem('nebula_key', val);
      localStorage.setItem('nebula_key', val);
      printTerminal('[SYS] Gemini API Key saved.', 'success');
      window.showToast?.('AI Key authenticated', 'success');
    };
  }

  const saveProxyBtn = document.getElementById('save-proxy');
  const proxyInput = document.getElementById('ai-proxy');
  const savedProxy = sessionStorage.getItem('nebula_ai_proxy') || localStorage.getItem('nebula_ai_proxy');
  if (proxyInput && savedProxy) {
    proxyInput.value = savedProxy;
    sessionStorage.setItem('nebula_ai_proxy', savedProxy);
  }
  if (saveProxyBtn && proxyInput) {
    saveProxyBtn.onclick = () => {
      const proxy = proxyInput.value.trim();
      if (!proxy) {
        sessionStorage.removeItem('nebula_ai_proxy');
        localStorage.removeItem('nebula_ai_proxy');
        printTerminal('[SYS] AI Proxy cleared.', 'info');
        return;
      }
      sessionStorage.setItem('nebula_ai_proxy', proxy);
      localStorage.setItem('nebula_ai_proxy', proxy);
      printTerminal('[SYS] CORS Proxy saved (shared by AI & Colab).', 'success');
      window.showToast?.('CORS Proxy saved', 'success');
    };
  }

  const modelSelects = [
    document.getElementById('ai-model-select'),
    document.getElementById('agent-model-select')
  ].filter(Boolean);
  let savedModel = sessionStorage.getItem('nebula_ai_model') || localStorage.getItem('nebula_ai_model') || 'gemini-3.5-flash-lite';
  if (savedModel === 'gemini-2.5-flash') savedModel = 'gemini-3.5-flash-lite';
  modelSelects.forEach(sel => {
    if (Array.from(sel.options).some(o => o.value === savedModel)) {
      sel.value = savedModel;
    } else {
      sel.value = 'gemini-3.5-flash-lite';
    }
    sessionStorage.setItem('nebula_ai_model', sel.value);
    localStorage.setItem('nebula_ai_model', sel.value);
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

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAIControls);
else initAIControls();
