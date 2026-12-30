// 30/12/2026: μαζικό πέρασμα παλιών τιμολογίων (πολλά εκατοντάδες πρόχειρα). Αντί για λίστα κωδικών, ["ALL"] = τα επόμενα έτοιμα
// πρόχειρα του καταστήματος με σειρά ημερομηνίας, ["ALL+50"] = αφού παραλειφθούν τα πρώτα 50. Ο server ξαναελέγχει το καθένα.
const TOKEN = /^ALL(?:\+(\d{1,5}))?$/;
export const ALL_NOTE = ' Για μαζικό πέρασμα: ["ALL"] = τα επόμενα έτοιμα με σειρά ημερομηνίας, ["ALL+50"] = παρακάμπτει τα πρώτα 50.';
export function bulkOffset(list) {
  const m = Array.isArray(list) && list.length === 1 && typeof list[0] === 'string' ? list[0].match(TOKEN) : null;
  return m ? Number(m[1] || 0) : null;
}
export async function pickDrafts(call, {storeId, kind, offset, limit}) {
  const r = await call({method: 'GET', path: '/api/purchase-draft-picks', query: {storeId, kind, offset: String(offset), limit: String(limit)}});
  if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Δεν διαβάστηκαν τα πρόχειρα.'};
  return {ok: true, ids: r.data?.orderIds || [], total: r.data?.total ?? 0};
}
