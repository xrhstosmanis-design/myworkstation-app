# 22/12/2026 — jszip στα dependencies του server · AWAITING CI

## Παρατήρηση (παραγωγή)
- Μετά το #4901 ο έλεγχος lifecycle περνά («online actor function: replaced»), αλλά η εκκίνηση σταματά σε:
  `ERR_MODULE_NOT_FOUND: Cannot find package 'jszip'`. Το package εισάγεται από `server/src/services/inventory-valuation-export.js`.
- Το `jszip` ήταν δηλωμένο στα **devDependencies** του `server/package.json` (#4876). Στο Render, με `NODE_ENV=production`, το `npm install` δεν εγκαθιστά dev πακέτα.
- Μέχρι το #4893 δούλευε μόνο επειδή το jszip υπήρχε στη build cache. Το build του #4895, που είχε κατά λάθος lockfile, ξανάστησε τα node_modules χωρίς αυτό. Και το deploy με καθαρισμό cache (05:38) απέτυχε για τον ίδιο λόγο.

## Αλλαγή
- `jszip` από `devDependencies` → `dependencies` (ίδια έκδοση ^3.10.1).

## Κριτήριο
Το deploy στο Render γίνεται live και δεν εμφανίζεται `ERR_MODULE_NOT_FOUND`.
