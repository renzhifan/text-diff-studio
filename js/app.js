/*
 * 文本比对工具 - 界面逻辑
 * 依赖：vendor/codemirror.min.js（CodeMirror 5）、js/diff.js
 */
(function () {
  'use strict';

  var SAMPLE_A = [
    '产品发布说明 v1.0',
    '',
    '功能列表：',
    '1. 用户登录与注册',
    '2. 订单查询',
    '3. 数据导出（CSV）',
    '4. 消息通知',
    '',
    '注意事项：',
    '- 首次使用请先完善个人资料。',
    '- 如遇问题请联系客服。',
    '- 本版本仅支持桌面端浏览器。',
    '',
    '已知问题：',
    '- 导出大文件时偶尔超时。'
  ].join('\n');

  var SAMPLE_B = [
    '产品发布说明 v1.1',
    '',
    '功能列表：',
    '1. 用户登录与注册（支持手机号验证码）',
    '2. 订单查询与售后申请',
    '3. 数据导出（CSV / Excel）',
    '4. 消息通知（站内信 + 邮件）',
    '5. 多语言界面切换',
    '',
    '注意事项：',
    '- 首次使用请先完善个人资料。',
    '- 如遇问题请联系客服或提交工单。',
    '- 本版本支持桌面端与移动端浏览器。',
    '',
    '已知问题：',
    '- 导出大文件时偶尔超时。',
    '- 移动端部分页面样式待优化。'
  ].join('\n');

  var STORAGE_KEY = 'tds-state-v1';
  var SEARCH_MARK_LIMIT = 2000;

  function $(id) { return document.getElementById(id); }

  var state = {
    options: { live: true, wrap: false, ignoreWs: false, ignoreCase: false, charHighlight: true },
    encoding: 'utf-8',
    result: null,
    blocks: [],
    current: -1,
    stale: false,
    marks: { left: [], right: [] },
    lineClasses: { left: [], right: [] },
    widgets: { left: [], right: [] },
    widgetNodes: [],
    search: { marks: [], cursor: 0, side: '', query: '' }
  };

  var cmLeft = null;
  var cmRight = null;
  var compareTimer = null;
  var saveTimer = null;
  var toastTimer = null;
  var suppressSyncUntil = 0;
  var scrollSyncing = false;
  var fileTargetSide = 'left';

  function editorFor(side) { return side === 'left' ? cmLeft : cmRight; }
  function sideName(side) { return side === 'left' ? '原始文本' : '目标文本'; }
  function linesOf(text) { return text === '' ? [] : text.split('\n'); }

  // ===== 基础界面反馈 =====

  function setStatus(text, kind) {
    var node = $('status');
    node.textContent = text;
    node.className = 'status' + (kind ? ' is-' + kind : '');
  }

  function toast(text) {
    var node = $('toast');
    node.textContent = text;
    node.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('is-show'); }, 1900);
  }

  function nativeBridge() {
    return (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.tds) || null;
  }

  function copyText(text, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) toast(okMsg || '已复制');
      else toast('复制失败，请手动选择文本复制');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg || '已复制'); }, fallback);
    } else {
      fallback();
    }
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = String(reader.result || '');
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.onerror = function () { reject(reader.error || new Error('读取失败')); };
      reader.readAsDataURL(blob);
    });
  }

  function downloadBlob(blob, filename) {
    var bridge = nativeBridge();
    if (bridge) {
      blobToBase64(blob).then(function (base64) {
        bridge.postMessage({ action: 'save', filename: filename, base64: base64 });
      }).catch(function () { toast('导出失败：无法读取文件内容'); });
      return;
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  function downloadText(filename, text) {
    downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename);
  }

  // ===== 编辑器与元信息 =====

  function baseEditorOptions() {
    return {
      value: '',
      lineNumbers: true,
      lineWrapping: false,
      tabSize: 4,
      indentUnit: 4,
      viewportMargin: 30,
      gutters: ['CodeMirror-linenumbers']
    };
  }

  function setEditorValue(cm, text) {
    cm._programmatic = true;
    cm.setValue(text);
    cm._programmatic = false;
  }

  function refreshEditors() {
    if (cmLeft) cmLeft.refresh();
    if (cmRight) cmRight.refresh();
  }

  function updateMeta() {
    updateSideMeta($('meta-left'), cmLeft.getValue());
    updateSideMeta($('meta-right'), cmRight.getValue());
  }

  function updateSideMeta(node, text) {
    var lines = text === '' ? 0 : text.split('\n').length;
    node.textContent = lines + ' 行 · ' + text.length + ' 字符';
  }

  // ===== 备用编辑区同步 =====

  function syncRawFromEditors(skip) {
    var rawLeft = $('raw-left');
    var rawRight = $('raw-right');
    if (skip !== 'raw-left' && rawLeft.value !== cmLeft.getValue()) rawLeft.value = cmLeft.getValue();
    if (skip !== 'raw-right' && rawRight.value !== cmRight.getValue()) rawRight.value = cmRight.getValue();
  }

  function bindRawEditors() {
    $('raw-left').addEventListener('input', function () {
      setEditorValue(cmLeft, this.value);
      afterTextChange('raw-left');
    });
    $('raw-right').addEventListener('input', function () {
      setEditorValue(cmRight, this.value);
      afterTextChange('raw-right');
    });
  }

  // ===== 文本变更后的统一处理 =====

  function afterTextChange(skipRawSide) {
    updateMeta();
    clearSearchMarks();
    clearSearchInfo();
    syncRawFromEditors(skipRawSide);
    saveStateSoon();
    if (state.options.live) scheduleCompare();
    else markStale();
  }

  function markStale() {
    state.stale = true;
    setStatus('文本已修改，点击「开始对比」更新差异', 'warn');
  }

  function scheduleCompare() {
    clearTimeout(compareTimer);
    compareTimer = setTimeout(function () {
      compareTimer = null;
      compareNow();
    }, 320);
  }

  // ===== 比对主流程 =====

  function compareNow() {
    clearTimeout(compareTimer);
    compareTimer = null;
    var leftText = cmLeft.getValue();
    var rightText = cmRight.getValue();
    var result;
    try {
      result = window.TDSDiff.diffTexts(leftText, rightText, {
        ignoreWhitespace: state.options.ignoreWs,
        ignoreCase: state.options.ignoreCase,
        charHighlight: state.options.charHighlight
      });
    } catch (err) {
      setStatus('比对失败：' + (err && err.message ? err.message : err), 'error');
      return;
    }
    state.result = result;
    state.blocks = result.blocks;
    state.current = -1;
    state.stale = false;
    renderDiff();
    updateStats();
    updateNavIndex(-1);
    if (result.stats.total === 0) {
      setStatus('两段文本完全一致，没有差异', 'ok');
    } else {
      setStatus('比对完成：共 ' + result.stats.total + ' 处差异', '');
    }
    saveStateSoon();
  }

  function updateStats() {
    var stats = state.result ? state.result.stats : { insert: 0, 'delete': 0, change: 0 };
    $('stat-insert').textContent = stats.insert;
    $('stat-delete').textContent = stats['delete'];
    $('stat-change').textContent = stats.change;
  }

  function updateNavIndex(current) {
    var total = state.blocks.length;
    var cur = typeof current === 'number' ? current : state.current;
    $('nav-index').textContent = (total === 0 || cur < 0 ? 0 : cur + 1) + ' / ' + total;
  }

  // ===== 差异渲染 =====

  function clearRender() {
    ['left', 'right'].forEach(function (side) {
      var cm = editorFor(side);
      state.marks[side].forEach(function (m) { m.clear(); });
      state.marks[side] = [];
      state.widgets[side].forEach(function (w) { w.clear(); });
      state.widgets[side] = [];
      state.lineClasses[side].forEach(function (pair) {
        cm.removeLineClass(pair[0], 'background', pair[1]);
      });
      state.lineClasses[side] = [];
    });
    state.widgetNodes = [];
    clearSearchMarks();
  }

  function addBg(side, line, cls) {
    var cm = editorFor(side);
    if (line < 0 || line >= cm.lineCount()) return;
    cm.addLineClass(line, 'background', cls);
    state.lineClasses[side].push([line, cls]);
  }

  function addInlineMarks(side, line, ranges, cls) {
    if (!ranges || !ranges.length) return;
    var cm = editorFor(side);
    if (line < 0 || line >= cm.lineCount()) return;
    var lineLen = cm.getLine(line).length;
    for (var i = 0; i < ranges.length; i++) {
      var s = Math.max(0, Math.min(ranges[i][0], lineLen));
      var e = Math.max(s, Math.min(ranges[i][1], lineLen));
      if (e > s) {
        state.marks[side].push(cm.markText(
          { line: line, ch: s },
          { line: line, ch: e },
          { className: cls }
        ));
      }
    }
  }

  function addMergeWidget(side, line, blockIdx, direction, label) {
    var cm = editorFor(side);
    if (line < 0) line = 0;
    if (line > cm.lastLine()) line = cm.lastLine();
    var node = document.createElement('div');
    node.className = 'tds-merge-widget';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.title = direction === 'left-to-right'
      ? '用原始文本的这段替换目标文本'
      : '用目标文本的这段替换原始文本';
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      mergeBlock(blockIdx, direction);
    });
    node.appendChild(btn);
    var widget = cm.addLineWidget(line, node, { above: true, noHScroll: true });
    state.widgets[side].push(widget);
    state.widgetNodes.push({ idx: blockIdx, node: node });
  }

  function renderDiff() {
    clearRender();
    var blocks = state.blocks;
    if (!blocks.length) {
      updateNavIndex(-1);
      return;
    }
    var leftLast = cmLeft.lastLine();
    var rightLast = cmRight.lastLine();

    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var la, rb, p;
      if (b.type === 'change') {
        for (la = b.aStart; la < b.aEnd; la++) addBg('left', la, 'td-mod');
        for (rb = b.bStart; rb < b.bEnd; rb++) addBg('right', rb, 'td-mod');
        if (b.inline) {
          for (p = 0; p < b.inline.length; p++) {
            addInlineMarks('left', b.aStart + p, b.inline[p].aRemoved, 'td-inline-del');
            addInlineMarks('right', b.bStart + p, b.inline[p].bAdded, 'td-inline-add');
          }
        }
      } else if (b.type === 'delete') {
        for (la = b.aStart; la < b.aEnd; la++) addBg('left', la, 'td-del');
      } else {
        for (rb = b.bStart; rb < b.bEnd; rb++) addBg('right', rb, 'td-add');
      }

      addMergeWidget('left', Math.min(b.aStart, leftLast), i, 'left-to-right', '→ 合并到右侧');
      addMergeWidget('right', Math.min(b.bStart, rightLast), i, 'right-to-left', '← 合并到左侧');
    }
    updateNavIndex(-1);
  }

  // ===== 差异块合并 =====

  function mergeBlock(idx, direction) {
    var block = state.blocks[idx];
    if (!block) return;
    var aLines = linesOf(cmLeft.getValue());
    var bLines = linesOf(cmRight.getValue());

    if (direction === 'left-to-right') {
      var fromLeft = aLines.slice(block.aStart, block.aEnd);
      bLines.splice.apply(bLines, [block.bStart, block.bEnd - block.bStart].concat(fromLeft));
      setEditorValue(cmRight, bLines.join('\n'));
    } else {
      var fromRight = bLines.slice(block.bStart, block.bEnd);
      aLines.splice.apply(aLines, [block.aStart, block.aEnd - block.aStart].concat(fromRight));
      setEditorValue(cmLeft, aLines.join('\n'));
    }

    updateMeta();
    clearSearchInfo();
    syncRawFromEditors();
    saveStateSoon();
    compareNow();

    if (state.blocks.length) {
      var nextIdx = Math.min(idx, state.blocks.length - 1);
      state.current = nextIdx;
      updateNavIndex(nextIdx);
      highlightCurrent(nextIdx);
      scrollToBlock(state.blocks[nextIdx]);
    } else {
      setStatus('已合并，两段文本现在完全一致', 'ok');
    }
    toast('已合并该差异块');
  }

  function mergeAll(direction) {
    if (direction === 'left-to-right') {
      setEditorValue(cmRight, cmLeft.getValue());
    } else {
      setEditorValue(cmLeft, cmRight.getValue());
    }
    updateMeta();
    clearSearchInfo();
    syncRawFromEditors();
    saveStateSoon();
    compareNow();
    setStatus('已用' + (direction === 'left-to-right' ? '原始文本覆盖目标文本' : '目标文本覆盖原始文本') + '，两侧完全一致', 'ok');
    toast('已合并完成');
  }

  // ===== 导航 =====

  function gotoBlock(delta) {
    if (state.stale) compareNow();
    var total = state.blocks.length;
    if (!total) {
      setStatus('当前没有差异可跳转', 'warn');
      toast('没有差异');
      return;
    }
    var cur = state.current;
    if (cur < 0) cur = delta > 0 ? 0 : total - 1;
    else cur = (cur + delta + total) % total;
    state.current = cur;
    updateNavIndex(cur);
    highlightCurrent(cur);
    scrollToBlock(state.blocks[cur]);
    setStatus('第 ' + (cur + 1) + ' / ' + total + ' 处差异', '');
  }

  function highlightCurrent(idx) {
    for (var i = 0; i < state.widgetNodes.length; i++) {
      var wn = state.widgetNodes[i];
      wn.node.classList.toggle('is-current', wn.idx === idx);
    }
  }

  function scrollToBlock(b) {
    suppressSyncUntil = Date.now() + 220;
    var leftLine = Math.min(b.aStart, cmLeft.lastLine());
    var rightLine = Math.min(b.bStart, cmRight.lastLine());
    cmLeft.scrollIntoView({ line: leftLine, ch: 0 }, 60);
    cmRight.scrollIntoView({ line: rightLine, ch: 0 }, 60);
  }

  function syncScroll(src) {
    if (scrollSyncing || Date.now() < suppressSyncUntil) return;
    var dst = src === cmLeft ? cmRight : cmLeft;
    scrollSyncing = true;
    var si = src.getScrollInfo();
    var di = dst.getScrollInfo();
    var maxSrc = Math.max(1, si.height - si.clientHeight);
    var maxDst = Math.max(1, di.height - di.clientHeight);
    dst.scrollTo(null, Math.round((si.top / maxSrc) * maxDst));
    setTimeout(function () { scrollSyncing = false; }, 20);
  }

  // ===== 查找 =====

  function clearSearchMarks() {
    state.search.marks.forEach(function (m) { m.clear(); });
    state.search.marks = [];
  }

  function clearSearchInfo() {
    var info = $('search-info');
    info.textContent = '';
    info.classList.remove('is-empty');
    state.search.cursor = 0;
  }

  function performSearch() {
    clearSearchMarks();
    var q = $('search-input').value;
    var side = $('search-side').value;
    var info = $('search-info');
    info.classList.remove('is-empty');
    if (!q) {
      info.textContent = '请输入搜索内容';
      info.classList.add('is-empty');
      return;
    }
    var cm = editorFor(side);
    var text = cm.getValue();
    var hay = text;
    var needle = q;
    if (state.options.ignoreCase) {
      var lowerText = text.toLowerCase();
      var lowerQ = q.toLowerCase();
      if (lowerText.length === text.length && lowerQ.length === q.length) {
        hay = lowerText;
        needle = lowerQ;
      }
    }
    var offsets = [];
    var pos = hay.indexOf(needle, 0);
    while (pos !== -1 && offsets.length < SEARCH_MARK_LIMIT) {
      offsets.push(pos);
      pos = hay.indexOf(needle, pos + Math.max(1, needle.length));
    }
    if (!offsets.length) {
      info.textContent = '未找到匹配内容';
      info.classList.add('is-empty');
      state.search.side = side;
      state.search.query = q;
      state.search.cursor = 0;
      return;
    }

    var lineStarts = [0];
    for (var i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 10) lineStarts.push(i + 1);
    }
    function posAt(off) {
      var lo = 0;
      var hi = lineStarts.length - 1;
      while (lo < hi) {
        var mid = (lo + hi + 1) >> 1;
        if (lineStarts[mid] <= off) lo = mid;
        else hi = mid - 1;
      }
      return { line: lo, ch: off - lineStarts[lo] };
    }

    if (state.search.side !== side || state.search.query !== q) state.search.cursor = 0;
    var currentIdx = state.search.cursor % offsets.length;

    for (var k = 0; k < offsets.length; k++) {
      var from = posAt(offsets[k]);
      var to = posAt(offsets[k] + q.length);
      state.search.marks.push(cm.markText(from, to, { className: 'td-search-hit' }));
    }
    var target = posAt(offsets[currentIdx]);
    cm.scrollIntoView({ line: target.line, ch: target.ch }, 80);
    state.search.cursor = currentIdx + 1;
    state.search.side = side;
    state.search.query = q;
    info.textContent = '在' + (side === 'left' ? '左侧' : '右侧') + '找到 ' + offsets.length + ' 处，当前第 ' + (currentIdx + 1) + ' 处';
  }

  // ===== 文件导入 / 拖放 =====

  function importFile(side, file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var bytes = new Uint8Array(reader.result);
        var enc = state.encoding || 'utf-8';
        var text;
        try {
          text = new TextDecoder(enc).decode(bytes);
        } catch (e) {
          text = new TextDecoder('utf-8').decode(bytes);
        }
        if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
        setEditorValue(editorFor(side), text);
        updateMeta();
        clearSearchInfo();
        syncRawFromEditors();
        saveStateSoon();
        if (state.options.live) compareNow();
        else markStale();
        toast('已导入「' + file.name + '」到' + sideName(side));
      } catch (err) {
        toast('读取文件失败：' + (err && err.message ? err.message : err));
      }
    };
    reader.onerror = function () { toast('读取文件失败'); };
    reader.readAsArrayBuffer(file);
  }

  function requestImport(side) {
    fileTargetSide = side;
    var input = $('file-input');
    input.value = '';
    input.click();
  }

  function bindDragAndDrop() {
    var panes = document.querySelectorAll('.pane');
    for (var i = 0; i < panes.length; i++) {
      (function (pane) {
        var side = pane.getAttribute('data-side');
        var depth = 0;
        function hasFiles(e) {
          var dt = e.dataTransfer;
          if (!dt || !dt.types) return false;
          for (var t = 0; t < dt.types.length; t++) {
            if (dt.types[t] === 'Files') return true;
          }
          return false;
        }
        pane.addEventListener('dragenter', function (e) {
          if (!hasFiles(e)) return;
          e.preventDefault();
          depth++;
          pane.classList.add('is-dragover');
        });
        pane.addEventListener('dragover', function (e) {
          if (!hasFiles(e)) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        });
        pane.addEventListener('dragleave', function (e) {
          if (!hasFiles(e)) return;
          e.preventDefault();
          depth--;
          if (depth <= 0) {
            depth = 0;
            pane.classList.remove('is-dragover');
          }
        });
        pane.addEventListener('drop', function (e) {
          if (!hasFiles(e)) return;
          e.preventDefault();
          depth = 0;
          pane.classList.remove('is-dragover');
          var files = e.dataTransfer.files;
          if (files && files.length) importFile(side, files[0]);
        });
      })(panes[i]);
    }
  }

  // ===== 报告 =====

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function formatNow() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function rangeLabel(start, end) {
    var count = end - start;
    if (count <= 0) return '（无）';
    return count === 1 ? String(start + 1) : (start + 1) + '-' + end;
  }

  function optionSummary() {
    return '忽略空白：' + (state.options.ignoreWs ? '是' : '否') +
      '；忽略大小写：' + (state.options.ignoreCase ? '是' : '否') +
      '；字符级高亮：' + (state.options.charHighlight ? '是' : '否');
  }

  function buildReport() {
    if (state.stale) compareNow();
    var leftText = cmLeft.getValue();
    var rightText = cmRight.getValue();
    var aLines = linesOf(leftText);
    var bLines = linesOf(rightText);
    var stats = state.result ? state.result.stats : { insert: 0, 'delete': 0, change: 0, total: 0 };
    var out = [];
    out.push('文本比对报告');
    out.push('生成时间：' + formatNow());
    out.push('原始文本：' + aLines.length + ' 行 / ' + leftText.length + ' 字符');
    out.push('目标文本：' + bLines.length + ' 行 / ' + rightText.length + ' 字符');
    out.push('比对选项：' + optionSummary());
    if (!state.blocks.length) {
      out.push('比对结果：两段文本完全一致，没有差异。');
      return out.join('\n');
    }
    out.push('差异统计：共 ' + stats.total + ' 处（新增块 ' + stats.insert + '，删除块 ' + stats['delete'] + '，修改块 ' + stats.change + '）');
    state.blocks.forEach(function (b, idx) {
      out.push('');
      out.push('────────────────────────────────────────');
      var typeName = b.type === 'insert' ? '新增块' : (b.type === 'delete' ? '删除块' : '修改块');
      var pos;
      if (b.type === 'change') {
        pos = '原始第 ' + rangeLabel(b.aStart, b.aEnd) + ' 行 ↔ 目标第 ' + rangeLabel(b.bStart, b.bEnd) + ' 行';
      } else if (b.type === 'delete') {
        pos = '原始第 ' + rangeLabel(b.aStart, b.aEnd) + ' 行（目标文本无对应行）';
      } else {
        pos = '目标第 ' + rangeLabel(b.bStart, b.bEnd) + ' 行（原始文本无对应行）';
      }
      out.push('#' + (idx + 1) + ' [' + typeName + '] ' + pos);
      for (var i = b.aStart; i < b.aEnd; i++) out.push('- ' + aLines[i]);
      for (var j = b.bStart; j < b.bEnd; j++) out.push('+ ' + bLines[j]);
    });
    return out.join('\n');
  }

  // ===== 操作按钮 =====

  function swapTexts() {
    var l = cmLeft.getValue();
    var r = cmRight.getValue();
    setEditorValue(cmLeft, r);
    setEditorValue(cmRight, l);
    updateMeta();
    clearSearchInfo();
    syncRawFromEditors();
    saveStateSoon();
    compareNow();
    toast('已交换两侧文本');
  }

  function loadSample() {
    setEditorValue(cmLeft, SAMPLE_A);
    setEditorValue(cmRight, SAMPLE_B);
    $('search-input').value = '';
    clearSearchInfo();
    updateMeta();
    syncRawFromEditors();
    saveStateSoon();
    compareNow();
    setStatus('已载入示例文本，共 ' + state.blocks.length + ' 处差异', 'ok');
    toast('已载入示例文本');
  }

  function clearBoth() {
    clearTimeout(compareTimer);
    compareTimer = null;
    setEditorValue(cmLeft, '');
    setEditorValue(cmRight, '');
    $('search-input').value = '';
    clearSearchInfo();
    updateMeta();
    syncRawFromEditors();
    saveState();
    compareNow();
    setStatus('已清空两侧文本', '');
    toast('已清空');
  }

  function clearSide(side) {
    setEditorValue(editorFor(side), '');
    updateMeta();
    clearSearchInfo();
    syncRawFromEditors();
    saveStateSoon();
    if (state.options.live) compareNow();
    else markStale();
    toast('已清空' + sideName(side));
  }

  function copySide(side) {
    copyText(editorFor(side).getValue(), '已复制' + sideName(side));
  }

  function stopLiveCompare() {
    clearTimeout(compareTimer);
    compareTimer = null;
    $('opt-live').checked = false;
    state.options.live = false;
    setStatus('已停止实时对比，修改后请点击「开始对比」', 'warn');
    saveStateSoon();
  }

  function toggleMorePanel() {
    var panel = $('more-panel');
    var open = panel.hidden;
    panel.hidden = !open;
    var btn = $('btn-more');
    btn.setAttribute('aria-expanded', String(open));
    btn.textContent = open ? '更多 ▴' : '更多 ▾';
    if (open) syncRawFromEditors();
    setTimeout(refreshEditors, 30);
  }

  function toggleFullscreen(force) {
    var on = typeof force === 'boolean' ? force : !document.body.classList.contains('is-fullscreen');
    document.body.classList.toggle('is-fullscreen', on);
    var btn = $('btn-fullscreen');
    btn.textContent = on ? '退出全屏' : '全屏';
    btn.classList.toggle('is-active', on);
    setTimeout(refreshEditors, 60);
  }

  // ===== 选项与持久化 =====

  function applyOptionsToUI() {
    $('opt-live').checked = state.options.live;
    $('opt-wrap').checked = state.options.wrap;
    $('opt-ignore-ws').checked = state.options.ignoreWs;
    $('opt-ignore-case').checked = state.options.ignoreCase;
    $('opt-char').checked = state.options.charHighlight;
    $('encoding-select').value = state.encoding;
  }

  function applyWrap() {
    cmLeft.setOption('lineWrapping', state.options.wrap);
    cmRight.setOption('lineWrapping', state.options.wrap);
    refreshEditors();
  }

  function saveStateSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveState, 350);
  }

  function saveState() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        left: cmLeft.getValue(),
        right: cmRight.getValue(),
        options: state.options,
        encoding: state.encoding
      }));
    } catch (e) { /* 忽略本地存储不可用的情况 */ }
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (data && typeof data.left === 'string' && typeof data.right === 'string') return data;
    } catch (e) { /* 忽略损坏的存档 */ }
    return null;
  }

  // ===== 事件绑定 =====

  function bindEvents() {
    $('btn-prev').addEventListener('click', function () { gotoBlock(-1); });
    $('btn-next').addEventListener('click', function () { gotoBlock(1); });
    $('btn-stop').addEventListener('click', stopLiveCompare);
    $('btn-clear').addEventListener('click', clearBoth);
    $('btn-more').addEventListener('click', toggleMorePanel);
    $('btn-swap').addEventListener('click', swapTexts);
    $('btn-sample').addEventListener('click', loadSample);
    $('btn-fullscreen').addEventListener('click', function () { toggleFullscreen(); });
    $('btn-compare').addEventListener('click', function () {
      compareNow();
      toast('已完成对比');
    });

    $('btn-dl-left').addEventListener('click', function () { downloadText('原始文本.txt', cmLeft.getValue()); });
    $('btn-dl-right').addEventListener('click', function () { downloadText('目标文本.txt', cmRight.getValue()); });
    $('btn-merge-l2r').addEventListener('click', function () { mergeAll('left-to-right'); });
    $('btn-merge-r2l').addEventListener('click', function () { mergeAll('right-to-left'); });
    $('btn-copy-report').addEventListener('click', function () {
      copyText(buildReport(), '比对报告已复制到剪贴板');
    });
    $('btn-dl-report').addEventListener('click', function () {
      downloadText('文本比对报告.txt', buildReport());
    });

    $('btn-search').addEventListener('click', performSearch);
    $('search-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        performSearch();
      }
    });
    $('search-side').addEventListener('change', function () {
      state.search.cursor = 0;
      if ($('search-input').value) performSearch();
    });

    $('opt-live').addEventListener('change', function () {
      state.options.live = this.checked;
      if (this.checked) {
        compareNow();
      } else {
        stopLiveCompare();
      }
      saveStateSoon();
    });
    $('opt-wrap').addEventListener('change', function () {
      state.options.wrap = this.checked;
      applyWrap();
      saveStateSoon();
    });
    $('opt-ignore-ws').addEventListener('change', function () {
      state.options.ignoreWs = this.checked;
      afterOptionChange();
    });
    $('opt-ignore-case').addEventListener('change', function () {
      state.options.ignoreCase = this.checked;
      afterOptionChange();
    });
    $('opt-char').addEventListener('change', function () {
      state.options.charHighlight = this.checked;
      afterOptionChange();
    });
    $('encoding-select').addEventListener('change', function () {
      state.encoding = this.value;
      saveStateSoon();
    });

    // 单侧操作按钮（事件委托）
    document.addEventListener('click', function (e) {
      var target = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!target) return;
      var act = target.getAttribute('data-act');
      var side = target.getAttribute('data-side');
      if (act === 'import') requestImport(side);
      else if (act === 'copy') copySide(side);
      else if (act === 'clear') clearSide(side);
    });

    $('file-input').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (file) importFile(fileTargetSide, file);
    });

    window.addEventListener('keydown', function (e) {
      if (e.key === 'F7') {
        e.preventDefault();
        gotoBlock(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        if (document.body.classList.contains('is-fullscreen')) {
          toggleFullscreen(false);
        }
      }
    });

    window.addEventListener('beforeunload', saveState);
  }

  function afterOptionChange() {
    clearSearchInfo();
    syncRawFromEditors();
    saveStateSoon();
    if (state.options.live) compareNow();
    else markStale();
  }

  // ===== 初始化 =====

  function init() {
    cmLeft = CodeMirror($('editor-left'), baseEditorOptions());
    cmRight = CodeMirror($('editor-right'), baseEditorOptions());

    [cmLeft, cmRight].forEach(function (cm) {
      cm.on('change', function () {
        if (cm._programmatic) return;
        afterTextChange();
      });
      cm.on('scroll', function () { syncScroll(cm); });
    });

    var saved = loadState();
    var initialLeft;
    var initialRight;
    if (saved) {
      initialLeft = saved.left;
      initialRight = saved.right;
      if (saved.options) {
        state.options.live = saved.options.live !== false;
        state.options.wrap = !!saved.options.wrap;
        state.options.ignoreWs = !!saved.options.ignoreWs;
        state.options.ignoreCase = !!saved.options.ignoreCase;
        state.options.charHighlight = saved.options.charHighlight !== false;
      }
      if (saved.encoding === 'gb18030' || saved.encoding === 'utf-8') state.encoding = saved.encoding;
    } else {
      initialLeft = SAMPLE_A;
      initialRight = SAMPLE_B;
    }

    applyOptionsToUI();
    setEditorValue(cmLeft, initialLeft);
    setEditorValue(cmRight, initialRight);
    applyWrap();
    bindRawEditors();
    bindDragAndDrop();
    bindEvents();

    updateMeta();
    syncRawFromEditors();
    compareNow();
    if (state.blocks.length) {
      setStatus('已就绪：共 ' + state.blocks.length + ' 处差异，可用「上一处 / 下一处」或 F7 逐处查看', '');
    } else {
      setStatus('两段文本完全一致，没有差异', 'ok');
    }

    window.addEventListener('load', refreshEditors);
    setTimeout(refreshEditors, 80);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
