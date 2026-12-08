import React, { useEffect, useState } from 'react';

const dateFormat = new Intl.DateTimeFormat('el-GR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Athens',
});

function inertEmailText(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('script,style,head,title').forEach(node => node.remove());
  template.content.querySelectorAll('br,p,div,tr,li').forEach(node => node.after('\n'));
  return template.content.textContent.trim();
}

export default function StoreEmail({ api, storeId, disabled = false, onOpen, modal = false }) {
  const base = '/api/store-email/' + encodeURIComponent(storeId);
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setStatus(null);
    api(base + '/status', { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setStatus(value);
    }).catch(() => {});
    return () => controller.abort();
  }, [api, base]);
  if (!status) return null;
  const content = <>
    <h3>Email καταστήματος</h3>
    {status.address && <p>{status.address}</p>}
    {status.connected
      ? <Inbox api={api} base={base} />
      : <p role="status">Το γραμματοκιβώτιο περιμένει σύνδεση.</p>}
  </>;
  return <>
    <button type="button" className="cloud-refresh" disabled={disabled} aria-expanded={open} onClick={() => {
      if (!open) onOpen?.();
      setOpen(value => !value);
    }}>Email καταστήματος</button>
    {open && (modal ? <div className="shift-overlay">
      <section className="shift-close-modal" role="dialog" aria-modal="true" aria-label="Email καταστήματος"
        onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
        <header><button type="button" autoFocus onClick={() => setOpen(false)}>Κλείσιμο email</button></header>
        <div className="shift-close-body">{content}</div>
      </section>
    </div> : <section className="panel" aria-label="Email καταστήματος">{content}</section>)}
  </>;
}

function Inbox({ api, base }) {
  const [documents, setDocuments] = useState(false);
  const [page, setPage] = useState(null);
  const [pages, setPages] = useState([null]);
  const [refresh, setRefresh] = useState(0);
  const [list, setList] = useState(null);
  const [selected, setSelected] = useState(null);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams();
    if (documents) query.set('attachments', '1');
    if (page) query.set('pageToken', page);
    setList(null);
    setError('');
    api(base + '/messages?' + query, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setList(value);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [api, base, documents, page, refresh]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    api(base + '/messages/' + encodeURIComponent(selected), { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setMessage(value);
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [api, base, selected]);

  function select(id) {
    setMessage(null);
    setError('');
    setSelected(id);
  }

  async function download(part) {
    setDownloading(true);
    setError('');
    try {
      const result = await api(base + '/messages/' + encodeURIComponent(message.id) + '/attachments/' + part.index);
      const data = atob(result.data.replace(/-/g, '+').replace(/_/g, '/'));
      const bytes = Uint8Array.from(data, char => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = result.filename;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  return <>
    <div className="cloud-titlebar-actions">
      <button type="button" className="cloud-refresh" aria-pressed={!documents} onClick={() => {
        if (documents) { select(null); setDocuments(false); setPage(null); setPages([null]); }
      }}>Εισερχόμενα</button>
      <button type="button" className="cloud-refresh" aria-pressed={documents} onClick={() => {
        if (!documents) { select(null); setDocuments(true); setPage(null); setPages([null]); }
      }}>Email με παραστατικά / συνημμένα</button>
      <button type="button" className="cloud-refresh" onClick={() => {
        select(null); setPage(null); setPages([null]); setRefresh(value => value + 1);
      }}>Ανανέωση</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!list && !error && <p role="status">Φόρτωση εισερχομένων…</p>}
    {list?.messages.length === 0 && <p>Δεν βρέθηκαν email.</p>}
    {list?.messages.length > 0 && <ul>
      {list.messages.map(row => <li key={row.id}>
        <button type="button" className="cloud-refresh" aria-pressed={row.id === selected}
          onClick={() => { if (row.id !== selected) select(row.id); }}>{row.unread ? 'Νέο · ' : ''}{row.subject || 'Χωρίς θέμα'}</button>
        {' '}{row.from}{row.date ? ' · ' + dateFormat.format(row.date) : ''}
      </li>)}
    </ul>}
    {list && <div className="cloud-titlebar-actions">
      {pages.length > 1 && <button type="button" onClick={() => {
        const previous = pages.slice(0, -1);
        select(null); setPages(previous); setPage(previous.at(-1));
      }}>Προηγούμενη σελίδα</button>}
      {list.nextPageToken && <button type="button" onClick={() => {
        select(null); setPages([...pages, list.nextPageToken]); setPage(list.nextPageToken);
      }}>Επόμενη σελίδα</button>}
    </div>}
    {selected && !message && !error && <p role="status">Φόρτωση μηνύματος…</p>}
    {message && <article className="commerce-box">
      <h4>{message.subject || 'Χωρίς θέμα'}</h4>
      <p>{message.from}{message.date ? ' · ' + dateFormat.format(message.date) : ''}</p>
      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{message.text || inertEmailText(message.html || '')}</div>
      {message.attachments.length > 0 && <ul aria-label="Συνημμένα">{message.attachments.map(part =>
        <li key={part.index}><button type="button" className="cloud-refresh" disabled={downloading}
          onClick={() => download(part)}>Λήψη {part.name}</button></li>)}</ul>}
    </article>}
  </>;
}
