// Hop To It Events — shared behavior
(function () {
  // Mobile menu
  var toggle = document.querySelector('.menu-toggle');
  var links = document.querySelector('.nav-links');
  if (toggle && links) {
    toggle.addEventListener('click', function () {
      var open = links.classList.toggle('open');
      toggle.setAttribute('aria-expanded', open);
    });
  }

  // Event Planning mega menu
  var mega = document.querySelector('.has-mega');
  if (mega) {
    var btn = mega.querySelector('button');
    var setOpen = function (open) {
      mega.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', open);
    };
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      setOpen(!mega.classList.contains('open'));
    });
    document.addEventListener('click', function (e) {
      if (!mega.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setOpen(false);
    });
  }

  // Tabs
  document.querySelectorAll('[role="tablist"]').forEach(function (list) {
    var tabs = list.querySelectorAll('[role="tab"]');
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        tabs.forEach(function (t) {
          var on = t === tab;
          t.setAttribute('aria-selected', on);
          document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
        });
      });
    });
  });

  // Event brand filter
  var filters = document.querySelectorAll('.filter');
  filters.forEach(function (f) {
    f.addEventListener('click', function () {
      var cat = f.dataset.filter;
      filters.forEach(function (x) { x.setAttribute('aria-pressed', x === f); });
      document.querySelectorAll('[data-cat]').forEach(function (tile) {
        tile.hidden = cat !== 'all' && tile.dataset.cat.split(' ').indexOf(cat) === -1;
      });
    });
  });

  // Preselect event type from ?type= on the plan page
  var params = new URLSearchParams(location.search);
  var type = params.get('type');
  if (type) {
    var radio = document.querySelector('input[name="event_type"][value="' + CSS.escape(type) + '"]');
    if (radio) radio.checked = true;
  }

  // Prefill guest count and budget from the budget calculator
  function pickRange(sel, n) {
    if (!sel || !n) return;
    for (var i = 1; i < sel.options.length; i++) {
      var t = sel.options[i].text.replace(/[$,]/g, '');
      var nums = t.match(/\d+/g); if (!nums) continue;
      var lo = +nums[0], hi = nums[1] ? +nums[1] : Infinity;
      if (/^Under/.test(t)) { lo = 0; hi = +nums[0]; }
      if (/\+$/.test(t)) hi = Infinity;
      if (n >= lo && n < hi + 1) { sel.selectedIndex = i; return; }
    }
  }
  var g = +params.get('guests');
  if (g) pickRange(document.getElementById('p-guests'), g);
  var bud = (params.get('budget') || '').split('-');
  if (bud[1]) pickRange(document.getElementById('p-budget'), (+bud[0] + +bud[1]) / 2);

  // "Flexible / not sure yet" date toggle
  document.querySelectorAll('[data-flex-for]').forEach(function (box) {
    var input = document.getElementById(box.dataset.flexFor);
    box.addEventListener('change', function () {
      input.disabled = box.checked;
      if (box.checked) input.value = '';
    });
  });

  // Inquiry forms. With data-leads set (a Google Apps Script web app URL) a
  // submission is saved to the leads sheet and emailed to the team. Without it,
  // the visitor's email app opens with every answer filled in.
  document.querySelectorAll('form[data-mailto]:not(.vendor-form)').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.reportValidity()) return;
      var data = new FormData(form);
      form.querySelectorAll('[data-flex-for]').forEach(function (box) {
        if (box.checked) data.set(document.getElementById(box.dataset.flexFor).name, 'Flexible / not sure yet');
      });
      var note = form.querySelector('.form-note');
      var btn = form.querySelector('button[type="submit"]');
      var url = form.dataset.leads;

      if (url) {
        data.set('form', form.dataset.form || 'Website form');
        data.set('page', location.pathname);
        btn.disabled = true;
        fetch(url, { method: 'POST', mode: 'no-cors', body: new URLSearchParams(data) })
          .then(function () {
            var lead = { form_name: data.get('form'), event_type: data.get('event_type') || '', page_path: location.pathname };
            if (typeof window.gtag === 'function') window.gtag('event', 'generate_lead', lead);
            window.dataLayer = window.dataLayer || [];
            window.dataLayer.push(Object.assign({ event: 'website_lead' }, lead));
            form.reset();
            note.className = 'form-note show';
            note.textContent = 'Thanks! We got your request and will be in touch soon.';
          })
          .catch(function () {
            note.className = 'form-note show err';
            note.innerHTML = 'Something went wrong. Please email us at <a href="mailto:' + form.dataset.mailto + '">' + form.dataset.mailto + '</a>.';
          })
          .then(function () { btn.disabled = false; });
        return;
      }

      var lines = [];
      form.querySelectorAll('[data-label]').forEach(function (el) {
        var val = data.get(el.getAttribute('name'));
        if (val) lines.push(el.dataset.label + ': ' + val);
      });
      var subject = form.dataset.subject || 'Event inquiry';
      if (data.get('name')) subject += ' from ' + data.get('name');
      location.href = 'mailto:' + form.dataset.mailto + '?subject=' + encodeURIComponent(subject) +
        '&body=' + encodeURIComponent(lines.join('\n'));
      if (note) note.classList.add('show');
    });
  });

  // Scroll reveal
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.12 });
    document.querySelectorAll('.reveal').forEach(function (el) { io.observe(el); });
  } else {
    document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('in'); });
  }
})();

// Vendor Network registration (vendors/ page). Posts to the Vendor Network
// Apps Script web app (data-vendors). Without it, the visitor's email app opens.
(function () {
  var form = document.getElementById('vendor-form');
  if (!form) return;
  var started = form.querySelector('[name="started"]');
  started.value = Date.now();
  var cat = form.querySelector('[name="category"]');
  var otherWrap = document.getElementById('v-cat-other-wrap');
  var other = form.querySelector('[name="category_other"]');
  cat.addEventListener('change', function () {
    var on = cat.value === 'Other';
    otherWrap.hidden = !on; other.required = on;
  });
  // "All events" is exclusive of the individual events
  var evBoxes = form.querySelectorAll('[name="events"]');
  evBoxes.forEach(function (b) {
    b.addEventListener('change', function () {
      if (!b.checked) return;
      evBoxes.forEach(function (o) {
        if (o === b) return;
        if (b.value === 'All events' || o.value === 'All events') o.checked = false;
      });
    });
  });
  var note = form.querySelector('.form-note');
  var btn = form.querySelector('button[type="submit"]');

  function fail(msg, el) {
    note.className = 'form-note show err'; note.textContent = msg;
    if (el) { var f = el.closest('.field, fieldset'); if (f) f.classList.add('invalid'); el.focus && el.focus(); }
    return false;
  }
  function validate() {
    form.querySelectorAll('.invalid').forEach(function (x) { x.classList.remove('invalid'); });
    var req = form.querySelectorAll('input[required]:not([type=radio]), select[required], textarea[required]');
    for (var i = 0; i < req.length; i++) {
      var el = req[i];
      if (!el.value.trim()) return fail('Please fill in ' + (el.labels[0] ? el.labels[0].textContent.replace('*', '').trim() : 'all required fields') + '.', el);
      if (!el.checkValidity()) return fail('Please check ' + (el.labels[0] ? el.labels[0].textContent.replace('*', '').trim() : 'this field') + '.', el);
    }
    if (!form.querySelector('[name="travel"]:checked')) return fail('Please choose how far you will travel for events.', form.querySelector('[name="travel"]'));
    if (!form.querySelector('[name="events"]:checked')) return fail('Please choose at least one event that interests you.', form.querySelector('[name="events"]'));
    var site = form.querySelector('[name="site"]');
    if (site.value && !site.checkValidity()) return fail('Please enter your website as a full link, starting with https://', site);
    return true;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!validate()) return;
    var data = new FormData(form);
    var events = data.getAll('events').join(', ');
    data.delete('events'); data.set('events', events);
    var p = new URLSearchParams(location.search);
    ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) { if (p.get(k)) data.set(k, p.get(k)); });
    data.set('source_url', location.href);
    data.set('referrer', document.referrer || '');
    // Bridge until the Vendor Network script is redeployed with the new categories:
    // send new categories as "Other" with the real category in category_other,
    // which both the old and new scripts accept. Safe to remove after redeploying.
    var LEGACY = ['Restaurant / bakery', 'Food truck', 'Packaged food / beverage', 'Retail', 'Artisan / maker',
                  'Health / wellness', 'Entertainment', 'Event services', 'Corporate exhibitor', 'Other'];
    var chosen = data.get('category');
    if (chosen && LEGACY.indexOf(chosen) < 0) { data.set('category', 'Other'); data.set('category_other', chosen); }
    var url = form.dataset.vendors;
    if (!url) {
      var lines = [];
      data.forEach(function (v, k) { if (v && !/^(started|consent_text|consent_version|website_url_hp)$/.test(k)) lines.push(k + ': ' + v); });
      location.href = 'mailto:' + form.dataset.mailto + '?subject=' + encodeURIComponent('Vendor registration: ' + data.get('business')) +
        '&body=' + encodeURIComponent(lines.join('\n'));
      return;
    }
    btn.disabled = true; btn.textContent = 'Sending…';
    note.className = 'form-note';
    fetch(url, { method: 'POST', mode: 'no-cors', body: new URLSearchParams(data) })
      .then(function () {
        if (typeof window.gtag === 'function') window.gtag('event', 'vendor_signup', { vendor_category: data.get('category'), state: data.get('state') });
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: 'vendor_signup', vendor_category: data.get('category'), state: data.get('state') });
        form.reset(); otherWrap.hidden = true; started.value = Date.now();
        note.className = 'form-note show';
        note.textContent = 'Thank you for joining our vendor network! We will be in touch when relevant opportunities become available. Registration does not guarantee a vendor space at any event.';
        note.scrollIntoView({ block: 'center', behavior: 'smooth' });
      })
      .catch(function () {
        // Inputs are kept so the vendor can try again
        fail('Something went wrong sending your registration. Please try again, or email us at ' + form.dataset.mailto + '.');
      })
      .then(function () { btn.disabled = false; btn.textContent = 'Join Our Vendor Network'; });
  });
})();

document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a[href^="tel:"]');
  if (!a) return;
  if (typeof window.gtag === 'function') window.gtag('event', 'phone_click', { link_url: a.getAttribute('href'), page_path: location.pathname });
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: 'phone_click' });
});

// Donut Fest Las Vegas vendor application. Posts to its Apps Script web app (data-endpoint);
// without one, the visitor's email app opens with the answers filled in.
(function () {
  var form = document.getElementById('df-vendor-form');
  if (!form) return;
  var started = form.querySelector('[name="started"]');
  started.value = Date.now();
  var note = form.querySelector('.form-note');
  var btn = form.querySelector('button[type="submit"]');
  function fail(msg, el) {
    note.className = 'form-note show err'; note.textContent = msg;
    if (el) { var f = el.closest('.field, fieldset, .check'); if (f) f.classList.add('invalid'); el.focus && el.focus(); }
    return false;
  }
  function validate() {
    form.querySelectorAll('.invalid').forEach(function (x) { x.classList.remove('invalid'); });
    var req = form.querySelectorAll('input[required]:not([type=radio]):not([type=checkbox]), select[required], textarea[required]');
    for (var i = 0; i < req.length; i++) {
      var el = req[i], name = el.labels[0] ? el.labels[0].textContent.replace('*', '').trim() : 'all required fields';
      if (!el.value.trim()) return fail('Please fill in ' + name + '.', el);
      if (!el.checkValidity()) return fail('Please check ' + name + '.', el);
    }
    var groups = ['offsite', 'giveaway', 'sponsor'];
    for (var g = 0; g < groups.length; g++) {
      if (!form.querySelector('[name="' + groups[g] + '"]:checked')) return fail('Please answer every Yes/No question.', form.querySelector('[name="' + groups[g] + '"]'));
    }
    var boxes = form.querySelectorAll('input[type=checkbox][required]');
    for (var b = 0; b < boxes.length; b++) if (!boxes[b].checked) return fail('Please check each agreement to apply.', boxes[b]);
    return true;
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!validate()) return;
    var data = new FormData(form);
    data.set('source_url', location.href);
    var url = form.dataset.endpoint;
    if (!url) {
      var lines = [];
      data.forEach(function (v, k) { if (v && !/^(started|website_url_hp)$/.test(k)) lines.push(k + ': ' + v); });
      location.href = 'mailto:' + form.dataset.mailto + '?subject=' + encodeURIComponent('Donut Fest LV vendor application: ' + data.get('business')) +
        '&body=' + encodeURIComponent(lines.join('\n'));
      return;
    }
    btn.disabled = true; btn.textContent = 'Sending…';
    note.className = 'form-note';
    fetch(url, { method: 'POST', mode: 'no-cors', body: new URLSearchParams(data) })
      .then(function () {
        if (typeof window.gtag === 'function') window.gtag('event', 'vendor_signup', { event_name: 'Donut Fest Las Vegas 2027', vendor_category: data.get('vendor_type') });
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: 'vendor_signup', event_name: 'Donut Fest Las Vegas 2027', vendor_category: data.get('vendor_type') });
        form.reset(); started.value = Date.now();
        note.className = 'form-note show';
        note.textContent = 'Thank you! Your Donut Fest Las Vegas vendor application is in. Check your email for a confirmation, and we will follow up with next steps.';
        note.scrollIntoView({ block: 'center', behavior: 'smooth' });
      })
      .catch(function () { fail('Something went wrong sending your application. Please try again, or email ' + form.dataset.mailto + '.'); })
      .then(function () { btn.disabled = false; btn.textContent = 'Submit Vendor Application'; });
  });
})();

// Retail partnership inquiry: saves to the website leads sheet, using its existing columns.
(function () {
  var form = document.getElementById('retail-form');
  if (!form) return;
  var note = form.querySelector('.form-note');
  var btn = form.querySelector('button[type="submit"]');
  function fail(msg, el) {
    note.className = 'form-note show err'; note.textContent = msg;
    if (el) { var f = el.closest('.field'); if (f) f.classList.add('invalid'); el.focus(); }
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    form.querySelectorAll('.invalid').forEach(function (x) { x.classList.remove('invalid'); });
    var req = form.querySelectorAll('[required]');
    for (var i = 0; i < req.length; i++) {
      var el = req[i], name = el.labels[0].textContent.replace('*', '').trim();
      if (!el.value.trim()) return fail('Please fill in ' + name + '.', el);
      if (!el.checkValidity()) return fail('Please check ' + name + '.', el);
    }
    var f = new FormData(form);
    var details = ['Job title: ' + f.get('job_title')];
    if (f.get('properties')) details.push('Property name(s): ' + f.get('properties'));
    if (f.get('info')) details.push('', f.get('info'));
    var out = new URLSearchParams({
      website: f.get('website') || '', form: 'Retail partnership',
      event_type: 'Retail Partnership: ' + f.get('services'), name: f.get('name'), company: f.get('company'),
      email: f.get('email'), phone: f.get('phone'), location: f.get('location'), services: f.get('services'),
      budget: f.get('budget') || '', date: f.get('date') || '', details: details.join('\n'), page: location.pathname
    });
    btn.disabled = true; btn.textContent = 'Sending…'; note.className = 'form-note';
    fetch(form.dataset.endpoint, { method: 'POST', mode: 'no-cors', body: out })
      .then(function () {
        if (typeof window.gtag === 'function') window.gtag('event', 'generate_lead', { form_name: 'Retail partnership', event_type: 'Retail Partnership' });
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({ event: 'website_lead', form_name: 'Retail partnership', event_type: 'Retail Partnership', page_path: location.pathname });
        form.reset();
        note.className = 'form-note show';
        note.textContent = 'Thank you! We received your retail partnership inquiry and will follow up within one business day.';
      })
      .catch(function () { fail('Something went wrong. Please try again or email hello@hoptoit.events.'); })
      .then(function () { btn.disabled = false; btn.textContent = 'Explore a Retail Partnership'; });
  });
})();

// Food + Travel teaser clicks (articles live on globalchefleague.com)
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a[data-ft-title]');
  if (!a) return;
  var t = a.getAttribute('data-ft-title');
  if (typeof window.gtag === 'function') window.gtag('event', 'food_travel_click', { article_title: t, link_url: a.href });
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: 'food_travel_click', article_title: t, link_url: a.href });
});
