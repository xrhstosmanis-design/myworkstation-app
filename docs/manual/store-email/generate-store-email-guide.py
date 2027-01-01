#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: διεύθυνση email καταστήματος και «Email καταστήματος» στο σύστημα (26/12/2026)."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Email_Katastimatos_2026-12-26.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=6)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=6, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.2)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

intro = [
    ("Τι είναι", ["Κάθε κατάστημα έχει δική του διεύθυνση email, π.χ. <b>diadoxou@myworkstation.gr</b>. Ό,τι στέλνουν εκεί οι "
                  "προμηθευτές (καρτέλες πελάτη, τιμολόγια, απαντήσεις) και ένα αντίγραφο από κάθε αναφορά του MyWorkStation "
                  "για το κατάστημα (κλείσιμο ταμείου, ημερήσια αναφορά, ειδοποιήσεις) φαίνονται μέσα στο σύστημα."]),
    ("Ποιοι το βλέπουν", ["Ο <b>ιδιοκτήτης</b>, ο <b>υπεύθυνος</b> που έχει το δικαίωμα «Email καταστήματος» και, αν το δώσει ο "
                          "ιδιοκτήτης, ο χειριστής του POS. Κάθε κατάστημα βλέπει μόνο τα δικά του email."]),
    ("Πού βρίσκεται", ["BackOffice → σελίδα καταστήματος → κουμπί <b>«✉ Email καταστήματος»</b>. Στο POS το ίδιο κουμπί πάνω δεξιά, "
                       "όταν ο χειριστής έχει το δικαίωμα."]),
]
addresses = ("Διαδόχου: diadoxou@ · ΚΑΤ: kat@ · Δράκου: drakou@ · Ψυχικό: psychiko@ · Daily Bite: dailybite@ · "
             "Λυκόβρυση: lykovrysi@ · Αχαρνών: acharnon@ · Πανόρμου: panormou@ · Ριζαρείου: rizareiou@ (όλα @myworkstation.gr)")
steps = ["Πατήστε <b>«✉ Email καταστήματος»</b>. Πάνω γράφει τη διεύθυνση του καταστήματος.",
         "Βλέπετε τη λίστα με τα email, τα νεότερα πρώτα. Με <b>«Με συνημμένα»</b> μένουν μόνο όσα έχουν αρχείο.",
         "Πατήστε ένα email για να το διαβάσετε. Τα συνημμένα κατεβαίνουν με <b>«Λήψη»</b>.",
         "Αν είναι τιμολόγιο, πατήστε <b>«Στη θυρίδα τιμολογίων»</b>: μπαίνει στη θυρίδα όπως μια φωτογραφία. Δεν γίνεται αγορά ούτε πληρωμή.",
         "Δώστε στους προμηθευτές τη διεύθυνση του καταστήματος για καρτέλες και τιμολόγια."]
notes = ["Το σύστημα μόνο διαβάζει. Δεν στέλνει, δεν σβήνει και δεν σημειώνει email ως διαβασμένα.",
         "Οι αναφορές συνεχίζουν να έρχονται και στα προσωπικά email όπως πριν. Το αντίγραφο στο κατάστημα είναι επιπλέον.",
         "Αν ο ιδιοκτήτης συνδέσει δικό του Gmail («Σύνδεση δικού σας Gmail»), εκεί θα φαίνεται εκείνο αντί για τη διεύθυνση του καταστήματος.",
         "Νέο κατάστημα παίρνει διεύθυνση αφού δημιουργηθεί πρώτα κεντρικά. Ρωτήστε τον υπεύθυνο."]

story = [Paragraph("Email καταστήματος", title),
         Paragraph("26/12/2026 · Για όλα τα καταστήματα.", sub)]
for head, paras in intro:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Οι διευθύνσεις", h)); story.append(Paragraph(addresses, p))
story.append(Paragraph("Πώς το χρησιμοποιείτε", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("Ο προμηθευτής στέλνει την καρτέλα Δεκεμβρίου στο diadoxou@myworkstation.gr. Ο ιδιοκτήτης ανοίγει "
                       "«Email καταστήματος», βλέπει το email με το Excel και το κατεβάζει. Λίγο μετά έρχεται και το email "
                       "του MyWorkStation με τη σύγκριση της καρτέλας.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=17*mm, rightMargin=17*mm, topMargin=14*mm, bottomMargin=14*mm,
                  title="Email καταστήματος", author="MyWorkStation").build(story)
print(OUT)
