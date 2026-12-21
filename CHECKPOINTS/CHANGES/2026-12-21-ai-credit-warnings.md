# 21/12/2026 — Ειδοποιήσεις υπολοίπου AI πλατφόρμας με email

Κλάδος `feat/ai-credit-warnings`. Κατάσταση: **ΚΩΔΙΚΑΣ / ΑΝΑΜΟΝΗ CI**.

## Αιτία

Στις 19/12 ο λογαριασμός OpenAI έμεινε χωρίς υπόλοιπο. Η εκτίμηση υπολοίπου στο Platform Admin φαινόταν μόνο όταν άνοιγε η σελίδα. Δεν έστελνε email και δεν γνώριζε την απάντηση της OpenAI.

## Αλλαγή

1. **`workers/ai-credit-warnings.js`:** κάθε 30', μόνο σε production, διαβάζει την υπάρχουσα εκτίμηση (`ai-credit-monitor`). Σε WARNING, CRITICAL ή EXHAUSTED στέλνει email στον Super Admin (`PLATFORM_AI_ALERT_EMAILS` ή χρήστες SUPER_ADMIN). Στέλνει μία φορά ανά επίπεδο και βάση, με ανθεκτικό σημάδι `PlatformAiCreditEvent` (`ESTIMATE:<state>:<baselineAt>`), ώστε να μην ξαναστέλνεται μετά από επανεκκίνηση. Διακόπτεται με `AI_CREDIT_WARNINGS=off`.
2. **`ai-provider-account-alert.js`:**
   - κοινές `sendPlatformAlertMail`, `platformAlertRecipients`, `recordPlatformAiEvent`
   - σε QUOTA καταγράφει `QUOTA:<ώρα>`
3. **`platform-ai-credits.js` και `AiCreditAlert.jsx`:** αν μετά τη βάση η OpenAI απάντησε ότι δεν υπάρχει υπόλοιπο, η ένδειξη γίνεται EXHAUSTED (`PROVIDER_REPORTED_NO_CREDIT`) με οδηγία, μέχρι να οριστεί νέα βάση.

## Παρατηρήσεις 21/12 (μόνο ανάγνωση)

- Βάση 19/12 08:58Z: 34,71 $. Εκτίμηση 34,01 $. Συμφωνεί με τη χρήση της πλατφόρμας από τότε (6 αναγνώσεις sol και 11 Azure).
- **Κρατήσεις πορτοφολιών σε REVIEW:** 19 συνολικά, 24,92 $, χωρίς χρέωση:
  - Αχαρνών 15 / 16,01 $
  - Λυκόβρυση 3 / 7,16 $
  - Δράκου 1 / 1,72 $
- **Αιτίες:**
  - 429 (χωρίς υπόλοιπο, 18–19/12)
  - **404 `model_not_found`** για `gpt-5-mini` (τελευταία επιτυχία 15/12) και περιστασιακά για `gpt-5`
  - 400 (Λυκόβρυση 18/12)
- Η επίλυση των κρατήσεων με εμπορική απαλλαγή εκκρεμεί και θέλει έγκριση του ιδιοκτήτη πλατφόρμας.

Tests: `ai-credit-warnings.test.js` (CI).
