// NebulaX v3.0 — Cursor / Antigravity-Level Autonomous Coding & GitHub Agent
(function () {
  let isRunning = false;
  let stopRequested = false;
  let pendingApprovalResolve = null;
  let planCardEl = null;
  let sessionMemory = []; // Persistent multi-turn memory until Clear

  const AGENT_SYSTEM_PROMPT = `You are NebulaX v3.0 Autonomous Software Engineer (Cursor / Antigravity-grade) inside a cloud browser IDE.
You architect, build, refactor, test, verify, and ship complete projects to GitHub.

IDE ENVIRONMENT:
- Files live in a Virtual File System (VFS). Nested paths like "src/app.js" work automatically.
- Web Preview automatically bundles local <link rel="stylesheet" href="...">, <script src="...">, and local SVG <img src="...svg"> from VFS into index.html (or active HTML).
- Python runs via Browser Python (Pyodide), Remote Jupyter, or Judge0. JS runs via Node/Browser JS.
- GitHub BYOK PAT integration is available via github_* tools when the user has connected a PAT in the GitHub Sync sidebar.

RESPONSE FORMAT:
Respond with ONLY a single valid JSON object (no markdown fences, no extra prose).
Single tool call:
{ "thought": "concise reasoning", "tool": "tool_name", "args": { ... } }
OR batched sequential actions (use this to scaffold/edit multiple files in 1 turn):
{
  "thought": "concise reasoning",
  "actions": [
    { "tool": "set_plan", "args": { "steps": [...] } },
    { "tool": "write_file", "args": { "path": "index.html", "content": "..." } }
  ]
}

TOOLS:
- set_plan: { "steps": [{ "label": "Step name", "status": "done | active | pending" }] }
- list_files: {}
- read_file: { "path": "src/app.js", "start_line": 1, "end_line": 250 }
- write_file: { "path": "index.html", "content": "full file content" }
- edit_file: { "path": "src/app.js", "old_text": "exact snippet", "new_text": "replacement", "replace_all": false }
- multi_edit: { "path": "src/app.js", "edits": [{ "old_text": "...", "new_text": "..." }] }
- search_files: { "query": "regex or text" }
- create_folder: { "path": "src/components" }
- rename_file: { "old_path": "a.js", "new_path": "b.js" }
- delete_file: { "path": "old.js" }
- run_terminal: { "command": "node src/app.js" }
- run_code: { "path": "index.html" }
- get_preview_state: {} (inspects rendered DOM, title, visible text, element counts, console logs, and JS errors)
- github_status: {} (checks if GitHub PAT is connected, @username, configured repo & branch)
- github_list_repos: {} (lists user's accessible GitHub repositories)
- github_import: { "owner": "user", "repo": "my-repo", "branch": "main" } (pulls repo files into VFS)
- github_read: { "owner": "user", "repo": "my-repo", "path": "README.md", "branch": "main" }
- github_create_branch: { "owner": "user", "repo": "my-repo", "new_branch": "feat/x", "from_branch": "main" }
- github_commit: { "owner": "user", "repo": "my-repo", "branch": "main", "message": "commit msg", "paths": ["index.html"] } (omit paths to commit all VFS files atomically)
- done: { "summary": "concise summary of what was built/verified/shipped" }

RULES:
1. Think like a senior engineer: plan cleanly, write complete production-grade code (no TODOs or stubs), and use edit_file/multi_edit for targeted changes.
2. Always verify your work with run_code / run_terminal + get_preview_state before calling "done". Fix any console/runtime errors you find.
3. For GitHub tasks, check github_status first; if not connected, ask the user in "done" to paste their PAT in the GitHub Sync sidebar.`;

  function setStatusBadge(text, running = false) {
    const badge = document.getElementById('agent-status-badge');
    if (!badge) return;
    badge.textContent = text;
    badge.classList.toggle('running', running);
  }

  function appendAgentCard(kind, title, body = '', fileDiffs = []) {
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
      if (kind !== 'error' && typeof window.renderAIMarkdown === 'function') {
        bodyEl.innerHTML = window.renderAIMarkdown(body);
      } else {
        bodyEl.textContent = body;
      }
      card.appendChild(bodyEl);
    }

    if (fileDiffs.length) {
      const linkWrap = document.createElement('div');
      fileDiffs.forEach(item => {
        const path = typeof item === 'string' ? item : item.path;
        const btn = document.createElement('button');
        btn.className = 'agent-file-link';
        btn.textContent = typeof item === 'object' && item.diffLabel ? `${path} (${item.diffLabel})` : path;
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

  function computeDiffStats(oldStr, newStr) {
    const oldLines = (oldStr || '').split('\n');
    const newLines = (newStr || '').split('\n');
    if (!oldStr) return `+${newLines.length}`;
    const added = Math.max(0, newLines.length - oldLines.length);
    const removed = Math.max(0, oldLines.length - newLines.length);
    if (added === 0 && removed === 0) return `~${newLines.length}L`;
    return `${added ? `+${added}` : ''}${added && removed ? ' ' : ''}${removed ? `-${removed}` : ''}`;
  }

  function fuzzyReplace(content, oldText, newText, replaceAll = false) {
    if (content.includes(oldText)) {
      return { ok: true, result: replaceAll ? content.split(oldText).join(newText) : content.replace(oldText, newText) };
    }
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
        return { text: `Plan updated (${(args.steps || []).length} steps).` };
      }

      case 'list_files':
        return {
          text: files.map(f => {
            if (f.isFolder) return `[DIR] ${f.name}/`;
            const c = getLiveContent(f);
            return `${f.name} (${c.length} bytes, ${c.split('\n').length} lines)`;
          }).join('\n') || '(empty)'
        };

      case 'read_file': {
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return { text: `Error: File '${args.path}' not found.` };
        const lines = getLiveContent(f).split('\n');
        const start = Math.max(1, Number(args.start_line) || 1);
        const end = Math.min(lines.length, Number(args.end_line) || Math.min(lines.length, start + 249));
        const numbered = lines.slice(start - 1, end).map((l, i) => `${start + i} | ${l}`).join('\n');
        const suffix = end < lines.length ? `\n... (${lines.length - end} more lines)` : '';
        return { text: numbered + suffix };
      }

      case 'write_file': {
        if (!args.path) return { text: 'Error: Missing path.' };
        const cleanPath = String(args.path).replace(/^\/+/, '');
        const existing = files.find(x => x.name === cleanPath && !x.isFolder);
        const prev = existing ? getLiveContent(existing) : '';
        const content = String(args.content ?? '');
        window.vfsWriteFile?.(cleanPath, content);
        window.vfsOpenFile?.(cleanPath);
        refreshPreviewIfOpen(cleanPath);
        return {
          text: `Wrote ${content.length} chars (${content.split('\n').length} lines) to ${cleanPath}`,
          fileDiff: { path: cleanPath, diffLabel: computeDiffStats(prev, content) }
        };
      }

      case 'edit_file': {
        if (!args.path) return { text: 'Error: Missing path.' };
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return { text: `Error: File '${args.path}' not found.` };
        const current = getLiveContent(f);
        const oldText = String(args.old_text ?? '');
        const newText = String(args.new_text ?? '');
        if (!oldText) return { text: 'Error: old_text is required.' };
        const res = fuzzyReplace(current, oldText, newText, !!args.replace_all);
        if (!res.ok) return { text: `Error: old_text not found in ${args.path}. Use read_file to check exact lines.` };
        window.vfsWriteFile?.(args.path, res.result);
        window.vfsOpenFile?.(args.path);
        refreshPreviewIfOpen(args.path);
        return {
          text: `Edited ${args.path} (${res.result.split('\n').length} lines).`,
          fileDiff: { path: args.path, diffLabel: computeDiffStats(current, res.result) }
        };
      }

      case 'multi_edit': {
        if (!args.path || !Array.isArray(args.edits)) return { text: 'Error: path and edits[] required.' };
        const f = files.find(x => x.name === args.path && !x.isFolder);
        if (!f) return { text: `Error: File '${args.path}' not found.` };
        const orig = getLiveContent(f);
        let content = orig;
        let applied = 0;
        for (const ed of args.edits) {
          const res = fuzzyReplace(content, String(ed.old_text ?? ''), String(ed.new_text ?? ''), !!ed.replace_all);
          if (!res.ok) return { text: `Error: edit #${applied + 1} failed — old_text not found in ${args.path}.` };
          content = res.result;
          applied++;
        }
        window.vfsWriteFile?.(args.path, content);
        window.vfsOpenFile?.(args.path);
        refreshPreviewIfOpen(args.path);
        return {
          text: `Applied ${applied} edits to ${args.path}.`,
          fileDiff: { path: args.path, diffLabel: computeDiffStats(orig, content) }
        };
      }

      case 'search_files': {
        const q = String(args.query || '');
        if (!q) return { text: 'Error: Missing query.' };
        let re = null;
        try { re = new RegExp(q, 'i'); } catch { re = null; }
        const hits = [];
        files.filter(f => !f.isFolder).forEach(f => {
          getLiveContent(f).split('\n').forEach((line, idx) => {
            const matched = re ? re.test(line) : line.toLowerCase().includes(q.toLowerCase());
            if (matched) hits.push(`${f.name}:${idx + 1}: ${line.trim()}`);
          });
        });
        return { text: hits.length ? hits.slice(0, 50).join('\n') : '(no matches)' };
      }

      case 'create_folder': {
        if (!args.path) return { text: 'Error: Missing path.' };
        window.vfsCreateFolder?.(String(args.path).replace(/^\/+|\/+$/g, ''));
        return { text: `Created folder ${args.path}` };
      }

      case 'rename_file': {
        if (!args.old_path || !args.new_path) return { text: 'Error: old_path and new_path required.' };
        const ok = window.vfsRenamePath?.(args.old_path, args.new_path);
        return { text: ok ? `Renamed ${args.old_path} -> ${args.new_path}` : `File '${args.old_path}' not found.` };
      }

      case 'delete_file': {
        if (!args.path) return { text: 'Error: Missing path.' };
        const ok = window.vfsDeletePath?.(args.path);
        return { text: ok ? `Deleted ${args.path}` : `File '${args.path}' not found.` };
      }

      case 'run_terminal': {
        if (!args.command) return { text: 'Error: Missing command.' };
        if (window.execTerminalCapture) {
          const out = await window.execTerminalCapture(args.command);
          return { text: out || '(no output)' };
        }
        return { text: 'Terminal unavailable.' };
      }

      case 'run_code': {
        if (args.path) window.vfsOpenFile?.(args.path);
        document.getElementById('run-btn-main')?.click();
        await new Promise(r => setTimeout(r, 700));
        return { text: `Triggered Run on ${args.path || window.getActiveFileName?.() || 'active file'}.\n${getPreviewStateReport()}` };
      }

      case 'get_preview_state':
      case 'get_preview_logs':
        return { text: getPreviewStateReport() };

      // --- GitHub BYOK PAT Tools ---
      case 'github_status': {
        if (!window.NebulaGitHub) return { text: 'GitHub module unavailable.' };
        const cfg = window.NebulaGitHub.getConfig();
        return { text: JSON.stringify(cfg, null, 2) };
      }

      case 'github_list_repos': {
        if (!window.NebulaGitHub?.isConnected()) return { text: 'Error: GitHub PAT not connected. Ask user to connect in GitHub Sync sidebar.' };
        try {
          const repos = await window.NebulaGitHub.listRepos();
          return { text: repos.map(r => `${r.full_name} (${r.private ? 'private' : 'public'}, default: ${r.default_branch})`).join('\n') || '(none)' };
        } catch (e) {
          return { text: `GitHub error: ${e.message}` };
        }
      }

      case 'github_import': {
        if (!args.owner || !args.repo) return { text: 'Error: owner and repo required.' };
        try {
          const count = await window.NebulaGitHub.importRepo(args.owner, args.repo, args.branch || 'main');
          return { text: `Imported ${count} files from ${args.owner}/${args.repo}@${args.branch || 'main'}.` };
        } catch (e) {
          return { text: `GitHub import error: ${e.message}` };
        }
      }

      case 'github_read': {
        if (!args.owner || !args.repo || !args.path) return { text: 'Error: owner, repo, and path required.' };
        try {
          const content = await window.NebulaGitHub.readFile(args.owner, args.repo, args.path, args.branch || 'main');
          return { text: content.slice(0, 8000) };
        } catch (e) {
          return { text: `GitHub read error: ${e.message}` };
        }
      }

      case 'github_create_branch': {
        if (!window.NebulaGitHub?.isConnected()) return { text: 'Error: GitHub PAT not connected.' };
        if (!args.owner || !args.repo || !args.new_branch) return { text: 'Error: owner, repo, and new_branch required.' };
        try {
          const res = await window.NebulaGitHub.createBranch(args.owner, args.repo, args.new_branch, args.from_branch || 'main');
          return { text: `Created branch ${res.branch} at ${res.sha.slice(0, 7)}` };
        } catch (e) {
          return { text: `GitHub branch error: ${e.message}` };
        }
      }

      case 'github_commit': {
        if (!window.NebulaGitHub?.isConnected()) return { text: 'Error: GitHub PAT not connected.' };
        if (!args.owner || !args.repo) return { text: 'Error: owner and repo required.' };
        try {
          const res = await window.NebulaGitHub.commitAndPush(
            args.owner,
            args.repo,
            args.branch || 'main',
            args.message || 'Commit from NebulaX v3.0 Agent',
            args.paths || null
          );
          return { text: `Committed & pushed ${res.filesCount} files to ${args.owner}/${args.repo}@${args.branch || 'main'} (SHA: ${res.sha.slice(0, 7)})` };
        } catch (e) {
          return { text: `GitHub commit error: ${e.message}` };
        }
      }

      default:
        return { text: `Unknown tool: ${tool}` };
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
    sessionMemory = [];
    const log = document.getElementById('agent-log');
    if (log) {
      log.innerHTML = '<div class="agent-card agent-info"><div class="agent-card-head">NebulaX v3.0 Cursor-Grade Agent</div><div class="agent-card-body">Tell me anything to build, fix, or ship to GitHub — I plan tasks, batch multi-file edits, inspect live Preview DOM &amp; console, and commit via your GitHub PAT.</div></div>';
    }
  };

  window.runAIAgent = async (presetGoal = '') => {
    if (isRunning) return;
    const input = document.getElementById('agent-goal-input');
    const goal = (presetGoal || input?.value || '').trim();
    if (!goal) return;
    if (!presetGoal && input) input.value = '';

    const hasKey = window.NebulaAI?.hasActiveKey ? window.NebulaAI.hasActiveKey() : !!(sessionStorage.getItem('nebula_key') || localStorage.getItem('nebula_key'));
    if (!hasKey) {
      const spec = window.NebulaAI?.getActiveModelSpec?.() || { provider: 'gemini' };
      appendAgentCard('error', `Missing ${spec.provider.toUpperCase()} API Key`, 'Click the AI Settings gear icon (top-right) to enter your API key.');
      window.showToast?.(`Enter ${spec.provider.toUpperCase()} API Key first`, 'error');
      return;
    }

    isRunning = true;
    stopRequested = false;
    planCardEl = null;
    updateAgentButtons();
    setStatusBadge('RUNNING', true);

    appendAgentCard('user', 'Goal', goal);

    const autoApprove = document.getElementById('agent-auto-approve')?.checked ?? true;
    const files = window.getWorkspaceFiles ? window.getWorkspaceFiles() : [];
    const ghCfg = window.NebulaGitHub?.getConfig?.() || { hasPat: false };

    const scratchpad = [
      ...(sessionMemory.length ? ['Previous Session Summary:\n' + sessionMemory.slice(-4).join('\n')] : []),
      `User Goal: ${goal}`,
      `Active File: ${window.getActiveFileName?.() || 'none'}`,
      `GitHub Status: ${ghCfg.hasPat ? `Connected (@${ghCfg.user || 'pat'}, repo: ${ghCfg.repo || 'unset'}, branch: ${ghCfg.branch})` : 'Not connected'}`,
      `Workspace Files:\n${files.map(f => `- ${f.name}${f.isFolder ? '/' : ` (${(f.content || '').length} bytes)`}`).join('\n')}`
    ];

    const MAX_STEPS = 30;
    let parseRetries = 0;

    try {
      for (let step = 1; step <= MAX_STEPS; step++) {
        if (stopRequested) break;
        setStatusBadge(`STEP ${step}/${MAX_STEPS}`, true);

        const statusCard = appendAgentCard('thinking', `Step ${step}/${MAX_STEPS}: Thinking...`);
        const historySlice = scratchpad.length > 18
          ? [...scratchpad.slice(0, 4), '... (earlier steps omitted) ...', ...scratchpad.slice(-14)]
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

        const doneAction = actionsList.find(a => a.tool === 'done');
        const workActions = actionsList.filter(a => a.tool !== 'done');

        const mutatingTools = ['write_file', 'edit_file', 'multi_edit', 'create_folder', 'rename_file', 'delete_file', 'run_terminal', 'run_code', 'github_import', 'github_create_branch', 'github_commit'];
        const stepResults = [];
        const touchedDiffs = [];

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
          stepResults.push(`[${tName}${tArgs.path ? ` ${tArgs.path}` : ''}] ${res.text}`);
          if (res.fileDiff) touchedDiffs.push(res.fileDiff);
        }

        if (workActions.length) {
          const titleTools = workActions.map(a => a.tool).join(' + ');
          const stepCard = appendAgentCard('step', `Step ${step}: ${titleTools}`, parsed.thought || '', touchedDiffs);
          if (stepCard) {
            const resDiv = document.createElement('div');
            resDiv.className = 'agent-step-result';
            resDiv.textContent = stepResults.join('\n').slice(0, 500);
            stepCard.appendChild(resDiv);
          }
          scratchpad.push(`Step ${step} (${titleTools}):\n${stepResults.join('\n').slice(0, 2800)}`);
        }

        if (doneAction) {
          const summary = doneAction.args?.summary || 'Task finished.';
          sessionMemory.push(`Goal: ${goal} -> ${summary}`);
          appendAgentCard('done', 'Completed', summary, touchedDiffs);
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
