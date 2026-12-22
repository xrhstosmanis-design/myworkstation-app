# 2026-12-22 — jszip ως runtime dependency του server

Μετά το #4901 ο έλεγχος reviewed guard περνά, αλλά η εκκίνηση σταματά με
`ERR_MODULE_NOT_FOUND: Cannot find package 'jszip'` (inventory-valuation-export.js, φορτώνεται στην εκκίνηση).
Το jszip ήταν μόνο στα devDependencies και ερχόταν έμμεσα (cache/άλλο πακέτο). Μετά το καθάρισμα της cache
και χωρίς package-lock (#4898), η production εγκατάσταση δεν το έχει.

Αλλαγή: `jszip` από devDependencies σε dependencies στο server/package.json. Καμία άλλη αλλαγή.
