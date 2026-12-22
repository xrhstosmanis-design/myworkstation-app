#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: γραμμές τιμολογίων alphapsifiaki από τη σελίδα του παρόχου."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_alphapsifiaki_Grammes_2026-12-22.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Ορισμένοι προμηθευτές εκδίδουν τιμολόγια μέσω του παρόχου <b>alphapsifiaki.gr</b>, π.χ. ΣΑΚΕΛΛΑΡΙΔΟΥ για ποτήρια και καπάκια. "
                  "Ο πάροχος δεν δίνει αρχείο PDF αλλά σελίδα για εκτύπωση, και το myDATA δεν γράφει τι είδος είναι κάθε γραμμή. Γι' αυτό τα πρόχειρα έμεναν με 0 είδη.",
                  "Τώρα το πρόγραμμα διαβάζει τη σελίδα του παρόχου και γράφει στο <b>ίδιο πρόχειρο</b> όλες τις γραμμές: κωδικό, περιγραφή, ποσότητα, τιμή, αξία και ΦΠΑ."]),
    ("Ποιοι το χρησιμοποιούν", ["Ο ιδιοκτήτης ή όποιος ελέγχει αγορές στο BackOffice του καταστήματος."]),
    ("Πού βρίσκεται", ["BackOffice → <b>Θυρίδα myDATA</b> του καταστήματος → <b>Παραγγελίες & Αγορές</b> → πρόχειρο του τιμολογίου → «Συμπλήρωση από myDATA»."]),
]
steps = ["Ανοίξτε το κενό πρόχειρο του τιμολογίου και πατήστε «Συμπλήρωση από myDATA».",
         "Συγκρίνετε τις γραμμές με το χαρτί: είδη, ποσότητες και σύνολο.",
         "Επιλέξτε τον προμηθευτή, αν λείπει, και αντιστοιχίστε τα είδη με τα δικά σας προϊόντα.",
         "Συνεχίστε τον έλεγχο του προχείρου όπως πάντα."]
notes = ["Το πρόγραμμα γράφει γραμμές μόνο όταν η σελίδα έχει τον ίδιο αριθμό, ΑΦΜ και σύνολο με το myDATA και κάθε γραμμή συμφωνεί στο λεπτό. Αλλιώς το πρόχειρο μένει όπως ήταν.",
         "Αν ένα πρόχειρο μένει κενό, συμπληρώστε τις γραμμές από το χαρτί και πείτε μας τον αριθμό του τιμολογίου.",
         "Δεν χρησιμοποιείται βοηθός και δεν υπάρχει χρέωση.",
         "Τίποτα δεν περνά στην αποθήκη ή στα λογιστικά χωρίς δική σας έγκριση."]

story = [Paragraph("alphapsifiaki: γραμμές τιμολογίου αυτόματα", title),
         Paragraph("22/12/2026 · Ενεργό σε όλα τα καταστήματα. Επιβεβαιώθηκε από τον χρήστη στη Λυκόβρυση (Β 6363, Β 6173).", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("ΣΑΚΕΛΛΑΡΙΔΟΥ Β 6363 (Λυκόβρυση), 173,97 €: πριν, το πρόχειρο είχε 0 είδη. Μετά τη «Συμπλήρωση από myDATA» έχει 8 γραμμές, "
                       "π.χ. ΠΟΤΗΡΙ ΧΑΡΤΙΝΟ 12OZ ×3 και ΚΑΠΑΚΙ ΠΙΠΙΛΑ ×10, με σύνολο 173,97 €, όσο και το myDATA.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="alphapsifiaki: γραμμές τιμολογίου", author="MyWorkStation").build(story)
print(OUT)
