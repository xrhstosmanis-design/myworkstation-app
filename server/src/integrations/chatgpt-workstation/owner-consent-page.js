export const ownerConsentForm = '<button id="owner-mode" type="button">Σύνδεση με λογαριασμό Ιδιοκτήτη</button>' +
  '<form id="owner-form" hidden><p>Η είσοδος αυτή χρησιμοποιείται μόνο για τη σύνδεση με το ChatGPT.</p>' +
  '<label>Email<input id="owner-email" name="email" type="email" autocomplete="username" required></label>' +
  '<label>Κωδικός<input id="owner-password" name="password" type="password" autocomplete="current-password" required></label>' +
  '<button id="owner-submit" type="submit">Σύνδεση Ιδιοκτήτη</button></form>' +
  '<div id="owner-company-panel" hidden><label>Εταιρεία<select id="owner-company"></select></label></div>' +
  '<p role="status" id="owner-message"></p>';

// Serialized into the first-party nonce-protected page. Credentials and original
// native JWT stay in this document's private closure: no local/session storage
// writes, no shared-session logout, no synthetic identity or JWT issuer.
export function ownerConsentSession(invalidate) {
  const byId = id => document.getElementById(id);
  const form = byId('owner-form'), company = byId('owner-company'), panel = byId('owner-company-panel');
  const submit = byId('owner-submit'), modeButton = byId('owner-mode'), message = byId('owner-message');
  let ownerMode = false, token = null, version = 0, busy = false;
  const change = () => {version++; invalidate();};
  const native = async (path, body, bearer) => {
    const response = await fetch('/api/auth/' + path, {method: body ? 'POST' : 'GET', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json', ...(bearer ? {Authorization: 'Bearer ' + bearer} : {})},
      ...(body ? {body: JSON.stringify(body)} : {})});
    const result = await response.json();
    if (!response.ok) throw Error(path === 'login' ? 'Η είσοδος δεν ολοκληρώθηκε. Έλεγξε το email και τον κωδικό.' : 'Δεν επιβεβαιώθηκε η πρόσβαση στην εταιρεία.');
    return result;
  };
  const ownerToken = result => {
    if (!result?.token || result.user?.role !== 'OWNER' || result.user.isSuperAdmin || result.user.platformRole === 'SUPER_ADMIN' || result.user.mustChangePassword) {
      throw Error('Χρειάζεται κανονικός λογαριασμός Ιδιοκτήτη. Για Super Admin χρησιμοποίησε την ειδική είσοδο με 2FA.');
    }
    return result.token;
  };
  modeButton.onclick = () => {
    if (busy) return;
    ownerMode = true; token = null; panel.hidden = true; form.hidden = false;
    message.textContent = 'Συνδέσου με τον δικό σου λογαριασμό Ιδιοκτήτη.'; change();
  };
  form.onsubmit = async event => {
    event.preventDefault(); if (busy) return;
    busy = true; submit.disabled = true; company.disabled = true; token = null; panel.hidden = true; change();
    const observed = version;
    try {
      const login = await native('login', {email: byId('owner-email').value, password: byId('owner-password').value, deviceName: 'ChatGPT MyWorkStation'}, null);
      const candidate = ownerToken(login), directory = await native('owner-companies', null, candidate);
      if (observed !== version) return;
      if (!Array.isArray(directory.companies) || !directory.companies.length || directory.companies.length > 100 ||
          !directory.companies.some(c => c.id === directory.currentCompanyId)) throw Error('Δεν βρέθηκε ενεργή εταιρεία.');
      company.replaceChildren();
      for (const c of directory.companies) {const option = document.createElement('option'); option.value = c.id; option.textContent = c.name; company.append(option);}
      company.value = directory.currentCompanyId; token = candidate; panel.hidden = false;
      message.textContent = 'Συνδέθηκε: ' + login.user.fullName + '. Επίλεξε εταιρεία και πάτησε Έλεγχος λογαριασμού.';
    } catch (error) {if (observed === version) {token = null; message.textContent = error.message;}}
    finally {byId('owner-password').value = ''; busy = false; submit.disabled = false; company.disabled = false;}
  };
  company.onchange = async () => {
    if (busy || !token) return;
    const original = token; token = null; busy = true; company.disabled = submit.disabled = true; change();
    const observed = version;
    try {
      const selected = await native('owner-companies/select', {companyId: company.value}, original);
      if (observed !== version) return;
      if (selected.user?.company?.id !== company.value) throw Error('Η εταιρεία άλλαξε. Επίλεξέ την ξανά.');
      token = ownerToken(selected); message.textContent = 'Εταιρεία: ' + selected.user.company.name + '. Πάτησε Έλεγχος λογαριασμού.';
    } catch (error) {if (observed === version) {token = null; message.textContent = error.message;}}
    finally {busy = false; company.disabled = submit.disabled = false;}
  };
  return {
    token() {const selected = ownerMode ? token : localStorage.getItem('token'); if (!selected) throw Error('Χρειάζεται ασφαλής σύνδεση στο MyWorkStation.'); return selected;},
    version: () => version,
    lock(value) {modeButton.disabled = submit.disabled = company.disabled = value;},
  };
}
