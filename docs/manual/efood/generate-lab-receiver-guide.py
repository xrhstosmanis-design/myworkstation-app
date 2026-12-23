#!/usr/bin/env python3
"""Απλό PDF: δέκτης παραγγελιών efood στο ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ (23/12/2026)."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Table, TableStyle
F = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", F + "DejaVuSans.ttf")); pdfmetrics.registerFont(TTFont("DVB", F + "DejaVuSans-Bold.ttf"))
pdfmetrics.registerFontFamily("DV", normal="DV", bold="DVB", italic="DV", boldItalic="DVB")
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Dektis_efood_LAB_2026-12-23.pdf")
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=8, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=14, bulletIndent=2)
c = ParagraphStyle("c", fontName="DV", fontSize=9, leading=12)
steps = ["Platform Admin → MYWORKSTATION LAB → Διαχείριση → Καταστήματα → «Διασυνδέσεις · ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ».",
         "Στην ενότητα «Δέκτης παραγγελιών efood (LAB)» πατήστε «Άνοιγμα δέκτη για 24 ώρες». Η ένδειξη γίνεται ΑΝΟΙΧΤΟΣ.",
         "Στο Pelican: Προφίλ → Κέντρο μάθησης → Λάβε μια δοκιμαστική παραγγελία.",
         "Συλλέξτε τα είδη και ολοκληρώστε την, μέχρι να γράψει «Έτοιμη για παραλαβή».",
         "Στο MyWorkStation πατήστε «Εμφάνιση παραγγελιών».",
         "Στο τέλος πατήστε «Κλείσιμο δέκτη». Αλλιώς κλείνει μόνος του στη λήξη."]
story = [Paragraph("Δέκτης παραγγελιών efood στο εργαστήριο", t),
         Paragraph("23/12/2026 · Μόνο για Platform Super Admin. Δεν αφορά πραγματικά καταστήματα.", s),
         Paragraph("Τι κάνει", h),
         Paragraph("Όσο είναι ανοιχτός, δέχεται όσες παραγγελίες στείλει η efood και τις γράφει σε χωριστή λίστα. "
                   "Δεν κάνει πώληση, δεν αλλάζει απόθεμα, δεν καταχωρεί πληρωμή και δεν κόβει απόδειξη.", p),
         Paragraph("Βήματα δοκιμής", h)]
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story += [Paragraph("Τι θα δείτε στις «Τελευταίες κλήσεις της efood»", h)]
rows = [["Ένδειξη", "Τι σημαίνει"],
        ["Δεκτό", "Η παραγγελία γράφτηκε στη λίστα."],
        ["Επανάληψη, αγνοήθηκε", "Η efood έστειλε ξανά το ίδιο μήνυμα. Δεν γράφτηκε δεύτερη φορά."],
        ["Απορρίφθηκε", "Γράφεται ο λόγος, π.χ. ο δέκτης ήταν κλειστός ή ήταν λάθος το Authorization secret."],
        ["Καμία κλήση", "Η παραγγελία δεν στάλθηκε στη διεύθυνσή μας. Χρειάζεται έλεγχος από την efood."]]
tab = Table([[Paragraph(x, c) for x in r] for r in rows], colWidths=[50*mm, 120*mm])
tab.setStyle(TableStyle([("GRID", (0,0), (-1,-1), 0.4, "#999999"), ("BACKGROUND", (0,0), (-1,0), "#eeeeee"), ("VALIGN", (0,0), (-1,-1), "MIDDLE")]))
story += [tab, Paragraph("Προσοχή", h)]
story += [Paragraph(x, li, bulletText="•") for x in [
    "Μην πατήσετε «Δημιουργία νέου ισχυρού secret». Αλλάζει τον κωδικό που έχει ήδη η efood και οι παραγγελίες θα απορρίπτονται.",
    "Ακυρωμένη ή παραδομένη παραγγελία δεν ξανανοίγει.",
    "Αν η ίδια παραγγελία έρθει με άλλα είδη ή ποσό, κρατιέται η πρώτη μορφή και εμφανίζεται προειδοποίηση.",
    "Είδος «Χωρίς αντιστοίχιση» συνδέεται από το «Έλεγχος προϊόντων efood», στην ίδια σελίδα."]]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Δέκτης παραγγελιών efood στο εργαστήριο", author="MyWorkStation").build(story)
print(OUT)
