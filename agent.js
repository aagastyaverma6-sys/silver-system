// NebulaX v3.0 — Full-Fledged Autonomous Coding Agent (Plan + Batch Actions + Self-Healing + DOM Verification)
(function () {
  let isRunning = false;
  let stopRequested = false;
  let pendingApprovalResolve = null;
  let planCardEl = null;

  const AGENT_SYSTEM_PROMPT = `You are NebulaX v3.0 Full-Fledged Autonomous Software Engineer inside a browser IDE.
You can architect, build, debug, run, and verify complete web apps, games, dashboards, utilities, and Python/JS programs.

IDE ENVIRONMENT FACTS:
- Files live in a Virtual File System (VFS). Nested paths like "src/app.js" or "components/nav.css" work automatically.
- Web Preview automatically bundles local <link rel="stylesheet" href="...">, <script src="...">, and local SVG <img src="...svg"> from VFS into index.html (or the active HTML file).
- Python runs via Browser Python (Pyodide), Remote Jupyter, or Judge0. JS runs via Node/Browser JS.

RESPONSE FORMAT:
Respond with ONLY a single valid JSON object (no markdown fences, no extra commentary).
You may return EITHER a single tool call:
{
  "thought": "concise reasoning",
  "tool": "tool_name",
  "args": { ... }
}
OR a batch of multiple sequential tool calls (great for creating/updating multiple files in one turn):
{
  "thought": "concise reasoning",
  "actions": [
    { "tool": "write_file", "args": { "path": "index.html", "content": "..." } },
    { "tool": "write_file", "args": { "path": "src/styles.css", "content": "..." } }
  ]
}

AVAILABLE TOOLS:
- set_plan: args: { "steps": [{ "label": "Scaffold HTML/CSS", "status": "done | active | pending" }] } (updates live task checklist)
- list_files: args: {}
- read_file: args: { "path": "src/app.js", "start_line": 1, "end_line": 200 } (returns line-numbered content)
- write_file: args: { "path": "index.html", "content": "complete file content" }
- edit_file: args: { "path": "src/app.js", "old_text": "exact snippet", "new_text": "replacement", "replace_all": false }
- multi_edit: args: { "path": "src/app.js", "edits": [{ "old_text": "...", "new_text": "..." }] }
- search_files: args: { "query": "regex or text" }
- create_folder: args: { "path": "src/components" }
- rename_file: args: { "old_path": "a.js", "new_path": "b.js" }
- delete_file: args: { "path": "old.js" }
- run_terminal: args: { "command": "node src/app.js" } (supports ls, cat, node <file>, python <file>, js <code>, py <code>)
- run_code: args: { "path": "index.html" } (opens file and runs Web Preview or Python/Judge0 runtime)
- get_preview_state: args: {} (returns Web Preview console logs, JS errors, DOM title, rendered text, and element counts)
- done: args: { "summary": "concise summary of what was built/fixed and verified" }

ENGINEERING RULES:
1. For complex tasks, start with set_plan (you can batch set_plan + initial file writes together!).
2. Build complete, polished, responsive, production-quality code — never leave TODOs or placeholders.
3. After building or modifying code, ALWAYS run it (run_code or run_terminal) and check get_preview_state to verify zero errors and non-empty rendered UI. If any error appears, fix it before calling "done".
4. Finish with "done" once verified.`;

  function setStatusBadge(text, running = false) {
    const badge = document.getElementById('agent-status-badge');
    if (!badge) return;
    badge.textContent = text;
    badge.classList.toggle('running', running);
  }

  function appendAgentCard(kind, title, body = '', files = []) {
    const log = document.getElementById('agent-log');
    if (!log) return null;
    const card = document.createElement('div');
    card.className = `agent-card agent-${kind}`;

    const head = document.createElement('div');
    head.className = 'agent-card-head';
    head.textContent = title;
    card.appendChild(head);

    if (body) {
      const bodyEl = document.createElement('div');
      bodyEl.className = 'agent-card-body';
      bodyEl.textContent = body;
      card.appendChild(bodyEl);
    }

    if (files.length) {
      const linkWrap = document.createElement('div');
      files.forEach(path => {
        const btn = document.createElement('button');
        btn.className = 'agent-file-link';
        btn.textContent = path;
        btn.title = `Open ${path} in editor`;
        btn.onclick = () => window.vfsOpenFile?.(path);
        linkWrap.appendChild(btn);
      });
      card.appendChild(linkWrap);
    }

    log.appendChild(card);
    log.scrollTop = log.scrollHeight;
    return card;
  }

  function renderPlanCard(steps = []) {
    const log = document.getElementById('agent-log');
    if (!log || !Array.isArray(steps)) return;
    if (!planCardEl || !planCardEl.isConnected) {
      planCardEl = document.createElement('div');
      planCardEl.className = 'agent-card agent-info';
      log.appendChild(planCardEl);
    }
    planCardEl.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'agent-card-head';
    const doneCount = steps.filter(s => s.status === 'done').length;
    head.textContent = `Execution Plan (${doneCount}/${steps.length})`;
    planCardEl.appendChild(head);

    const ul = document.createElement('ul');
    ul.className = 'agent-plan-list';
    steps.forEach(s => {
      const li = document.createElement('li');
      const st = s.status || 'pending';
      li.className = `agent-plan-item ${st}`;
      const marker = st === 'done' ? '✓' : st === 'active' ? '▸' : '○';
      li.textContent = `${marker} ${s.label || ''}`;
      ul.appendChild(li);
    });
    planCardEl.appendChild(ul);
    log.scrollTop = log.scrollHeight;
  }

  function extractJson(text) {
    if (!text) return null;
    const cleaned = text.trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try { return JSON.parse(cleaned); } catch {}
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try { return JSON.parse(cleaned.slice(start, end + 1)); } catch {}
    }
    return null;
  }

  function waitForApproval(toolName, args) {
    return new Promise((resolve) => {
      const bar = document.getElementById('agent-approval-bar');
      const desc = document.getElementById('agent-approval-desc');
      if (!bar || !desc) { resolve(true); return; }
      desc.textContent = `Approve ${toolName}(${JSON.stringify(args).slice(0, 90)})?`;
      bar.style.display = 'flex';
      pendingApprovalResolve = (ok) => {
        bar.style.display = 'none';
        pendingApprovalResolve = null;
        resolve(ok);
      };
    });
  }

  window.resolveAgentApproval = (ok) => {
    if (pendingApprovalResolve) pendingApprovalResolve(ok);
  };

  function fuzzyReplace(content, oldText, newText, replaceAll = false) {
    if (content.includes(oldText)) {
      return { ok: true, result: replaceAll ? content.split(oldText).join(newText) : content.replace(oldText, newText) };
    }
    // Fallback: match ignoring trailing whitespace per line
    const normLines = (s) => s.split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n');
    const normContent = normLines(content);
    const normOld = normLines(oldText);
    const idx = normContent.indexOf(normOld);
    if (idx === -1) return { ok: false, result: content };
    const beforeLines = normContent.slice(0, idx).split('\n').length - 1;
    const oldLineCount = normOld.split('\n').length;
    const origLines = content.split('\n');
    origLines.splice(beforeLines, oldLineCount, ...newText.split('\n'));
    return { ok: true, result: origLines.join('\n') };
  }

  function refreshPreviewIfOpen(path) {
    if (/\.(html?|css|js|svg|md)$/i.test(path || '')) {
      const panel = document.getElementById('preview-panel');
      if (panel && !panel.classList.contains('preview-hidden')) {
        window.renderHtmlPreview?.(false);
      }
    }
  }

  function getPreviewStateReport() {
    const previewLogs = Array.isArray(window.__nebulaPreviewLogs) ? window.__nebulaPreviewLogs : [];
    const outEl = document.getElementById('output-content');
    const runtimeText = outEl ? outEl.innerText.trim() : '';

    let domSummary = '(preview iframe unavailable)';
    try {
      const iframe = document.getElementById('web-viewer');
      const doc = iframe?.contentDocument;
      if (doc && doc.body) {
        const title = doc.title || '(no title)';
        const text = (doc.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 600);
        const elemCount = doc.body.querySelectorAll('*').length;
        const canvasCount = doc.body.querySelectorAll('canvas,svg').length;
        domSummary = `Title: ${title} | Elements: ${elemCount} | Canvas/SVG: ${canvasCount}\nVisible Text: ${text || '(empty)'}`;
      }
    } catch (e) {
      domSummary = `(DOM inspect error: ${e.message})`;
    }

    return [
      '=== WEB PREVIEW DOM ===',
      domSummary,
      '',
      '=== PREVIEW CONSOLE & ERRORS ===',
      previewLogs.length ? previewLogs.join('\n') : '(no console logs/errors)',
      '',
      '=== RUNTIME OUTPUT ===',
      runtimeText ? runtimeText.slice(-1200) : '(empty)'
    ].join('\n');
  }

  async function executeSingleTool(tool, args = {}) {
    const files = window.getWorkspaceFiles ? window.getWorkspaceFiles() : [];
    const activeName = window.getActiveFileName ? window.getActiveFileName() : '';
    const getLiveContent = (f) => (f.name === activeName && window.editor ? window.editor.getValue() : (f.content || ''));

    switch (tool) {
      case 'set_plan': {
        renderPlanCard(args.steps || []);
        return `Plan updated (${(args.steps || []).length} steps).`;
      }

      case 'list_files':
        return files.map(f => {
          if (f.isFolder) return `[DIR] ${f.name}/`;
          const c = getLiveContent(f);
          return `${f.name} (${c.length} bytes, ${c.split('\n').length} lines)`;
        }).join('\n') || '(empty)';

      case 'read_file': {
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return `Error: File '${args.path}' not found.`;
        const lines = getLiveContent(f).split('\n');
        const start = Math.max(1, Number(args.start_line) || 1);
        const end = Math.min(lines.length, Number(args.end_line) || Math.min(lines.length, start + 249));
        const numbered = lines.slice(start - 1, end).map((l, i) => `${start + i} | ${l}`).join('\n');
        const suffix = end < lines.length ? `\n... (${lines.length - end} more lines)` : '';
        return numbered + suffix;
      }

      case 'write_file': {
        if (!args.path) return 'Error: Missing path.';
        const cleanPath = String(args.path).replace(/^\/+/, '');
        const content = String(args.content ?? '');
        window.vfsWriteFile?.(cleanPath, content);
        window.vfsOpenFile?.(cleanPath);
        refreshPreviewIfOpen(cleanPath);
        return `Wrote ${content.length} chars (${content.split('\n').length} lines) to ${cleanPath}`;
      }

      case 'edit_file': {
        if (!args.path) return 'Error: Missing path.';
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return `Error: File '${args.path}' not found.`;
        const current = getLiveContent(f);
        const oldText = String(args.old_text ?? '');
        const newText = String(args.new_text ?? '');
        if (!oldText) return 'Error: old_text is required.';
        const res = fuzzyReplace(current, oldText, newText, !!args.replace_all);
        if (!res.ok) return `Error: old_text not found in ${args.path}. Use read_file to check exact lines.`;
        window.vfsWriteFile?.(args.path, res.result);
        window.vfsOpenFile?.(args.path);
        refreshPreviewIfOpen(args.path);
        return `Edited ${args.path} (${res.result.split('\n').length} lines).`;
      }

      case 'multi_edit': {
        if (!args.path || !Array.isArray(args.edits)) return 'Error: path and edits[] required.';
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return `Error: File '${args.path}' not found.`;
        let content = getLiveContent(f);
        let applied = 0;
        for (const ed of args.edits) {
          const res = fuzzyReplace(content, String(ed.old_text ?? ''), String(ed.new_text ?? ''), !!ed.replace_all);
          if (!res.ok) return `Error: edit #${applied + 1} failed — old_text not found in ${args.path}.`;
          content = res.result;
          applied++;
        }
        window.vfsWriteFile?.(args.path, content);
        window.vfsOpenFile?.(args.path);
        refreshPreviewIfOpen(args.path);
        return `Applied ${applied} edits to ${args.path}.`;
      }

      case 'search_files': {
        const q = String(args.query || '');
        if (!q) return 'Error: Missing query.';
        let re = null;
        try { re = new RegExp(q, 'i'); } catch { re = null; }
        const hits = [];
        files.filter(f => !f.isFolder).forEach(f => {
          getLiveContent(f).split('\n').forEach((line, idx) => {
            const matched = re ? re.test(line) : line.toLowerCase().includes(q.toLowerCase());
            if (matched) hits.push(`${f.name}:${idx + 1}: ${line.trim()}`);
          });
        });
        return hits.length ? hits.slice(0, 50).join('\n') : '(no matches)';
      }

      case 'create_folder': {
        if (!args.path) return 'Error: Missing path.';
        window.vfsCreateFolder?.(String(args.path).replace(/^\/+|\/+$/g, ''));
        return `Created folder ${args.path}`;
      }

      case 'rename_file': {
        if (!args.old_path || !args.new_path) return 'Error: old_path and new_path required.';
        const ok = window.vfsRenamePath?.(args.old_path, args.new_path);
        return ok ? `Renamed ${args.old_path} -> ${args.new_path}` : `File '${args.old_path}' not found.`;
      }

      case 'delete_file': {
        if (!args.path) return 'Error: Missing path.';
        const ok = window.vfsDeletePath?.(args.path);
        return ok ? `Deleted ${args.path}` : `File '${args.path}' not found.`;
      }

      case 'run_terminal': {
        if (!args.command) return 'Error: Missing command.';
        if (window.execTerminalCapture) {
          const out = await window.execTerminalCapture(args.command);
          return out || '(no output)';
        }
        return 'Terminal unavailable.';
      }

      case 'run_code': {
        if (args.path) window.vfsOpenFile?.(args.path);
        document.getElementById('run-btn-main')?.click();
        await new Promise(r => setTimeout(r, 650));
        return `Triggered Run on ${args.path || window.getActiveFileName?.() || 'active file'}.\n${getPreviewStateReport()}`;
      }

      case 'get_preview_state':
      case 'get_preview_logs':
        return getPreviewStateReport();

      default:
        return `Unknown tool: ${tool}`;
    }
  }

  async function askWithRetry(prompt) {
    let raw = await window.ask(prompt);
    if (!raw && !stopRequested) {
      await new Promise(r => setTimeout(r, 1200));
      raw = await window.ask(prompt);
    }
    return raw;
  }

  function updateAgentButtons() {
    const runBtn = document.getElementById('agent-run-btn');
    const stopBtn = document.getElementById('agent-stop-btn');
    if (runBtn) runBtn.style.display = isRunning ? 'none' : 'inline-flex';
    if (stopBtn) stopBtn.style.display = isRunning ? 'inline-flex' : 'none';
  }

  window.stopAIAgent = () => {
    stopRequested = true;
    if (pendingApprovalResolve) pendingApprovalResolve(false);
    setStatusBadge('STOPPED', false);
    appendAgentCard('warn', 'Agent stopped by user');
  };

  window.clearAgentLog = () => {
    planCardEl = null;
    const log = document.getElementById('agent-log');
    if (log) {
      log.innerHTML = '<div class="agent-card agent-info"><div class="agent-card-head">NebulaX v3.0 Full-Fledged Agent</div><div class="agent-card-body">Tell me anything to build or fix — I can plan tasks, scaffold multi-file apps, patch code, run terminal/Python/JS, and inspect the live Web Preview DOM &amp; console to verify my work.</div></div>';
    }
  };

  window.runAIAgent = async (presetGoal = '') => {
    if (isRunning) return;
    const input = document.getElementById('agent-goal-input');
    const goal = (presetGoal || input?.value || '').trim();
    if (!goal) return;
    if (!presetGoal && input) input.value = '';

    const key = sessionStorage.getItem('nebula_key') || localStorage.getItem('nebula_key');
    if (!key) {
      appendAgentCard('error', 'Missing Gemini API Key', 'Enter your Gemini API Key in AI Copilot first.');
      window.showToast?.('Enter Gemini API Key first', 'error');
      return;
    }
    sessionStorage.setItem('nebula_key', key);

    isRunning = true;
    stopRequested = false;
    planCardEl = null;
    updateAgentButtons();
    setStatusBadge('RUNNING', true);

    appendAgentCard('user', 'Goal', goal);

    const autoApprove = document.getElementById('agent-auto-approve')?.checked ?? true;
    const files = window.getWorkspaceFiles ? window.getWorkspaceFiles() : [];
    const scratchpad = [
      `User Goal: ${goal}`,
      `Active File: ${window.getActiveFileName?.() || 'none'}`,
      `Workspace Files:\n${files.map(f => `- ${f.name}${f.isFolder ? '/' : ` (${(f.content || '').length} bytes)`}`).join('\n')}`
    ];

    const MAX_STEPS = 25;
    let parseRetries = 0;

    try {
      for (let step = 1; step <= MAX_STEPS; step++) {
        if (stopRequested) break;
        setStatusBadge(`STEP ${step}/${MAX_STEPS}`, true);

        const statusCard = appendAgentCard('thinking', `Step ${step}/${MAX_STEPS}: Thinking...`);
        const historySlice = scratchpad.length > 16
          ? [...scratchpad.slice(0, 3), '... (earlier steps omitted) ...', ...scratchpad.slice(-13)]
          : scratchpad;

        const prompt = `${AGENT_SYSTEM_PROMPT}\n\n--- CONTEXT & HISTORY ---\n${historySlice.join('\n\n')}\n\nRespond with the next JSON action(s):`;
        const raw = await askWithRetry(prompt);
        if (statusCard) statusCard.remove();

        if (stopRequested) break;
        if (!raw) {
          appendAgentCard('error', 'Agent Error', 'Empty response from AI endpoint. Check Terminal for API details.');
          break;
        }

        const parsed = extractJson(raw);
        const actionsList = Array.isArray(parsed?.actions)
          ? parsed.actions
          : (parsed?.tool ? [{ tool: parsed.tool, args: parsed.args || {} }] : null);

        if (!parsed || !actionsList || !actionsList.length) {
          parseRetries++;
          if (parseRetries <= 2) {
            appendAgentCard('warn', `Step ${step}: Invalid JSON, retrying...`);
            scratchpad.push(`System Warning: Your previous response was not valid JSON (${raw.slice(0, 140)}). Respond with ONLY a single valid JSON object matching the schema.`);
            continue;
          }
          appendAgentCard('error', 'Parse Error', raw.slice(0, 300));
          break;
        }
        parseRetries = 0;

        // Check if done is in the batch
        const doneAction = actionsList.find(a => a.tool === 'done');
        const workActions = actionsList.filter(a => a.tool !== 'done');

        const mutatingTools = ['write_file', 'edit_file', 'multi_edit', 'create_folder', 'rename_file', 'delete_file', 'run_terminal', 'run_code'];
        const stepResults = [];
        const touchedFiles = [];

        for (const act of workActions) {
          if (stopRequested) break;
          const tName = act.tool;
          const tArgs = act.args || {};

          if (!autoApprove && mutatingTools.includes(tName)) {
            const approved = await waitForApproval(tName, tArgs);
            if (!approved) {
              stepResults.push(`${tName}: skipped by user`);
              continue;
            }
          }

          const res = await executeSingleTool(tName, tArgs);
          stepResults.push(`[${tName}${tArgs.path ? ` ${tArgs.path}` : ''}] ${res}`);
          if (['write_file', 'edit_file', 'multi_edit'].includes(tName) && tArgs.path) {
            if (!touchedFiles.includes(tArgs.path)) touchedFiles.push(tArgs.path);
          }
        }

        if (workActions.length) {
          const titleTools = workActions.map(a => a.tool).join(' + ');
          const stepCard = appendAgentCard('step', `Step ${step}: ${titleTools}`, parsed.thought || '', touchedFiles);
          if (stepCard) {
            const resDiv = document.createElement('div');
            resDiv.className = 'agent-step-result';
            resDiv.textContent = stepResults.join('\n').slice(0, 500);
            stepCard.appendChild(resDiv);
          }
          scratchpad.push(`Step ${step} (${titleTools}):\n${stepResults.join('\n').slice(0, 2600)}`);
        }

        if (doneAction) {
          appendAgentCard('done', 'Completed', doneAction.args?.summary || 'Task finished.', touchedFiles);
          window.showToast?.('AI Agent finished task!', 'success');
          break;
        }
      }
    } catch (err) {
      appendAgentCard('error', 'Agent Failed', err?.message || 'Unknown error');
    } finally {
      isRunning = false;
      updateAgentButtons();
      setStatusBadge('READY', false);
    }
  };

  function initAgentUI() {
    const input = document.getElementById('agent-goal-input');
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          window.runAIAgent();
        }
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAgentUI);
  else initAgentUI();
})();
