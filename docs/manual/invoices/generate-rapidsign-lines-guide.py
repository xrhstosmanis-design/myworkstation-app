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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_rapidsign_Grammes_2026-12-26.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Ο πάροχος <b>rapidsign.gr</b> (π.χ. ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ ΤΗΛΕΦΩΝΙΑΣ: κωδικοί PAYSAFE, χρόνος ομιλίας) στέλνει στο myDATA μόνο ποσά, χωρίς είδη. Γι' αυτό τα πρόχειρα έμεναν με 0 είδη.",
                  "Τώρα το πρόγραμμα διαβάζει το PDF του παρόχου και γράφει <b>μόνο του</b> στο ίδιο πρόχειρο κωδικό, περιγραφή και ποσότητα. Τα ποσά και ο ΦΠΑ έρχονται από το myDATA."]),
    ("Ποιοι το χρησιμοποιούν", ["Ο ιδιοκτήτης ή όποιος ελέγχει αγορές στο BackOffice του καταστήματος."]),
    ("Πού βρίσκεται", ["BackOffice → <b>Θυρίδα myDATA</b> → <b>Παραγγελίες & Αγορές</b> → πρόχειρο του τιμολογίου. Δεν χρειάζεται να πατήσετε τίποτα: γεμίζει στον επόμενο συγχρονισμό (κάθε 15 λεπτά)."]),
]
steps = ["Ανοίξτε το πρόχειρο του τιμολογίου· οι γραμμές είναι ήδη συμπληρωμένες.",
         "Συγκρίνετε με το τιμολόγιο: κωδικοί, ποσότητες και σύνολο.",
         "Αντιστοιχίστε τα είδη με τα δικά σας προϊόντα.",
         "Συνεχίστε τον έλεγχο του προχείρου όπως πάντα."]
notes = ["Το πρόγραμμα γράφει γραμμές μόνο όταν το PDF έχει ίδιο αριθμό, ΑΦΜ, πλήθος γραμμών και σύνολα με το myDATA. Αλλιώς το πρόχειρο μένει κενό.",
         "Αν ένα πρόχειρο μένει κενό, συμπληρώστε από το χαρτί και πείτε μας τον αριθμό του τιμολογίου.",
         "Τα παραστατικά αυτοτιμολόγησης προμηθειών (2.1) δεν συμπληρώνονται: δεν είναι είδη αποθήκης.",
         "Δεν χρησιμοποιείται βοηθός και δεν υπάρχει χρέωση. Τίποτα δεν περνά στην αποθήκη χωρίς δική σας έγκριση."]

story = [Paragraph("rapidsign: γραμμές τιμολογίου αυτόματα", title),
         Paragraph("26/12/2026 · Ενεργό σε όλα τα καταστήματα. Ελέγχθηκε στη Λυκόβρυση (Β 001529422, Β 001532200, Β 001534948).", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ Β 001529422 (Λυκόβρυση), 3.763,91 €: πριν, το πρόχειρο είχε 0 είδη. Μετά τον συγχρονισμό έχει 11 γραμμές, "
                       "π.χ. ΚΩΔΙΚΟΣ PAYSAFE 10 EURO ×44 και ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ TELEKOM 15 EURO ×22, με σύνολο 3.763,91 €, όσο και το myDATA.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="rapidsign: γραμμές τιμολογίου", author="MyWorkStation").build(story)
print(OUT)
