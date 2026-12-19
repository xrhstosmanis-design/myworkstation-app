#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: πληρωμή στο POS τιμολογίου που έχει ήδη πρόχειρο από myDATA."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Pliromi_POS_Proxeiro_myDATA_2026-12-19.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Πολλά τιμολόγια έχουν ήδη <b>πρόχειρο αγοράς από το myDATA</b> πριν φτάσει το χαρτί στο κατάστημα. "
                  "Όταν πληρώνετε ένα τέτοιο τιμολόγιο στο POS, η πληρωμή και η φωτογραφία <b>μπαίνουν στο ίδιο πρόχειρο</b>. "
                  "Δεν δημιουργείται δεύτερη αγορά και δεν χρεώνεται δεύτερη πληρωμή."]),
    ("Ποιοι το χρησιμοποιούν", ["Οι χειριστές POS με δικαίωμα πληρωμής προμηθευτή, και ο ιδιοκτήτης ή όποιος ελέγχει αγορές στο BackOffice."]),
    ("Πού βρίσκεται", ["POS → <b>Πληρωμή τιμολογίου προμηθευτή</b> (όπως πάντα).",
                       "Έλεγχος μετά: BackOffice → <b>Παραγγελίες & Αγορές</b> → το πρόχειρο του τιμολογίου."]),
]
steps = ["Στο POS επιλέξτε προμηθευτή και γράψτε αριθμό, ημερομηνία και ποσό του τιμολογίου.",
         "Βγάλτε φωτογραφία το τιμολόγιο.",
         "Ολοκληρώστε την πληρωμή <b>μία φορά</b>.",
         "Αν σας βγει «έχει ήδη πληρωθεί», πατήστε να συνεχίσει: συνδέεται η υπάρχουσα πληρωμή, χωρίς νέα χρέωση.",
         "Στο BackOffice ελέγξτε το πρόχειρο (γραμμές, φωτογραφία, πληρωμή) και εγκρίνετε. Μόνο τότε περνά στην αποθήκη."]
notes = ["Μην ξαναπεράσετε το ίδιο τιμολόγιο με άλλη φωτογραφία· η δεύτερη υποβολή απορρίπτεται.",
         "Αν το τιμολόγιο είναι επί πιστώσει (χωρίς πληρωμή), χρειάζεται φωτογραφία.",
         "Χωρίς φωτογραφία γίνεται δεκτή μόνο πληρωμή, και μόνο όταν το πρόχειρο έχει ήδη είδη.",
         "Τίποτα δεν περνά στην αποθήκη ή στα λογιστικά χωρίς δική σας έγκριση."]

story = [Paragraph("Πληρωμή στο POS τιμολογίου με πρόχειρο myDATA", title),
         Paragraph("19/12/2026 · Ενεργό σε όλα τα καταστήματα. Επιβεβαιώθηκε στο Περίπτερο Διαδόχου Παύλου.", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("Τιμολόγιο ΠΛΑΤΩΝ Α 73727, 112,80 €, είχε ήδη πρόχειρο με 7 είδη από το myDATA. Ο χειριστής το πλήρωσε στο POS "
                       "με φωτογραφία. Στο BackOffice το ίδιο πρόχειρο δείχνει τα 7 είδη, τη φωτογραφία και την πληρωμή 112,80 € — "
                       "μία αγορά, μία πληρωμή.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Πληρωμή POS με πρόχειρο myDATA", author="MyWorkStation").build(story)
print(OUT)
