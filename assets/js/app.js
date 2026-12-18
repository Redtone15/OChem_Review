/* ==========================================================================
   Sidebar navigation · scroll-spy · theme · progress · deep links
   ========================================================================== */
(function () {
  'use strict';

  var chapters = Array.prototype.slice.call(document.querySelectorAll('.chapter'));
  var spineNav = document.getElementById('spineNav');
  var progressBar = document.getElementById('progressBar');
  var toTop = document.getElementById('toTop');
  var themeToggle = document.getElementById('themeToggle');
  var themeLabel = document.getElementById('themeLabel');
  var spine = document.getElementById('spine');
  var spineCollapse = document.getElementById('spineCollapse');
  var spineReveal = document.getElementById('spineReveal');
  var sheet = document.getElementById('doc');
  var sheetInner = sheet ? sheet.querySelector('.sheet-inner') : null;
  var progressTrack = document.querySelector('.progress');

  var groups = [];
  var linkMap = {};
  var currentSection = null;
  var currentChapter = -1;
  var activeIndex = 0;

  /* ---------- one geometry, shared with the CSS ---------- */
  /* core.css owns --anchor-offset; every jump and the scroll spy derive from
     it, so CSS and JS can never disagree about where a target lands again. */
  function readAnchorOffset() {
    var raw = '';
    try {
      raw = window.getComputedStyle(document.documentElement).getPropertyValue('--anchor-offset');
    } catch (e) { raw = ''; }
    var px = parseFloat(raw);
    return isFinite(px) && px > 0 ? px : 72;
  }

  var ANCHOR_OFFSET = readAnchorOffset();
  /* A jump lands the target box at ANCHOR_OFFSET; the spy line sits a hair
     below it, so a landed target always outranks the content above it. */
  var SPY_LINE = ANCHOR_OFFSET + 8;

  /* Chapter detection has its own line, far lower on the screen than the
     reading line. A chapter becomes the active one as soon as its heading
     passes 85% of the viewport height — i.e. it enters the bottom 15% of
     the page — so the sidebar has already switched to the next chapter
     while the closing part of the previous chapter is still on screen.
     Within the active chapter, sections are still tracked at the top. */
  var CHAPTER_DETECT = 0.85;
  function chapterDetectLine() {
    return (window.innerHeight || document.documentElement.clientHeight || 0) * CHAPTER_DETECT;
  }

  var pending = null;          /* programmatic jump in flight, spy locked on target */
  var pendingTimer = null;
  var initialAnchorId = null;  /* hash we must re-align once layout settles */
  var userMoved = false;
  var reducedMotionQuery = null;

  function scrollY() {
    return window.scrollY === undefined ? window.pageYOffset : window.scrollY;
  }

  function maxScroll() {
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }

  function prefersReducedMotion() {
    if (!reducedMotionQuery && window.matchMedia) {
      try { reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch (e) { reducedMotionQuery = null; }
    }
    return !!(reducedMotionQuery && reducedMotionQuery.matches);
  }

  prefersReducedMotion();

  function chapterIndexOf(el) {
    if (!el || !el.closest) return -1;
    var chapter = el.closest('.chapter');
    return chapter ? chapters.indexOf(chapter) : -1;
  }

  /* The box a target is measured on. A chapter's own box starts --chapter-pad
     (76px) of padding above its heading, so chapters are measured on
     .chapter-head; sections and key-terms on themselves. */
  function anchorBox(el) {
    if (!el) return null;
    if (el.classList.contains('chapter')) return el.querySelector('.chapter-head') || el;
    return el;
  }

  /* Chapters, sections and key-terms blocks in document order, each paired
     with the box its landing and its scroll-spy line are measured on. */
  var anchors = Array.prototype.slice.call(document.querySelectorAll('.chapter, .note-section, .terms')).map(function (el) {
    return { el: el, box: anchorBox(el), chapter: chapterIndexOf(el) };
  });

  /* Which sidebar link a landed anchor should highlight. */
  function highlightFor(el) {
    if (!el) return null;
    if (el.classList.contains('note-section')) return el;
    var chapter = el.closest ? el.closest('.chapter') : null;
    if (!chapter) return null;
    var list = chapter.querySelectorAll('.note-section');
    if (!list.length) return null;
    /* a chapter lands on its own heading, so point at its first section;
       key terms sits under every section, so keep the last one lit. */
    return el.classList.contains('terms') ? list[list.length - 1] : list[0];
  }

  function isNavTarget(el) {
    return !!el && (el.classList.contains('chapter') ||
      el.classList.contains('note-section') ||
      el.classList.contains('terms'));
  }

  /* ---------- sidebar construction ---------- */
  function buildNav() {
    if (!spineNav) return;
    spineNav.innerHTML = '';

    chapters.forEach(function (chapter, i) {
      var num = chapter.dataset.num;
      var titleEl = chapter.querySelector('.chapter-title');
      var title = titleEl ? titleEl.textContent.trim() : chapter.id;

      var group = document.createElement('div');
      group.className = 'chapter-group';
      group.dataset.chapter = chapter.id;

      var toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'chapter-toggle';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.innerHTML =
        '<span class="cg-num">' + num + '</span>' +
        '<span class="cg-title">' + title + '</span>' +
        '<svg class="cg-chevron" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.4 4.4L6 8l3.6-3.6" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';

      var links = document.createElement('div');
      links.className = 'chapter-links';
      links.id = 'links-' + chapter.id;
      toggle.setAttribute('aria-controls', links.id);

      chapter.querySelectorAll('.note-section').forEach(function (sec) {
        var link = document.createElement('a');
        link.className = 'side-link';
        link.href = '#' + sec.id;
        link.dataset.target = sec.id;
        link.innerHTML =
          '<span class="sn">' + (sec.dataset.num || '') + '</span>' +
          '<span class="st">' + (sec.dataset.title || '') + '</span>';
        linkMap[sec.id] = link;
        links.appendChild(link);
      });

      toggle.addEventListener('click', function () {
        if (group.classList.contains('open')) {
          closeChapter(i);
        } else {
          jumpToAnchor(chapter);
        }
      });

      group.appendChild(toggle);
      group.appendChild(links);
      spineNav.appendChild(group);
      groups.push(group);
    });
  }

  function openChapter(i) {
    if (i < 0 || i >= groups.length) return;
    var group = groups[i];
    /* idempotent: update() runs on every scroll frame and must never reflow
       the sidebar for a chapter that is already open and active. */
    if (i === activeIndex && group.classList.contains('open')) return;
    activeIndex = i;
    groups.forEach(function (g, j) {
      var on = j === i;
      g.classList.toggle('open', on);
      g.classList.toggle('active', on);
      var t = g.querySelector('.chapter-toggle');
      if (t) t.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
  }

  function closeChapter(i) {
    var g = groups[i];
    if (!g) return;
    g.classList.remove('open');
    var t = g.querySelector('.chapter-toggle');
    if (t) t.setAttribute('aria-expanded', 'false');
  }

  /* ---------- unified jump ---------- */
  function cancelPending() {
    pending = null;
    if (pendingTimer !== null) {
      window.clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  }

  /* Instant scroll that is not turned into an animation by
     html { scroll-behavior: smooth }. */
  function landInstant(top) {
    var root = document.documentElement;
    var prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, top);
    root.style.scrollBehavior = prev;
  }

  /* Release the target lock once the target's own box has landed — measured on
     the element, not on scrollY, which can look on target while the element
     has shifted underneath it (font load, resize, late layout). */
  function pollPending() {
    pendingTimer = null;
    if (!pending) return;
    var box = pending.box || anchorBox(pending.el);
    var landing = typeof pending.offset === 'number' ? pending.offset : ANCHOR_OFFSET;
    var offBy = Math.abs(box.getBoundingClientRect().top - landing);
    var timedOut = Date.now() - pending.startedAt > 2000;
    var atEnd = maxScroll() > 0 && scrollY() >= maxScroll() - 2;
    if (offBy <= 2 || timedOut || atEnd) {
      cancelPending();
      /* Always re-read the geometry on release: a jump that timed out (scroll
         bar drag, resize, layout shift) or was clamped at the page end must not
         leave the sidebar on a stale highlight until the next scroll event. */
      requestUpdate();
      return;
    }
    pendingTimer = window.setTimeout(pollPending, 120);
  }

  /* Single entry point for every navigation: landing offset, spy state and
     target lock all come from here. */
  function jumpToAnchor(el, opts) {
    if (!el) return null;
    opts = opts || {};
    var box = anchorBox(el);
    var top = Math.max(0, Math.min(maxScroll(), box.getBoundingClientRect().top + scrollY() - ANCHOR_OFFSET));
    var instant = !!(opts.instant || prefersReducedMotion());
    var ci = chapterIndexOf(el);
    var highlight = highlightFor(el);

    cancelPending();
    pending = { el: el, box: box, top: top, startedAt: Date.now() };
    pendingTimer = window.setTimeout(pollPending, 120);

    if (ci !== -1) {
      currentChapter = ci;
      openChapter(ci);
    }
    if (highlight) setActiveSection(highlight);

    if (instant) {
      landInstant(top);
    } else {
      window.scrollTo({ top: top, behavior: 'smooth' });
    }

    if (!opts.realign) initialAnchorId = null;
    requestUpdate();
    return top;
  }

  /* ---------- scroll spy ---------- */
  function setActiveSection(sec) {
    if (sec === currentSection) return;
    if (currentSection) {
      var old = linkMap[currentSection.id];
      if (old) { old.classList.remove('active'); old.removeAttribute('aria-current'); }
    }
    currentSection = sec;
    if (!sec) return;
    var link = linkMap[sec.id];
    if (link) {
      link.classList.add('active');
      link.setAttribute('aria-current', 'true');
      ensureVisible(link);
    }
  }

  function ensureVisible(link) {
    if (!spineNav || !link) return;
    var lr = link.getBoundingClientRect();
    if (!lr.height) return;  /* link hidden inside a closed chapter group */
    var nr = spineNav.getBoundingClientRect();
    if (lr.top < nr.top + 8) {
      spineNav.scrollTop -= (nr.top + 8 - lr.top);
    } else if (lr.bottom > nr.bottom - 8) {
      spineNav.scrollTop += (lr.bottom - (nr.bottom - 8));
    }
  }

  /* The chapter is chosen on the 85% viewport line; the section is chosen
     only among that chapter's own anchors at the top reading line. So the
     sidebar can open the next chapter early without the previous chapter's
     last section stealing the highlight from the new chapter's first link. */
  function spyState(sectionProbe) {
    var limit = chapterDetectLine();
    var chapter = 0;
    for (var c = 0; c < chapters.length; c++) {
      var head = anchorBox(chapters[c]);
      if (head && head.getBoundingClientRect().top <= limit) chapter = c;
    }

    var probe = sectionProbe > SPY_LINE ? sectionProbe : SPY_LINE;
    var entry = null;
    for (var i = 0; i < anchors.length; i++) {
      if (anchors[i].chapter !== chapter) continue;
      /* each entry is judged on its own box: a chapter's heading, never its
         padding, so the chapter does not win 76px too early */
      if (anchors[i].box.getBoundingClientRect().top <= probe) entry = anchors[i];
    }
    if (!entry) return { chapter: chapter, section: highlightFor(chapters[chapter]) };
    return { chapter: chapter, section: highlightFor(entry.el) };
  }

  var ticking = false;

  function update() {
    ticking = false;

    var y = scrollY();
    var max = maxScroll();
    if (progressBar) progressBar.style.width = (max > 0 ? Math.min(1, y / max) * 100 : 0) + '%';
    if (toTop) toTop.classList.toggle('show', y > 800);

    if (!anchors.length) return;
    /* While a jump animates the target stays chosen: the spy must not flip
       through the chapters the animation passes over. */
    if (pending) return;

    var probe = SPY_LINE;
    if (max > 0 && y >= max - 2 && window.innerHeight) {
      /* Clamped at the end of the document: pick the visible chapter. */
      probe = Math.max(probe, window.innerHeight * .5);
    }

    var state = spyState(probe);
    if (state.chapter !== currentChapter) {
      currentChapter = state.chapter;
      openChapter(state.chapter);
    }
    setActiveSection(state.section);
  }

  function requestUpdate() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(update);
  }

  /* ---------- deep links ---------- */
  function handleHash(initial) {
    var hash = window.location.hash.replace('#', '');
    if (!hash) return;
    var el = document.getElementById(hash);
    if (!el) return;
    /* #doc (skip link) and anything else inside the page keeps native
       behaviour; only the three anchor kinds use the shared landing. */
    if (!isNavTarget(el)) return;
    if (initial) initialAnchorId = hash;
    if (Math.abs(anchorBox(el).getBoundingClientRect().top - ANCHOR_OFFSET) <= 2) {
      requestUpdate();
      return;
    }
    jumpToAnchor(el, { instant: !!initial, realign: !!initial });
  }

  /* A first-load hash lands before fonts/layout are final; re-align once it is. */
  function realignInitialHash() {
    if (!initialAnchorId || userMoved) return;
    var el = document.getElementById(initialAnchorId);
    if (!el || !isNavTarget(el)) return;
    jumpToAnchor(el, { instant: true, realign: true });
  }

  /* ---------- exposed navigation ---------- */
  function goToSection(id) {
    var el = document.getElementById(id);
    if (!el) return;
    jumpToAnchor(el);
    if (window.history && window.history.replaceState) {
      try { window.history.replaceState(null, '', '#' + id); } catch (e) {}
    }
  }

  /* Land a search hit in the page: the exact matched word is scrolled into
     the reading area instead of stopping at the top of its section. The
     sidebar still highlights the section that contains the hit. */
  function goToMatch(sectionId, targetEl) {
    var sectionEl = document.getElementById(sectionId);
    if (!sectionEl || !targetEl || !targetEl.getBoundingClientRect) return false;
    var viewport = window.innerHeight || document.documentElement.clientHeight || 0;
    var offset = Math.max(96, Math.min(viewport * 0.34, viewport - 160));
    if (!isFinite(offset) || offset <= 0) offset = ANCHOR_OFFSET;
    var top = Math.max(0, Math.min(maxScroll(), targetEl.getBoundingClientRect().top + scrollY() - offset));
    var ci = chapterIndexOf(sectionEl);
    var highlight = sectionEl.classList.contains('note-section') ? sectionEl : highlightFor(sectionEl);

    cancelPending();
    pending = { el: targetEl, box: targetEl, top: top, startedAt: Date.now(), offset: offset };
    pendingTimer = window.setTimeout(pollPending, 120);
    if (ci !== -1) {
      currentChapter = ci;
      openChapter(ci);
    }
    if (highlight) setActiveSection(highlight);

    if (prefersReducedMotion()) {
      landInstant(top);
    } else {
      window.scrollTo({ top: top, behavior: 'smooth' });
    }
    if (window.history && window.history.replaceState) {
      try { window.history.replaceState(null, '', '#' + sectionId); } catch (e) {}
    }
    requestUpdate();
    return true;
  }

  /* ---------- collapsible sidebar ---------- */
  /* p is 1 while the sidebar is open and 0 while it is collapsed. On wider
     screens the sheet keeps its open layout width during the move and is
     translated horizontally by half the spine (its inner column keeps the
     same width), so text does not reflow frame by frame. Narrower screens
     animate margin-left instead so the column gains its extra width
     continuously. Both paths move on a single horizontal line: only the
     timing is eased, never the sheet's vertical position. */
  var SPINE_DURATION = 700;
  var SPINE_REVEAL_FADE = .45;
  var spineTarget = null;
  var spineProgress = 1;
  var spineAnim = null;

  function easeInOutCubic(t) {
    return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function syncSpineControls(collapsed, moving) {
    if (spineCollapse) spineCollapse.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    if (spineReveal) {
      /* During the move the button stays painted so its opacity can follow
         the sidebar edge; the open rest state hides it once it is invisible. */
      spineReveal.hidden = moving ? false : !collapsed;
      spineReveal.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      if (moving && !collapsed) spineReveal.setAttribute('inert', '');
      else spineReveal.removeAttribute('inert');
    }
    if (spine) {
      if (collapsed) spine.setAttribute('inert', '');
      else spine.removeAttribute('inert');
    }
  }

  function paintSpineMotion(p, width, mode) {
    if (!spine || !sheet) return;
    var gap = 1 - p;
    spine.style.transform = 'translate3d(' + (-gap * width).toFixed(2) + 'px,0,0)';
    if (mode === 'flip') {
      sheet.style.marginLeft = width.toFixed(2) + 'px';
      sheet.style.transform = 'translate3d(' + (-gap * width / 2).toFixed(2) + 'px,0,0)';
    } else {
      sheet.style.marginLeft = (p * width).toFixed(2) + 'px';
      sheet.style.transform = 'translate3d(0,0,0)';
    }
    if (progressTrack) progressTrack.style.left = (p * width).toFixed(2) + 'px';
    if (spineReveal) {
      /* Fade with the edge that uncovers/covers the button. By p = .45 the
         sidebar fully covers it; the fade uses eased progress, not a timer. */
      var fade = Math.min(1, p / SPINE_REVEAL_FADE);
      fade = fade * fade * (3 - 2 * fade);
      spineReveal.style.opacity = (1 - fade).toFixed(3);
    }
  }

  function finishSpineState(collapsed) {
    if (spineAnim && spineAnim.frame) window.cancelAnimationFrame(spineAnim.frame);
    spineAnim = null;
    spineProgress = collapsed ? 0 : 1;
    spineTarget = collapsed;
    document.documentElement.removeAttribute('data-spine-motion');
    if (spine) spine.style.transform = '';
    if (sheet) {
      sheet.style.marginLeft = '';
      sheet.style.transform = '';
    }
    if (progressTrack) progressTrack.style.left = '';
    if (spineReveal) spineReveal.style.opacity = '';
    if (collapsed) document.documentElement.setAttribute('data-spine', 'collapsed');
    else document.documentElement.removeAttribute('data-spine');
    syncSpineControls(collapsed, false);
  }

  function setSpineCollapsed(collapsed) {
    if (!spine) return;
    var target = collapsed ? 0 : 1;

    /* Idempotent: a second call for the settled target must not restart it. */
    if (spineTarget === collapsed && !spineAnim) {
      syncSpineControls(collapsed, false);
      return;
    }

    spineTarget = collapsed;
    syncSpineControls(collapsed, true);

    var width = spine.getBoundingClientRect().width;
    if (!width || prefersReducedMotion() || Math.abs(spineProgress - target) < .001) {
      finishSpineState(collapsed);
      return;
    }

    if (spineAnim && spineAnim.frame) window.cancelAnimationFrame(spineAnim.frame);

    /* Only the wide layout has the same inner-column width in both end
       states. Elsewhere animate the real margin so the column re-centres as
       it grows; on wide screens translating by half the spine does the same
       thing without dirtying layout on every frame. */
    var clientWidth = document.documentElement.clientWidth || window.innerWidth || 0;
    var innerMax = sheetInner ? parseFloat(window.getComputedStyle(sheetInner).maxWidth) : NaN;
    var mode = (isFinite(innerMax) && clientWidth - width >= innerMax - .5) ? 'flip' : 'flow';

    /* The settled attribute would apply the destination layout immediately.
       Hand both positions to the inline motion first; it returns on settle. */
    document.documentElement.removeAttribute('data-spine');
    document.documentElement.setAttribute('data-spine-motion', mode);
    paintSpineMotion(spineProgress, width, mode);

    spineAnim = {
      frame: 0,
      from: spineProgress,
      to: target,
      start: Date.now(),
      width: width,
      mode: mode
    };

    function step() {
      if (!spineAnim) return;
      var t = (Date.now() - spineAnim.start) / SPINE_DURATION;
      if (t < 0) t = 0;
      if (t > 1) t = 1;
      var p = spineAnim.from + (spineAnim.to - spineAnim.from) * easeInOutCubic(t);
      spineProgress = p;
      paintSpineMotion(p, spineAnim.width, spineAnim.mode);
      if (t < 1) {
        spineAnim.frame = window.requestAnimationFrame(step);
      } else {
        finishSpineState(spineTarget);
      }
    }

    spineAnim.frame = window.requestAnimationFrame(step);
  }

  /* ---------- theme ---------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    if (themeLabel) themeLabel.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
    if (themeToggle) themeToggle.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    try { localStorage.setItem('ochem-theme-v2', theme); } catch (e) {}
  }

  function toggleTheme() {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  }

  /* ---------- stats ---------- */
  function fillStats() {
    var count = function (sel) { return document.querySelectorAll(sel).length; };
    var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
    set('statChapters', count('.chapter'));
    set('statSections', count('.note-section'));
    set('statTerms', count('.def-card'));
    set('statMechs', count('.mech'));
  }

  /* ---------- print ---------- */
  var savedDetails = [];
  window.addEventListener('beforeprint', function () {
    savedDetails = [];
    Array.prototype.forEach.call(document.querySelectorAll('details'), function (d) {
      savedDetails.push([d, d.open]);
      d.open = true;
    });
  });
  window.addEventListener('afterprint', function () {
    savedDetails.forEach(function (pair) { pair[0].open = pair[1]; });
    savedDetails = [];
  });

  /* ---------- bindings ---------- */
  if (themeToggle) themeToggle.addEventListener('click', toggleTheme);

  if (spine && spineCollapse) {
    spineCollapse.addEventListener('click', function () {
      setSpineCollapsed(true);
      if (spineReveal) spineReveal.focus();
      requestUpdate();
    });
  }
  if (spine && spineReveal) {
    spineReveal.addEventListener('click', function () {
      setSpineCollapsed(false);
      if (spineCollapse) spineCollapse.focus();
      requestUpdate();
    });
  }

  var printBtn = document.getElementById('printNotes');
  if (printBtn) printBtn.addEventListener('click', function () { window.print(); });

  if (toTop) {
    toTop.addEventListener('click', function () {
      if (pending) { cancelPending(); requestUpdate(); }
      if (prefersReducedMotion()) {
        landInstant(0);
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      window.setTimeout(requestUpdate, 60);
    });
  }

  /* Any in-page anchor that points at a chapter/section/terms goes through
     goToSection: one animation, one landing offset, silent hash update. */
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || (e.button !== undefined && e.button !== 0)) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var node = e.target;
    var link = node && node.closest ? node.closest('a') : null;
    if (!link) return;
    if (link.getAttribute('target') === '_blank' || link.hasAttribute('download')) return;
    var href = link.getAttribute('href') || '';
    if (href.charAt(0) !== '#' || href.length < 2) return;
    var id = href.slice(1);
    var el = document.getElementById(id);
    if (!el || !isNavTarget(el)) return;
    e.preventDefault();
    goToSection(id);
  });

  /* A real user scroll cancels any in-flight jump lock. */
  function markUserMove() {
    userMoved = true;
    /* releasing the lock must refresh the spy once: a pointerdown that is not
       followed by a scroll event would otherwise leave the sidebar on the jump
       target until the next scroll. */
    if (pending) { cancelPending(); requestUpdate(); }
  }

  window.addEventListener('wheel', markUserMove, { passive: true });
  window.addEventListener('touchstart', markUserMove, { passive: true });
  document.addEventListener('pointerdown', markUserMove, true);
  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', function () {
    /* A resize can change the spine width and choose the other motion path;
       settle an in-flight move at its target rather than leaving stale
       measurements behind. */
    if (spineAnim) finishSpineState(spineTarget);
    requestUpdate();
  });
  window.addEventListener('hashchange', function () { handleHash(false); });

  document.addEventListener('keydown', function (e) {
    if (e.key === ' ' || /^(Arrow(Up|Down|Left|Right)|Page(Up|Down)|Home|End)$/.test(e.key)) markUserMove();
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (e.key === 't' || e.key === 'T') {
      if (!e.ctrlKey && !e.metaKey && !e.altKey) toggleTheme();
    }
  });

  /* ---------- boot ---------- */
  buildNav();
  fillStats();
  setSpineCollapsed(false);

  var stored = null;
  try { stored = localStorage.getItem('ochem-theme-v2'); } catch (e) {}
  applyTheme(stored === 'dark' ? 'dark' : 'light');

  if (window.location.hash) {
    handleHash(true);
  } else {
    openChapter(0);
  }
  requestUpdate();

  /* first-load hash: re-align when the page is complete and fonts are final */
  if (document.readyState === 'complete') {
    realignInitialHash();
  } else {
    window.addEventListener('load', realignInitialHash);
  }
  if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
    document.fonts.ready.then(realignInitialHash, function () {});
  }
  window.setTimeout(function () { initialAnchorId = null; }, 3000);
  window.addEventListener('pageshow', function (e) { if (e.persisted) requestUpdate(); });

  window.OchemNotes = {
    goToSection: goToSection,
    goToMatch: goToMatch,
    openChapter: openChapter,
    currentChapter: function () { return currentChapter; }
  };
})();
