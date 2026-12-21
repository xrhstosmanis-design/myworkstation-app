#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: γραμμές πιστωτικών/τιμολογίων από το πρωτότυπο, χωρίς βοηθό."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Pistotika_Grammes_2026-12-21.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Πολλά <b>πιστωτικά</b> (και κάποια τιμολόγια) δείχνουν στο myDATA μόνο σύνολα, χωρίς είδη. "
                  "Το πρόγραμμα διαβάζει πλέον το πρωτότυπο PDF του παρόχου και γράφει τις γραμμές στο <b>ίδιο πρόχειρο</b>: "
                  "κωδικό, περιγραφή, ποσότητα, καθαρή αξία και ΦΠΑ. Η ανάγνωση γίνεται τοπικά, <b>χωρίς χρέωση βοηθού</b>.",
                  "Νέοι πάροχοι: e-invoicing.gr (Entersoft, π.χ. ΔΕΛΗΔΑΚΗ), vs.gr (π.χ. ΣΤΕΦΑΝΙΔΗΣ), Epsilon Digital (πιστωτικά τζίρου ΜΟΥΧΑΛΗΣ) "
                  "και νέα μορφή impact (π.χ. DN GOODS)."]),
    ("Πρωτότυπα impact από SoftOne", ["Για προμηθευτές που εκδίδουν μέσω impact αλλά κρατούν το PDF στο δικό τους SoftOne (π.χ. ΜΑΝΤΖΙΛΑΣ), "
                  "το πρόγραμμα κατεβάζει πλέον το πρωτότυπο από τον σύνδεσμο της σελίδας impact. Όσα είχαν αποτύχει από 01/11/2026 ξαναδοκιμάζονται μία φορά."]),
    ("Ποιοι το χρησιμοποιούν", ["Ο ιδιοκτήτης ή όποιος ελέγχει αγορές στο BackOffice του καταστήματος."]),
    ("Πού βρίσκεται", ["BackOffice → <b>Θυρίδα myDATA</b> του καταστήματος → <b>Παραγγελίες & Αγορές</b> → πρόχειρο του πιστωτικού."]),
]
steps = ["Ανοίξτε τη Θυρίδα myDATA του καταστήματος.",
         "Ανοίξτε το πρόχειρο του πιστωτικού. Αν είναι κενό, πατήστε «Συμπλήρωση από myDATA».",
         "Συγκρίνετε τις γραμμές με το χαρτί: είδη, ποσότητες και σύνολο.",
         "Αντιστοιχίστε τα είδη (όπου χρειάζεται) και συνεχίστε τον έλεγχο όπως πάντα."]
notes = ["Γραμμές γράφονται μόνο όταν το πρωτότυπο είναι του ίδιου παραστατικού (MARK, ΑΦΜ, αριθμός) και τα ποσά συμφωνούν με το myDATA. Αλλιώς το πρόχειρο μένει όπως ήταν.",
         "Πιστωτικά «έκπτωσης τζίρου» έχουν μία γραμμή χωρίς είδος αποθήκης· χειριστείτε τα όπως πριν.",
         "Τίποτα δεν περνά στην αποθήκη ή στα λογιστικά χωρίς δική σας έγκριση."]

story = [Paragraph("Πιστωτικά με γραμμές από το πρωτότυπο", title),
         Paragraph("21/12/2026 · Κεντρική αλλαγή για όλα τα καταστήματα. Ελέγχθηκε στα αποθηκευμένα πρωτότυπα του ΔΡΑΚΟΥ· αναμένεται έλεγχος μετά τη διάθεση.", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("ΔΕΛΗΔΑΚΗ πιστωτικό ΠΤΔ26391 1070, 13,83 €: πριν, πρόχειρο χωρίς είδη. Μετά τη «Συμπλήρωση από myDATA», "
                       "4 γραμμές (γάλα, γιαούρτι, 2 χυμοί) με καθαρή αξία 12,24 € και ΦΠΑ 1,59 €, όσο και το myDATA.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Πιστωτικά με γραμμές από το πρωτότυπο", author="MyWorkStation").build(story)
print(OUT)
