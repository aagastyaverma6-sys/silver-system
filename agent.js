// NebulaX v3.0 — Autonomous AI Agent Panel (BYOK Gemini + Smart Tools + Self-Healing)
(function () {
  let isRunning = false;
  let stopRequested = false;
  let pendingApprovalResolve = null;

  const AGENT_SYSTEM_PROMPT = `You are NebulaX v3.0 Autonomous Coding Agent inside a web IDE.
You can inspect, edit, search, run, and verify the user's workspace using tools.
Respond with ONLY a single valid JSON object (no markdown fences, no extra text) in this exact schema:
{
  "thought": "brief reasoning about what to do next",
  "tool": "list_files | read_file | write_file | edit_file | search_files | create_folder | delete_file | run_terminal | run_code | get_preview_logs | done",
  "args": { ... }
}

Tool schemas:
- list_files: args: {}
- read_file: args: { "path": "src/app.js" }
- write_file: args: { "path": "index.html", "content": "full file content here" }
- edit_file: args: { "path": "src/app.js", "old_text": "exact snippet to replace", "new_text": "replacement snippet" }
- search_files: args: { "query": "search term" }
- create_folder: args: { "path": "src/components" }
- delete_file: args: { "path": "old.js" }
- run_terminal: args: { "command": "ls -la" } (supports node <file.js>, python <file.py>, js <code>, or !<cmd> on remote)
- run_code: args: { "path": "index.html" } (opens file and triggers IDE Run / Live Web Preview)
- get_preview_logs: args: {} (returns Web Preview console logs/errors and Runtime output)
- done: args: { "summary": "concise summary of what was completed and verified" }

Best practices:
- Prefer edit_file for targeted changes to existing files; use write_file for new files or full rewrites.
- After building or editing web apps, use run_code and get_preview_logs to verify there are no runtime errors.
- Finish with "done" once the user's goal is complete and verified.`;

  function appendAgentCard(kind, title, body = '') {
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

    log.appendChild(card);
    log.scrollTop = log.scrollHeight;
    return card;
  }

  function extractJson(text) {
    if (!text) return null;
    const cleaned = text.trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try { return JSON.parse(cleaned); } catch {}

    // Find balanced outer JSON object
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

  async function executeTool(tool, args = {}) {
    const files = window.getWorkspaceFiles ? window.getWorkspaceFiles() : [];
    const activeName = window.getActiveFileName ? window.getActiveFileName() : '';
    const getLiveContent = (f) => (f.name === activeName && window.editor ? window.editor.getValue() : (f.content || ''));

    switch (tool) {
      case 'list_files':
        return files.map(f => `${f.isFolder ? '[DIR] ' : ''}${f.name} (${getLiveContent(f).length} bytes)`).join('\n') || '(empty)';

      case 'read_file': {
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return `Error: File '${args.path}' not found.`;
        const content = getLiveContent(f);
        if (content.length > 8000) {
          return content.slice(0, 8000) + `\n... (truncated ${content.length - 8000} chars)`;
        }
        return content;
      }

      case 'write_file': {
        if (!args.path) return 'Error: Missing path.';
        const content = String(args.content ?? '');
        window.vfsWriteFile?.(args.path, content);
        window.vfsOpenFile?.(args.path);
        if (/\.(html?|css|js)$/i.test(args.path)) {
          const panel = document.getElementById('preview-panel');
          if (panel && !panel.classList.contains('preview-hidden')) {
            window.renderHtmlPreview?.(false);
          }
        }
        return `Wrote ${content.length} chars to ${args.path}`;
      }

      case 'edit_file': {
        if (!args.path) return 'Error: Missing path.';
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return `Error: File '${args.path}' not found.`;
        const current = getLiveContent(f);
        const oldText = String(args.old_text ?? '');
        const newText = String(args.new_text ?? '');
        if (!oldText) return 'Error: old_text is required.';
        if (!current.includes(oldText)) {
          return `Error: old_text not found in ${args.path}. Use read_file to verify exact text.`;
        }
        const updated = current.replace(oldText, newText);
        window.vfsWriteFile?.(args.path, updated);
        window.vfsOpenFile?.(args.path);
        if (/\.(html?|css|js)$/i.test(args.path)) {
          const panel = document.getElementById('preview-panel');
          if (panel && !panel.classList.contains('preview-hidden')) {
            window.renderHtmlPreview?.(false);
          }
        }
        return `Updated ${args.path} (${updated.length} chars total).`;
      }

      case 'search_files': {
        const q = String(args.query || '').toLowerCase();
        if (!q) return 'Error: Missing query.';
        const hits = [];
        files.filter(f => !f.isFolder).forEach(f => {
          getLiveContent(f).split('\n').forEach((line, idx) => {
            if (line.toLowerCase().includes(q)) {
              hits.push(`${f.name}:${idx + 1}: ${line.trim()}`);
            }
          });
        });
        return hits.length ? hits.slice(0, 40).join('\n') : '(no matches)';
      }

      case 'create_folder': {
        if (!args.path) return 'Error: Missing path.';
        window.vfsCreateFolder?.(String(args.path).replace(/^\/+|\/+$/g, ''));
        return `Created folder ${args.path}`;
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
        await new Promise(r => setTimeout(r, 450));
        const logs = Array.isArray(window.__nebulaPreviewLogs) ? window.__nebulaPreviewLogs : [];
        return `Triggered Run on ${args.path || window.getActiveFileName?.() || 'active file'}.${logs.length ? '\nPreview logs:\n' + logs.slice(-10).join('\n') : ''}`;
      }

      case 'get_preview_logs': {
        const previewLogs = Array.isArray(window.__nebulaPreviewLogs) ? window.__nebulaPreviewLogs : [];
        const outEl = document.getElementById('output-content');
        const runtimeText = outEl ? outEl.innerText.trim() : '';
        return [
          'Preview Console:',
          previewLogs.length ? previewLogs.join('\n') : '(empty)',
          '',
          'Runtime Output:',
          runtimeText ? runtimeText.slice(-1500) : '(empty)'
        ].join('\n');
      }

      default:
        return `Unknown tool: ${tool}`;
    }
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
    appendAgentCard('warn', 'Agent stopped by user');
  };

  window.clearAgentLog = () => {
    const log = document.getElementById('agent-log');
    if (log) log.innerHTML = '<div class="agent-card agent-info"><div class="agent-card-head">NebulaX v3.0 Agent Ready</div><div class="agent-card-body">Give me a goal — I can read/write/patch files, search code, run terminal commands, and inspect Web Preview errors.</div></div>';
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
    updateAgentButtons();

    appendAgentCard('user', 'Goal', goal);

    const autoApprove = document.getElementById('agent-auto-approve')?.checked ?? true;
    const files = window.getWorkspaceFiles ? window.getWorkspaceFiles() : [];
    const scratchpad = [
      `User Goal: ${goal}`,
      `Active File: ${window.getActiveFileName?.() || 'none'}`,
      `Workspace Files: ${files.map(f => f.name).join(', ')}`
    ];

    const MAX_STEPS = 14;
    let parseRetries = 0;

    try {
      for (let step = 1; step <= MAX_STEPS; step++) {
        if (stopRequested) break;

        const statusCard = appendAgentCard('thinking', `Step ${step}/${MAX_STEPS}: Thinking...`);
        // Keep initial context + most recent 10 steps to avoid unbounded prompt growth
        const historySlice = scratchpad.length > 13
          ? [...scratchpad.slice(0, 3), '... (earlier steps omitted) ...', ...scratchpad.slice(-10)]
          : scratchpad;

        const prompt = `${AGENT_SYSTEM_PROMPT}\n\n--- CONTEXT & HISTORY ---\n${historySlice.join('\n\n')}\n\nRespond with the next JSON action:`;
        const raw = await window.ask(prompt);
        if (statusCard) statusCard.remove();

        if (stopRequested) break;
        if (!raw) {
          appendAgentCard('error', 'Agent Error', 'Empty response from AI endpoint. Check Terminal for API details.');
          break;
        }

        const action = extractJson(raw);
        if (!action || !action.tool) {
          parseRetries++;
          if (parseRetries <= 2) {
            appendAgentCard('warn', `Step ${step}: Invalid JSON, retrying...`);
            scratchpad.push(`System Warning: Your previous response was not valid JSON (${raw.slice(0, 120)}). Respond with ONLY a single valid JSON object matching the schema.`);
            continue;
          }
          appendAgentCard('error', 'Parse Error', raw.slice(0, 300));
          break;
        }
        parseRetries = 0;

        if (action.tool === 'done') {
          appendAgentCard('done', 'Completed', action.args?.summary || 'Task finished.');
          window.showToast?.('AI Agent finished task!', 'success');
          break;
        }

        const mutatingTools = ['write_file', 'edit_file', 'create_folder', 'delete_file', 'run_terminal', 'run_code'];
        const needsApproval = !autoApprove && mutatingTools.includes(action.tool);
        if (needsApproval) {
          const approved = await waitForApproval(action.tool, action.args || {});
          if (!approved) {
            appendAgentCard('warn', `Skipped ${action.tool}`);
            scratchpad.push(`Step ${step}: User skipped ${action.tool}.`);
            continue;
          }
        }

        const targetInfo = action.args?.path || action.args?.command || action.args?.query || '';
        const stepTitle = targetInfo ? `Step ${step}: ${action.tool} (${String(targetInfo).slice(0, 36)})` : `Step ${step}: ${action.tool}`;
        const stepCard = appendAgentCard('step', stepTitle, action.thought || '');
        const result = await executeTool(action.tool, action.args || {});
        if (stepCard) {
          const resDiv = document.createElement('div');
          resDiv.className = 'agent-step-result';
          resDiv.textContent = String(result).slice(0, 420);
          stepCard.appendChild(resDiv);
        }

        scratchpad.push(`Step ${step} (${action.tool} ${JSON.stringify(action.args || {})}):\nResult:\n${String(result).slice(0, 1800)}`);
      }
    } catch (err) {
      appendAgentCard('error', 'Agent Failed', err?.message || 'Unknown error');
    } finally {
      isRunning = false;
      updateAgentButtons();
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
