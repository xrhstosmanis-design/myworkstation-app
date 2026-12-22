# 22/12/2026 — Ο έλεγχος deploy δεν «λιμοκτονεί» όταν τα merges είναι συχνά · AWAITING CI

## Παρατήρηση (παραγωγή)
- Από τις 09:01 UTC η παραγωγή έμεινε στο 22f3bed (#4908) για πάνω από 1,5 ώρα, ενώ στο main μπήκαν τα #4906, #4897, #4910, #4909, #4912 κ.ά. με πράσινο CI.
- Κάθε εκτέλεση του «Deploy MyWorkStation to Render» τελείωνε με `A newer production source revision is on main; await its full CI`. Νέο merge γινόταν πιο γρήγορα από τα ~25′ του CI, οπότε καμία έκδοση δεν έφτανε ποτέ στο deploy.

## Αλλαγή (`tools/render-deploy/guard.mjs`)
- Αν υπάρχει νεότερη έκδοση στο main, ελέγχεται αν έχει **ήδη** επιτυχές πλήρες CI (`requireSuccessfulCI`):
  - **ναι** → η τρέχουσα παραλείπεται, γιατί η νεότερη θα κάνει δικό της deploy (όπως πριν)·
  - **όχι** (ακόμα τρέχει ή απέτυχε) → γίνεται deploy της ελεγμένης έκδοσης, καρφωμένης με `ref=sha`.
- Ασφάλεια:
  - Τα deploys είναι σειριακά (`concurrency: render-production-deploy`) και το καθένα περιμένει την ακριβή έκδοση στο `/api/health`.
  - Μια παλαιότερη έκδοση που φτάνει αργότερα παραλείπεται ως «already healthy or superseded».
  - Ο έλεγχος CI, ο έλεγχος υγείας, το rollback checkpoint και το καρφωμένο hook μένουν ίδια.
- Test: `server/test/render-single-deployment.test.js` (`settleNewerRevision`).

## Κριτήριο
Μετά το merge, η πρώτη ελεγμένη έκδοση γίνεται live χωρίς να περιμένει να σταματήσουν τα merges· live θα είναι και το #4906 (προσφορές εταιρειών μέσω Claude).
