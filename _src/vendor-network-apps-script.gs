/**
 * Hop To It Events – Vendor Network (Phase 1: private database)
 * Apps Script project name: HTIE Vendor Registration
 *
 * Receives registrations from https://hoptoit.events/vendors/, saves them to the
 * private "Hop To It Events – Vendor Network" spreadsheet, emails the vendor a
 * confirmation and sends the team an internal notification.
 *
 * SETUP (once):
 *  1. Create a Google Sheet named "Hop To It Events – Vendor Network" with the
 *     business Google account. Keep it private (Share → restricted, staff only).
 *  2. Extensions → Apps Script. Name the project "HTIE Vendor Registration".
 *     Replace Code.gs with this file and Save.
 *  3. Project Settings (gear) → Script Properties → Add:
 *        NOTIFY_EMAIL   matt@hoptoit.events         (internal notifications)
 *        PRIVACY_URL    https://hoptoit.events/privacypolicy.html
 *     (Optional) SHEET_ID if the script is not bound to the sheet.
 *  4. Run setup() once from the editor and approve permissions. It creates the
 *     Master Vendors, Events, Vendor Applications, Communications and Dashboard tabs.
 *  5. Run testRegistration() to check a row and both emails arrive.
 *  6. Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone.
 *     Copy the /exec URL and send it to your web developer (VENDORS_URL in build.py).
 *  7. Later changes: Deploy → Manage deployments → edit → Version: New version
 *     (keeps the same URL).
 *
 * Never put passwords or keys in this file; use Script Properties.
 */

var CONFIG = {
  sheetNames: {
    vendors: 'Master Vendors',
    events: 'Events',
    applications: 'Vendor Applications',
    comms: 'Communications',
    dashboard: 'Dashboard'
  },
  categories: [
    'Restaurant / bakery',
    'Food truck',
    'Packaged food / beverage',
    'Bar / beverage service',
    'Retail',
    'Artisan / maker',
    'Health / wellness',
    'Entertainment',
    'DJ / music',
    'Photographer',
    'Videographer',
    'Photo booth',
    'Venue',
    'Rentals',
    'Decor / florals / balloons',
    'AV / lighting / staging',
    'Printing / signage',
    'Event staffing',
    'Transportation',
    'Security',
    'Event services',
    'Corporate exhibitor',
    'Other'
  ],
  events: ['Chef Battle', 'Donut Fest', 'Donut Fun Run', 'BrunchFest', 'Dessert Fest', 'Tendies & WingFest',
           'Bartender Battle', 'Corporate or community events', 'All events',
           'Other community events'],  // legacy label, still accepted
  travel: ['Local', 'Regional', 'National'],
  ynm: ['Yes', 'No', 'Maybe'],
  states: ['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA',
           'MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX',
           'UT','VT','VA','WA','WV','WI','WY'],
  minSecondsOnForm: 4,          // timing check: bots submit instantly
  perEmailCooldownSec: 120,     // rate limit repeat submissions from one email
  maxPerHour: 60                // global safety valve
};

var VENDOR_COLUMNS = [
  'Vendor ID', 'Created', 'Updated', 'Status', 'Business name', 'Normalized business', 'First name', 'Last name',
  'Email', 'Normalized email', 'Phone', 'Website', 'Instagram', 'Facebook', 'City', 'State', 'ZIP', 'Category',
  'Category (other)', 'Products / services', 'Travel range', 'Preferred markets', 'Event interests',
  'Sponsorship interest', 'Directory interest', 'Marketing consent', 'Consent timestamp', 'Consent version',
  'Consent text', 'Source URL', 'Referrer', 'UTM source', 'UTM medium', 'UTM campaign', 'Possible duplicate of',
  'Notes', 'Last contacted'
];
var EVENT_COLUMNS = ['Event ID', 'Brand', 'City', 'State', 'Date', 'Venue', 'Vendor capacity', 'Fee', 'Application deadline', 'Status'];
var APPLICATION_COLUMNS = ['Application ID', 'Vendor ID', 'Event ID', 'Application date', 'Status', 'Fee / payment status', 'Permits', 'Insurance', 'Notes'];
var COMMS_COLUMNS = ['Timestamp', 'Vendor ID', 'Type', 'Campaign', 'Delivery status', 'Staff owner', 'Details'];

/* ---------------- Web endpoint ---------------- */

function doPost(e) {
  var p = (e && e.parameter) || {};
  try {
    var result = handleRegistration_(p);
    return json_(result);
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function doGet() {
  return ContentService.createTextOutput('Hop To It Events Vendor Network endpoint is running.');
}

function handleRegistration_(p) {
  // Spam checks: honeypot and time on form (silently accept so bots learn nothing)
  if (p.website_url_hp) return { ok: true };
  var started = Number(p.started || 0);
  if (started && (Date.now() - started) / 1000 < CONFIG.minSecondsOnForm) return { ok: true };

  var cache = CacheService.getScriptCache();
  var hourKey = 'hour_' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMddHH');
  var hourCount = Number(cache.get(hourKey) || 0);
  if (hourCount >= CONFIG.maxPerHour) return { ok: false, error: 'rate' };
  cache.put(hourKey, String(hourCount + 1), 3600);

  var v = validate_(p);
  if (!v.ok) return v;
  var d = v.data;

  var emailKey = 'email_' + Utilities.base64EncodeWebSafe(d.normEmail).slice(0, 200);
  if (cache.get(emailKey)) return { ok: true, duplicate: true };
  cache.put(emailKey, '1', CONFIG.perEmailCooldownSec);

  // Save first (under a lock), then send email
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var vendorId, dupOf = '';
  try {
    var sh = sheet_(CONFIG.sheetNames.vendors, VENDOR_COLUMNS);
    var rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, VENDOR_COLUMNS.length).getValues() : [];
    var iEmail = VENDOR_COLUMNS.indexOf('Normalized email'), iBiz = VENDOR_COLUMNS.indexOf('Normalized business');
    var iId = VENDOR_COLUMNS.indexOf('Vendor ID');
    for (var r = 0; r < rows.length; r++) {
      var sameEmail = rows[r][iEmail] === d.normEmail, sameBiz = rows[r][iBiz] === d.normBiz;
      if (sameEmail || sameBiz) { dupOf = rows[r][iId] + (sameEmail && sameBiz ? ' (exact match)' : sameEmail ? ' (same email)' : ' (same business name)'); break; }
    }
    // Unauthenticated submissions never overwrite an existing record: a new row is
    // added and flagged for staff review instead.
    vendorId = Utilities.getUuid();
    var now = new Date();
    var row = {
      'Vendor ID': vendorId, 'Created': now, 'Updated': now, 'Status': dupOf ? 'Review: possible duplicate' : 'New',
      'Business name': d.business, 'Normalized business': d.normBiz, 'First name': d.first, 'Last name': d.last,
      'Email': d.email, 'Normalized email': d.normEmail, 'Phone': d.phone, 'Website': d.site, 'Instagram': d.instagram,
      'Facebook': d.facebook, 'City': d.city, 'State': d.state, 'ZIP': d.zip, 'Category': d.category,
      'Category (other)': d.categoryOther, 'Products / services': d.products, 'Travel range': d.travel,
      'Preferred markets': d.markets, 'Event interests': d.events.join(', '), 'Sponsorship interest': d.sponsorship,
      'Directory interest': d.directory, 'Marketing consent': d.consent ? 'Yes' : 'No',
      'Consent timestamp': d.consent ? now : '', 'Consent version': d.consent ? d.consentVersion : '',
      'Consent text': d.consent ? d.consentText : '', 'Source URL': d.sourceUrl, 'Referrer': d.referrer,
      'UTM source': d.utmSource, 'UTM medium': d.utmMedium, 'UTM campaign': d.utmCampaign,
      'Possible duplicate of': dupOf, 'Notes': '', 'Last contacted': ''
    };
    sh.appendRow(VENDOR_COLUMNS.map(function (c) { return safe_(row[c]); }));
  } finally {
    lock.releaseLock();
  }

  sendEmails_(vendorId, d, dupOf);
  return { ok: true };
}

/* ---------------- Validation ---------------- */

function validate_(p) {
  function str(k, max) { return String(p[k] || '').replace(/\s+/g, ' ').trim().slice(0, max); }
  var d = {
    business: str('business', 120), first: str('first_name', 60), last: str('last_name', 60),
    email: str('email', 254), phone: str('phone', 30), site: str('site', 200), instagram: str('instagram', 100),
    facebook: str('facebook', 200), city: str('city', 80), state: str('state', 2).toUpperCase(), zip: str('zip', 10),
    category: str('category', 40), categoryOther: str('category_other', 60), products: str('products', 500),
    travel: str('travel', 20), markets: str('markets', 300), sponsorship: str('sponsorship', 10),
    directory: str('directory', 10), consent: String(p.consent || '') === 'yes',
    consentText: str('consent_text', 300), consentVersion: str('consent_version', 20),
    sourceUrl: str('source_url', 500), referrer: str('referrer', 500),
    utmSource: str('utm_source', 100), utmMedium: str('utm_medium', 100), utmCampaign: str('utm_campaign', 100),
    events: String(p.events || '').split(',').map(function (x) { return x.trim(); }).filter(String)
  };
  var missing = ['business', 'first', 'last', 'email', 'city', 'state', 'zip', 'category', 'products', 'travel']
    .filter(function (k) { return !d[k]; });
  if (missing.length || !d.events.length) return { ok: false, error: 'missing', fields: missing };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return { ok: false, error: 'email' };
  if (!/^\d{5}$/.test(d.zip)) return { ok: false, error: 'zip' };
  if (CONFIG.states.indexOf(d.state) < 0) return { ok: false, error: 'state' };
  if (CONFIG.categories.indexOf(d.category) < 0) return { ok: false, error: 'category' };
  if (d.category === 'Other' && !d.categoryOther) return { ok: false, error: 'category_other' };
  if (CONFIG.travel.indexOf(d.travel) < 0) return { ok: false, error: 'travel' };
  if (d.sponsorship && CONFIG.ynm.indexOf(d.sponsorship) < 0) return { ok: false, error: 'sponsorship' };
  if (d.directory && CONFIG.ynm.indexOf(d.directory) < 0) return { ok: false, error: 'directory' };
  for (var i = 0; i < d.events.length; i++) if (CONFIG.events.indexOf(d.events[i]) < 0) return { ok: false, error: 'events' };
  if (d.site && !/^https?:\/\/[^\s]+\.[^\s]+/i.test(d.site)) return { ok: false, error: 'site' };
  d.normEmail = d.email.toLowerCase();
  d.normBiz = d.business.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(llc|inc|co|company|the)\b/g, '').replace(/\s+/g, ' ').trim();
  return { ok: true, data: d };
}

// Stop spreadsheet formula injection (values starting with = + - @)
function safe_(v) {
  if (typeof v !== 'string') return v === undefined ? '' : v;
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

/* ---------------- Email ---------------- */

function sendEmails_(vendorId, d, dupOf) {
  var props = PropertiesService.getScriptProperties();
  var notify = props.getProperty('NOTIFY_EMAIL') || Session.getEffectiveUser().getEmail();
  var ssUrl = book_().getUrl();
  var quota = MailApp.getRemainingDailyQuota();

  // Vendor confirmation (transactional, sent regardless of marketing consent)
  if (quota > 1) {
    try {
      MailApp.sendEmail({
        to: d.email,
        subject: 'Welcome to the Hop To It Events Vendor Network',
        name: 'Hop To It Events',
        replyTo: notify,
        body: 'Hi ' + d.first + ',\n\n' +
          'Thank you for joining our vendor network! Your registration has been received. We look forward to ' +
          'connecting you with relevant event opportunities. Registration is free and does not guarantee ' +
          'participation in any event.\n\nThe Hop To It Events Team\nhttps://hoptoit.events'
      });
      logComm_(vendorId, 'Confirmation email', 'Registration', 'Sent');
    } catch (err) { logComm_(vendorId, 'Confirmation email', 'Registration', 'Failed – retry: ' + err); }
  } else {
    logComm_(vendorId, 'Confirmation email', 'Registration', 'Not sent – daily email quota reached (retry with retryFailedEmails)');
  }

  // Internal notification (no unnecessary personal information)
  if (quota > 0) {
    try {
      MailApp.sendEmail({
        to: notify,
        subject: 'New vendor registration – ' + d.business + ' / ' + d.city + ', ' + d.state,
        body: 'Business: ' + d.business + '\nCategory: ' + d.category + (d.categoryOther ? ' (' + d.categoryOther + ')' : '') +
          '\nMarket: ' + d.city + ', ' + d.state + ' · travel: ' + d.travel +
          '\nEvent interests: ' + d.events.join(', ') +
          (dupOf ? '\n\n⚠ Possible duplicate of ' + dupOf + ' – review in the sheet.' : '') +
          '\n\nVendor ID: ' + vendorId + '\nOpen the vendor database: ' + ssUrl
      });
      logComm_(vendorId, 'Internal notification', 'Registration', 'Sent');
    } catch (err) { logComm_(vendorId, 'Internal notification', 'Registration', 'Failed – retry: ' + err); }
  }
}

function logComm_(vendorId, type, campaign, status) {
  sheet_(CONFIG.sheetNames.comms, COMMS_COLUMNS).appendRow([new Date(), vendorId, type, campaign, safe_(status), '', '']);
}

/** Re-sends confirmation emails that failed or hit the quota. Run from the editor. */
function retryFailedEmails() {
  var comms = sheet_(CONFIG.sheetNames.comms, COMMS_COLUMNS);
  var vendors = sheet_(CONFIG.sheetNames.vendors, VENDOR_COLUMNS);
  if (comms.getLastRow() < 2) return;
  var c = comms.getRange(2, 1, comms.getLastRow() - 1, COMMS_COLUMNS.length).getValues();
  var v = vendors.getRange(2, 1, Math.max(vendors.getLastRow() - 1, 1), VENDOR_COLUMNS.length).getValues();
  var byId = {};
  v.forEach(function (r) { byId[r[0]] = r; });
  c.forEach(function (r, i) {
    if (r[2] !== 'Confirmation email' || !/^(Failed|Not sent)/.test(r[4])) return;
    var row = byId[r[1]]; if (!row || MailApp.getRemainingDailyQuota() < 1) return;
    var first = row[VENDOR_COLUMNS.indexOf('First name')], email = row[VENDOR_COLUMNS.indexOf('Email')];
    try {
      MailApp.sendEmail({ to: email, subject: 'Welcome to the Hop To It Events Vendor Network', name: 'Hop To It Events',
        body: 'Hi ' + first + ',\n\nThank you for joining our vendor network! Your registration has been received. We look forward to connecting you with relevant event opportunities. Registration is free and does not guarantee participation in any event.\n\nThe Hop To It Events Team\nhttps://hoptoit.events' });
      comms.getRange(i + 2, 5).setValue('Sent on retry ' + new Date().toISOString());
    } catch (err) { comms.getRange(i + 2, 5).setValue('Failed – retry: ' + err); }
  });
}

/* ---------------- Sheet setup ---------------- */

function book_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name, headers) {
  var ss = book_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#202326').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Run once from the editor. Creates all tabs and the Dashboard. */
function setup() {
  var ss = book_();
  sheet_(CONFIG.sheetNames.vendors, VENDOR_COLUMNS);
  sheet_(CONFIG.sheetNames.events, EVENT_COLUMNS);
  sheet_(CONFIG.sheetNames.applications, APPLICATION_COLUMNS);
  sheet_(CONFIG.sheetNames.comms, COMMS_COLUMNS);
  var dash = ss.getSheetByName(CONFIG.sheetNames.dashboard) || ss.insertSheet(CONFIG.sheetNames.dashboard);
  dash.clear();
  var V = "'" + CONFIG.sheetNames.vendors + "'!";
  function col(name) {
    var n = VENDOR_COLUMNS.indexOf(name) + 1, s = '';
    while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  var A = V + col('Vendor ID') + '2:' + col('Vendor ID');
  dash.getRange('A1').setValue('Vendor Network Dashboard').setFontSize(16).setFontWeight('bold');
  dash.getRange('A3:B6').setValues([
    ['Total registrations', '=COUNTA(' + A + ')'],
    ['Unique vendors (by email)', '=COUNTUNIQUE(' + V + col('Normalized email') + '2:' + col('Normalized email') + ')'],
    ['Opted in to opportunity emails', '=COUNTIF(' + V + col('Marketing consent') + '2:' + col('Marketing consent') + ',"Yes")'],
    ['Flagged for duplicate review', '=COUNTIF(' + V + col('Status') + '2:' + col('Status') + ',"Review*")']
  ]);
  dash.getRange('A8').setValue('By state').setFontWeight('bold');
  dash.getRange('A9').setFormula('=QUERY(' + V + 'A:AK,"select ' + col('State') + ', count(' + col('Vendor ID') + ') where ' + col('Vendor ID') + ' is not null group by ' + col('State') + ' order by count(' + col('Vendor ID') + ') desc label count(' + col('Vendor ID') + ') \'Vendors\'",1)');
  dash.getRange('D8').setValue('By category').setFontWeight('bold');
  dash.getRange('D9').setFormula('=QUERY(' + V + 'A:AK,"select ' + col('Category') + ', count(' + col('Vendor ID') + ') where ' + col('Vendor ID') + ' is not null group by ' + col('Category') + ' order by count(' + col('Vendor ID') + ') desc label count(' + col('Vendor ID') + ') \'Vendors\'",1)');
  dash.getRange('G8').setValue('By city').setFontWeight('bold');
  dash.getRange('G9').setFormula('=QUERY(' + V + 'A:AK,"select ' + col('City') + ', ' + col('State') + ', count(' + col('Vendor ID') + ') where ' + col('Vendor ID') + ' is not null group by ' + col('City') + ', ' + col('State') + ' order by count(' + col('Vendor ID') + ') desc label count(' + col('Vendor ID') + ') \'Vendors\'",1)');
  dash.getRange('K8').setValue('New registrations by month').setFontWeight('bold');
  dash.getRange('K9').setFormula('=QUERY(' + V + 'A:AK,"select year(' + col('Created') + '), month(' + col('Created') + ')+1, count(' + col('Vendor ID') + ') where ' + col('Vendor ID') + ' is not null group by year(' + col('Created') + '), month(' + col('Created') + ')+1 label year(' + col('Created') + ') \'Year\', month(' + col('Created') + ')+1 \'Month\', count(' + col('Vendor ID') + ') \'New vendors\'",1)');
  dash.getRange('O8').setValue('Event interest').setFontWeight('bold');
  CONFIG.events.filter(function (ev) { return ev !== 'Other community events'; }).forEach(function (ev, i) {
    dash.getRange(9 + i, 15).setValue(ev);
    dash.getRange(9 + i, 16).setFormula('=COUNTIF(' + V + col('Event interests') + '2:' + col('Event interests') + ',"*' + ev + '*")');
  });
  dash.getRange('R8').setValue('Application conversion').setFontWeight('bold');
  dash.getRange('R9:S10').setValues([
    ['Vendors with an application', "=COUNTUNIQUE('" + CONFIG.sheetNames.applications + "'!B2:B)"],
    ['Conversion rate', '=IFERROR(S9/B4,0)']
  ]);
  dash.getRange('S10').setNumberFormat('0%');
  ss.setActiveSheet(ss.getSheetByName(CONFIG.sheetNames.vendors));
}

/** Test from the editor: adds a sample vendor and sends both emails. Delete the row afterward. */
function testRegistration() {
  var me = Session.getEffectiveUser().getEmail();
  var res = handleRegistration_({
    business: 'Test Donut Co', first_name: 'Test', last_name: 'Vendor', email: me, phone: '555-0100',
    city: 'Pasadena', state: 'CA', zip: '91101', category: 'Restaurant / bakery',
    products: 'Donuts and coffee', travel: 'Regional', events: 'Donut Fest, Dessert Fest',
    sponsorship: 'Maybe', directory: 'No', consent: 'yes', consent_version: 'test', consent_text: 'test',
    source_url: 'https://hoptoit.events/vendors/', started: String(Date.now() - 60000)
  });
  Logger.log(JSON.stringify(res));
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
