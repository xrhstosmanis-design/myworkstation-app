# DRAKOU-RBS-FISCAL-PROFILE — εγκατάσταση και υπόλοιπο

06/12/2026, ώρα Ελλάδας. Owner `/root`. Η στενή διόρθωση runtime ολοκληρώθηκε και εγκαταστάθηκε. Η φυσική φορολογική αποδοχή παραμένει χωριστή.

## Αποτέλεσμα

Το προφίλ καλύπτει τα εννέα επιβεβαιωμένα τμήματα, με κενό legacy code μόνο για παροχή υπηρεσίας στο τμήμα 7 / ΦΠΑ 24%. Το ξεχωριστό record ID δεν μετατρέπεται σε legacy code. Η επιλογή απαιτεί τις δύο ιδιωτικές μεταβλητές, ακριβές authenticated company/store και επιβεβαίωση του server-loaded store owner. Οι πραγματικές τιμές παραμένουν ιδιωτικές.

## Τεκμήρια κώδικα και εγκατάστασης

| Έλεγχος | Αποτέλεσμα / τεκμήριο |
| --- | --- |
| Ανάθεση πριν από source | [#4562](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4562) |
| Διόρθωση | [#4563](https://github.com/xrhstosmanis-design/myworkstation-app/pull/4563), merge `87597678c298ab4d04770632b0f723f00b47d39b` |
| Exact τελικό PR head | `5813c975b6632b2605ea0519f26bd950ad337536`, [CI 12106](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47693633653): 5/5 jobs SUCCESS |
| Τοπική επαλήθευση | Node 20.20.2, 37/37 στοχευμένα tests PASS· δέκα νέα tests για mapping, private binding και πραγματική κατασκευή CASH/CARD |
| Εγκατεστημένο revision | `324c6514baf883adef17f0cc4801ddda91c1054d`, απόγονος της συγχώνευσης #4563 |
| Πλήρες CI εγκατεστημένου revision | [CI 12117](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47697893122): 5/5 jobs SUCCESS |
| Κανονική guarded εγκατάσταση | [Deploy workflow](https://github.com/xrhstosmanis-design/myworkstation-app/actions/runs/47700691837): SUCCESS |
| Ζωντανό health | `ok:true`, revision ακριβώς `324c6514baf883adef17f0cc4801ddda91c1054d` |

Ο mapper διατηρεί το ελεγμένο blob `5d375ed286024ea3d5ffdb13e9ea1dbbb4a8812f` και το νέο test το `cbc80ef7fc6beaa228aab6006749b9d1db4594bc`. Οι ενδιάμεσες συγχωνεύσεις διατήρησαν αυτά τα αρχεία. Η εγκατάσταση έγινε μετά το πλήρες CI της τελικής κύριας έκδοσης· προγενέστερος υποψήφιος παραλείφθηκε από τον freshness guard όταν προέκυψε νεότερο production source.

Οι ιδιωτικές μεταβλητές `RBS_CAP_DRIVER_DRAKOU_COMPANY_ID` και `RBS_CAP_DRIVER_DRAKOU_STORE_ID` αποθηκεύτηκαν με `deploy:false, replace:false`. Επιβεβαιώθηκε η παρουσία και των δύο πριν και μετά την εγκατάσταση. Δεν δημοσιεύονται τιμές ή λειτουργικά στιγμιότυπα καταστήματος.

## Όριο αποδοχής

**CODE / CI / RELEASE / HEALTH: PASS. Φυσική απόδειξη και αποδοχή κάρτας: NOT TESTED.** Η τοπική κατασκευή εντολής δεν αποτελεί πραγματική πώληση ή φυσική δοκιμή ταμειακής. Δεν χαρακτηρίζεται συνολικό business LIVE/LAB PASS.

Η ξεχωριστή εισαγωγή/διαχείριση καταλόγου #3751 και οι άλλες αναθέσεις διατηρούνται. Δεν έγιναν αλλαγές σε τιμές, απόθεμα, payment settings, routing, dispatch ή άλλους fiscal guards στο πλαίσιο της διόρθωσης. Αναλυτική υλοποίηση: [checkpoint](2026-12-06-drakou-rbs-profile-implementation.md).
