#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: «Τεμάχια ανά κιβώτιο» στα τιμολόγια αγορών (22/12/2026)."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Table, TableStyle
F = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", F + "DejaVuSans.ttf")); pdfmetrics.registerFont(TTFont("DVB", F + "DejaVuSans-Bold.ttf"))
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Temaxia_ana_Kivotio_2026-12-22.pdf")
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)
story = [Paragraph("«Τεμάχια ανά κιβώτιο» στα τιμολόγια αγορών", t),
         Paragraph("22/12/2026 · Για όσους διορθώνουν γραμμές τιμολογίων στο BackOffice (ιδιοκτήτες, διαχειριστές, προσωπικό με δικαίωμα τιμολογίων).", s),
         Paragraph("Τι άλλαξε", h),
         Paragraph("Όταν μια γραμμή είναι σε <b>κιβώτια</b>, το πεδίο «τεμάχια ανά κιβώτιο» λέει πόσα τεμάχια έχει <b>ένα</b> κιβώτιο. "
                   "Το σύστημα πολλαπλασιάζει μόνο του με την ποσότητα. Από σήμερα, αν γραφτεί το <b>σύνολο</b> των τεμαχίων της γραμμής, "
                   "η αποθήκευση σταματά με μήνυμα που λέει τον σωστό αριθμό.", p),
         Paragraph("Γιατί", h),
         Paragraph("Στη Λυκόβρυση γράφτηκε π.χ. 70 σε 70 κιβώτια νερό 24άρι: το απόθεμα έγινε 4.900 φιάλες αντί για 1.680, "
                   "και το λάθος περνούσε αυτόματα και στα επόμενα τιμολόγια του ίδιου κωδικού. Διορθώθηκαν 13 τιμολόγια.", p),
         Paragraph("Παράδειγμα", h)]
tab = Table([["Τιμολόγιο γράφει", "Ποσότητα", "Τεμάχια ανά κιβώτιο", "Απόθεμα"],
             ["24PACK ΚΟΚΑ ΚΟΛΑ 330ML", "2", "24  (όχι 48)", "48"],
             ["ΝΕΡΟ 500ML (1Χ24Ρ)", "70", "24  (όχι 70)", "1.680"],
             ["SCHWEPPES 24PACK", "0,5", "24  (όχι 12)", "12"],
             ["ΚΟΚΑ ΚΟΛΑ 1.5LT (1X6PACK)", "6", "6  (όχι 36)", "36"]], colWidths=[62*mm, 22*mm, 46*mm, 24*mm])
tab.setStyle(TableStyle([("FONT", (0,0), (-1,-1), "DV", 9), ("FONT", (0,0), (-1,0), "DVB", 9), ("GRID", (0,0), (-1,-1), 0.4, "#999999"),
                         ("BACKGROUND", (0,0), (-1,0), "#eeeeee"), ("VALIGN", (0,0), (-1,-1), "MIDDLE")]))
story += [tab, Paragraph("Τι κάνετε αν εμφανιστεί το μήνυμα", h)]
story += [Paragraph(x, li, bulletText="•") for x in [
    "Γράψτε τον αριθμό που προτείνει το μήνυμα (τεμάχια ενός κιβωτίου) και αποθηκεύστε ξανά.",
    "Αν το κιβώτιο έχει πράγματι διαφορετικό αριθμό από την περιγραφή, ζητήστε από τον ιδιοκτήτη να το επιβεβαιώσει.",
    "Αν η γραμμή είναι σε τεμάχια (όχι κιβώτια), επιλέξτε μονάδα «Τεμάχιο»."]]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Τεμάχια ανά κιβώτιο", author="MyWorkStation").build(story)
print(OUT)
