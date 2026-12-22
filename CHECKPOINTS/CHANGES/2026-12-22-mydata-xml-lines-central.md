# 2026-12-22 — Γραμμές από το XML του myDATA κεντρικά (όλα τα καταστήματα)

Απόφαση ιδιοκτήτη 22/12: η συμπλήρωση γραμμών από το XML (#4899) να γίνεται κεντρικά και όχι μόνο ανά
κατάστημα μέσω Claude.

Αλλαγή: νέο `prefillEmptyDraftsFromXml` στο routes/commerce-mydata-inbox.js, που τρέχει σε κάθε
`syncMyDataStore` (κουμπί «Λήψη από myDATA», Claude και αυτόματη λήψη ανά 15′ για όλα τα καταστήματα).
- Υποψήφια: πρόχειρα myDATA NEW (POS_OCR_DRAFT), inbox IN_REVIEW, χωρίς πρωτότυπο PDF, χωρίς γραμμές,
  τύποι 1.x/2.x/5.1/5.2, με πλήρη είδη στο XML (`myDataXmlHasItemLines`).
- Συμπλήρωση με το υπάρχον `prefillMyDataDraftFromXml` (ίδιος έλεγχος συνόλων, audit PURCHASE_MYDATA_PREFILLED
  με source MYDATA_XML). Χωρίς AI/wallet, χωρίς απόθεμα, χωρίς έγκριση· το πρόχειρο μένει NEW.
- Έως 20 ανά λήψη· κάθε πρόχειρο δοκιμάζεται μία φορά (`rawPayload.xmlLinesPrefillChecked`), εκτός από
  προσωρινό σφάλμα (5xx), που ξαναδοκιμάζεται στην επόμενη λήψη.
- Απαιτεί module INVENTORY (ή Super Admin), όπως η χειροκίνητη συμπλήρωση.
- Το αποτέλεσμα της λήψης επιστρέφει `xmlLinesPrefilled`.

Test: server/test/mydata-xml-lines-central.test.js.
