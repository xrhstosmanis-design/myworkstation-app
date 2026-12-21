#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: διόρθωση τρόπου πληρωμής (τράπεζα/κάρτα → μετρητά βάρδιας)."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate

F = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", F + "DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("DVB", F + "DejaVuSans-Bold.ttf"))
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Diorthosi_Tropou_Pliromis_2026-12-21.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Όταν μια πληρωμή προμηθευτή ή ένα έξοδο <b>δόθηκε μετρητά από το ταμείο</b>, αλλά στο POS επιλέχθηκε κατά λάθος "
                  "«Τραπεζική μεταφορά» ή «Εταιρική κάρτα», η πληρωμή δεν αφαιρείται από τη βάρδια και το ταμείο βγαίνει μείον. "
                  "Η διόρθωση μεταφέρει την <b>ίδια</b> πληρωμή στη βάρδια από την οποία βγήκαν τα χρήματα. "
                  "Ποσό, τιμολόγιο και τελάρα μένουν ίδια. <b>Δεν γίνεται δεύτερη πληρωμή.</b>"]),
    ("Ποιοι το χρησιμοποιούν", ["<b>Ιδιοκτήτης, διαχειριστής ή υπεύθυνος</b>. Ο χειριστής του POS δεν βλέπει αυτή τη λειτουργία.",
                  "Σε <b>κλειστή</b> βάρδια τη διόρθωση κάνει μόνο ο <b>ιδιοκτήτης</b> (ή ο διαχειριστής)."]),
    ("Πού βρίσκεται", ["BackOffice → κατάστημα → <b>Πληρωμές</b> → κουμπί <b>«Διόρθωση τρόπου πληρωμής»</b>. "
                       "Ο ιδιοκτήτης μπορεί να το ζητήσει και από το Claude, όταν η σύνδεση με το MyWorkStation είναι ενεργή."]),
]
steps = ["Πατήστε «Διόρθωση τρόπου πληρωμής». Εμφανίζονται οι πληρωμές τράπεζας/κάρτας των τελευταίων 14 ημερών που δεν ανήκουν σε βάρδια.",
         "Στη σωστή πληρωμή πατήστε «Δόθηκαν μετρητά».",
         "Διαλέξτε τη βάρδια από την οποία βγήκαν τα χρήματα. Εμφανίζονται μόνο βάρδιες που ήταν ανοιχτές τη στιγμή της πληρωμής.",
         "Γράψτε αιτιολογία (π.χ. «δόθηκαν μετρητά από το συρτάρι») και πατήστε «Διόρθωση σε μετρητά βάρδιας». Επιβεβαιώστε στο μήνυμα.",
         "Η αλλαγή αποθηκεύεται αμέσως και καταγράφεται στο ιστορικό με το όνομά σας."]
notes = ["<b>Μην περνάτε νέα πληρωμή μετρητών</b> για τιμολόγιο που φαίνεται ήδη πληρωμένο: θα πληρωθεί δύο φορές. Χρησιμοποιήστε αυτή τη διόρθωση.",
         "Σε ανοιχτή βάρδια, τα αναμενόμενα μετρητά μειώνονται αμέσως κατά το ποσό.",
         "Σε κλειστή βάρδια ξαναϋπολογίζονται τα αναμενόμενα μετρητά και η διαφορά κλεισίματος. Τα μετρημένα μετρητά και το άνοιγμα της επόμενης βάρδιας δεν αλλάζουν.",
         "Δεν διορθώνεται πληρωμή που έχει επιβεβαιωθεί από την τράπεζα, που ανήκει σε εκκαθάριση προμηθευτή ή που έχει ακυρωθεί.",
         "Αν δεν δείτε το κουμπί, πατήστε Ανανέωση στη σελίδα."]

story = [Paragraph("Διόρθωση τρόπου πληρωμής: τράπεζα/κάρτα → μετρητά βάρδιας", title),
         Paragraph("21/12/2026 · Κεντρική λειτουργία για όλα τα καταστήματα (BackOffice και Claude).", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("Πληρωμή προμηθευτή 230,00 € γράφτηκε ως «Τραπεζική μεταφορά», ενώ δόθηκαν μετρητά, και η βάρδια έκλεισε με διαφορά −229,54 €. "
                       "Μετά τη διόρθωση η πληρωμή φαίνεται ως «Μετρητά βάρδιας». Τα αναμενόμενα μετρητά της βάρδιας μειώθηκαν κατά 230 € και η διαφορά έγινε +0,46 €.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Διόρθωση τρόπου πληρωμής", author="MyWorkStation").build(story)
print(OUT)
