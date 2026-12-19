#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: τιμολόγια Epsilon χωρίς PDF → πρόχειρο από myDATA."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

F = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", F + "DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("DVB", F + "DejaVuSans-Bold.ttf"))
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Epsilon_Provoli_2026-12-19.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Μερικοί πάροχοι (Epsilon) δείχνουν το τιμολόγιο μόνο σε σελίδα προβολής και δεν δίνουν αρχείο PDF. "
                  "Τώρα το πρόγραμμα το αναγνωρίζει και φτιάχνει μόνο του <b>ένα πρόχειρο αγοράς</b> με τα στοιχεία του myDATA: "
                  "αριθμό, ημερομηνία και σύνολα. Δεν χρειάζεται να το περάσετε από την αρχή."]),
    ("Ποιοι το χρησιμοποιούν", ["Ο ιδιοκτήτης και όσοι ελέγχουν αγορές στο BackOffice (Παραγγελίες & Αγορές)."]),
    ("Πού βρίσκεται", ["BackOffice → <b>Παραγγελίες & Αγορές</b> → πρόχειρα.",
                       "Στη Θυρίδα myDATA το παραστατικό γράφει «Πρόχειρο στις Παραγγελίες & Αγορές — XML myDATA, προς έλεγχο»."]),
]
steps = ["Δεν χρειάζεται κάποια ενέργεια: ο αυτόματος συγχρονισμός (κάθε 15 λεπτά) φτιάχνει το πρόχειρο.",
         "Ανοίξτε το πρόχειρο και ελέγξτε αριθμό, ημερομηνία και σύνολο με το χαρτί.",
         "Αν ο προμηθευτής είναι κενός, επιλέξτε τον ή δημιουργήστε τον.",
         "Για τα είδη ανεβάστε φωτογραφία ή PDF του τιμολογίου, όπως κάνετε σήμερα.",
         "Η καταχώριση στην αποθήκη γίνεται μόνο όταν εσείς εγκρίνετε το πρόχειρο."]
notes = ["Η λίστα προχωρά σιγά: 3 παραστατικά κάθε 15 λεπτά, τα παλαιότερα πρώτα. Αν δεν βλέπετε ακόμα πρόχειρο, περιμένετε λίγο.",
         "Ο συγχρονισμός από λογαριασμό προσωπικού φέρνει μόνο νέα παραστατικά. Για να προχωρήσουν τα πρόχειρα πιο γρήγορα, συγχρονισμός από τον ιδιοκτήτη.",
         "Τα πιστωτικά δεν γίνονται πρόχειρο με αυτόν τον τρόπο· μένουν στη Θυρίδα.",
         "Αν υπάρχουν δύο προμηθευτές με τον ίδιο ΑΦΜ, το πρόχειρο δεν φτιάχνεται. Ενοποιήστε τους πρώτα.",
         "Τίποτα δεν περνά στην αποθήκη ή στα λογιστικά χωρίς δική σας έγκριση."]

story = [Paragraph("Τιμολόγια Epsilon χωρίς PDF: αυτόματο πρόχειρο", title),
         Paragraph("19/12/2026 · Ενεργό σε όλα τα καταστήματα με σύνδεση myDATA (παραγωγή). Επιβεβαιώθηκε στη Λυκόβρυση.", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("Έρχεται τιμολόγιο 43,48 € από προμηθευτή με Epsilon. Μετά από λίγο, στις Παραγγελίες & Αγορές εμφανίζεται πρόχειρο "
                       "με τον ίδιο αριθμό, ημερομηνία και σύνολο 43,48 €. Επιλέγετε τον προμηθευτή, ανεβάζετε φωτογραφία για τα είδη, "
                       "ελέγχετε και εγκρίνετε.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Τιμολόγια Epsilon χωρίς PDF", author="MyWorkStation").build(story)
print(OUT)
