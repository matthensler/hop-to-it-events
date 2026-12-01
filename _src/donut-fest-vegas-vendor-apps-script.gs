/**
 * Donut Fest Las Vegas 2027 – Vendor Applications
 * Apps Script project name: Donut Fest LV Vendors
 *
 * Receives applications from https://hoptoit.events/events/donut-fest-las-vegas/vendors/,
 * saves each one to a Google Sheet, emails the vendor a confirmation and emails Matt.
 *
 * SETUP (once, about 5 minutes):
 *  1. Create a Google Sheet named "Donut Fest Las Vegas 2027 – Vendors" with the business
 *     Google account. Keep it private.
 *  2. Extensions → Apps Script. Name the project "Donut Fest LV Vendors".
 *     Replace everything in Code.gs with this file and click Save.
 *  3. Run setup() once (select it in the toolbar, click Run) and approve the permissions.
 *     It creates the "Applications" tab with headers.
 *  4. Run testApplication() and check that a test row appears and both emails arrive.
 *     Delete the test row afterward.
 *  5. Deploy → New deployment → type: Web app. Execute as: Me. Who has access: Anyone.
 *     Click Deploy, copy the Web app URL (ends in /exec) and send it to your web developer.
 *  6. If you change this script later: Deploy → Manage deployments → edit (pencil) →
 *     Version: New version → Deploy. The URL stays the same.
 */

var CONFIG = {
  notifyEmail: 'matt@hoptoit.events',
  replyTo: 'matt@hoptoit.events',
  sheetName: 'Applications',
  eventName: 'Donut Fest Las Vegas',
  eventWhen: 'Sunday, January 24, 2027, 12–5 PM',
  eventWhere: 'Container Park, Las Vegas, NV',
  vendorTypes: ['Donut shop', 'Non-alcoholic beverage', 'Other'],
  minSecondsOnForm: 4,       // bots submit instantly
  perEmailCooldownSec: 120,  // ignore double-clicks and repeats
  maxPerHour: 60             // safety valve
};

var COLUMNS = [
  'Submitted', 'Status', 'Business name', 'Contact person', 'Email', 'Cell phone', 'Vendor type',
  'Instagram / website', 'Sample agreement', 'Donuts prepared off-site', 'Free donuts for a year',
  'Sponsorship interest', 'Products to sample', 'Commitment agreement', 'Compliance agreement',
  'Source URL', 'Notes'
];

function doPost(e) {
  try {
    return json_(handle_((e && e.parameter) || {}));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function doGet() {
  return ContentService.createTextOutput('Donut Fest Las Vegas vendor endpoint is running.');
}

function handle_(p) {
  if (p.website_url_hp) return { ok: true };                       // honeypot
  var started = Number(p.started || 0);
  if (started && (Date.now() - started) / 1000 < CONFIG.minSecondsOnForm) return { ok: true };

  var cache = CacheService.getScriptCache();
  var hourKey = 'hour_' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMddHH');
  var n = Number(cache.get(hourKey) || 0);
  if (n >= CONFIG.maxPerHour) return { ok: false, error: 'rate' };
  cache.put(hourKey, String(n + 1), 3600);

  var v = validate_(p);
  if (!v.ok) return v;
  var d = v.data;

  var emailKey = 'em_' + Utilities.base64EncodeWebSafe(d.email.toLowerCase()).slice(0, 200);
  if (cache.get(emailKey)) return { ok: true, duplicate: true };
  cache.put(emailKey, '1', CONFIG.perEmailCooldownSec);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_();
    var row = {
      'Submitted': new Date(), 'Status': 'New', 'Business name': d.business, 'Contact person': d.contact,
      'Email': d.email, 'Cell phone': d.phone, 'Vendor type': d.type, 'Instagram / website': d.social,
      'Sample agreement': 'Agreed', 'Donuts prepared off-site': d.offsite, 'Free donuts for a year': d.giveaway,
      'Sponsorship interest': d.sponsor, 'Products to sample': d.products, 'Commitment agreement': 'Agreed',
      'Compliance agreement': 'Agreed', 'Source URL': d.source, 'Notes': ''
    };
    sh.appendRow(COLUMNS.map(function (c) { return safe_(row[c]); }));
  } finally {
    lock.releaseLock();
  }
  sendEmails_(d);
  return { ok: true };
}

function validate_(p) {
  function s(k, max) { return String(p[k] || '').replace(/\s+/g, ' ').trim().slice(0, max); }
  var d = {
    business: s('business', 120), contact: s('contact', 100), email: s('email', 254), phone: s('phone', 30),
    type: s('vendor_type', 40), social: s('social', 200), offsite: s('offsite', 5), giveaway: s('giveaway', 5),
    sponsor: s('sponsor', 5), products: String(p.products || '').trim().slice(0, 1500), source: s('source_url', 300)
  };
  var yn = ['Yes', 'No'];
  if (!d.business || !d.contact || !d.phone || !d.products) return { ok: false, error: 'missing' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return { ok: false, error: 'email' };
  if (CONFIG.vendorTypes.indexOf(d.type) < 0) return { ok: false, error: 'type' };
  if (yn.indexOf(d.offsite) < 0 || yn.indexOf(d.giveaway) < 0 || yn.indexOf(d.sponsor) < 0) return { ok: false, error: 'missing' };
  if (p.agree_samples !== 'yes' || p.agree_commit !== 'yes' || p.agree_comply !== 'yes') return { ok: false, error: 'agree' };
  return { ok: true, data: d };
}

function sendEmails_(d) {
  try {
    MailApp.sendEmail({
      to: d.email, replyTo: CONFIG.replyTo, name: 'Donut Fest',
      subject: "You're on the list for Donut Fest Las Vegas! 🍩",
      body: 'Hi ' + d.contact + ',\n\n' +
        "You're on the list! Thanks for applying to be a vendor at " + CONFIG.eventName + ". " +
        "We'll reach out a week before the event with full load-in details.\n\n" +
        'When: ' + CONFIG.eventWhen + '\n' +
        'Where: ' + CONFIG.eventWhere + '\n\n' +
        "What's next: we'll review your application and reach out with confirmation, load-in time and setup details " +
        "as the event gets closer. Submitting an application doesn't guarantee a vendor spot.\n\n" +
        'A few reminders:\n' +
        '• Plan at least a ¼-donut sample (or 1 oz. beverage sample) per guest.\n' +
        '• All donuts must be made off-site unless you get permission in advance.\n' +
        "• Bring decorations, coupons and giveaways to make your table stand out. Guests vote for Las Vegas' Favorite Donut!\n\n" +
        'Questions? Just reply to this email.\n\n' +
        'See you there,\nMatt Hensler\nDonut Fest, produced by Hop To It Events\nhttps://hoptoit.events/events/donut-fest-las-vegas/'
    });
  } catch (err) { console.error('vendor email', err); }
  try {
    MailApp.sendEmail({
      to: CONFIG.notifyEmail, replyTo: d.email, name: 'Donut Fest Vendor Form',
      subject: 'New Donut Fest LV vendor: ' + d.business,
      body: 'Business: ' + d.business + '\nContact: ' + d.contact + '\nEmail: ' + d.email + '\nCell: ' + d.phone +
        '\nType: ' + d.type + '\nInstagram / website: ' + (d.social || '-') +
        '\nDonuts made off-site: ' + d.offsite + '\nFree donuts for a year: ' + d.giveaway +
        '\nSponsorship interest: ' + d.sponsor + '\n\nProducts to sample:\n' + d.products +
        '\n\nSheet: ' + SpreadsheetApp.getActiveSpreadsheet().getUrl()
    });
  } catch (err) { console.error('notify email', err); }
}

/* ---------------- Helpers ---------------- */

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(CONFIG.sheetName) || ss.insertSheet(CONFIG.sheetName);
  if (sh.getLastRow() === 0) {
    sh.appendRow(COLUMNS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, COLUMNS.length).setFontWeight('bold');
  }
  return sh;
}

// Stop spreadsheet formula injection from form text
function safe_(v) {
  if (typeof v !== 'string') return v;
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function setup() {
  var sh = sheet_();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var def = ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
  var status = SpreadsheetApp.newDataValidation().requireValueInList(['New', 'Approved', 'Waitlist', 'Declined', 'Confirmed', 'Cancelled'], true).build();
  sh.getRange(2, 2, 999, 1).setDataValidation(status);
  Logger.log('Ready: ' + ss.getUrl());
}

function testApplication() {
  var r = handle_({
    business: 'Test Donut Co', contact: 'Test Person', email: CONFIG.notifyEmail, phone: '555-555-5555',
    vendor_type: 'Donut shop', social: '@testdonuts', offsite: 'Yes', giveaway: 'No', sponsor: 'No',
    products: 'Glazed and maple bacon donuts (test)', agree_samples: 'yes', agree_commit: 'yes', agree_comply: 'yes',
    source_url: 'test'
  });
  Logger.log(JSON.stringify(r));
}
