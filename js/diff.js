/*
 * 文本差异引擎（纯本地、零依赖）
 * - 行级差异：Myers O(ND) 算法
 * - 行内差异：去掉公共前后缀后再做 Myers，支持中文/Emoji（按码点比较，映射回 UTF-16 偏移）
 * 对外暴露：window.TDSDiff.diffTexts(leftText, rightText, options)
 */
(function (global) {
  'use strict';

  var MAX_EDIT_DEPTH = 1000;      // 行级搜索深度上限，超过则整段按删除+新增处理
  var MAX_INLINE_LEN = 1500;      // 单行超过该长度不做字符级比对
  var MAX_INLINE_CELLS = 300000;  // 单行字符比对规模上限

  // 经典 Myers 差分核心：返回按顺序排列的编辑操作 [{type:'eq'|'del'|'ins', ai, bi}]
  function myersCore(a, b) {
    var n = a.length;
    var m = b.length;
    if (n === 0) {
      var onlyIns = [];
      for (var j = 0; j < m; j++) onlyIns.push({ type: 'ins', bi: j });
      return onlyIns;
    }
    if (m === 0) {
      var onlyDel = [];
      for (var i = 0; i < n; i++) onlyDel.push({ type: 'del', ai: i });
      return onlyDel;
    }

    var max = n + m;
    var limit = Math.min(max, MAX_EDIT_DEPTH);
    var offset = limit + 1;
    var size = 2 * limit + 3;
    var v = new Int32Array(size);
    var trace = [];
    var foundD = -1;

    for (var d = 0; d <= limit; d++) {
      trace.push(v.slice());
      for (var k = -d; k <= d; k += 2) {
        var x;
        if (k === -d || (k !== d && v[k - 1 + offset] < v[k + 1 + offset])) {
          x = v[k + 1 + offset];
        } else {
          x = v[k - 1 + offset] + 1;
        }
        var y = x - k;
        while (x < n && y < m && a[x] === b[y]) {
          x++;
          y++;
        }
        v[k + offset] = x;
        if (x >= n && y >= m) {
          foundD = d;
          break;
        }
      }
      if (foundD >= 0) break;
    }

    if (foundD < 0) {
      var fallback = [];
      for (var di = 0; di < n; di++) fallback.push({ type: 'del', ai: di });
      for (var dj = 0; dj < m; dj++) fallback.push({ type: 'ins', bi: dj });
      return fallback;
    }

    var rev = [];
    var cx = n;
    var cy = m;
    for (var dd = foundD; dd > 0; dd--) {
      var vPrev = trace[dd];
      var kk = cx - cy;
      var prevK;
      if (kk === -dd || (kk !== dd && vPrev[kk - 1 + offset] < vPrev[kk + 1 + offset])) {
        prevK = kk + 1;
      } else {
        prevK = kk - 1;
      }
      var prevX = vPrev[prevK + offset];
      var prevY = prevX - prevK;
      while (cx > prevX && cy > prevY) {
        rev.push({ type: 'eq', ai: cx - 1, bi: cy - 1 });
        cx--;
        cy--;
      }
      if (cx === prevX) {
        rev.push({ type: 'ins', bi: cy - 1 });
        cy--;
      } else {
        rev.push({ type: 'del', ai: cx - 1 });
        cx--;
      }
    }
    while (cx > 0 && cy > 0) {
      rev.push({ type: 'eq', ai: cx - 1, bi: cy - 1 });
      cx--;
      cy--;
    }
    rev.reverse();
    return rev;
  }

  // 先裁掉公共前后缀，再对中段做 Myers
  function myersArrays(a, b) {
    var n = a.length;
    var m = b.length;
    var ops = [];
    if (n === 0 || m === 0) return myersCore(a, b);

    var prefix = 0;
    while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
    var suffix = 0;
    while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

    var p;
    for (p = 0; p < prefix; p++) ops.push({ type: 'eq', ai: p, bi: p });

    var aMid = a.slice(prefix, n - suffix);
    var bMid = b.slice(prefix, m - suffix);
    var midOps = myersCore(aMid, bMid);
    for (var k = 0; k < midOps.length; k++) {
      var op = midOps[k];
      ops.push({
        type: op.type,
        ai: op.ai === undefined ? undefined : op.ai + prefix,
        bi: op.bi === undefined ? undefined : op.bi + prefix
      });
    }

    var aOff = n - suffix;
    var bOff = m - suffix;
    for (var s = 0; s < suffix; s++) ops.push({ type: 'eq', ai: aOff + s, bi: bOff + s });
    return ops;
  }

  // 把编辑操作归并成差异块：insert（右侧新增）/ delete（左侧删除）/ change（两侧修改）
  function buildBlocks(ops) {
    var blocks = [];
    var cur = null;
    var aPos = 0;
    var bPos = 0;

    function close() {
      if (!cur) return;
      cur.aEnd = aPos;
      cur.bEnd = bPos;
      var delCount = cur.aEnd - cur.aStart;
      var insCount = cur.bEnd - cur.bStart;
      if (delCount > 0 && insCount > 0) cur.type = 'change';
      else if (delCount > 0) cur.type = 'delete';
      else cur.type = 'insert';
      blocks.push(cur);
      cur = null;
    }

    for (var i = 0; i < ops.length; i++) {
      var op = ops[i];
      if (op.type === 'eq') {
        close();
        aPos++;
        bPos++;
      } else {
        if (!cur) cur = { aStart: aPos, bStart: bPos, aEnd: aPos, bEnd: bPos };
        if (op.type === 'del') aPos++;
        else bPos++;
      }
    }
    close();
    return blocks;
  }

  // 按码点拆分字符串，同时记录每个码点在 UTF-16 中的起始偏移
  function toChars(str) {
    var chars = Array.from(str);
    var offsets = new Array(chars.length + 1);
    var pos = 0;
    for (var i = 0; i < chars.length; i++) {
      offsets[i] = pos;
      pos += chars[i].length;
    }
    offsets[chars.length] = pos;
    return { chars: chars, offsets: offsets };
  }

  // 从局部编辑操作中收集连续区间，并换算成整行的 UTF-16 偏移
  function collectRanges(ops, type, side, offsets, baseIdx) {
    var ranges = [];
    var start = -1;
    var end = -1;
    for (var i = 0; i <= ops.length; i++) {
      var op = ops[i];
      if (op && op.type === type) {
        var idx = baseIdx + (side === 'a' ? op.ai : op.bi);
        var s = offsets[idx];
        var e = offsets[idx + 1];
        if (start === -1) {
          start = s;
          end = e;
        } else if (s === end) {
          end = e;
        } else {
          ranges.push([start, end]);
          start = s;
          end = e;
        }
      } else if (start !== -1) {
        ranges.push([start, end]);
        start = -1;
        end = -1;
      }
    }
    return ranges;
  }

  // 行内字符级差异：返回 { aRemoved: [[start,end]...], bAdded: [[start,end]...] }
  function charDiff(a, b) {
    var result = { aRemoved: [], bAdded: [] };
    if (a === b) return result;

    var A = toChars(a);
    var B = toChars(b);
    var ca = A.chars;
    var cb = B.chars;
    var n = ca.length;
    var m = cb.length;

    if (n > MAX_INLINE_LEN || m > MAX_INLINE_LEN || n * m > MAX_INLINE_CELLS) {
      result.aRemoved = [[0, a.length]];
      result.bAdded = [[0, b.length]];
      return result;
    }

    var prefix = 0;
    while (prefix < n && prefix < m && ca[prefix] === cb[prefix]) prefix++;
    var suffix = 0;
    while (suffix < n - prefix && suffix < m - prefix && ca[n - 1 - suffix] === cb[m - 1 - suffix]) suffix++;

    var ops = myersCore(ca.slice(prefix, n - suffix), cb.slice(prefix, m - suffix));
    result.aRemoved = collectRanges(ops, 'del', 'a', A.offsets, prefix);
    result.bAdded = collectRanges(ops, 'ins', 'b', B.offsets, prefix);
    return result;
  }

  function normalizeLine(line, options) {
    var s = line;
    if (options.ignoreWhitespace) s = s.replace(/\s+/g, '');
    if (options.ignoreCase) s = s.toLowerCase();
    return s;
  }

  function splitLines(text) {
    if (text === '') return [];
    return text.split('\n');
  }

  function diffTexts(leftText, rightText, options) {
    options = options || {};
    var aLines = splitLines(leftText || '');
    var bLines = splitLines(rightText || '');
    var needNorm = !!(options.ignoreWhitespace || options.ignoreCase);
    var aKeys = needNorm
      ? aLines.map(function (l) { return normalizeLine(l, options); })
      : aLines;
    var bKeys = needNorm
      ? bLines.map(function (l) { return normalizeLine(l, options); })
      : bLines;

    var ops = myersArrays(aKeys, bKeys);
    var blocks = buildBlocks(ops);

    var stats = { insert: 0, delete: 0, change: 0, total: blocks.length };
    for (var i = 0; i < blocks.length; i++) stats[blocks[i].type]++;

    if (options.charHighlight !== false) {
      for (var b = 0; b < blocks.length; b++) {
        var block = blocks[b];
        if (block.type !== 'change') continue;
        var pairCount = Math.min(block.aEnd - block.aStart, block.bEnd - block.bStart);
        block.inline = [];
        for (var p = 0; p < pairCount; p++) {
          block.inline.push(charDiff(aLines[block.aStart + p], bLines[block.bStart + p]));
        }
      }
    }

    return {
      leftLines: aLines,
      rightLines: bLines,
      blocks: blocks,
      stats: stats
    };
  }

  global.TDSDiff = {
    diffTexts: diffTexts,
    charDiff: charDiff,
    splitLines: splitLines
  };
})(typeof window !== 'undefined' ? window : globalThis);
