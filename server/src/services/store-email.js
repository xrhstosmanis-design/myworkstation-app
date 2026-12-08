const maxAttachmentBytes = 20 * 1024 * 1024;
const gmailBase = 'https://gmail.googleapis.com/gmail/v1/users/me';

export const mailboxError = (status, message) => Object.assign(new Error(message), { status });
export const isStoreMailboxRequest = (method, path) => method === 'GET' &&
  /^\/api\/store-email\/[a-zA-Z0-9_-]+\/(?:status|messages(?:\/[a-zA-Z0-9_-]+(?:\/attachments\/[0-9]+)?)?)$/.test(path);

export async function connectStoreMailbox(config, request = fetch) {
  async function json(url, options = {}) {
    const response = await request(url, { ...options, signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw mailboxError(response.status === 404 ? 404 : 502, 'Το γραμματοκιβώτιο δεν είναι προσωρινά διαθέσιμο.');
    return response.json();
  }

  const token = await json('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: config.clientId,
      client_secret: config.clientSecret, refresh_token: config.refreshToken,
    }),
  });
  const get = path => json(gmailBase + path, { headers: { Authorization: 'Bearer ' + token.access_token } });
  const profile = await get('/profile');
  if (profile.emailAddress?.toLowerCase() !== config.address.toLowerCase()) {
    throw mailboxError(502, 'Η συνδεδεμένη διεύθυνση δεν αντιστοιχεί στο κατάστημα.');
  }
  return get;
}

export function messageSummary(message) {
  const headers = message.payload?.headers || [];
  const header = name => headers.find(item => item.name.toLowerCase() === name)?.value || '';
  return { id: message.id, from: header('from'), subject: header('subject'),
    date: Number(message.internalDate) || null, unread: message.labelIds?.includes('UNREAD') === true };
}

export function messageContent(message) {
  const attachments = [];
  const plain = [];
  const html = [];
  function visit(part) {
    if (!part) return;
    if (part.filename && (part.body?.attachmentId || part.body?.data)) {
      attachments.push(part);
      return;
    }
    const target = part.mimeType === 'text/plain' ? plain : part.mimeType === 'text/html' ? html : null;
    if (target && part.body?.data) target.push(Buffer.from(part.body.data, 'base64url').toString('utf8'));
    for (const child of part.parts || []) visit(child);
  }
  visit(message.payload);
  return { attachments, text: plain.join('\n\n'), html: plain.length ? '' : html.join('\n\n') };
}

export async function attachmentData(get, messageId, part) {
  if (!part) throw mailboxError(404, 'Το συνημμένο δεν βρέθηκε.');
  if (part.body.size > maxAttachmentBytes) throw mailboxError(413, 'Το συνημμένο ξεπερνά τα 20 MB.');
  const result = part.body.attachmentId
    ? await get('/messages/' + messageId + '/attachments/' + encodeURIComponent(part.body.attachmentId))
    : part.body;
  if (!result.data) throw mailboxError(404, 'Το συνημμένο δεν βρέθηκε.');
  if (result.size > maxAttachmentBytes || Buffer.byteLength(result.data, 'base64url') > maxAttachmentBytes) {
    throw mailboxError(413, 'Το συνημμένο ξεπερνά τα 20 MB.');
  }
  return { filename: part.filename, data: result.data };
}
