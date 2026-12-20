#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: γραμμές ΤΠΥ καρτών χρόνου ομιλίας από το πρωτότυπο."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_TPY_Kartes_Xronou_2026-12-20.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Τα δελτία ΤΠΥ για <b>κάρτες χρόνου ομιλίας</b> (π.χ. ΜΟΥΧΑΛΗΣ) δείχνουν στο myDATA μόνο σύνολα. "
                  "Το πρόγραμμα διαβάζει πλέον το πρωτότυπο PDF και γράφει στο <b>ίδιο πρόχειρο</b> μία γραμμή για κάθε κάρτα: "
                  "κωδικό, περιγραφή, ποσότητα και αξία μετά την έκπτωση. Δεν χρειάζεται να τις πληκτρολογείτε."]),
    ("Ποιοι το χρησιμοποιούν", ["Ο ιδιοκτήτης ή όποιος ελέγχει αγορές στο BackOffice του καταστήματος."]),
    ("Πού βρίσκεται", ["BackOffice → <b>Θυρίδα myDATA</b> του καταστήματος → <b>Παραγγελίες & Αγορές</b> → πρόχειρο του ΤΠΥ."]),
]
steps = ["Ανοίξτε τη Θυρίδα myDATA του καταστήματος. Έτσι ξεκινά ο έλεγχος των νέων παραστατικών.",
         "Περιμένετε λίγα λεπτά και ανοίξτε το πρόχειρο του ΤΠΥ.",
         "Συγκρίνετε τις γραμμές με το χαρτί: κάρτες, ποσότητες και σύνολο.",
         "Αν όλα είναι σωστά, συνεχίστε τον έλεγχο του προχείρου όπως πάντα."]
notes = ["Το πρόγραμμα γράφει γραμμές μόνο όταν το άθροισμά τους είναι ίσο με το σύνολο του myDATA. Αλλιώς το πρόχειρο μένει όπως ήταν.",
         "Αν ένα ΤΠΥ μένει κενό, ανοίξτε ξανά τη Θυρίδα ή πατήστε «Συμπλήρωση από myDATA» μέσα στο πρόχειρο.",
         "Αν μείνει κενό και μετά από αυτό, συμπληρώστε τις γραμμές από το χαρτί και πείτε μας τον αριθμό του δελτίου.",
         "Τίποτα δεν περνά στην αποθήκη ή στα λογιστικά χωρίς δική σας έγκριση."]

story = [Paragraph("ΤΠΥ καρτών χρόνου ομιλίας: γραμμές αυτόματα", title),
         Paragraph("20/12/2026 · Ενεργό σε όλα τα καταστήματα. Επιβεβαιώθηκε σε ΔΡΑΚΟΥ, Διαδόχου Παύλου και Κυλικείο ΚΑΤ (8 ΤΠΥ, 1 πιστωτικό impact).", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("ΜΟΥΧΑΛΗΣ ΤΠΥ 00 59835 (ΔΡΑΚΟΥ), 267,19 €: πριν, το πρόχειρο είχε 0 είδη. Μετά το άνοιγμα της Θυρίδας "
                       "έχει 9 γραμμές (COSMOTE, PAYSAFE 100 €, VODAFONE κ.ά.) με σύνολο 267,19 €, όσο και το myDATA.", p))
story.append(Paragraph("Και στα πιστωτικά impact", h))
story.append(Paragraph("Το ίδιο ισχύει για πιστωτικά παρόχου impact (π.χ. ΠΡΟΤΥΠΟ ΚΕΝΤΡΟ ΔΙΑΝΟΜΩΝ) με κωδικούς που έχουν γράμματα, όπως AR20101486. "
                       "Πατήστε «Συμπλήρωση από myDATA» στο πρόχειρο. Παράδειγμα: ΠΤΠ1 8592 (Διαδόχου Παύλου), 5 γραμμές, 22,22 €.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="ΤΠΥ καρτών χρόνου ομιλίας", author="MyWorkStation").build(story)
print(OUT)
