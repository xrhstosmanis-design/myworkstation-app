#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: εκκρεμείς ετικέτες ραφιού μόνο με Price Checker (22/12/2026)."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate
F = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", F + "DejaVuSans.ttf")); pdfmetrics.registerFont(TTFont("DVB", F + "DejaVuSans-Bold.ttf"))
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Etiketes_Rafiou_Price_Checker_2026-12-22.pdf")
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)
B = lambda xs: [Paragraph(x, li, bulletText="•") for x in xs]
story = [Paragraph("Ετικέτες ραφιού που εκκρεμούν — μέρος του Price Checker", t),
         Paragraph("22/12/2026 · Για χειριστές POS και ιδιοκτήτες καταστημάτων.", s),
         Paragraph("Τι κάνει", h),
         Paragraph("Το POS δείχνει το κουμπί «… ετικέτες για εκτύπωση» με τα νέα είδη και τις αλλαγές τιμών που δεν έχουν ακόμη "
                   "τυπωμένη ετικέτα με την τρέχουσα τιμή — από όπου κι αν άλλαξε η τιμή (τιμολόγιο, καρτέλα είδους, μαζική αλλαγή).", p),
         Paragraph("Ποιος το έχει", h)]
story += B(["<b>Μόνο τα καταστήματα με ενεργό Price Checker.</b> Στα υπόλοιπα το κουμπί δεν εμφανίζεται.",
            "Όταν ενεργοποιείται το Price Checker σε ένα κατάστημα, η παρακολούθηση ξεκινά <b>μόνη της</b> μόλις ανοίξει το POS: "
            "οι τιμές εκείνης της στιγμής θεωρούνται ήδη τυπωμένες, και από εκεί και πέρα κάθε αλλαγή εμφανίζεται ως εκκρεμής ετικέτα.",
            "Αν απενεργοποιηθεί το Price Checker, το κουμπί κρύβεται."])
story += [Paragraph("Πώς τυπώνω", h)]
story += B(["POS → «… ετικέτες για εκτύπωση» → «Πρόσθεσε τις εκκρεμείς» → «Εκτύπωση όλων» → «Ναι, σημείωσέ τες ως τυπωμένες».",
            "Χωρίς Price Checker οι ετικέτες τυπώνονται όπως πριν: μενού POS → «Ετικέτες προϊόντων», με αναζήτηση του είδους."])
story += [Paragraph("Παράδειγμα", h),
          Paragraph("Στο Περίπτερο Διαδόχου Παύλου (με Price Checker) αλλάζει η Κόκα Κόλα 1,5L από 2,10 σε 2,20 €: το POS δείχνει "
                    "«1 ετικέτα για εκτύπωση». Στη Λυκόβρυση (χωρίς Price Checker) η ίδια αλλαγή δεν εμφανίζει κουμπί· "
                    "η ετικέτα τυπώνεται από «Ετικέτες προϊόντων».", p)]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Ετικέτες ραφιού και Price Checker", author="MyWorkStation").build(story)
print(OUT)
