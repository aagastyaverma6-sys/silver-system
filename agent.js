// NebulaX v3.0 — Autonomous AI Agent Panel (BYOK Gemini + Same CORS Proxy)
(function () {
  let isRunning = false;
  let stopRequested = false;
  let pendingApprovalResolve = null;

  const AGENT_SYSTEM_PROMPT = `You are NebulaX v3.0 Autonomous Coding Agent inside a web IDE.
You can inspect and modify the user's workspace using tools.
Respond with ONLY a single valid JSON object (no markdown fences, no extra text) in this exact schema:
{
  "thought": "brief reasoning about what to do next",
  "tool": "list_files | read_file | write_file | delete_file | run_terminal | run_code | done",
  "args": { ... }
}

Tool schemas:
- list_files: args: {}
- read_file: args: { "path": "src/app.js" }
- write_file: args: { "path": "index.html", "content": "full file content here" }
- delete_file: args: { "path": "old.js" }
- run_terminal: args: { "command": "ls -la" } (can also run node <file.js>, js <code>, or !<cmd> on Colab)
- run_code: args: { "path": "index.html" } (opens file and triggers IDE Run/Preview)
- done: args: { "summary": "concise summary of what was completed" }

Always write complete, working file contents when using write_file. Finish with "done" once the user's goal is complete.`;

  function appendAgentCard(kind, title, body = '') {
    const log = document.getElementById('agent-log');
    if (!log) return null;
    const card = document.createElement('div');
    card.className = `agent-card agent-${kind}`;
    card.innerHTML = `
      <div class="agent-card-head">${title}</div>
      ${body ? `<div class="agent-card-body"></div>` : ''}
    `;
    if (body) card.querySelector('.agent-card-body').textContent = body;
    log.appendChild(card);
    log.scrollTop = log.scrollHeight;
    return card;
  }

  function extractJson(text) {
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
    try { return JSON.parse(cleaned); } catch {}
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try { return JSON.parse(match[0]); } catch {}
    }
    return null;
  }

  function waitForApproval(toolName, args) {
    return new Promise((resolve) => {
      const bar = document.getElementById('agent-approval-bar');
      const desc = document.getElementById('agent-approval-desc');
      if (!bar || !desc) { resolve(true); return; }
      desc.textContent = `Approve ${toolName}(${JSON.stringify(args).slice(0, 80)})?`;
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
    switch (tool) {
      case 'list_files':
        return files.map(f => `${f.isFolder ? '[DIR] ' : ''}${f.name} (${(f.content || '').length} bytes)`).join('\n') || '(empty)';

      case 'read_file': {
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return `Error: File '${args.path}' not found.`;
        return f.content || '';
      }

      case 'write_file': {
        if (!args.path) return 'Error: Missing path.';
        window.vfsWriteFile?.(args.path, String(args.content ?? ''));
        window.vfsOpenFile?.(args.path);
        return `Wrote ${(args.content || '').length} chars to ${args.path}`;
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
        return `Triggered Run on ${args.path || window.getActiveFileName?.() || 'active file'}.`;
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
    if (log) log.innerHTML = '<div class="agent-card agent-info"><div class="agent-card-head">NebulaX v3.0 Agent Ready</div><div class="agent-card-body">Give me a goal — I can read/write files, run terminal commands, and test code using your BYOK Gemini key + CORS proxy.</div></div>';
  };

  window.runAIAgent = async (presetGoal = '') => {
    if (isRunning) return;
    const input = document.getElementById('agent-goal-input');
    const goal = (presetGoal || input?.value || '').trim();
    if (!goal) return;
    if (!presetGoal && input) input.value = '';

    // Ensure key exists
    const key = sessionStorage.getItem('nebula_key') || localStorage.getItem('nebula_key');
    if (!key) {
      appendAgentCard('error', 'Missing Gemini API Key', 'Enter your Gemini API Key in AI Copilot or below first.');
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

    const MAX_STEPS = 8;
    try {
      for (let step = 1; step <= MAX_STEPS; step++) {
        if (stopRequested) break;

        const statusCard = appendAgentCard('thinking', `Step ${step}: Thinking...`);
        const prompt = `${AGENT_SYSTEM_PROMPT}\n\n--- CONTEXT & HISTORY ---\n${scratchpad.join('\n\n')}\n\nRespond with the next JSON action:`;
        const raw = await window.ask(prompt);
        if (statusCard) statusCard.remove();

        if (stopRequested) break;
        if (!raw) {
          appendAgentCard('error', 'Agent Error', 'Empty response from AI endpoint.');
          break;
        }

        const action = extractJson(raw);
        if (!action || !action.tool) {
          appendAgentCard('error', 'Parse Error', raw.slice(0, 300));
          break;
        }

        if (action.tool === 'done') {
          appendAgentCard('done', 'Completed', action.args?.summary || 'Task finished.');
          window.showToast?.('AI Agent finished task!', 'success');
          break;
        }

        const needsApproval = !autoApprove && ['write_file', 'delete_file', 'run_terminal', 'run_code'].includes(action.tool);
        if (needsApproval) {
          const approved = await waitForApproval(action.tool, action.args || {});
          if (!approved) {
            appendAgentCard('warn', `Skipped ${action.tool}`);
            scratchpad.push(`Step ${step}: User skipped ${action.tool}.`);
            continue;
          }
        }

        const stepCard = appendAgentCard('step', `Step ${step}: ${action.tool}`, `${action.thought || ''}`);
        const result = await executeTool(action.tool, action.args || {});
        if (stepCard) {
          const resDiv = document.createElement('div');
          resDiv.className = 'agent-step-result';
          resDiv.textContent = String(result).slice(0, 360);
          stepCard.appendChild(resDiv);
        }

        scratchpad.push(`Step ${step} (${action.tool} ${JSON.stringify(action.args || {})}):\nResult:\n${String(result).slice(0, 1500)}`);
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
