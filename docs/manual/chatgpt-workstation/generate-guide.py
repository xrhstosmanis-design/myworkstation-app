from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, KeepTogether
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.pagesizes import A4

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / 'MyWorkStation_ChatGPT_Odigies_2026-12-14.pdf'
FILES_VERIFIED = True
OWNER_VERIFIED = True
pdfmetrics.registerFont(TTFont('Greek', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('GreekBold', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'))
pdfmetrics.registerFontFamily('Greek', normal='Greek', bold='GreekBold')
body = ParagraphStyle('body', fontName='Greek', fontSize=10.4, leading=15, textColor=HexColor('#23343D'), spaceAfter=6)
heading = ParagraphStyle('heading', parent=body, fontName='GreekBold', fontSize=12, leading=17, spaceBefore=10, spaceAfter=6)
title = ParagraphStyle('title', parent=heading, fontSize=21, leading=27, textColor=HexColor('#15586D'))
muted = ParagraphStyle('muted', parent=body, fontSize=9, leading=13, textColor=HexColor('#526670'))
story = []
def p(text, style=body):
    story.append(Paragraph(text, style))

p('MyWorkStation στο ChatGPT', title)
p('Οδηγίες σύνδεσης μόνο για ανάγνωση | 14/12/2026', muted)
p('Τι μπορείς να ζητήσεις', heading)
p('Συνολικές πωλήσεις και σύγκριση μηνών, πωλήσεις ειδών με εφαρμοσμένη προσφορά, καταχωρισμένες μεταφορές μετρητών και αναφορά ελέγχου ταμείων. Τα στοιχεία προέρχονται από το MyWorkStation και αφορούν τα εξουσιοδοτημένα καταστήματα.')
p('Πώς συνδέεσαι', heading)
steps = [
    '1. Στο ChatGPT άνοιξε την εφαρμογή <b>MyWorkStation</b> και επίλεξε <b>Connect / Reconnect</b> όταν ζητηθεί.',
    '2. Συνδέσου στον δικό σου λογαριασμό MyWorkStation. Για Super Admin χρησιμοποίησε την κανονική είσοδο <b>https://myworkstation-app.onrender.com/platform-admin</b> και το 2FA.',
    '3. Στη σελίδα σύνδεσης επίλεξε <b>Έλεγχος λογαριασμού</b>. Βεβαιώσου ότι εμφανίζεται ο δικός σου λογαριασμός.',
    '4. Διάβασε τη διάρκεια και την πρόσβαση και επίλεξε <b>Επιτρέπω ανάγνωση πραγματικών στοιχείων</b>. Επέστρεψε στο ChatGPT.',
    '5. Γράψε το πραγματικό όνομα του καταστήματος, τις ημερομηνίες και τι θέλεις να εμφανιστεί. Κωδικούς και 2FA συμπληρώνεις μόνο στην ασφαλή είσοδο, ποτέ στο μήνυμα.',
]
if OWNER_VERIFIED:
    steps = [
        '1. Στο ChatGPT άνοιξε την εφαρμογή <b>MyWorkStation</b> και επίλεξε <b>Connect another account</b> για δεύτερο λογαριασμό ή <b>Reconnect</b> για τον ήδη συνδεδεμένο.',
        '2. Στη σελίδα σύνδεσης πάτησε <b>Σύνδεση με λογαριασμό Ιδιοκτήτη</b>. Συμπλήρωσε email και κωδικό μόνο στην ασφαλή φόρμα και πάτησε <b>Σύνδεση Ιδιοκτήτη</b>.',
        '3. Επίλεξε την <b>Εταιρεία</b> που θέλεις. Πάτησε <b>Έλεγχος λογαριασμού</b> και βεβαιώσου ότι εμφανίζεται το δικό σου όνομα και η πρόσβαση Ιδιοκτήτη.',
        '4. Διάβασε τη διάρκεια και την πρόσβαση. Πάτησε <b>Επιτρέπω ανάγνωση πραγματικών στοιχείων</b> και επέστρεψε στο ChatGPT.',
        '5. Γράψε το πραγματικό όνομα του καταστήματος, τις ημερομηνίες και τι θέλεις να εμφανιστεί. Για άλλη εταιρεία χρειάζεται αντίστοιχη επιλογή κατά τη σύνδεση.',
    ]
for text in steps: p(text)
p('Παραδείγματα μηνυμάτων', heading)
for text in [
    '«Σύγκρινε τις συνολικές πωλήσεις Οκτωβρίου και Νοεμβρίου 2026 στο κατάστημά μου και δείξε τη διαφορά σε ευρώ και ποσοστό.»',
    '«Δείξε όλες τις μεταφορές μετρητών από 1/10/2026 έως σήμερα για το κατάστημά μου.»',
    '«Δείξε τις πωλήσεις μπύρας με εφαρμοσμένη προσφορά τον Νοέμβριο για το κατάστημά μου.»',
]: p(text, muted)
if FILES_VERIFIED:
    p('Για αρχείο ζήτησε «Βγάλε την ίδια αναφορά σε Excel ή PDF». Αποθήκευσέ το μόλις δημιουργηθεί: οι σύνδεσμοι λήψης είναι προσωρινοί.')
p('Ποιος τη χρησιμοποιεί και τι ισχύει τώρα', heading)
if OWNER_VERIFIED:
    p('Η δοκιμή έχει ελεγχθεί με πραγματικό <b>Ιδιοκτήτη</b> για το εξουσιοδοτημένο κατάστημα Διαδόχου Παύλου, μέσα σε αυτό το ChatGPT, και χωριστά με Super Admin. Η χρήση από χωριστό λογαριασμό ChatGPT άλλου ιδιοκτήτη και τα δικαιώματα Συνεταίρου δεν έχουν ακόμη επαληθευτεί. Η νέα έκδοση υποστηρίζει ανανέωση της πρόσβασης έως τη λήξη της αρχικής συνεδρίας MyWorkStation. Δεν αποτελεί μόνιμη σύνδεση. Η πρώτη επανασύνδεση στη νέα έκδοση χρειάζεται τελική επιβεβαίωση.', muted)
else:
    p('Η συγκεκριμένη δοκιμή έχει ελεγχθεί με τον συνδεδεμένο <b>Super Admin</b>. Η χρήση από πραγματικό Ιδιοκτήτη ή Συνέταιρο και η αποθηκευμένη σύνδεση μεγάλης διάρκειας δεν έχουν ακόμη επαληθευτεί. Η νέα έκδοση υποστηρίζει ανανέωση της πρόσβασης έως τη λήξη της αρχικής συνεδρίας MyWorkStation. Δεν αποτελεί μόνιμη σύνδεση. Η πρώτη επανασύνδεση στη νέα έκδοση χρειάζεται τελική επιβεβαίωση.', muted)
p('Μόνο ανάγνωση: δεν εκτελούνται πληρωμές ή καταχωρίσεις. Ο τζίρος δεν είναι καθαρό κέρδος· για κέρδος απαιτούνται κόστος πωληθέντων και έξοδα. Τα χειρόγραφα χρειάζονται χωριστή εξέταση του πρωτοτύπου. Οι αναφορές είναι διαχειριστικές, όχι φορολογικά παραστατικά.', muted)

def footer(c, doc):
    c.setFont('Greek', 8)
    c.setFillColor(HexColor('#526670'))
    c.drawString(40, 25, 'MyWorkStation | Δοκιμή μόνο ανάγνωσης')
    c.drawRightString(A4[0]-40, 25, str(doc.page))

SimpleDocTemplate(str(OUTPUT), pagesize=A4, topMargin=28, bottomMargin=38, leftMargin=40, rightMargin=40).build(story, onFirstPage=footer, onLaterPages=footer)
print(OUTPUT)
