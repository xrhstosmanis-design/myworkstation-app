// 26/12/2026 — Διεύθυνση email ανά κατάστημα στο κεντρικό γραμματοκιβώτιο (απόφαση ιδιοκτήτη MyWorkStation): π.χ.
// diadoxou@myworkstation.gr (ψευδώνυμο στο Papaki που προωθεί στο support@myworkstation.gr).
// Οι προμηθευτές απαντούν στο κατάστημα· η απάντηση φτάνει κεντρικά και διαβάζεται αυτόματα (αιτήματα καρτέλας πελάτη).
// Διαφορετικό από το «Email καταστήματος» (#5015),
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
export function aliasBase(env = process.env) {
  const from = String(env.MAIL_FROM || env.SMTP_USER || '').trim().toLowerCase();
  const [local, domain] = from.split('@');
  return local && /^[a-z0-9._-]+$/.test(local) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain || '') ? {local: local.split('+')[0], domain} : null;
}
export const aliasDomain = (env = process.env) => aliasBase(env)?.domain || null;
const address = (store, base) => `${STORE_ALIAS_NAMES[store.id] || aliasSlug(store.name)}@${base.domain}`;
// 26/12/2026: διεύθυνση «support+diadoxou@myworkstation.gr» (subaddressing): παραδίδεται στο ίδιο κεντρικό γραμματοκιβώτιο
// 26/12 15:54: το «+» δεν παραδίδεται στο Papaki. 16:10: δημιουργήθηκαν ψευδώνυμα (alias) στο Papaki
// diadoxou@, kat@, drakou@, psychiko@, dailybite@, lykovrysi@, acharnon@, panormou@, rizareiou@, lab@ → support@.
// Νέο κατάστημα: πρώτα ψευδώνυμο στο Papaki με το όνομα που δίνει το aliasSlug, μετά προσθήκη στο STORE_ALIAS_NAMES.
// Ενεργό εκτός αν STORE_EMAIL_ALIASES_ENABLED=false.
export function storeAlias(store, env = process.env) {
  if (String(env.STORE_EMAIL_ALIASES_ENABLED || '').toLowerCase() === 'false') return null;
  if (!STORE_ALIAS_NAMES[store?.id]) return null; // χωρίς ψευδώνυμο στο Papaki η διεύθυνση δεν παραδίδεται
  const base = aliasBase(env);
  return base && store?.id ? address(store, base) : null;
}
export function aliasList(stores, env = process.env) {
  const base = aliasBase(env);
  return stores.map(s => ({storeId: s.id, storeName: s.name, alias: base ? address(s, base) : null}));
}
