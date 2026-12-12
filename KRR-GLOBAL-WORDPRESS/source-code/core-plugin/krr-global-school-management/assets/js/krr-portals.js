(function () {
  var cfg = window.KrrPortalConfig || { restBase: '/wp-json/krr-global/v1/', nonce: '' };

  document.querySelectorAll('.krr-ajax-form').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var endpoint = form.getAttribute('data-endpoint');
      var statusEl = form.querySelector('.krr-form-status');
      if (!endpoint || !statusEl) return;

      var hasFile = !!form.querySelector('input[type="file"]');
      var fetchOptions = {
        method: 'POST',
        headers: {
          'X-WP-Nonce': cfg.nonce || ''
        }
      };

      if (hasFile) {
        fetchOptions.body = new FormData(form);
      } else {
        var payload = {};
        new FormData(form).forEach(function (val, key) {
          payload[key] = val;
        });
        fetchOptions.headers['Content-Type'] = 'application/json';
        fetchOptions.body = JSON.stringify(payload);
      }

      statusEl.textContent = 'Submitting...';
      statusEl.style.color = '#0f2942';

      fetch(cfg.restBase + endpoint, fetchOptions)
        .then(function (r) {
          return r.json().then(function (d) {
            return { ok: r.ok, data: d };
          });
        })
        .then(function (res) {
          if (!res.ok) {
            statusEl.style.color = '#b91c1c';
            statusEl.textContent = res.data.error || res.data.message || 'Request failed.';
            return;
          }
          statusEl.style.color = '#047857';
          var ref = res.data.application_number || res.data.application_ref || res.data.submission_ref || res.data.verification_code || res.data.status || 'Saved';
          statusEl.textContent = 'Success: ' + ref;
          form.reset();
        })
        .catch(function () {
          statusEl.style.color = '#b91c1c';
          statusEl.textContent = 'Network error. Please try again.';
        });
    });
  });

  document.querySelectorAll('.krr-verify-box').forEach(function (box) {
    var form = box.querySelector('.krr-verify-form');
    var out = box.querySelector('.krr-verify-result');
    if (!form || !out) return;

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var code = (form.code.value || '').trim();
      if (!code) return;
      out.textContent = 'Verifying official record...';
      out.style.color = '#0f2942';

      fetch(cfg.restBase + 'public/verify/' + encodeURIComponent(code))
        .then(function (r) {
          return r.json();
        })
        .then(function (data) {
          if (data && data.verified) {
            out.style.color = '#047857';
            var rec = data.receipt || data.reportCard || {};
            out.textContent =
              'VERIFIED OFFICIAL DOCUMENT' +
              (rec.school_name ? ' — ' + rec.school_name : '') +
              (rec.student_name ? ' (' + rec.student_name + ')' : '');
          } else {
            out.style.color = '#b91c1c';
            out.textContent = (data && data.error) || 'Verification code not found.';
          }
        })
        .catch(function () {
          out.style.color = '#b91c1c';
          out.textContent = 'Unable to contact verification service.';
        });
    });
  });
})();
