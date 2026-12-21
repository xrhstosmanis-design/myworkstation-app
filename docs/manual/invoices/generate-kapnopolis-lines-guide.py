#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: γραμμές τιμολογίων ΚΑΠΝΟΠΟΛΙΣ από το πρωτότυπο και καθαρή διαγραφή γραμμών."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_KAPNOPOLIS_Grammes_2026-12-21.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Τα τιμολόγια της <b>ΚΑΠΝΟΠΟΛΙΣ</b> (μέσω e-invoicing.gr) δείχνουν στο myDATA μόνο σύνολα ανά ΦΠΑ. "
                  "Το πρόγραμμα διαβάζει πλέον το πρωτότυπο PDF, και όταν έχει 2 ή 3 σελίδες, και γράφει στο <b>ίδιο πρόχειρο</b> "
                  "όλες τις γραμμές: κωδικό, περιγραφή, ποσότητα, τιμή, εκπτώσεις και τελική αξία.",
                  "Επίσης, όταν σβήνετε γραμμή από πρόχειρο, σβήνεται πλέον σωστά από παντού. Έτσι το πρόχειρο μπορεί να ξανασυμπληρωθεί."]),
    ("Ποιοι το χρησιμοποιούν", ["Ο ιδιοκτήτης ή όποιος ελέγχει αγορές στο BackOffice του καταστήματος."]),
    ("Πού βρίσκεται", ["BackOffice → <b>Θυρίδα myDATA</b> του καταστήματος → <b>Παραγγελίες & Αγορές</b> → πρόχειρο του τιμολογίου → «Συμπλήρωση από myDATA»."]),
]
steps = ["Ανοίξτε τη Θυρίδα myDATA του καταστήματος ή πατήστε «Συμπλήρωση από myDATA» μέσα στο κενό πρόχειρο.",
         "Ανοίξτε το πρόχειρο της ΚΑΠΝΟΠΟΛΙΣ.",
         "Συγκρίνετε τις γραμμές με το χαρτί: είδη, ποσότητες και σύνολο.",
         "Αν όλα είναι σωστά, συνεχίστε τον έλεγχο του προχείρου όπως πάντα."]
notes = ["Το πρόγραμμα γράφει γραμμές μόνο όταν κάθε γραμμή και τα σύνολα ανά ΦΠΑ συμφωνούν με το myDATA. Αλλιώς το πρόχειρο μένει όπως ήταν.",
         "Αν σβήσετε όλες τις γραμμές ενός προχείρου, μπορείτε να πατήσετε ξανά «Συμπλήρωση από myDATA».",
         "Αν ένα πρόχειρο μένει κενό, συμπληρώστε τις γραμμές από το χαρτί και πείτε μας τον αριθμό του τιμολογίου.",
         "Τίποτα δεν περνά στην αποθήκη ή στα λογιστικά χωρίς δική σας έγκριση."]

story = [Paragraph("ΚΑΠΝΟΠΟΛΙΣ: γραμμές τιμολογίου αυτόματα", title),
         Paragraph("21/12/2026 · Ενεργό σε όλα τα καταστήματα. Επιβεβαιώθηκε από τον χρήστη στη Λυκόβρυση (ΤΔΑ0 1578259).", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("ΚΑΠΝΟΠΟΛΙΣ ΤΔΑ0 1578259 (Λυκόβρυση), 3 σελίδες, 2.820,82 €: πριν, το πρόχειρο είχε 0 είδη, γιατί οι γραμμές του είχαν σβηστεί "
                       "και είχαν μείνει υπολείμματα. Μετά τη «Συμπλήρωση από myDATA» έχει 62 γραμμές με σύνολο 2.820,82 €, όσο και το myDATA.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="ΚΑΠΝΟΠΟΛΙΣ: γραμμές τιμολογίου", author="MyWorkStation").build(story)
print(OUT)
