import {TERMS, TERMS_VERSION} from './store-controls.js';

const esc = value => String(value).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// Runs inside the nonce-protected first-party page. The native token stays in
// this closure only: no local/session storage, no shared-session logout.
function consentScript(binding) {
  const byId = id => document.getElementById(id);
  const message = byId('message'), allow = byId('allow'), deny = byId('deny');
  let mode = 'owner', needsTerms = false, token = null, busy = false, challenge = null;
  const lock = value => {busy = value; for (const el of document.querySelectorAll('button,input,select')) el.disabled = value;};
  const reset = () => {token = null; allow.hidden = true; byId('terms-panel').hidden = true; byId('company-panel').hidden = true;};
  const native = async (path, body, bearer) => {
    const response = await fetch(path, {method: body ? 'POST' : 'GET', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', ...(bearer ? {Authorization: 'Bearer ' + bearer} : {})},
      ...(body ? {body: JSON.stringify(body)} : {})});
    let data = null; try {data = await response.json();} catch {}
    if (!response.ok) throw Error(data?.error || 'Η ενέργεια δεν ολοκληρώθηκε.');
    return data;
  };
  const show = async candidate => {
    const ctx = await native('/claude-workstation/oauth/context', binding, candidate);
    token = candidate;
    const role = ctx.kind === 'STAFF' ? 'Προσωπικό, με τα δικαιώματα που έχεις ήδη' : ctx.kind === 'SUPER_ADMIN' ? 'Super Admin, με καταγεγραμμένη πρόσβαση υποστήριξης ανά κατάστημα' : 'Ιδιοκτήτης';
    message.textContent = 'Συνδέθηκε: ' + ctx.displayName + ' (' + role + '). Πάτησε «Επιτρέπω» για να συνδεθεί το Claude.';
    needsTerms = ctx.kind !== 'SUPER_ADMIN'; byId('terms-panel').hidden = !needsTerms; byId('terms').checked = false;
    if (needsTerms) message.textContent += ' Διάβασε πρώτα τους όρους χρήσης.';
    allow.hidden = false;
  };
  for (const button of document.querySelectorAll('[data-mode]')) button.onclick = () => {
    if (busy) return; mode = button.dataset.mode; reset();
    byId('owner-fields').hidden = mode === 'staff'; byId('staff-fields').hidden = mode !== 'staff'; byId('mfa-fields').hidden = true; challenge = null;
    for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b === button));
  };
  byId('login').onsubmit = async event => {
    event.preventDefault(); if (busy) return; reset(); lock(true); message.textContent = 'Σύνδεση...';
    try {
      if (mode === 'admin') {
        if (!challenge) {
          const first = await native('/api/auth/login', {email: byId('email').value.trim(), password: byId('password').value, deviceName: 'Claude MyWorkStation'});
          if (!first?.mfaRequired || !first.challengeToken) throw Error('Χρειάζεται λογαριασμός Super Admin με ενεργό 2FA.');
          challenge = first.challengeToken; byId('mfa-fields').hidden = false;
          message.textContent = 'Γράψε τον κωδικό 2FA και πάτησε ξανά Σύνδεση.'; return;
        }
        const verified = await native('/api/auth/2fa/verify', {challengeToken: challenge, code: byId('mfa').value.trim(), deviceName: 'Claude MyWorkStation'});
        challenge = null; byId('mfa-fields').hidden = true;
        await show(verified.token);
      } else if (mode === 'staff') {
        const session = await native('/api/backoffice-staff/login', {username: byId('username').value.trim().toLowerCase(), password: byId('staff-password').value});
        await show(session.token);
      } else {
        const session = await native('/api/auth/login', {email: byId('email').value.trim(), password: byId('password').value, deviceName: 'Claude MyWorkStation'});
        if (!session?.token || session.user?.role !== 'OWNER' || session.user.isSuperAdmin) throw Error('Χρησιμοποίησε λογαριασμό Ιδιοκτήτη ή την είσοδο Προσωπικού.');
        let directory = null; try {directory = await native('/api/auth/owner-companies', null, session.token);} catch {}
        const companies = Array.isArray(directory?.companies) ? directory.companies : [];
        if (companies.length > 1) {
          const select = byId('company'); select.replaceChildren();
          for (const c of companies) {const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; select.append(o);}
          select.value = directory.currentCompanyId; byId('company-panel').hidden = false;
          select.onchange = async () => {
            lock(true); allow.hidden = true; token = null;
            try {const selected = await native('/api/auth/owner-companies/select', {companyId: select.value}, session.token); await show(selected.token);}
            catch (error) {message.textContent = error.message;} finally {lock(false);}
          };
        }
        await show(session.token);
      }
    } catch (error) {reset(); message.textContent = error.message;}
    finally {for (const id of ['password', 'staff-password', 'mfa']) byId(id).value = ''; lock(false);}
  };
  for (const [button, decision] of [[allow, 'allow'], [deny, 'deny']]) button.onclick = async () => {
    if (busy) return; lock(true);
    try {
      if (decision === 'allow' && !token) throw Error('Συνδέσου πρώτα.');
      if (decision === 'allow' && needsTerms && !byId('terms').checked) throw Error('Βάλε το τικ ότι αποδέχεσαι τους όρους χρήσης.');
      const result = await native('/claude-workstation/oauth/consent', {...binding, decision, ...(decision === 'allow' && needsTerms ? {terms: byId('terms').value} : {})}, decision === 'allow' ? token : null);
      message.textContent = decision === 'allow' ? 'Έτοιμο. Επιστροφή στο Claude...' : 'Ακυρώθηκε.';
      window.location.assign(result.redirect);
    } catch (error) {message.textContent = error.message; lock(false);}
  };
}

export function consentPage({requestId, csrf, nonce, clientName}) {
  return '<!doctype html><html lang="el"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Σύνδεση Claude με MyWorkStation</title><style nonce="' + nonce + '">body{font:17px system-ui;max-width:560px;margin:24px auto;padding:16px;line-height:1.5;background:#f4f6fb;color:#1c2433}main{background:#fff;padding:24px;border-radius:16px}label{display:block;margin-top:10px}input,select{display:block;width:100%;font:inherit;padding:12px;box-sizing:border-box;margin-top:4px}button{font:inherit;padding:12px 16px;margin:12px 8px 0 0;border-radius:10px;border:1px solid #c5cbe0;background:#fff}button[aria-pressed=true],#allow,#submit{background:#2f4bd6;color:#fff;border-color:#2f4bd6}#message{white-space:pre-wrap;margin-top:16px}h2{font-size:18px;margin:18px 0 6px}#terms-panel ol{margin:0;padding-left:20px}#terms-panel li{margin:6px 0}.check{display:flex;gap:10px;align-items:flex-start}.check input{width:22px;height:22px;flex:none;margin-top:2px}[hidden]{display:none!important}</style>' +
    '<main><h1>Σύνδεση του Claude με το MyWorkStation</h1>' +
    '<p>Το <strong>' + esc(clientName || 'Claude') + '</strong> ζητά πρόσβαση στον λογαριασμό σου. Θα μπορεί να κάνει μόνο ό,τι επιτρέπει ήδη ο λογαριασμός σου στο MyWorkStation, στα καταστήματα που έχεις πρόσβαση.</p>' +
    '<p>Κάθε καταχώρηση γίνεται πρώτα ως πρόχειρο και μόνο αφού την επιβεβαιώσεις στη συνομιλία. Η σύνδεση ανακαλείται όποτε θέλεις.</p>' +
    '<div><button type="button" data-mode="owner" aria-pressed="true">Ιδιοκτήτης</button><button type="button" data-mode="staff" aria-pressed="false">Προσωπικό (συνέταιρος, υπεύθυνος)</button><button type="button" data-mode="admin" aria-pressed="false">Super Admin</button></div>' +
    '<form id="login"><div id="owner-fields"><label>Email<input id="email" type="email" autocomplete="username"></label><label>Κωδικός<input id="password" type="password" autocomplete="current-password"></label></div>' +
    '<div id="staff-fields" hidden><label>Username<input id="username" autocomplete="username"></label><label>Κωδικός<input id="staff-password" type="password" autocomplete="current-password"></label></div>' +
    '<div id="mfa-fields" hidden><label>Κωδικός 2FA<input id="mfa" inputmode="numeric" autocomplete="one-time-code"></label></div>' +
    '<button id="submit" type="submit">Σύνδεση</button></form>' +
    '<div id="company-panel" hidden><label>Εταιρεία<select id="company"></select></label></div>' +
    '<div id="terms-panel" hidden><h2>Όροι χρήσης του Claude</h2><ol>' + TERMS.map(t => '<li>' + esc(t) + '</li>').join('') + '</ol>' +
    '<label class="check"><input id="terms" type="checkbox" value="' + esc(TERMS_VERSION) + '"> Διάβασα και αποδέχομαι τους όρους χρήσης</label></div>' +
    '<p role="status" id="message"></p><button id="allow" type="button" hidden>Επιτρέπω</button><button id="deny" type="button">Δεν επιτρέπω</button></main>' +
    '<script nonce="' + nonce + '">(' + consentScript.toString() + ')(' + JSON.stringify({requestId, csrf}).replace(/</g, '\\u003c') + ');</script></html>';
}
