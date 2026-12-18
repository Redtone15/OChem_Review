/* ==========================================================================
   Search palette: ranked index over every section and key-terms block,
   breadcrumb results, and precise jumps to a section or a matched word.
   ========================================================================== */
(function () {
  'use strict';

  var overlay = document.getElementById('searchOverlay');
  var input = document.getElementById('searchInput');
  var resultsEl = document.getElementById('searchResults');
  var emptyEl = document.getElementById('searchEmpty');
  var totalEl = document.getElementById('searchTotal');
  var openBtn = document.getElementById('openSearch');
  if (!overlay || !input || !resultsEl) return;

  var INDEX = [];
  var indexBuilt = false;
  var results = [];
  var selected = -1;
  var currentTerms = [];
  var lastFocused = null;
  var highlightTimer = null;
  var HIGHLIGHT_MS = 3000;
  var MAX_RESULTS = 14;
  var SKIP_TEXT = 'script, style, noscript, template, svg, .section-link, .callout-icon';
  var BLOCK_TAGS = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BR|DD|DETAILS|DIALOG|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|SUMMARY|TABLE|TBODY|TD|TFOOT|TH|THEAD|TR|UL)$/;

  var CHAR_MAP = {
    '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
    '⁺': '+', '⁻': '-', 'ⁿ': 'n'
  };

  function normalise(str) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      out += (CHAR_MAP[ch] === undefined ? ch : CHAR_MAP[ch]).toLowerCase();
    }
    return out;
  }

  function clean(str) {
    return str.replace(/\s+/g, ' ').trim();
  }

  function skippedText(node, root) {
    var parent = node.parentElement;
    if (!parent) return true;
    var skip = parent.closest(SKIP_TEXT);
    return !!(skip && (skip === root || root.contains(skip)));
  }

  /* Read the same text nodes the highlighter can wrap. Hidden tabs, steps,
     accordions and routes are deliberately included: the jump reveals them.
     Block boundaries become spaces for readable snippets, while inline
     elements (sub, sup, strong, …) stay glued so formulas remain searchable. */
  function plainText(root) {
    var out = '';
    function walk(node) {
      if (node.nodeType === 3) { out += node.nodeValue; return; }
      if (node.nodeType !== 1) return;
      var isBlock = node !== root && BLOCK_TAGS.test(node.tagName);
      if (node !== root) {
        if (node.matches && node.matches(SKIP_TEXT)) return;
        if (isBlock) out += ' ';
      }
      for (var child = node.firstChild; child; child = child.nextSibling) walk(child);
      if (isBlock) out += ' ';
    }
    walk(root);
    return clean(out);
  }

  function chapterMeta(el) {
    var chapter = el.closest('.chapter');
    if (!chapter) return { num: '', title: '' };
    var titleEl = chapter.querySelector('.chapter-title');
    return {
      num: chapter.dataset.num || '',
      title: titleEl ? clean(titleEl.textContent) : ''
    };
  }

  function buildIndex() {
    INDEX = [];

    document.querySelectorAll('.note-section').forEach(function (sec) {
      var meta = chapterMeta(sec);
      var titleEl = sec.querySelector('.section-title');
      var title = titleEl ? clean(titleEl.textContent) : clean(sec.dataset.title || sec.id);
      var raw = plainText(sec);
      INDEX.push({
        id: sec.id,
        kind: 'section',
        number: sec.dataset.num || meta.num,
        crumbs: [meta.title, title],
        titleNorm: normalise(title),
        raw: raw,
        norm: normalise(raw)
      });
    });

    document.querySelectorAll('.terms').forEach(function (box) {
      var meta = chapterMeta(box);
      var raw = plainText(box);
      INDEX.push({
        id: box.id,
        kind: 'terms',
        number: meta.num,
        crumbs: [meta.title, 'Key terms'],
        titleNorm: normalise(meta.title + ' Key terms'),
        raw: raw,
        norm: normalise(raw)
      });
    });

    indexBuilt = true;
  }

  function ensureIndex() {
    if (!indexBuilt) buildIndex();
  }

  function queryTerms(query) {
    return normalise(query).split(/\s+/).filter(function (t) { return t.length > 0; });
  }

  function scoreItem(item, ts) {
    var score = 0;
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i];
      var inTitle = item.titleNorm.indexOf(t);
      var inBody = item.norm.indexOf(t);
      if (inTitle === -1 && inBody === -1) return -1;
      if (inTitle !== -1) score += 12 + Math.max(0, 8 - inTitle);
      if (inBody !== -1) score += 3;
      var count = 0, pos = item.norm.indexOf(t);
      while (pos !== -1 && count < 30) { count++; pos = item.norm.indexOf(t, pos + t.length); }
      score += Math.min(count, 12);
    }
    return score;
  }

  function snippetFor(item, ts) {
    var idx = -1;
    for (var i = 0; i < ts.length && idx === -1; i++) idx = item.norm.indexOf(ts[i]);
    if (idx === -1) return item.raw.slice(0, 140) + (item.raw.length > 140 ? '…' : '');
    var start = Math.max(0, idx - 55);
    var end = Math.min(item.raw.length, idx + 110);
    return (start > 0 ? '…' : '') + item.raw.slice(start, end).trim() + (end < item.raw.length ? '…' : '');
  }

  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Highlight the original-case snippet by locating the normalised terms in
     a parallel normalised copy. This is what lets CH3 light up CH₃. */
  function markedSnippet(raw, ts) {
    var hay = normalise(raw);
    var spans = [];
    ts.forEach(function (t) {
      if (!t) return;
      var pos = hay.indexOf(t);
      while (pos !== -1) {
        spans.push([pos, pos + t.length]);
        pos = hay.indexOf(t, pos + t.length);
      }
    });
    if (!spans.length) return escapeHtml(raw);
    spans.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var merged = [];
    spans.forEach(function (span) {
      var last = merged[merged.length - 1];
      if (last && span[0] <= last[1]) {
        if (span[1] > last[1]) last[1] = span[1];
      } else {
        merged.push([span[0], span[1]]);
      }
    });
    var html = '';
    var at = 0;
    merged.forEach(function (span) {
      html += escapeHtml(raw.slice(at, span[0])) +
        '<mark>' + escapeHtml(raw.slice(span[0], span[1])) + '</mark>';
      at = span[1];
    });
    return html + escapeHtml(raw.slice(at));
  }

  function pathHtml(item) {
    var html = '';
    item.crumbs.forEach(function (crumb, i) {
      if (i) html += '<span class="search-sep" aria-hidden="true">›</span>';
      html += '<span class="search-crumb">' + escapeHtml(crumb) + '</span>';
    });
    return html;
  }

  function render(query) {
    var ts = queryTerms(query);
    currentTerms = ts.slice();
    resultsEl.innerHTML = '';
    results = [];
    selected = -1;

    if (!ts.length) {
      if (emptyEl) emptyEl.hidden = true;
      if (totalEl) totalEl.textContent = INDEX.length + ' entries indexed';
      return;
    }

    var scored = [];
    for (var i = 0; i < INDEX.length; i++) {
      var s = scoreItem(INDEX[i], ts);
      if (s > 0) scored.push({ item: INDEX[i], score: s });
    }
    scored.sort(function (a, b) { return b.score - a.score; });
    scored = scored.slice(0, MAX_RESULTS);

    if (!scored.length) {
      if (emptyEl) emptyEl.hidden = false;
      if (totalEl) totalEl.textContent = '0 matches';
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    scored.forEach(function (entry, i) {
      var item = entry.item;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'search-result';
      btn.dataset.index = String(i);
      btn.innerHTML =
        '<span class="search-unit">' + escapeHtml(item.number) + '</span>' +
        '<span class="search-path">' + pathHtml(item) + '</span>' +
        '<span class="search-snippet">' + markedSnippet(snippetFor(item, ts), ts) + '</span>';
      btn.addEventListener('click', function () { openResult(i); });
      resultsEl.appendChild(btn);
      results.push(item);
    });

    if (totalEl) {
      totalEl.textContent = scored.length + (scored.length === 1 ? ' match' : ' matches');
    }
  }

  /* ---------- precise destination highlighting ---------- */
  function clearHighlights() {
    if (highlightTimer !== null) {
      window.clearTimeout(highlightTimer);
      highlightTimer = null;
    }
    var marks = document.querySelectorAll('mark.search-hit');
    Array.prototype.forEach.call(marks, function (mark) {
      var parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      if (parent.normalize) parent.normalize();
    });
  }

  /* Normalised text plus a per-character map back to the original text nodes.
     TreeWalker order makes a match spanning inline tags a single range. */
  function textStream(root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
    var text = '';
    var map = [];
    while (walker.nextNode()) {
      var node = walker.currentNode;
      if (skippedText(node, root)) continue;
      var value = node.nodeValue;
      for (var i = 0; i < value.length; i++) {
        var ch = value.charAt(i);
        var piece = (CHAR_MAP[ch] === undefined ? ch : CHAR_MAP[ch]).toLowerCase();
        for (var k = 0; k < piece.length; k++) {
          text += piece.charAt(k);
          map.push({ node: node, offset: i });
        }
      }
    }
    return { text: text, map: map };
  }

  function locateMatch(root, ts) {
    var stream = textStream(root);
    var best = -1;
    var bestLength = 0;
    ts.forEach(function (t) {
      if (!t) return;
      var idx = stream.text.indexOf(t);
      if (idx !== -1 && (best === -1 || idx < best)) {
        best = idx;
        bestLength = t.length;
      }
    });
    if (best === -1) return null;
    return { stream: stream, start: best, length: bestLength, node: stream.map[best].node };
  }

  /* A hit can live inside a collapsed accordion, an inactive tab, a hidden
     route step or a non-active mechanism step. Reveal the containers first. */
  function revealAncestors(node, root) {
    var ancestors = [];
    var el = node.parentElement;
    while (el) {
      ancestors.push(el);
      if (el === root) break;
      el = el.parentElement;
    }
    ancestors.reverse();

    ancestors.forEach(function (part) {
      if (part.tagName === 'DETAILS' && !part.open) part.open = true;

      if (part.classList.contains('tab-panel') && part.hidden) {
        var tabs = part.closest('[data-tabs]');
        if (tabs) {
          var buttons = tabs.querySelectorAll('.tab-btn');
          for (var i = 0; i < buttons.length; i++) {
            if (buttons[i].dataset.tab === part.dataset.tabPanel) { buttons[i].click(); break; }
          }
        }
      }

      if (part.classList.contains('chain-panel') && part.hidden) {
        var chainBox = part.closest('.chain');
        if (chainBox) {
          var triggers = chainBox.querySelectorAll('[data-chain-node], [data-chain-step]');
          for (var j = 0; j < triggers.length; j++) {
            var key = triggers[j].dataset.chainNode || triggers[j].dataset.chainStep;
            if (key === part.dataset.chainPanel) { triggers[j].click(); break; }
          }
        }
      }

      if (part.classList.contains('mech-step') && !part.classList.contains('active')) {
        var mech = part.closest('.mech');
        if (mech) {
          var steps = mech.querySelectorAll('[data-mech-step]');
          var dots = mech.querySelectorAll('.mech-dot');
          var stepIndex = Array.prototype.indexOf.call(steps, part);
          if (stepIndex !== -1 && dots[stepIndex]) dots[stepIndex].click();
        }
      }

      if (part.classList.contains('terms-group') && part.hidden) part.hidden = false;
      if (part.classList.contains('def-card') && part.classList.contains('hide')) part.classList.remove('hide');
    });
  }

  /* Wrap the first occurrence in a real <mark>. extractContents keeps any
     nested inline formatting (strong, em, sub, …) intact. */
  function highlightAt(root, ts) {
    var found = locateMatch(root, ts);
    if (!found) return null;
    var first = found.stream.map[found.start];
    var last = found.stream.map[found.start + found.length - 1];
    if (!first || !last) return null;
    var range = document.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset + 1);
    var mark = document.createElement('mark');
    mark.className = 'search-hit';
    try {
      mark.appendChild(range.extractContents());
      range.insertNode(mark);
    } catch (e) {
      return null;
    }
    return mark;
  }

  function getJumpMode() {
    var checked = document.querySelector('input[name="searchJumpMode"]:checked');
    return checked ? checked.value : 'word';
  }

  function jumpToSection(id) {
    if (window.OchemNotes && window.OchemNotes.goToSection) {
      window.OchemNotes.goToSection(id);
    } else {
      window.location.hash = id;
    }
  }

  function openResult(i) {
    var item = results[i];
    if (!item) return;
    var mode = getJumpMode();
    var ts = currentTerms.slice();
    close();
    clearHighlights();

    if (mode !== 'word') {
      jumpToSection(item.id);
      return;
    }

    var root = document.getElementById(item.id);
    if (!root) return;
    var found = locateMatch(root, ts);
    if (!found) {
      jumpToSection(item.id);
      return;
    }

    revealAncestors(found.node, root);
    var mark = highlightAt(root, ts);
    if (!mark) {
      jumpToSection(item.id);
      return;
    }

    var landed = false;
    if (window.OchemNotes && window.OchemNotes.goToMatch) {
      landed = window.OchemNotes.goToMatch(item.id, mark);
    }
    if (!landed) {
      mark.scrollIntoView({ block: 'center' });
      if (window.history && window.history.replaceState) {
        try { window.history.replaceState(null, '', '#' + item.id); } catch (e) {}
      }
    }
    highlightTimer = window.setTimeout(clearHighlights, HIGHLIGHT_MS);
  }

  function moveSelection(delta) {
    var nodes = resultsEl.querySelectorAll('.search-result');
    if (!nodes.length) return;
    if (selected < 0) {
      selected = delta > 0 ? 0 : nodes.length - 1;
    } else {
      selected = (selected + delta + nodes.length) % nodes.length;
    }
    Array.prototype.forEach.call(nodes, function (node, i) {
      node.classList.toggle('on', i === selected);
    });
    if (nodes[selected]) nodes[selected].scrollIntoView({ block: 'nearest' });
  }

  function open() {
    lastFocused = document.activeElement;
    clearHighlights();
    ensureIndex();
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';
    input.value = '';
    render('');
    input.focus();
    if (openBtn) openBtn.setAttribute('aria-expanded', 'true');
  }

  function close() {
    overlay.hidden = true;
    document.body.style.overflow = '';
    if (openBtn) openBtn.setAttribute('aria-expanded', 'false');
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  function rebuild() {
    buildIndex();
    if (!overlay.hidden) render(input.value);
  }

  input.addEventListener('input', function () {
    render(input.value);
  });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveSelection(-1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });

  overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });

  if (openBtn) {
    openBtn.setAttribute('aria-expanded', 'false');
    openBtn.addEventListener('click', open);
  }

  document.addEventListener('keydown', function (e) {
    if (overlay.hidden) {
      var target = e.target;
      var typing = target && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable);
      if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        open();
      }
    } else if (e.key === 'Escape') {
      close();
    }
  });

  window.OchemSearch = { open: open, close: close, rebuild: rebuild };
})();
