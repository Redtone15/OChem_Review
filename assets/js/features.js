/* ==========================================================================
   Interactive notes: tabs · step-through mechanisms · vertical routes ·
   key-term filtering
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- tabs ---------- */
  function initTabs() {
    document.querySelectorAll('[data-tabs]').forEach(function (container) {
      var buttons = Array.prototype.slice.call(container.querySelectorAll('.tab-btn'));
      var panels = Array.prototype.slice.call(container.querySelectorAll('.tab-panel'));
      if (!buttons.length || !panels.length) return;

      var uid = 'tabs-' + (container.dataset.tabsId || (container.dataset.tabsId = String(Math.random()).slice(2, 8)));
      buttons.forEach(function (btn, i) {
        var panel = panels.filter(function (p) { return p.dataset.tabPanel === btn.dataset.tab; })[0];
        if (!panel) return;
        btn.id = uid + '-tab-' + i;
        panel.id = uid + '-panel-' + i;
        btn.setAttribute('aria-controls', panel.id);
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', btn.id);
      });

      function select(key, focus) {
        buttons.forEach(function (b) {
          var on = b.dataset.tab === key;
          b.setAttribute('aria-selected', on ? 'true' : 'false');
          b.setAttribute('tabindex', on ? '0' : '-1');
          if (on && focus) b.focus();
        });
        panels.forEach(function (p) { p.hidden = p.dataset.tabPanel !== key; });
      }

      buttons.forEach(function (btn, index) {
        btn.addEventListener('click', function () { select(btn.dataset.tab, false); });
        btn.addEventListener('keydown', function (e) {
          var delta = 0;
          if (e.key === 'ArrowRight') delta = 1;
          if (e.key === 'ArrowLeft') delta = -1;
          if (!delta) return;
          e.preventDefault();
          var next = buttons[(index + delta + buttons.length) % buttons.length];
          select(next.dataset.tab, true);
        });
      });

      var current = buttons.filter(function (b) {
        return b.getAttribute('aria-selected') === 'true';
      })[0] || buttons[0];
      select(current.dataset.tab, false);
    });
  }

  /* ---------- mechanisms ---------- */
  function initMechanisms() {
    document.querySelectorAll('.mech[data-mech]').forEach(function (mech) {
      var steps = Array.prototype.slice.call(mech.querySelectorAll('[data-mech-step]'));
      var figure = mech.querySelector('[data-mech-figure]');
      var dotsWrap = mech.querySelector('[data-mech-dots]');
      var count = mech.querySelector('.mech-count');
      var prev = mech.querySelector('[data-mech-prev]');
      var next = mech.querySelector('[data-mech-next]');
      if (steps.length < 2) return;

      var index = 0;
      var dots = [];

      if (dotsWrap) {
        dotsWrap.innerHTML = '';
        steps.forEach(function (_, i) {
          var dot = document.createElement('button');
          dot.type = 'button';
          dot.className = 'mech-dot';
          dot.setAttribute('aria-label', 'Go to step ' + (i + 1));
          dot.addEventListener('click', function () { go(i); });
          dotsWrap.appendChild(dot);
          dots.push(dot);
        });
      }

      function go(n) {
        index = Math.max(0, Math.min(steps.length - 1, n));
        steps.forEach(function (s, i) { s.classList.toggle('active', i === index); });
        dots.forEach(function (d, i) { d.classList.toggle('on', i === index); });
        if (count) count.textContent = (index + 1) + ' / ' + steps.length;
        if (prev) prev.disabled = index === 0;
        if (next) next.disabled = index === steps.length - 1;
        if (figure) figure.setAttribute('data-active-stage', String(index + 1));
      }

      if (prev) prev.addEventListener('click', function () { go(index - 1); });
      if (next) next.addEventListener('click', function () { go(index + 1); });

      mech.addEventListener('keydown', function (e) {
        if (e.target && /BUTTON/.test(e.target.tagName) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          go(index + (e.key === 'ArrowRight' ? 1 : -1));
        }
      });

      go(0);
    });
  }

  /* ---------- mechanism figure uploads ---------- */
  var UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
  var UPLOAD_MAX_DATA_URL = 3 * 1024 * 1024;

  function uploadHash(value) {
    var hash = 0;
    for (var i = 0; i < value.length; i++) {
      hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
    }
    return (hash >>> 0).toString(36);
  }

  function uploadStorage() {
    try {
      var store = window.localStorage;
      store.setItem('mech:probe', '1');
      store.removeItem('mech:probe');
      return store;
    } catch (err) {
      return null;
    }
  }

  function initMechanismUploads() {
    var canvases = Array.prototype.slice.call(document.querySelectorAll('.mech-figure-canvas'));
    if (!canvases.length) return;
    var storage = uploadStorage();

    canvases.forEach(function (canvas) {
      if (canvas.getAttribute('data-mech-upload') === 'ready') return;

      var figure = null;
      var node = canvas;
      while (node && node !== document) {
        if (node.classList && node.classList.contains('mech-figure')) { figure = node; break; }
        node = node.parentNode;
      }
      if (!figure) return;

      var svg = canvas.querySelector('.mech-svg') || canvas.querySelector('svg');
      if (!svg) return;

      var sectionId = 'page';
      node = canvas;
      while (node && node !== document) {
        if (node.tagName === 'SECTION' && node.id) { sectionId = node.id; break; }
        node = node.parentNode;
      }

      var label = svg.getAttribute('aria-label') || '';
      var marker = svg.querySelector('marker[id]');
      var slug = marker ? marker.getAttribute('id') : 'mechanism';
      // data-mech-key keeps a stored image attached if the figure's aria-label is edited.
      var stableKey = svg.getAttribute('data-mech-key');
      var key = 'mech:' + sectionId + ':' + (stableKey || uploadHash(label || slug));

      canvas.setAttribute('data-mech-upload', 'ready');

      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.className = 'mech-upload-input';
      input.setAttribute('aria-label', 'Choose your own image for this mechanism diagram');

      var bar = document.createElement('div');
      bar.className = 'mech-upload-bar';
      bar.setAttribute('data-mech-slug', slug);

      var badge = document.createElement('span');
      badge.className = 'mech-upload-badge';
      badge.textContent = 'custom image';

      var pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'mech-upload-btn';
      pick.textContent = 'Upload own image';

      var reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'mech-upload-btn mech-upload-reset';
      reset.textContent = 'Reset';
      reset.disabled = true;

      bar.appendChild(badge);
      bar.appendChild(pick);
      bar.appendChild(reset);

      var img = document.createElement('img');
      img.className = 'mech-user-image';
      img.alt = 'Custom image replacing this mechanism diagram';

      var status = document.createElement('p');
      status.className = 'mech-upload-status';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');

      canvas.insertBefore(input, canvas.firstChild);
      canvas.insertBefore(bar, canvas.firstChild);
      canvas.insertBefore(img, svg);
      var caption = figure.querySelector('figcaption');
      if (caption) {
        figure.insertBefore(status, caption);
      } else {
        figure.appendChild(status);
      }

      var applyToken = 0;

      function setCustom(mode) {
        if (mode) {
          figure.setAttribute('data-custom', mode);
          canvas.setAttribute('data-custom', mode);
        } else {
          figure.removeAttribute('data-custom');
          canvas.removeAttribute('data-custom');
        }
      }

      function setStatus(text) {
        status.textContent = text || '';
      }

      function forget() {
        if (!storage) return;
        try { storage.removeItem(key); } catch (err) {}
      }

      function resetImage() {
        applyToken++;
        forget();
        img.onload = null;
        img.onerror = null;
        img.removeAttribute('src');
        setCustom(false);
        reset.disabled = true;
        setStatus('Original diagram restored.');
      }

      function applyImage(url, persisted, message) {
        var token = ++applyToken;
        img.onload = function () {
          if (token !== applyToken) return;
          setCustom(persisted ? 'true' : 'session');
          reset.disabled = false;
          setStatus(message || 'Image applied.');
        };
        img.onerror = function () {
          if (token !== applyToken) return;
          setCustom(false);
          reset.disabled = true;
          img.onload = null;
          img.onerror = null;
          img.removeAttribute('src');
          if (persisted) forget();
          setStatus('That image could not be shown. The original diagram is still in place.');
        };
        img.src = url;
      }

      function readFile(file) {
        if (typeof FileReader === 'undefined') {
          setStatus('This browser cannot read local image files.');
          return;
        }
        if (file.type && file.type.indexOf('image/') !== 0) {
          setStatus('That file is not an image — choose a PNG, JPG, GIF or WebP file.');
          return;
        }
        if (file.size > UPLOAD_MAX_BYTES) {
          setStatus('That image is too large — the limit is 2 MB.');
          return;
        }
        setStatus('Reading image …');
        var reader = new FileReader();
        reader.onload = function () {
          var url = reader.result;
          if (typeof url !== 'string' || url.length > UPLOAD_MAX_DATA_URL) {
            setStatus('That image is too large to show here.');
            return;
          }
          var persisted = false;
          if (storage) {
            try {
              storage.setItem(key, url);
              persisted = true;
            } catch (err) {
              persisted = false;
            }
            if (!persisted) forget();
          }
          applyImage(url, persisted, persisted
            ? 'Image saved on this device.'
            : 'Image applied for this session only — it could not be saved.');
        };
        reader.onerror = function () {
          setStatus('That file could not be read.');
        };
        reader.readAsDataURL(file);
      }

      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        input.value = '';
        if (file) readFile(file);
      });
      pick.addEventListener('click', function () { input.click(); });
      reset.addEventListener('click', resetImage);

      if (storage) {
        var saved = null;
        try { saved = storage.getItem(key); } catch (err) { saved = null; }
        if (saved) {
          if (/^data:image\//i.test(saved) && saved.length <= UPLOAD_MAX_DATA_URL) {
            applyImage(saved, true, 'Saved image restored.');
          } else {
            forget();
          }
        }
      }
    });
  }

  /* ---------- routes ---------- */
  function initChains() {
    document.querySelectorAll('.chain[data-chain]').forEach(function (chain) {
      var triggers = Array.prototype.slice.call(chain.querySelectorAll('[data-chain-node], [data-chain-step]'));
      var panels = Array.prototype.slice.call(chain.querySelectorAll('[data-chain-panel]'));
      if (!triggers.length || !panels.length) return;

      function show(key) {
        panels.forEach(function (panel) { panel.hidden = panel.dataset.chainPanel !== key; });
        triggers.forEach(function (t) {
          var k = t.dataset.chainNode || t.dataset.chainStep;
          t.classList.toggle('on', k === key);
        });
      }

      triggers.forEach(function (t) {
        var key = t.dataset.chainNode || t.dataset.chainStep;
        t.addEventListener('click', function () { show(key); });
      });

      show(triggers[0].dataset.chainNode || triggers[0].dataset.chainStep);
    });
  }

  /* ---------- key terms ---------- */
  var NORMALISE_MAP = {
    '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
    '⁺': '+', '⁻': '-', 'ⁿ': 'n'
  };

  function normalise(str) {
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      out += (NORMALISE_MAP[ch] === undefined ? ch : NORMALISE_MAP[ch]).toLowerCase();
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  function initTermFilters() {
    document.querySelectorAll('[data-terms-filter]').forEach(function (input) {
      var id = input.dataset.termsFilter;
      var scope = document.getElementById('terms-' + id);
      if (!scope) return;
      var cards = Array.prototype.slice.call(scope.querySelectorAll('.def-card'));
      var groups = Array.prototype.slice.call(scope.querySelectorAll('.terms-group'));
      var count = scope.querySelector('[data-terms-count]');

      var empty = document.createElement('div');
      empty.className = 'terms-empty';
      empty.textContent = 'No terms match that filter.';
      empty.hidden = true;
      var body = scope.querySelector('.terms-body');
      if (!body) return;
      body.appendChild(empty);

      function update() {
        var q = normalise(input.value);
        var visible = 0;
        cards.forEach(function (card) {
          var show = !q || normalise(card.textContent).indexOf(q) !== -1;
          card.classList.toggle('hide', !show);
          if (show) visible++;
        });
        groups.forEach(function (group) {
          var any = group.querySelectorAll('.def-card:not(.hide)').length > 0;
          group.hidden = !any;
        });
        empty.hidden = visible !== 0;
        if (count) count.textContent = (q ? visible + ' of ' + cards.length : cards.length) + ' terms';
      }

      input.addEventListener('input', update);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          input.value = '';
          update();
          input.blur();
        }
      });
      update();
    });
  }

  initTabs();
  initMechanisms();
  initChains();
  initTermFilters();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMechanismUploads);
  } else {
    initMechanismUploads();
  }
})();
