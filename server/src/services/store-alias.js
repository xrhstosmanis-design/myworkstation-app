// 26/12/2026 — Διεύθυνση email ανά κατάστημα ως ψευδώνυμο στο κεντρικό domain (απόφαση ιδιοκτήτη MyWorkStation): π.χ.
// diadoxou@<domain του MAIL_FROM>, με προώθηση στο κεντρικό γραμματοκιβώτιο από το οποίο φεύγουν τα email του MyWorkStation.
// Οι προμηθευτές απαντούν στο κατάστημα· η απάντηση φτάνει κεντρικά και διαβάζεται αυτόματα (αιτήματα καρτέλας πελάτη).
// Τα ψευδώνυμα δημιουργούνται μία φορά στη φιλοξενία του domain (Forwarders). Διαφορετικό από το «Email καταστήματος» (#5015),
// όπου κάθε κατάστημα συνδέει δικό του Gmail για ανάγνωση. Χωρίς αλλαγή σχήματος.
export const STORE_ALIAS_NAMES = Object.freeze({
  cmulmjjoc000qqlbf2bn2ifj0: 'diadoxou',
  'kat-store': 'kat',
  cmw86fj7h000uo6g35hfqox8s: 'drakou',
  cmwxd35fi000qq8frsb1jl3cq: 'psychiko',
  cmv25lf3h000ueegf0kkii3pb: 'dailybite',
  cmx7kprhr0012szftv1dgiblv: 'lykovrysi',
  cmw0pwyvo000uokg2jrjm1p0c: 'acharnon',
  cmwqvuxrx001is8g4uqlyzwg2: 'panormou',
  cmvgtyt6d000zh7gtbsp1en3p: 'rizareiou',
  cmtpopbgo000trhb5ng9ytiru: 'lab',
});
const GREEK = {α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o'};
const STOP = new Set(['periptero', 'kiosk', 'katastima', 'ee', 'oe', 'ae', 'ike', 'mini', 'market', 'kylikeio']);
export function aliasSlug(name) {
  const latin = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ου/g, 'ou').replace(/[α-ω]/g, c => GREEK[c] || '');
  return latin.split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w) && !/^\d+$/.test(w)).join('').slice(0, 24) || 'store';
}
export function aliasDomain(env = process.env) {
  const d = String(env.MAIL_FROM || env.SMTP_USER || '').trim().toLowerCase().split('@')[1] || '';
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : null;
}
// STORE_EMAIL_ALIASES_ENABLED=false μέχρι να δημιουργηθούν τα ψευδώνυμα στη φιλοξενία· αλλιώς οι απαντήσεις θα χάνονταν.
export function storeAlias(store, env = process.env) {
  if (String(env.STORE_EMAIL_ALIASES_ENABLED || '').toLowerCase() !== 'true') return null;
  const domain = aliasDomain(env);
  if (!domain || !store?.id) return null;
  return `${STORE_ALIAS_NAMES[store.id] || aliasSlug(store.name)}@${domain}`;
}
export function aliasList(stores, env = process.env) {
  const domain = aliasDomain(env);
  return stores.map(s => ({storeId: s.id, storeName: s.name, alias: domain ? `${STORE_ALIAS_NAMES[s.id] || aliasSlug(s.name)}@${domain}` : null}));
}
