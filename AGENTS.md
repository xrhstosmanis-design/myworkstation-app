## Μία συνεδρία ανά θέμα — 22/12/2026

Ρητή οδηγία ιδιοκτήτη μετά τις 21–22/12/2026, όταν δύο παράλληλες συνεδρίες έφτιαξαν την ίδια διόρθωση deploy (#4900/#4901) και μία έσβησε αλλαγές της άλλης στον ίδιο φάκελο εργασίας. Για όλες τις σελίδες/βοηθούς:

1. **Πριν ξεκινήσεις** διόρθωση, ειδικά για deploy, παραγωγή ή κοινό αρχείο (start scripts, `package.json`, `AGENTS.md`, lifecycle manifest), έλεγξε τα ανοιχτά PR και τα branches των τελευταίων ωρών (`gh api repos/<repo>/pulls?state=open`, `git log origin/main -10`) και το `CHECKPOINTS/ACTIVE_WORK_2026-12.md`. Αν άλλη συνεδρία δουλεύει ήδη το ίδιο θέμα, μην ανοίξεις δεύτερο PR· συνέχισε πάνω στο δικό της ή σταμάτα και ενημέρωσε τον ιδιοκτήτη.
2. **Δήλωσε το θέμα αμέσως:** άνοιξε νωρίς draft PR με τίτλο που λέει το θέμα, ώστε να φαίνεται στις άλλες συνεδρίες.
3. **Ξεχωριστό branch και ξεχωριστός φάκελος εργασίας** για κάθε συνεδρία (`git worktree add`). Ποτέ `git add -A` / `git add .` σε φάκελο που μπορεί να χρησιμοποιεί άλλη συνεδρία· πρόσθεσε μόνο τα αρχεία που άλλαξες εσύ.
4. **Πριν από merge** κάνε ξανά `git fetch` και έλεγξε αν το `main` περιέχει ήδη την ίδια διόρθωση· αν ναι, κλείσε το δικό σου PR ως περιττό αντί να το συγχωνεύσεις.

## Χειροκίνητα ερωτήματα στη βάση παραγωγής — 21/12/2026

Ρητή οδηγία ιδιοκτήτη μετά τη διακοπή POS της 20/12/2026 (ερώτημα ανάγνωσης 71 λεπτών στο `AiReaderJob` κράτησε το DDL του deploy και γέμισε το pool). Για όλες τις σελίδες/βοηθούς: κάθε χειροκίνητο ή διαγνωστικό ερώτημα στην παραγωγή (Render MCP, psql, pgAdmin, scripts) εκτελείται με όριο χρόνου — `SET LOCAL statement_timeout='60s'` (ή `SET statement_timeout` στη συνεδρία) και, όπου γίνεται, `SET LOCAL lock_timeout='5s'`. Όταν το εργαλείο δεν δέχεται πολλές εντολές, το ερώτημα γράφεται ώστε να είναι φθηνό: φίλτρο σε κατάστημα/ημερομηνία/id, `LIMIT`, χωρίς πλήρη σάρωση JSON/κειμένου (`regexp`, `->>'rawText'`) σε ολόκληρους πίνακες. Μεγάλη ανάλυση γίνεται σε αντίγραφο/backup, όχι στην παραγωγή. Πριν από deploy ή αν τα POS δείχνουν «Ο έλεγχος συνεδρίας δεν είναι διαθέσιμος», έλεγξε `pg_stat_activity` για ερωτήματα που τρέχουν πάνω από λίγα λεπτά.

## Απλό PDF μετά από κεντρική ενεργοποίηση — 30/11/2026

Σε κάθε κεντρική ενεργοποίηση λειτουργίας ή αλλαγής χρήσης για τα καταστήματα, η υπεύθυνη σελίδα παραδίδει υποχρεωτικά απλό PDF για χειριστές και ιδιοκτήτες: **τι κάνει, πού βρίσκεται, ποιος τη χρησιμοποιεί και πώς λειτουργεί**, με σύντομα βήματα και πρακτικό παράδειγμα. Δεν περιμένει ξεχωριστό αίτημα για το PDF. Διάβασε και εφάρμοσε την ενότητα «Υποχρεωτικό απλό PDF ενημέρωσης καταστημάτων — 30/11/2026» στο [COMMON_WORK_RULE.md](docs/roadmap/COMMON_WORK_RULE.md) πριν από την παράδοση της ενεργοποίησης. Ισχύει για όλες τις σελίδες/βοηθούς και στους δύο λογαριασμούς.

## Κοινός κανόνας εργασιών — 16/11/2026

Πριν ξεκινήσεις οποιαδήποτε ανάθεση, διάβασε τον [κοινό κανόνα εργασιών](docs/roadmap/COMMON_WORK_RULE.md). Ισχύει για όλες τις σελίδες και τους δύο λογαριασμούς. Για τη συχνότητα ενημέρωσης του Markdown εφαρμόζεται ο νεότερος κανόνας συνέχειας. Οι έλεγχοι ανάθεσης, CI και LAB παραμένουν σε ισχύ.

## Νέο ενεργό μητρώο — 18/12/2026

Από 18/12/2026 το ενεργό μητρώο είναι το `CHECKPOINTS/ACTIVE_WORK_2026-12.md`. Το `CHECKPOINTS/ACTIVE_WORK_2026.md` έφτασε ~460 KB και παραμένει ανέπαφο ιστορικό, με σύνδεσμο από το νέο αρχείο. Για αλλαγές κώδικα/ρυθμίσεων το CI απαιτεί ενημέρωση του νέου αρχείου και νέο `CHECKPOINTS/CHANGES/*.md` (το παλιό γίνεται προσωρινά δεκτό με προειδοποίηση). Όπου η παρακάτω ενότητα αναφέρει το `ACTIVE_WORK_2026.md`, ισχύει το νέο αρχείο.

## Μικρό ενεργό μητρώο — προτεινόμενη μετάβαση (08/11/2026)

Μετά το merge της αλλαγής checkpoint policy, για αλλαγές κώδικα/ρυθμίσεων το CI απαιτεί ενημέρωση του `CHECKPOINTS/ACTIVE_WORK_2026.md` και νέο `CHECKPOINTS/CHANGES/*.md`. Το παλιό `CHECKPOINTS/KAT_ACTIVE_LIST_2026-09-05.md` παραμένει ανέπαφο ιστορικό. Το `docs/roadmap/OPEN_WORK_TRACKER.md` παραμένει authoritative για ownership και PASS. Παλαιότερες οδηγίες αυτού του αρχείου που ζητούν ενημέρωση της μεγάλης λίστας ερμηνεύονται ως ιστορική απαίτηση, όχι ως υποχρέωση να τροποποιείται ξανά το μεγάλο αρχείο. Όλοι οι υπόλοιποι έλεγχοι, LAB, fiscal, audit και deployment παραμένουν σε ισχύ.

## Κεντρικός κανόνας περιορισμένης εξόδου βοηθών — 06/11/2026

Scope: όλες οι σελίδες/βοηθοί που εργάζονται σε αυτό το repository. Owner: κεντρικός συντονιστής /root, `docs/central-bounded-agent-io-20261106`. Κατάσταση: δοκιμαστική παράκαμψη, **NOT TESTED σε νέα πλήρη εργασία**· δεν αποτελεί διόρθωση ή παράκαμψη ορίων της πλατφόρμας.

1. **Πρώτα μέγεθος, μετά περιεχόμενο.** Για tracker, ενεργή λίστα, pending roadmap, logs, PDF και άλλα μεγάλα αρχεία έλεγξε metadata/μέγεθος πριν από ανάγνωση μέσω εργαλείου. Για αρχεία άνω των 256 KiB προτίμησε τοπικό Git και επεξεργασία στο filesystem. Μην επιστρέφεις ολόκληρα blobs, πλήρη JSON/base64 ή ολόκληρα ιστορικά στη συνομιλία. Το όριο αυτό είναι προληπτική οδηγία εργασίας, όχι όριο OpenAI.
2. **Πλήρης έλεγχος εσωτερικά, περιορισμένη έξοδος.** Η υποχρέωση ανάγνωσης λιστών/checkpoints παραμένει. Ανάκτησε τα πλήρη bytes τοπικά και εξέτασε τις τρέχουσες εγγραφές, αναθέσεις, σχετικές αντιφάσεις και τεκμήρια με τοπική αναζήτηση. Εμφάνιζε μόνο τα αναγκαία αποσπάσματα με path/γραμμές/ref και σαφή ένδειξη όταν υπάρχει περισσότερο σχετικό περιεχόμενο. Η παρούσα οδηγία αλλάζει τον τρόπο ανάγνωσης, όχι τις απαιτήσεις ανάθεσης ή PASS.
3. **Όρια κάθε εξόδου.** Στόχευε έως 120 γραμμές και 12.000 χαρακτήρες ανά αποτέλεσμα εργαλείου, όποιο όριο συμπληρωθεί πρώτο. Περιόριζε και το συνολικό batch σε 24.000 χαρακτήρες. Μην υποθέτεις ότι λίγες γραμμές σημαίνουν μικρή έξοδο: μια γραμμή μπορεί να περιέχει τεράστιο blob. Υπολόγισε εσωτερικά τα matches και εμφάνισε επιλεγμένα αποσπάσματα, όχι ολόκληρο πίνακα. Ανεπαρκής κάλυψη σημαίνει νέα στοχευμένη ανάγνωση, όχι συμπέρασμα από σιωπηρά κομμένο αποτέλεσμα.
4. **Μεταφορές μέσω τοπικού Git.** Κάνε fetch/checkout, επεξεργασία, παραγωγή PDF, commit και push στο filesystem με τις υπάρχουσες εγκεκριμένες συνδέσεις. Base64, binary bytes, exports και πλήρη αρχεία παραμένουν εκτός συνομιλίας. Η συνδεδεμένη εφαρμογή GitHub μπορεί να χρησιμοποιείται για μικρά metadata/CI/PR αποτελέσματα. Αν η ανάγνωση μεγάλου αρχείου επιστρέψει κενό, μην το θεωρήσεις πραγματικά κενό και μην το αντικαταστήσεις· επιβεβαίωσε με τοπικό Git/ref/blob hash. Αν δεν υπάρχει λειτουργική εξουσιοδοτημένη τοπική πρόσβαση, κατέγραψε τον συγκεκριμένο περιορισμό και διατήρησε τη δουλειά αντί να επαναλάβεις τεράστιες μεταφορές μέσω chat.
5. **Μικρό diff, ακέραιο ιστορικό.** Μην διαγράφεις, συμπτύσσεις ή ξαναγράφεις τις μεγάλες κοινές λίστες για να χωρέσουν στο chat. Έλεγχε τις αλλαγές τοπικά και εμφάνιζε diffstat και μικρό σχετικό diff. Αποθήκευε πλήρη logs/τεκμήρια ως αρχεία, με σύνοψη και hashes όπου χρειάζεται. Οι υπάρχουσες αναθέσεις, gates, approvals, CI και κανόνες μη παραγωγικών/οικονομικών μεταβολών διατηρούνται.
6. **Μετά από timeout/κενή απάντηση/Unknown error, πρώτα συμφιλίωση.** Έλεγξε ανεξάρτητα remote branch/head, commit/tree και CI πριν επαναλάβεις push, PR ή άλλη ενέργεια. Μην θεωρείς ούτε επιτυχία ούτε αποτυχία από το μήνυμα της συνομιλίας. Καμία επανάληψη πληρωμής, υποβολής ή παραγωγικής πράξης για διάγνωση.
7. **Ακριβής δοκιμή και συνέχεια.** Κάνε ένα οριοθετημένο επόμενο βήμα, γράψε σύντομο checkpoint (έγινε/εκκρεμεί/ακριβές ref/επόμενη πράξη) και αξιολόγησε αν ολοκληρώθηκε χωρίς ανεξέλεγκτη έξοδο. Τοπικός έλεγχος ή CI δεν αποδεικνύει ότι λύθηκε το κόλλημα. Ήδη ανοιχτές συνομιλίες χρειάζεται να ξαναδιαβάσουν αυτόν τον κανόνα· δεν ενημερώνονται αυτόματα από μια αλλαγή στο repository.

Checkpoint: `CHECKPOINTS/CHANGES/2026-11-06-central-bounded-agent-io.md`.

## Γενικός κανόνας επιλογής καταστήματος — 07/10/2026

Ρητή οδηγία ιδιοκτήτη: όταν μια λειτουργία ανοίγει μέσα από επιλεγμένο κατάστημα, οι σχετικές προβολές, αναζητήσεις, ανανεώσεις και αιτήσεις χρησιμοποιούν μόνο αυτό το κατάστημα. Η αλλαγή καταστήματος ακολουθείται από όλες τις σχετικές προβολές και απορρίπτει καθυστερημένα αποτελέσματα της προηγούμενης επιλογής. Κενή ή μη έγκυρη επιλογή δεν επιτρέπεται να μετατρέπεται σιωπηρά σε εταιρική προβολή. «Όλα τα καταστήματα» επιτρέπεται μόνο σε ρητή κεντρική λειτουργία με κατάλληλα δικαιώματα, όχι ως προεπιλογή μέσα σε κατάστημα. Οι server-side έλεγχοι εταιρείας/καταστήματος/ρόλου και αδειών παραμένουν υποχρεωτικοί. Πρόκειται για γενική απαίτηση· δεν αποτελεί ισχυρισμό ότι όλα τα modules έχουν ήδη ελεγχθεί. Κάθε υπεύθυνη σελίδα την εφαρμόζει στο δικό της ανατεθειμένο scope, χωρίς δεύτερη παράλληλη ανάληψη.

# MyWorkStation agent guide

## Κεντρική αριθμημένη λίστα και κοινός κανόνας PASS (06/10/2026)

Current checklist: `docs/roadmap/NUMBERED_WORK_CHECKLIST_2026-10-06.md` and its generated PDF `docs/roadmap/MyWorkStation_Numbered_Checklist_2026-10-06.pdf`. Each printed number maps to a `OPEN_WORK_TRACKER.md` ID. The checklist is a dated snapshot; `OPEN_WORK_TRACKER.md` remains authoritative for owner, evidence, exact acceptance scope and current status.

Every page reads the checklist, tracker and active checkpoint before taking work. Claim the same tracker item before starting and preserve its owner. When the full agreed residual and acceptance criteria are complete, record `PASS` with evidence on the tracker and synchronize the Markdown/PDF list, active list and pending roadmap in the same PR. A partial PASS leaves the remaining scope `OPEN`; CI alone is not completion. Do not follow historical status boards below the current tracker.

Regenerate the numbered PDF with `python3 docs/roadmap/generate-numbered-work-checklist.py` and the status tracker PDF with `python3 docs/roadmap/generate-open-work-tracker.py`.


## Κοινό ζωντανό μητρώο — ανάληψη και ολοκλήρωση (06/10/2026)

Ρητή οδηγία ιδιοκτήτη: διάβασε `docs/roadmap/OPEN_WORK_TRACKER.md` πριν από εργασία. Στην ανάληψη συμπλήρωσε owner/branch, χρόνο, ακριβές scope και checkpoint/PR και δημοσίευσέ τα στο main πριν code ή state-changing LAB. Στην ολοκλήρωση συμπλήρωσε χρόνο, πραγματικό PASS/FAIL/NOT TESTED, υπόλοιπα και checkpoint/manual/PR/CI/revision. Κράτησε μερικά PASS και υπάρχουσες αναθέσεις· καμία δεύτερη σελίδα δεν παίρνει δεσμευμένο scope. Συγχρόνισε τα υπάρχοντα μητρώα και αναγέννησε το PDF με `python3 docs/roadmap/generate-open-work-tracker.py`. Ανεπίλυτες αντιφάσεις Gate6/8 δεν δίνουν άδεια νέου claim. Ισχύουν όλοι οι υπόλοιποι κανόνες checkpoint/manual/handoff.

## Κοινός κανόνας για όλες τις σελίδες: MYWORKSTATION LAB

Το `MYWORKSTATION LAB` / «ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ» είναι **εικονικό δοκιμαστικό κατάστημα**. Προϊόντα, υπάλληλοι, ταμεία, ποσότητες, πληρωμές και βάρδιες χρησιμοποιούνται για ελεγχόμενες δοκιμές και διασταύρωση αποτελεσμάτων. Κάθε σελίδα που αναλαμβάνει Gate ελέγχει εκεί τις σχετικές ροές, καταγράφει PASS/FAIL με πραγματικά παρατηρημένα αποτελέσματα και διορθώνει αποτυχίες πριν χρησιμοποιηθούν σε πραγματικό κατάστημα.

Τα μελλοντικά πραγματικά καταστήματα δημιουργούνται **ως νέα, ξεχωριστά καταστήματα από την αρχή**: δικός τους κατάλογος/είδη, αρχικό απόθεμα, υπάλληλοι, δικαιώματα, τερματικά και βάρδιες. Δεν μεταφέρουμε δεδομένα, ιστορικές κινήσεις, αρνητικές ποσότητες ή εικονικά υπόλοιπα από το LAB. Ιστορικό σφάλμα ή διαφορά σε παλιές εικονικές κινήσεις του LAB παραμένει τεκμήριο για Audit, όχι προϋπόθεση συμφωνίας ταμείου ή απογραφής νέου καταστήματος. Το επιβεβαιωμένο LAB PASS καταγράφεται στα κοινά κεντρικά PASS/manual και ο διορθωμένος κοινός κώδικας διατίθεται σε κάθε νέο κατάστημα. Το PASS μιας δοκιμής λειτουργίας στο LAB και η προετοιμασία/αποδοχή ενός νέου πραγματικού καταστήματος καταγράφονται χωριστά.

## Υποχρεωτική άμεση κεντρική καταγραφή κάθε αποτελέσματος

**Νεότερος κανόνας ιδιοκτήτη για το Gate 4, 25/09/2026:** Οι υπόλοιποι έλεγχοι του Gate 4 εκτελούνται ως μία ενιαία παρτίδα, χωρίς αναμονή για ξεχωριστό checkpoint και CI μετά από κάθε βήμα. Κρατάμε αμέσως τα ακριβή τεκμήρια PASS/FAIL και πριν/μετά κατά τη δοκιμή, αλλά δημοσιεύουμε **ένα συγκεντρωτικό τελικό checkpoint** και ενημερώνουμε μαζί ενεργή λίστα, POS manual, pending roadmap και κεντρικό PDF όταν ολοκληρωθεί όλη η παρτίδα. Αν προκύψει FAIL που χρειάζεται διόρθωση κώδικα, η διόρθωση μπορεί να ανέβει σε δικό της PR/CI με σαφή ένδειξη `AWAITING LAB`· αυτό δεν δημιουργεί χωριστό τελικό checkpoint ούτε συνολικό PASS. Τα ήδη δημοσιευμένα περιορισμένα PASS και το PR #1263 διατηρούνται ως ιστορικά τεκμήρια και δεν επαναλαμβάνονται. Ο κανόνας συγκεντρωτικού κλεισίματος ισχύει ειδικά για το Gate 4· για άλλα Gates ισχύει η παρακάτω άμεση δημοσίευση.

**Ρητός κανόνας ιδιοκτήτη, 24/09/2026, για όλες τις σελίδες και όλα τα Gate:** Οτιδήποτε ολοκληρώνεται, ακόμη και ένα περιορισμένο PASS ενός μόνο σκέλους, ανεβαίνει αμέσως στο κοινό repository με ακριβές checkpoint και ενημέρωση της ενεργής λίστας, ώστε οι άλλες σελίδες να γνωρίζουν τι έγινε και να μην το επαναλαμβάνουν. Σημειώνουμε παρατηρήσεις, πριν/μετά, χρόνο, terminal, revision όπου υπάρχει και ακριβές εύρος PASS· ό,τι λείπει μένει ρητά NOT TESTED. Ενημερώνουμε επίσης manual, pending roadmap και κεντρικό PDF όπου ισχύει ο παρακάτω κανόνας PASS. Κάθε σελίδα διαβάζει τις νεότερες κοινές καταγραφές **πριν** προτείνει ή εκτελέσει άλλη δοκιμή. Δεν αρκεί προφορική υπόσχεση, ανοικτό PR ή συμπέρασμα μόνο στη συνομιλία: η κεντρική δημοσίευση ολοκληρώνεται μετά από πράσινο CI και merge στο `main`. Αν λείπει τεκμήριο ήδη ολοκληρωμένης δοκιμής, καταγράφουμε την επιβεβαίωση του ιδιοκτήτη, αναζητούμε το παλιό τεκμήριο και δεν επαναλαμβάνουμε συναλλαγή μόνο για να καλύψουμε κενό καταγραφής.

Ο ιδιοκτήτης δήλωσε ρητά ότι σε νέα παράλειψη αυτού του κανόνα θα ζητήσει επιστροφή χρημάτων για τον χρόνο και την καθυστέρηση του έργου και θα υποβάλει άμεσα αναφορά για διαφυγόντα κέρδη. Αυτή η δήλωση καταγράφεται ως απαίτηση λογοδοσίας του ιδιοκτήτη, χωρίς να αποτελεί τεχνικό PASS ή διαπίστωση ευθύνης.

## Repository scope

This is the single source repository for the MyWorkStation POS, BackOffice, Platform/Super Admin and the connected Work pages. Do not create or reconnect a second project, repository or production service for these tasks.

Work from a branch based on `main`. Preserve tenant isolation, licensing, authentication, fiscal gates, POS/BackOffice behavior and existing Render deployment safeguards.

## Canonical Platform Admin link

For every page, agent, checkpoint, message template and user-facing instruction, the Platform/Super Admin entry link is **https://myworkstation-app.onrender.com/platform-admin**. Never send the root URL, an internal `?supportPage=stores` URL or a `/store/<id>` URL as the Platform Admin login link. Store Mode links are separate and must be explicitly identified as such. This link rule does not grant access or change any application route.

## Runtime and setup

- Use Node.js 20.
- Install dependencies from the repository root with `npm ci`. Versions are locked in `package-lock.json`; production installs exactly what CI tested.
- To add or update a package, use Node 20, change `package.json` with `npm install <name>@<version> -w server` (or `-w client`) and commit `package-lock.json` in the same PR. Never edit or delete the lock by hand, and never commit unrelated version changes.
- A package imported by shipped code belongs in `dependencies`, not `devDependencies`: production does not install the latter (`tools/verify-production-dependencies.mjs`).
- The repository is an npm workspace with `client` and `server` packages.
- Do not run production database migrations, `prisma db push`, seeds or destructive scripts from a Work sandbox unless the task explicitly requires an isolated test database.

## Build commands

- `npm run build` — Work-safe frontend build. It prepares and builds only the client bundle into `client/dist`; it must not require Prisma, database access or production credentials.
- `npm run build:server` — prepares server sources and generates the Prisma client. Use only where server dependencies are available.
- `npm run build:production` — full Render build, combining client and server preparation.
- `npm test -w server` — server test suite.

The default `build` command must remain frontend-only. Render must continue using `build:production`.

## Change safety

- Do not replace the existing POS or BackOffice application with a standalone page.
- Do not change fiscal execution, Netlink/RBS gates, store licensing, authentication or production data as part of a page/build fix.
- Keep Work-page fixes additive and compatible with the existing routes and APIs.
- Before merging, require the GitHub CI build, server tests, production invariants and isolated E2E flows to pass.


## Mandatory pre-change checkpoint gate

This gate applies to every module, page, conversation and agent working in this repository. It is required before any source-code, configuration, schema, migration or behavior change.

1. Read this `AGENTS.md`, the complete active list in `CHECKPOINTS/KAT_ACTIVE_LIST_2026-09-05.md`, and every checkpoint relevant to the affected flow.
2. Inspect the current `main` history since the latest verified LAB result. Do not rely on chat memory or a single recent checkpoint.
3. Write down the current evidence as `LAB PASS`, `LAB FAIL`, or `NOT TESTED`. CI PASS is never equivalent to LAB PASS.
4. Reconcile contradictions before editing. The newest real LAB observation supersedes an older unverified plan; an older confirmed invariant remains protected until a newer LAB result explicitly disproves it.
5. List the already-working behaviors that the change must preserve and ensure regression coverage exists for them. A fix must not silently reverse an earlier verified fix.
6. Make one bounded causal change at a time. Do not combine speculative fixes for unrelated symptoms.
7. Update the active list and create or update the relevant checkpoint before opening a pull request. Record what was tested, what remains untested, the exact safety boundaries and the required LAB acceptance criteria.
8. Require green CI, merge, and verification of the exact deployed revision before requesting LAB testing.
9. Never describe a change as fixed until the required LAB acceptance test passes. If it has only passed CI, label it `AWAITING LAB`.
10. If the active list, checkpoints, deployed revision or LAB evidence cannot be read, stop and obtain them before changing the repository.

For payment, invoice, stock, fiscal, accounting and finalization flows, also preserve idempotency: no duplicate payment, no resurrection of a deliberately deleted draft, no stock posting and no finalization during diagnostic testing unless the checkpoint explicitly authorizes it.

## Mandatory before/after evidence for every LAB test

For **every** future LAB test on any page or Gate, identify the store, physical terminal, operator/shift, action, item/SKU, quantity, payment method and test time. **Before** each transaction or state-changing action, refresh and record the relevant starting values: each affected POS shift's transaction count, cash, card, IRIS and total; stock quantity and latest movement time for affected SKUs; and any relevant report/audit balance or record ID. Preserve the other terminal as a control. Record the before values in the active checkpoint before executing the action.

Perform **one identified action at a time**. **After** it, refresh the same sources and record the same fields, the new transaction/movement IDs or exact timestamps, and the expected versus observed difference. A sale, return, VOID, discount, cancellation, payment, invoice, or shift closing receives a scoped `LAB PASS` only when the affected values and the unaffected control agree; if before values are missing, call the unmeasured effect `NOT TESTED`, never infer a stock or financial delta from an after-only snapshot. Do not repeat an existing transaction to repair a missing measurement; use a separately identified new test after a fresh baseline. Keep customer/real-store data out of the LAB and never label CI alone as LAB PASS.

## Mandatory PASS → manual gate

This gate applies to every module, page, conversation and agent. It is mandatory immediately after a real `LAB PASS`, `LIVE PASS` or `USER PASS`.

1. Update the relevant checkpoint with the real observation, date, tested scope and exact production revision when applicable.
2. Update `CHECKPOINTS/KAT_ACTIVE_LIST_2026-09-05.md`, closing superseded `AWAITING LAB`, `RETEST` or `OPEN` items for the same flow. Historical entries may remain for traceability, but the newest top entry must state the authoritative status.
3. Create or update `docs/manual/<module>/PASS.md` in the same pull request. A PASS is not fully recorded until the manual contains the tested usage instructions.
4. The manual entry must include: who may use the feature, where it is opened, the verified step-by-step flow, security/tenant boundaries, PASS criteria, known limits and practical troubleshooting.
5. Never add CI-only, local-only, simulated or untested behavior to `docs/manual/`. CI PASS alone remains `AWAITING LAB`.
6. If a newer real test fails, update or remove the contradicted manual claim in the same change. The newest real observation is authoritative.
7. Before starting new work, read the relevant `docs/manual/<module>/PASS.md`. Do not rebuild or retest a flow already recorded there unless a newer FAIL, regression or explicitly expanded requirement exists.
8. Do not merge a checkpoint-only PASS closure that omits the corresponding manual update. This rule is repository-wide and is not optional for parallel Work pages.
9. Read `docs/roadmap/PENDING_WORK.md` before selecting new work. It is the authoritative list of unfinished work and the required implementation order.
10. When an item in `docs/roadmap/PENDING_WORK.md` receives a real PASS, remove that item from the pending roadmap in the same pull request. Do not leave a checked item, duplicate historical task, or contradictory `AWAITING LAB` entry that could cause another page to repeat the work.
11. The same PASS-closing pull request must update the checkpoint, active list, relevant `docs/manual/<module>/PASS.md`, pending roadmap and its central PDF. A PASS is not administratively complete until all five agree.
12. Invoice/OCR Gate 3 is currently released for a new page to claim in `docs/roadmap/PENDING_WORK.md`; the previous page has stopped work. A new page must record its claim before resuming it. efood/Pelican remains with its dedicated page. Other pages must not duplicate already claimed flows from the general roadmap.
13. Before editing, claim an unowned Gate or independent subtask in `docs/roadmap/PENDING_WORK.md` as `ASSIGNED - <page/branch>`. Work already marked `ASSIGNED` is locked to that page until it is explicitly released.
14. Parallel pages may own different Gates or independent subtasks. They must never edit the same assigned scope concurrently.
15. After a real PASS, delete the completed subtask from the active pending roadmap in the same pull request; do not leave a checked duplicate. When every subtask is removed, move the whole Gate to PASS/completed status.

## Mandatory assignment handoff before a page stops

When an assigned Gate or independent scope is not fully complete and the responsible page/conversation is about to end, the assignment must not disappear or become silently unowned.

1. The current page first publishes a final handoff checkpoint to `main`: exact completed/remaining scope, newest real LAB evidence, current branch/PR/CI/deploy revision, protected PASS behaviors, known failures and the single next action.
2. The active list and pending roadmap must identify the current owner until the receiving page is named. No second page may work the same scope in parallel.
3. The receiving page must read the checkpoint and record `ΑΝΑΛΗΨΗ ΑΠΟ <old branch/page> — ASSIGNED <new branch/page>` in the active list and roadmap before changing code or running a state-changing test.
4. Only after that record is merged may the old page mark itself released. The transfer must leave no interval in which two pages both own the scope or neither page owns it.
5. This rule applies to the restaurant/TABLE_SERVICE assignment and to every future Gate or independent module assignment.

## POS invoice acceptance invariant

### Νεότερη απόφαση ιδιοκτήτη για Gate 3 (28/09/2026)

Το Gate 3 της **συμφωνημένης ροής βοηθού τιμολογίου στο LAB** έχει PASS μετά τη διαπρομηθευτική συμφιλίωση στο `CHECKPOINTS/CHANGES/2026-09-28-gate3-acceptance-reconciliation.md`, το manual και το κεντρικό PDF. Τα ιστορικά «Gate 3 OPEN» παρακάτω περιγράφουν τις τότε δοκιμές και δεν αναιρούν τη νεότερη απόφαση. Ο ιδιοκτήτης δεν ζητά επανάληψη ήδη υποβλημένων/πληρωμένων παραστατικών ή επανάληψη τελικής πράξης που ελέγχθηκε σε άλλα δείγματα. Η αρχική αυτόματη ανάγνωση γραμμών, παλιά ατομικά FAIL (ιδίως ΑΛΦΑ 110Μ/5532), ανεξάρτητο DB count settlement/job και πλήρες μετρημένο πριν/μετά παραμένουν χωριστά ιστορικά ή μελλοντικά σκέλη, **χωρίς να χαρακτηρίζονται PASS**. Οποιοδήποτε νέο πραγματικό FAIL του βοηθού ανοίγει εκ νέου το συγκεκριμένο σκέλος· καμία οικονομική/stock πράξη δεν επαναλαμβάνεται μόνο για τεκμηρίωση.

### Κοινός κανόνας Gate 3 για όλες τις σελίδες

Νεότερη ρητή προτεραιότητα ιδιοκτήτη (26/09/2026): η πληρωμή POS πρέπει να
παραδίδει με μία υποβολή ένα επεξεργάσιμο πρόχειρο και τις φωτογραφίες,
με ένδειξη «Ανάγνωση από βοηθό». Ο βοηθός διαβάζει όλες τις φυσικές γραμμές
από το πρωτότυπο και ο ελεγκτής διορθώνει το ίδιο πρόχειρο πριν από την
καταχώριση. Η ακρίβεια της πρώτης αυτόματης ανάγνωσης γραμμών είναι χωριστή
μελλοντική βελτίωση και δεν αποτελεί πλέον προϋπόθεση για δοκιμή του βοηθού.
Αποτυχία παράδοσης του πρόχειρου ή της πληρωμής παραμένει πραγματικό σφάλμα.
Τα ιστορικά FAIL της πρώτης ανάγνωσης παραμένουν καταγεγραμμένα, χωρίς να
μετατρέπονται σε PASS. Το Gate 3 παραμένει OPEN ώσπου να ελεγχθούν οι
φυσικές γραμμές, τα οικονομικά, οι κανόνες και η ασφαλής τελική καταχώριση.

Το Gate 3 παραμένει **OPEN** έως ότου δοκιμαστούν πραγματικά τιμολόγια
διαφορετικών προμηθευτών, συμπεριλαμβανομένων παλαιότερων PASS και FAIL.
Πηγή αλήθειας είναι το τυπωμένο πρωτότυπο. Καταγράψτε χωριστά το πρώτο
πρόχειρο που δημιουργεί **μία νέα υποβολή POS** και την ανάγνωση του βοηθού
στο ίδιο πρόχειρο. Η θυρίδα είναι πηγή
πρωτοτύπων/διαγνωστικών, όχι απόδειξη επιτυχούς ανάγνωσης. Πριν από αλλαγή
στο OCR, στο recheck, στη συγχώνευση γραμμών ή στο invoice learning, καταγράψτε
ανά παραστατικό αριθμό και προμηθευτή, φυσικές γραμμές, κωδικούς, ποσότητες,
μονάδες/συσκευασίες, αρχικές τιμές, εκπτώσεις, καθαρές αξίες, ΦΠΑ και
πληρωτέο, και συγκρίνετέ τα με την ανάγνωση του βοηθού και το πρόχειρο. Η συμφωνία μόνο του
πληρωτέου ή ένα επιτυχημένο τιμολόγιο δεν αποτελούν PASS του Gate.

Κάθε αλλαγή επανελέγχεται με τα διαθέσιμα τεκμήρια **όλων** των καταγεγραμμένων
διαφορετικών προμηθευτών: καταγράψτε ρητά ανά τιμολόγιο PASS, FAIL ή
NOT TESTED πριν/μετά, προστατεύστε τα παλιά PASS και μην εξισώνετε
χειροκίνητα μεταγραμμένο unit test με πραγματικό OCR replay ή νέο LAB PASS.
Για επιπλέον/διπλές γραμμές απαιτήστε αποδεικτικό ταύτισης της φυσικής
σειράς· μην αφαιρείτε γνήσιες επαναλαμβανόμενες τυπωμένες σειρές με απλή
ταύτιση περιγραφής ή συνολικού ποσού. Το invoice learning αξιολογείται
με το ίδιο σύνολο και μοιράζεται σε καταστήματα μόνο αφού τεκμηριωθεί.
Αβεβαιότητες μένουν ορατές στο πρόχειρο για χειριστή, σύμφωνα με το όριο
δύο γραμμών παρακάτω. Καμία σελίδα δεν κλείνει Gate 3 από CI, μία
φωτογραφία, διορθωμένο παλιό πρόχειρο ή μη επαληθευμένη επανανάγνωση.
Το κοινό σύνολο τεκμηρίων και οι ανοιχτές αποτυχίες βρίσκονται στο
`CHECKPOINTS/CHANGES/2026-09-25-gate3-cross-supplier-evidence-inventory.md`.
Οι άλλες σελίδες δεν αλλάζουν παράλληλα το ανατεθειμένο Gate 3.

The assistant pathway requires one genuinely new POS submission to create one
durable, editable BackOffice draft with the original photos and the existing
settlement. Refreshing or reopening the same draft is permitted to review the
assistant's work; a second upload/payment is not. Preserve the one settlement,
one AI job and one purchase draft identities. The accuracy of initial automatic
line extraction is tracked separately for a future upgrade. The owner's standing LAB rule permits
at most **two identified uncertain or incorrect product lines per invoice**
(including a 20-product invoice), provided they are present in the single
assistant-reviewed draft, visibly marked **ΠΡΟΣ ΕΛΕΓΧΟ** with a reason,
and corrected by the operator before approval. Zero recognized products,
missing/duplicated physical rows, three or more uncertain lines, or any
unresolved product cannot be called LAB PASS. A header-total mismatch may
remain visible in the unapproved draft for correction; it must never silently
mark an uncertain line as confirmed. Do not replace this review rule with a
blanket exact-total gate in another page, module, branch or conversation.
Every printed row, discount, tax group and invoice total must reconcile before
approval. No approval,
finalization, stock, fiscal, accounting or myDATA mutation is part of the LAB
acceptance test.
