(function () {
  var cfg = window.KrrVbConfig || { restBase: '/wp-json/krr-global-vb/v1/', nonce: '' };
  var state = { pages: [], currentPageId: 0, blocks: [], selectedIdx: -1, templates: [], components: [], dragIdx: -1 };

  var statusEl = document.getElementById('krr-vb-status');
  var pageSelect = document.getElementById('krr-vb-page-select');
  var canvas = document.getElementById('krr-vb-canvas');
  var inspector = document.getElementById('krr-vb-section-inspector');

  function setStatus(msg, isErr) {
    statusEl.textContent = msg;
    statusEl.style.color = isErr ? '#b91c1c' : '#047857';
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce }, opts.headers || {});
    return fetch(cfg.restBase + path, Object.assign({}, opts, { headers: headers })).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error(data.error || data.message || 'Request failed');
        return data;
      });
    });
  }

  function defaultBlock(type) {
    if (type === 'hero') return { type: 'hero', heading: 'School Excellence Portal', body: 'Official academic and fee management platform.', buttonText: 'Online Admissions', buttonUrl: '/krr-admissions/', imageUrl: '', padding: 48, columns: 1 };
    if (type === 'columns') return { type: 'columns', heading: 'Key Highlights', columns: 3, padding: 32, items: [{ title: 'Anglophone', text: 'Form 1 to Upper Sixth' }, { title: 'Francophone', text: '6ème à Terminale' }, { title: 'Technical', text: 'Accredited Vocational Trades' }] };
    if (type === 'gallery') return { type: 'gallery', heading: 'Campus Gallery', columns: 3, padding: 32, gallery: [] };
    if (type === 'cta_buttons') return { type: 'cta_buttons', heading: 'Ready to Enroll?', body: 'Submit an application or verify an official receipt.', buttonText: 'Open Portal', buttonUrl: '/krr-portal/', padding: 32 };
    if (type === 'shortcode_embed') return { type: 'shortcode_embed', shortcode: 'krr_school_directory', padding: 24 };
    return { type: 'text', heading: 'Section Heading', body: 'Edit section text here.', imageUrl: '', padding: 28, columns: 1 };
  }

  function renderCanvas() {
    canvas.innerHTML = '';
    if (state.blocks.length === 0) {
      canvas.innerHTML = '<p style="color:#64748b;text-align:center;padding:40px;">No sections yet. Use the left palette to add components.</p>';
      return;
    }

    state.blocks.forEach(function (blk, idx) {
      var card = document.createElement('div');
      card.className = 'krr-vb-block' + (idx === state.selectedIdx ? ' is-selected' : '');
      card.setAttribute('draggable', 'true');
      card.addEventListener('dragstart', function () { state.dragIdx = idx; });
      card.addEventListener('dragover', function (e) { e.preventDefault(); });
      card.addEventListener('drop', function (e) {
        e.preventDefault();
        if (state.dragIdx >= 0 && state.dragIdx !== idx) {
          var moved = state.blocks.splice(state.dragIdx, 1)[0];
          state.blocks.splice(idx, 0, moved);
          state.selectedIdx = idx;
          renderCanvas();
          renderInspector();
        }
      });

      var bar = document.createElement('div');
      bar.className = 'krr-vb-block-bar';
      bar.innerHTML = '<span>#' + (idx + 1) + ' — ' + blk.type.toUpperCase() + '</span>';

      var btns = document.createElement('span');
      var up = document.createElement('button'); up.type = 'button'; up.className = 'button button-small'; up.textContent = 'Up';
      up.onclick = function (e) { e.stopPropagation(); if (idx > 0) { var t = state.blocks[idx - 1]; state.blocks[idx - 1] = state.blocks[idx]; state.blocks[idx] = t; state.selectedIdx = idx - 1; renderCanvas(); renderInspector(); } };
      var del = document.createElement('button'); del.type = 'button'; del.className = 'button button-small'; del.textContent = 'Remove';
      del.onclick = function (e) { e.stopPropagation(); state.blocks.splice(idx, 1); state.selectedIdx = -1; renderCanvas(); renderInspector(); };
      btns.appendChild(up);
      btns.appendChild(document.createTextNode(' '));
      btns.appendChild(del);
      bar.appendChild(btns);
      card.appendChild(bar);

      var summary = document.createElement('div');
      summary.textContent = blk.heading || blk.shortcode || '(Section)';
      card.appendChild(summary);

      card.addEventListener('click', function () {
        state.selectedIdx = idx;
        renderCanvas();
        renderInspector();
      });
      canvas.appendChild(card);
    });
  }

  function openMediaPicker(onSelect) {
    if (!window.wp || !wp.media) return;
    var frame = wp.media({ title: 'Select School / Campus Media', multiple: false, library: { type: 'image' } });
    frame.on('select', function () {
      var att = frame.state().get('selection').first().toJSON();
      onSelect(att);
    });
    frame.open();
  }

  function renderInspector() {
    if (state.selectedIdx < 0 || !state.blocks[state.selectedIdx]) {
      inspector.textContent = 'Select a section on the canvas to edit headings, media, links, and layout.';
      return;
    }
    var blk = state.blocks[state.selectedIdx];
    inspector.innerHTML = '';
    var wrap = document.createElement('div');
    wrap.className = 'krr-vb-field-group';

    function addInput(label, prop, isTextarea) {
      var lbl = document.createElement('label');
      lbl.textContent = label;
      var el = document.createElement(isTextarea ? 'textarea' : 'input');
      if (!isTextarea) el.type = 'text';
      el.value = blk[prop] || '';
      el.oninput = function () { blk[prop] = el.value; renderCanvas(); };
      lbl.appendChild(el);
      wrap.appendChild(lbl);
    }

    if (blk.type === 'shortcode_embed') {
      var lbl = document.createElement('label');
      lbl.textContent = 'KRR Module Shortcode';
      var sel = document.createElement('select');
      ['krr_school_directory', 'krr_virtual_school', 'krr_admissions_apply', 'krr_school_register', 'krr_receipt_verify', 'krr_report_card_verify', 'krr_portal_login'].forEach(function (sc) {
        var opt = document.createElement('option');
        opt.value = sc; opt.textContent = sc;
        if (blk.shortcode === sc) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.onchange = function () { blk.shortcode = sel.value; renderCanvas(); };
      lbl.appendChild(sel);
      wrap.appendChild(lbl);
    } else {
      addInput('Heading', 'heading', false);
      if (blk.type !== 'gallery' && blk.type !== 'columns') addInput('Body Text', 'body', true);
      if (blk.type === 'hero' || blk.type === 'cta_buttons') {
        addInput('Button Label', 'buttonText', false);
        addInput('Button Link URL', 'buttonUrl', false);
      }
      if (blk.type === 'hero' || blk.type === 'text') {
        addInput('Image URL', 'imageUrl', false);
        var mediaBtn = document.createElement('button');
        mediaBtn.type = 'button'; mediaBtn.className = 'button'; mediaBtn.textContent = 'Choose from WP Media Library';
        mediaBtn.onclick = function () {
          openMediaPicker(function (att) { blk.imageUrl = att.url; blk.imageAlt = att.alt || att.title; renderInspector(); });
        };
        wrap.appendChild(mediaBtn);
      }
      if (blk.type === 'gallery') {
        var addImgBtn = document.createElement('button');
        addImgBtn.type = 'button'; addImgBtn.className = 'button'; addImgBtn.textContent = '+ Add Image to Gallery';
        addImgBtn.onclick = function () {
          openMediaPicker(function (att) { blk.gallery = blk.gallery || []; blk.gallery.push({ url: att.url, alt: att.alt || att.title }); renderInspector(); });
        };
        wrap.appendChild(addImgBtn);
      }
    }

    addInput('Background Hex (optional)', 'bgColor', false);
    inspector.appendChild(wrap);
  }

  function loadPage(pageId) {
    state.currentPageId = pageId;
    api('pages/' + pageId).then(function (pg) {
      state.blocks = Array.isArray(pg.blocks) ? pg.blocks : [];
      state.selectedIdx = state.blocks.length > 0 ? 0 : -1;
      document.getElementById('krr-vb-page-title').value = pg.title || '';
      document.getElementById('krr-vb-page-status').value = pg.status || 'publish';
      document.getElementById('krr-vb-set-home').checked = Boolean(pg.is_front_page);
      document.getElementById('krr-vb-seo-title').value = (pg.seo && pg.seo.title) || '';
      document.getElementById('krr-vb-seo-desc').value = (pg.seo && pg.seo.description) || '';
      document.getElementById('krr-vb-seo-og').value = (pg.seo && pg.seo.og_image) || '';
      document.getElementById('krr-vb-preview-link').href = pg.preview_url || pg.permalink || '#';

      var revList = document.getElementById('krr-vb-revisions');
      revList.innerHTML = '';
      (pg.revisions || []).forEach(function (r) {
        var li = document.createElement('li');
        li.textContent = '#' + r.id + ' (' + r.created_at + ') ';
        var revBtn = document.createElement('button');
        revBtn.type = 'button'; revBtn.className = 'button button-small'; revBtn.textContent = 'Revert';
        revBtn.onclick = function () {
          api('pages/' + pageId + '/revert/' + r.id, { method: 'POST' }).then(function (res) {
            state.blocks = res.blocks || [];
            renderCanvas();
            setStatus(res.message);
          });
        };
        li.appendChild(revBtn);
        revList.appendChild(li);
      });

      renderCanvas();
      renderInspector();
      setStatus('Loaded page #' + pageId);
    }).catch(function (err) { setStatus(err.message, true); });
  }

  function loadWorkspace() {
    api('workspace').then(function (ws) {
      state.pages = ws.pages || [];
      state.templates = ws.templates || [];
      pageSelect.innerHTML = '';
      state.pages.forEach(function (p) {
        var opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.title + ' (' + p.status + ')';
        pageSelect.appendChild(opt);
      });
      var tplBox = document.getElementById('krr-vb-templates-list');
      tplBox.innerHTML = '';
      state.templates.forEach(function (t) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'button'; b.style.width = '100%'; b.style.marginBottom = '4px';
        b.textContent = 'Apply: ' + t.title;
        b.onclick = function () { state.blocks = JSON.parse(JSON.stringify(t.blocks || [])); renderCanvas(); setStatus('Applied template "' + t.title + '" (save/publish to persist).'); };
        tplBox.appendChild(b);
      });

      if (ws.global_styles) {
        document.getElementById('krr-vb-color-primary').value = ws.global_styles.primary_color || '#0f2942';
        document.getElementById('krr-vb-color-accent').value = ws.global_styles.accent_color || '#047857';
        document.getElementById('krr-vb-header-cta').value = ws.global_styles.header_cta_label || '';
        document.getElementById('krr-vb-header-url').value = ws.global_styles.header_cta_url || '';
        document.getElementById('krr-vb-footer-tagline').value = ws.global_styles.footer_tagline || '';
      }

      if (state.pages.length > 0) loadPage(state.pages[0].id);
      else setStatus('No pages yet. Click "+ New Page" to create one.');
    }).catch(function (err) { setStatus(err.message, true); });
  }

  pageSelect.addEventListener('change', function () {
    if (pageSelect.value) loadPage(Number(pageSelect.value));
  });

  document.querySelectorAll('.krr-vb-add').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.blocks.push(defaultBlock(btn.getAttribute('data-type')));
      state.selectedIdx = state.blocks.length - 1;
      renderCanvas();
      renderInspector();
    });
  });

  document.querySelectorAll('.krr-vb-devices button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.krr-vb-devices button').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      canvas.className = 'krr-vb-canvas krr-vb-device-' + btn.getAttribute('data-device');
    });
  });

  document.getElementById('krr-vb-new-page').addEventListener('click', function () {
    var titleEl = document.getElementById('krr-vb-new-page-title');
    var title = (titleEl.value || '').trim();
    if (!title) { setStatus('Enter a page title first.', true); titleEl.focus(); return; }
    api('pages', { method: 'POST', body: JSON.stringify({ title: title, blocks: [defaultBlock('hero')] }) })
      .then(function (res) { titleEl.value = ''; setStatus('Created page "' + res.title + '"'); loadWorkspace(); })
      .catch(function (err) { setStatus(err.message, true); });
  });

  function gatherSeo() {
    return {
      title: document.getElementById('krr-vb-seo-title').value,
      description: document.getElementById('krr-vb-seo-desc').value,
      og_image: document.getElementById('krr-vb-seo-og').value,
    };
  }

  document.getElementById('krr-vb-save-draft').addEventListener('click', function () {
    if (!state.currentPageId) return;
    api('pages/' + state.currentPageId + '/draft', {
      method: 'POST',
      body: JSON.stringify({ blocks: state.blocks, seo: gatherSeo() }),
    }).then(function (r) { setStatus(r.message); }).catch(function (e) { setStatus(e.message, true); });
  });

  document.getElementById('krr-vb-publish').addEventListener('click', function () {
    if (!state.currentPageId) return;
    setStatus('Publishing to live WordPress database...');
    api('pages/' + state.currentPageId + '/publish', {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('krr-vb-page-title').value,
        status: document.getElementById('krr-vb-page-status').value,
        set_as_homepage: document.getElementById('krr-vb-set-home').checked,
        blocks: state.blocks,
        seo: gatherSeo(),
      }),
    }).then(function (r) {
      setStatus('Published live (Revision #' + r.revision_id + '): ' + r.permalink);
      loadPage(state.currentPageId);
    }).catch(function (e) { setStatus(e.message, true); });
  });

  document.getElementById('krr-vb-save-template').addEventListener('click', function () {
    var tplEl = document.getElementById('krr-vb-template-title');
    var title = (tplEl.value || '').trim();
    if (!title) { setStatus('Enter a template name first.', true); tplEl.focus(); return; }
    api('templates', { method: 'POST', body: JSON.stringify({ kind: 'template', title: title, blocks: state.blocks }) })
      .then(function () { tplEl.value = ''; setStatus('Saved reusable template "' + title + '"'); loadWorkspace(); })
      .catch(function (e) { setStatus(e.message, true); });
  });

  document.getElementById('krr-vb-save-styles').addEventListener('click', function () {
    api('global-styles', {
      method: 'POST',
      body: JSON.stringify({
        primary_color: document.getElementById('krr-vb-color-primary').value,
        accent_color: document.getElementById('krr-vb-color-accent').value,
        header_cta_label: document.getElementById('krr-vb-header-cta').value,
        header_cta_url: document.getElementById('krr-vb-header-url').value,
        footer_tagline: document.getElementById('krr-vb-footer-tagline').value,
      }),
    }).then(function () { setStatus('Global styles & header/footer saved.'); }).catch(function (e) { setStatus(e.message, true); });
  });

  loadWorkspace();
})();
