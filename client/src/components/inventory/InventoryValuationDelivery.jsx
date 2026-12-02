import React, {useEffect, useRef, useState} from 'react';

const base = '/api/inventory-v2/stocktakes/valuation-report';
const labels = {SENT:'Το email έγινε αποδεκτό από τον διακομιστή αποστολής.', PARTIAL:'Έγινε αποδεκτό για μέρος των παραληπτών.', FAILED:'Η αποστολή απέτυχε.', UNKNOWN:'Η αποστολή χρειάζεται επιβεβαίωση.', PENDING:'Η αποστολή εκκρεμεί ή χρειάζεται επιβεβαίωση.'};
const names = {pdf:'PDF', xlsx:'Excel'};
const date = new Intl.DateTimeFormat('el-GR', {timeZone:'Europe/Athens', dateStyle:'short', timeStyle:'short', hourCycle:'h23'});

function download(file) {
  const bytes = Uint8Array.from(atob(file.base64), char => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], {type:file.mimeType}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printReport(section) {
  const popup = window.open('', '_blank');
  if (!popup) throw new Error('Επίτρεψε τα αναδυόμενα παράθυρα για εκτύπωση.');
  popup.opener = null;
  popup.document.title = 'Συγκεντρωτική αποτίμηση απογραφών';
  popup.document.documentElement.lang = 'el';
  const style = popup.document.createElement('style');
  style.textContent = 'body{font:14px system-ui,sans-serif;margin:24px;color:#172735}table{width:100%;border-collapse:collapse}th,td{border:1px solid #c5cdd3;padding:6px;text-align:left}tr{break-inside:avoid}thead{display:table-header-group}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}';
  popup.document.head.append(style);
  popup.document.body.append(popup.document.importNode(section, true));
  popup.focus();
  popup.print();
}

export default function InventoryValuationDelivery({api, report, storeId, printable, onCsv}) {
  const [emailOpen, setEmailOpen] = useState(false);
  const [input, setInput] = useState('');
  const [recipients, setRecipients] = useState([]);
  const [formats, setFormats] = useState(['pdf']);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [finished, setFinished] = useState(false);
  const requests = useRef(new Map());
  const historyRevision = useRef(0);
  const working = useRef(false);
  const selection = {storeId, stocktakeIds:report.stocktakes.map(stocktake => stocktake.id)};
  const post = (action, data) => api(base + '/' + action, {method:'POST', body:JSON.stringify({...selection, ...data})});

  useEffect(() => {
    if (!emailOpen) return;
    const revision = ++historyRevision.current;
    post('history').then(value => { if (historyRevision.current === revision) setHistory(value.items); })
      .catch(cause => { if (historyRevision.current === revision) setError(cause.message); });
    return () => { historyRevision.current++; };
  }, [emailOpen]);

  async function perform(action) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try { await action(); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); working.current = false; }
  }

  function toggleRecipient(email) {
    setRecipients(current => current.includes(email) ? current.filter(value => value !== email) : [...current, email]);
    setStatus('');
    setFinished(false);
  }

  function addRecipient() {
    const email = input.trim().toLowerCase();
    if (!email || recipients.length >= 10) return;
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) {
      setError('Πληκτρολόγησε μία έγκυρη διεύθυνση email.');
      return;
    }
    if (!recipients.includes(email)) toggleRecipient(email);
    setInput('');
    setError('');
  }

  function toggleFormat(format) {
    setFormats(current => current.includes(format) ? current.filter(value => value !== format) : [...current, format]);
    setStatus('');
    setFinished(false);
  }

  async function sendReport(event) {
    event.preventDefault();
    await perform(async () => {
      const key = JSON.stringify([[...recipients].sort(), [...formats].sort()]);
      if (!requests.current.has(key)) requests.current.set(key, crypto.randomUUID());
      const result = await post('email', {
        recipients, formats, operationId:requests.current.get(key), reportHash:report.reportHash,
      });
      setStatus(labels[result.status] + (result.rejected?.length ? ' Απορρίφθηκαν: ' + result.rejected.join(', ') : ''));
      setFinished(result.status !== 'PENDING');
      historyRevision.current++;
      const resultHistory = await post('history');
      setHistory(resultHistory.items);
    });
  }

  return <>
    <div className="inventory-valuation-actions">
      <button type="button" disabled={busy} onClick={onCsv}>Λήψη αναφοράς CSV</button>
      {Object.entries(names).map(([format, label]) =>
        <button key={format} type="button" disabled={busy} onClick={() => perform(async () =>
          download(await post('export', {format, reportHash:report.reportHash})))}>Εξαγωγή {label}</button>)}
      <button type="button" disabled={busy} onClick={() => perform(() => printReport(printable.current))}>Εκτύπωση</button>
      <button type="button" disabled={busy} aria-expanded={emailOpen} onClick={() => setEmailOpen(value => !value)}>Αποστολή με email</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {emailOpen && <section aria-label="Αποστολή και ιστορικό email">
      <h4>Αποστολή αποτίμησης</h4>
      <p><strong>Θέμα</strong> {report.emailSubject}</p>
      <form onSubmit={sendReport}>
        <fieldset disabled={busy}>
          <legend>Παραλήπτες</legend>
          {[...new Set([...report.recipientOptions.map(email => email.toLowerCase()), ...recipients])].map(email =>
            <label key={email} style={{display:'block'}}>
              <input type="checkbox" checked={recipients.includes(email)} disabled={recipients.length >= 10 && !recipients.includes(email)}
                onChange={() => toggleRecipient(email)}/> {email}
            </label>)}
          <label>Νέος παραλήπτης <input type="email" maxLength={254} value={input} onChange={event => setInput(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addRecipient(); } }}/></label>
          <button type="button" disabled={!input.trim() || recipients.length >= 10} onClick={addRecipient}>Προσθήκη παραλήπτη</button>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Συνημμένα</legend>
          {Object.entries(names).map(([format, label]) => <label key={format}>
            <input type="checkbox" checked={formats.includes(format)} onChange={() => toggleFormat(format)}/> {label}
          </label>)}
        </fieldset>
        <button type="submit" disabled={busy || finished || Boolean(input.trim()) || !formats.length || !recipients.length}>
          {busy ? 'Επεξεργασία…' : 'Αποστολή αποτίμησης'}
        </button>
      </form>
      {status && <p role="status">{status}</p>}
      <h4>Ιστορικό αποστολών της επιλεγμένης αποτίμησης</h4>
      {history.length === 0 ? <p>Δεν εμφανίζονται καταγεγραμμένες αποστολές.</p> :
        <ul>{history.map(item => <li key={item.id}>
          {date.format(new Date(item.at))} · {item.recipients.join(', ')} · {item.formats.map(format => names[format]).join(', ')} · {labels[item.status]}
        </li>)}</ul>}
    </section>}
  </>;
}
