// NebulaX v3.0 — Colab-Style Cell Coding Area (.ipynb & Cell Mode)
(function () {
  let cellMode = false;
  let execCounter = 1;
  let notebookData = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { display_name: 'Python 3', name: 'python3' } },
    cells: []
  };

  function makeCell(type = 'code', source = '', lang = 'python') {
    return {
      id: 'cell_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      cell_type: type,
      metadata: { language: lang },
      execution_count: null,
      source: Array.isArray(source) ? source.join('') : String(source || ''),
      outputs: []
    };
  }

  function parseIpynb(rawText) {
    try {
      const parsed = JSON.parse(rawText);
      if (Array.isArray(parsed.cells)) {
        notebookData = {
          nbformat: parsed.nbformat || 4,
          nbformat_minor: parsed.nbformat_minor || 5,
          metadata: parsed.metadata || {},
          cells: parsed.cells.map(c => ({
            id: c.id || ('cell_' + Math.random().toString(36).slice(2, 8)),
            cell_type: c.cell_type || 'code',
            metadata: c.metadata || { language: 'python' },
            execution_count: c.execution_count ?? null,
            source: Array.isArray(c.source) ? c.source.join('') : String(c.source || ''),
            outputs: Array.isArray(c.outputs) ? c.outputs : []
          }))
        };
        return true;
      }
    } catch {}
    return false;
  }

  function serializeIpynb() {
    const out = {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: notebookData.metadata || { kernelspec: { display_name: 'Python 3', name: 'python3' } },
      cells: notebookData.cells.map(c => ({
        cell_type: c.cell_type,
        metadata: c.metadata || {},
        ...(c.cell_type === 'code' ? { execution_count: c.execution_count ?? null, outputs: c.outputs || [] } : {}),
        source: c.source.split('\n').map((l, i, arr) => (i < arr.length - 1 ? l + '\n' : l))
      }))
    };
    return JSON.stringify(out, null, 2);
  }

  function syncNotebookToActiveFile() {
    if (!cellMode || !window.editor) return;
    const activeName = window.getActiveFileName?.() || '';
    if (activeName.endsWith('.ipynb')) {
      window.editor.setValue(serializeIpynb());
    } else {
      const joined = notebookData.cells.map(c => c.source).join('\n\n');
      window.editor.setValue(joined);
    }
  }

  function renderSimpleMarkdown(md) {
    return md
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/^### (.*$)/gm, '<h4>$1</h4>')
      .replace(/^## (.*$)/gm, '<h3>$1</h3>')
      .replace(/^# (.*$)/gm, '<h2>$1</h2>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n/g, '<br/>');
  }

  function autoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.max(54, el.scrollHeight + 4) + 'px';
  }

  function renderCells() {
    const list = document.getElementById('nb-cells-list');
    if (!list) return;
    list.innerHTML = '';

    if (!notebookData.cells.length) {
      notebookData.cells.push(makeCell('code', 'print("Hello from NebulaX v3.0 Cell!")', 'python'));
    }

    notebookData.cells.forEach((cell, idx) => {
      const card = document.createElement('div');
      card.className = `nb-cell nb-cell-${cell.cell_type}`;
      card.dataset.id = cell.id;

      const isCode = cell.cell_type === 'code';
      const lang = cell.metadata?.language || 'python';
      const execLabel = cell.running ? '*' : (cell.execution_count ?? ' ');

      const gutterHtml = isCode
        ? `<div class="nb-gutter">
             <button class="nb-run-btn ${cell.running ? 'running' : ''}" title="Run Cell (Ctrl+Enter / Shift+Enter)" data-act="run">${window.NebulaIcons.getIcon('play', 12)}</button>
             <span class="nb-exec-count">[${execLabel}]</span>
           </div>`
        : `<div class="nb-gutter"><span class="nb-md-badge">MD</span></div>`;

      const outputText = (cell.outputs || []).map(o => o.text || '').join('');
      const hasErr = (cell.outputs || []).some(o => o.isError);

      card.innerHTML = `
        ${gutterHtml}
        <div class="nb-cell-main">
          <div class="nb-cell-toolbar">
            <span class="nb-cell-type-tag">${isCode ? lang.toUpperCase() : 'MARKDOWN'}</span>
            <div class="nb-cell-actions">
              ${isCode ? `<select class="nb-lang-sel" data-act="lang">
                <option value="python" ${lang === 'python' ? 'selected' : ''}>Python</option>
                <option value="javascript" ${lang === 'javascript' ? 'selected' : ''}>JavaScript</option>
              </select>` : `<button class="icon-btn-sm" data-act="preview-md" title="Toggle Preview">${window.NebulaIcons.getIcon('preview', 12)}</button>`}
              <button class="icon-btn-sm" data-act="up" title="Move Up">${window.NebulaIcons.getIcon('arrowUp', 12)}</button>
              <button class="icon-btn-sm" data-act="add-below" title="Add Cell Below">${window.NebulaIcons.getIcon('plus', 12)}</button>
              <button class="icon-btn-sm" data-act="delete" title="Delete Cell">${window.NebulaIcons.getIcon('trash', 12)}</button>
            </div>
          </div>
          ${!isCode && cell.previewMd
            ? `<div class="nb-md-rendered" data-act="edit-md">${renderSimpleMarkdown(cell.source || '*Double-click to edit markdown*')}</div>`
            : `<textarea class="nb-editor" spellcheck="false" placeholder="${isCode ? 'Write code... (Shift+Enter to run)' : 'Write markdown...'}"></textarea>`
          }
          ${isCode && outputText ? `<pre class="nb-output ${hasErr ? 'error' : ''}">${outputText.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>` : ''}
        </div>
      `;

      const ta = card.querySelector('.nb-editor');
      if (ta) {
        ta.value = cell.source;
        setTimeout(() => autoResize(ta), 0);
        ta.addEventListener('input', () => {
          cell.source = ta.value;
          autoResize(ta);
          syncNotebookToActiveFile();
        });
        ta.addEventListener('keydown', async (e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const start = ta.selectionStart;
            ta.value = ta.value.slice(0, start) + '  ' + ta.value.slice(ta.selectionEnd);
            ta.selectionStart = ta.selectionEnd = start + 2;
            cell.source = ta.value;
            syncNotebookToActiveFile();
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || e.shiftKey)) {
            e.preventDefault();
            if (isCode) {
              await runCell(cell.id);
              if (e.shiftKey && idx === notebookData.cells.length - 1) {
                window.addNotebookCell('code');
              }
            } else {
              cell.previewMd = true;
              renderCells();
            }
          }
        });
      }

      card.addEventListener('click', async (e) => {
        const actEl = e.target.closest('[data-act]');
        if (!actEl) return;
        const act = actEl.dataset.act;
        if (act === 'run') await runCell(cell.id);
        else if (act === 'delete') {
          if (notebookData.cells.length > 1) {
            notebookData.cells.splice(idx, 1);
            syncNotebookToActiveFile();
            renderCells();
          }
        } else if (act === 'up' && idx > 0) {
          const [c] = notebookData.cells.splice(idx, 1);
          notebookData.cells.splice(idx - 1, 0, c);
          syncNotebookToActiveFile();
          renderCells();
        } else if (act === 'add-below') {
          notebookData.cells.splice(idx + 1, 0, makeCell('code', '', lang));
          syncNotebookToActiveFile();
          renderCells();
        } else if (act === 'preview-md') {
          cell.previewMd = !cell.previewMd;
          renderCells();
        } else if (act === 'edit-md') {
          cell.previewMd = false;
          renderCells();
        }
      });

      const langSel = card.querySelector('.nb-lang-sel');
      if (langSel) {
        langSel.onchange = (e) => {
          cell.metadata.language = e.target.value;
          syncNotebookToActiveFile();
          renderCells();
        };
      }

      list.appendChild(card);
    });
  }

  async function runCell(cellId) {
    const cell = notebookData.cells.find(c => c.id === cellId);
    if (!cell || cell.cell_type !== 'code') return;
    const lang = cell.metadata?.language || 'python';
    cell.running = true;
    cell.outputs = [];
    renderCells();

    const appendOut = (text, isError = false) => {
      cell.outputs.push({ output_type: 'stream', text, isError });
    };

    try {
      if (lang === 'javascript') {
        const logs = [];
        const fakeConsole = {
          log: (...a) => logs.push(a.map(x => typeof x === 'object' ? JSON.stringify(x, null, 2) : String(x)).join(' ')),
          error: (...a) => logs.push('[ERR] ' + a.join(' ')),
          warn: (...a) => logs.push('[WARN] ' + a.join(' '))
        };
        const fn = new Function('console', cell.source);
        const res = fn(fakeConsole);
        if (logs.length) appendOut(logs.join('\n') + '\n', false);
        if (res !== undefined) appendOut(String(res) + '\n', false);
      } else if (window.NebulaColab?.isRemoteConnected?.()) {
        await window.executeOnColab(cell.source, (txt, isErr) => appendOut(txt, isErr));
      } else if (window.NebulaColab?.isPyodideActive?.()) {
        await window.executeOnPyodide(cell.source, (txt, isErr) => appendOut(txt, isErr));
      } else {
        try {
          const stdinText = window.getRuntimeStdin ? await window.getRuntimeStdin(cell.source, '71') : '';
          const res = await window.runOnJudge0(cell.source, 71, stdinText);
          if (res.stdout) appendOut(res.stdout, false);
          if (res.stderr) appendOut(res.stderr, true);
          if (res.compile_output) appendOut(res.compile_output, true);
          if (!res.stdout && !res.stderr && !res.compile_output && res.status?.description) {
            appendOut(`[${res.status.description}]\n`, false);
          }
        } catch (jErr) {
          if (window.executeOnPyodide) {
            await window.executeOnPyodide(cell.source, (txt, isErr) => appendOut(txt, isErr));
          } else {
            throw jErr;
          }
        }
      }
      cell.execution_count = execCounter++;
    } catch (err) {
      appendOut(String(err?.message || err) + '\n', true);
    } finally {
      cell.running = false;
      syncNotebookToActiveFile();
      renderCells();
    }
  }

  window.addNotebookCell = (type = 'code') => {
    notebookData.cells.push(makeCell(type, '', 'python'));
    syncNotebookToActiveFile();
    renderCells();
  };

  window.runAllNotebookCells = async () => {
    for (const c of notebookData.cells) {
      if (c.cell_type === 'code') await runCell(c.id);
    }
  };

  window.clearNotebookOutputs = () => {
    notebookData.cells.forEach(c => {
      c.outputs = [];
      c.execution_count = null;
    });
    syncNotebookToActiveFile();
    renderCells();
  };

  window.setEditorViewMode = (mode) => {
    cellMode = mode === 'cells';
    const editorEl = document.getElementById('editor');
    const nbEl = document.getElementById('notebook-pane');
    const btnCode = document.getElementById('mode-btn-code');
    const btnCells = document.getElementById('mode-btn-cells');

    if (editorEl) editorEl.style.display = cellMode ? 'none' : 'block';
    if (nbEl) nbEl.style.display = cellMode ? 'flex' : 'none';
    if (btnCode) btnCode.classList.toggle('active', !cellMode);
    if (btnCells) btnCells.classList.toggle('active', cellMode);

    if (cellMode && window.editor) {
      const raw = window.editor.getValue();
      const activeName = window.getActiveFileName?.() || '';
      if (!activeName.endsWith('.ipynb') || !parseIpynb(raw)) {
        const lang = activeName.endsWith('.js') ? 'javascript' : 'python';
        notebookData.cells = [makeCell('code', raw, lang)];
      }
      renderCells();
    } else if (window.editor) {
      window.editor.layout();
    }
  };

  window.NebulaNotebook = {
    isCellMode: () => cellMode,
    onFileLoaded: (filename, content) => {
      if (filename.endsWith('.ipynb')) {
        if (!parseIpynb(content)) {
          notebookData.cells = [makeCell('code', 'print("NebulaX v3.0 Notebook Ready")', 'python')];
        }
        window.setEditorViewMode('cells');
      } else if (cellMode) {
        window.setEditorViewMode('code');
      }
    }
  };
})();
