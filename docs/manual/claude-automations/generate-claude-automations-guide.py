#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: αυτοματισμοί «Σύνδεση με Claude» (26/12/2026)."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Aftomatismoi_Claude_2026-12-26.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=6)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=6, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.2)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

intro = [
    ("Τι κάνει", ["Το MyWorkStation ελέγχει μόνο του τα στοιχεία του καταστήματος και στέλνει <b>email μόνο όταν υπάρχει κάτι που "
                  "χρειάζεται προσοχή</b>. Τα email <b>δεν αλλάζουν τίποτα</b>· αλλαγές γίνονται μόνο από το Claude με το δικό σας «ναι»."]),
    ("Ποιοι τα λαμβάνουν", ["Ο <b>ιδιοκτήτης</b>, οι <b>υπεύθυνοι</b> του καταστήματος και όσοι έχουν δηλωθεί και επιβεβαιωθεί ως παραλήπτες "
                            "αναφορών στο BackOffice. Οι χειριστές του POS δεν κάνουν κάτι διαφορετικό."]),
    ("Πού βρίσκεται", ["Στο email σας. Για λεπτομέρειες ή ενέργεια, ανοίξτε το Claude (claude.ai ή εφαρμογή Claude) συνδεδεμένο με το "
                       "MyWorkStation και γράψτε π.χ. «Δείξε μου τον φύλακα κέρδους της Διαδόχου»."]),
]
autos = [
    "<b>Ασφάλεια ταμείου</b> (κάθε 5 λεπτά, μόνο όταν συμβεί): ακύρωση καλαθιού από 20 €, αφαίρεση είδους από 15 €, μείωση τιμής από 5 €, "
    "επιστροφή από 20 €, κλείσιμο βάρδιας με διαφορά από 10 €, πολλές αφαιρέσεις από τον ίδιο χειριστή σε μία ώρα. Η διόρθωση διπλού barcode "
    "δεν μετράει. Αν υπάρχει κάμερα, γράφει ότι υπάρχει βίντεο.",
    "<b>Φύλακας κέρδους</b> (κάθε πρωί, μόνο για νέα είδη): είδη που ακρίβυναν στο τιμολόγιο, πόσα χάνετε τον μήνα με την τωρινή λιανική "
    "και προτεινόμενη νέα λιανική που κρατά το ίδιο περιθώριο. Τσιγάρα, κάρτες και εισιτήρια (ΦΠΑ 0) δεν μπαίνουν.",
    "<b>Έτοιμα τιμολόγια</b> (08:00 και 16:00, μόνο αν άλλαξε κάτι): ποια πρόχειρα τιμολόγια είναι έτοιμα για καταχώριση και τι ακριβώς "
    "λείπει στα υπόλοιπα: φωτογραφία ή PDF, προμηθευτής, αντιστοίχιση είδους, τεμάχια κιβωτίου, διαφορά συνόλου, πιθανό διπλό τιμολόγιο.",
    "<b>Φθηνότερος προμηθευτής</b> (Δευτέρα 09:00): είδη που αγοράζετε τώρα ακριβότερα από άλλον προμηθευτή ή από τον ίδιο παλιότερα, "
    "με τη διαφορά σε € τον χρόνο.",
    "<b>Παραγγελία της εβδομάδας</b> (Κυριακή 20:00): πρόταση παραγγελίας ανά προμηθευτή από τις πωλήσεις των 4 εβδομάδων και το απόθεμα, "
    "σε κιβώτια της τελευταίας αγοράς.",
]
steps = ["Διαβάστε το email. Κάθε γραμμή γράφει το είδος ή το τιμολόγιο (προμηθευτής, αριθμός, ημερομηνία) και τι χρειάζεται.",
         "Αν συμφωνείτε, ζητήστε από το Claude την ενέργεια, π.χ. «Πέρασε τις νέες τιμές για RED BULL και AMSTEL» ή «Τιμολόγησε τα έτοιμα».",
         "Το Claude δείχνει προεπισκόπηση. Απαντήστε <b>«ναι»</b> μόνο αν είναι σωστή.",
         "Για ειδοποίηση ταμείου, ελέγξτε τις κινήσεις της βάρδιας με τον υπεύθυνο. Η ένδειξη δεν αποδεικνύει λάθος ή κακή πρόθεση."]
notes = ["Πολύ μεγάλη αύξηση κόστους (π.χ. 0,01 → 0,65 €) φαίνεται χωριστά ως «ύποπτη»: συνήθως είναι λάθος συσκευασίας· "
         "ελέγξτε πρώτα το τιμολόγιο.",
         "Για να έρχονται τα email σε υπεύθυνο, πρέπει να έχει επιβεβαιώσει τη διεύθυνσή του στις αναφορές του BackOffice.",
         "Η πρόταση παραγγελίας είναι λιγότερο ακριβής σε είδη με αρνητικό απόθεμα· διορθώστε το απόθεμα με απογραφή."]

story = [Paragraph("Αυτοματισμοί «Σύνδεση με Claude»", title),
         Paragraph("26/12/2026 · Ενεργοί στη Διαδόχου από 25/12/2026. Στα υπόλοιπα καταστήματα με την ενεργοποίηση του module.", sub)]
for head, paras in intro:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Οι πέντε αυτοματισμοί", h))
story += [Paragraph(x, li, bulletText="•") for x in autos]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("Το πρωινό email του Φύλακα κέρδους γράφει: «RED BULL 250ML: κόστος 0,86 → 0,95 €, λιανική 1,60 €, χάνετε ~31 € τον μήνα, "
                       "προτεινόμενη λιανική 1,80 €». Γράφετε στο Claude «Βάλε το RED BULL 250 στα 1,80 € στη Διαδόχου». Απαντάτε «ναι» "
                       "στην προεπισκόπηση και ετοιμάζεται και η νέα ετικέτα ραφιού.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=17*mm, rightMargin=17*mm, topMargin=14*mm, bottomMargin=14*mm,
                  title="Αυτοματισμοί Σύνδεση με Claude", author="MyWorkStation").build(story)
print(OUT)
