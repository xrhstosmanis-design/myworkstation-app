#!/usr/bin/env python3
"""Απλό PDF για χειριστές: αναζήτηση πωλήσεων βάρδιας στο POS (23/12/2026)."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate
F = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", F + "DejaVuSans.ttf")); pdfmetrics.registerFont(TTFont("DVB", F + "DejaVuSans-Bold.ttf"))
pdfmetrics.registerFontFamily("DV", normal="DV", bold="DVB", italic="DV", boldItalic="DVB")
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Anazitisi_Poliseon_Vardias_2026-12-23.pdf")
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=8, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=14, bulletIndent=2)
steps = ["Ανοίξτε στο POS τις «Συναλλαγές βάρδιας» ή την «Επιστροφή».",
         "Γράψτε ποσό, π.χ. 16,50, ή ώρα, π.χ. 15:28.",
         "Πατήστε «Αναζήτηση» και επιλέξτε την πώληση.",
         "Με «Καθαρισμός» επιστρέφετε σε όλες τις πωλήσεις."]
story = [Paragraph("Αναζήτηση πωλήσεων της βάρδιας", t),
         Paragraph("23/12/2026 · Για χειριστές και υπευθύνους στο POS.", s),
         Paragraph("Τι άλλαξε", h),
         Paragraph("Πριν φαίνονταν μόνο οι τελευταίες 50 πωλήσεις. Τώρα βλέπετε όλες της ανοιχτής βάρδιας, 50 ανά σελίδα, και βρίσκετε γρήγορα μια παλιότερη.", p),
         Paragraph("Πώς τη βρίσκετε", h)]
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story += [Paragraph("Χρήσιμα", h)]
story += [Paragraph(x, li, bulletText="•") for x in [
    "«Προηγούμενη» και «Επόμενη» αλλάζουν σελίδα.",
    "Στη «Σειρά πωλήσεων» διαλέγετε «Νεότερες πρώτα» ή «Παλαιότερες πρώτα».",
    "Η αναζήτηση αφορά μόνο την ανοιχτή βάρδια του ταμείου σας.",
    "Στην επιστροφή δεν εμφανίζονται πωλήσεις που έχουν ήδη επιστραφεί ή ακυρωθεί.",
    "Τα δικαιώματα και ο τρόπος επιστροφής δεν άλλαξαν."]]
story += [Paragraph("Αν η ταμειακή RBS είναι εκτός σύνδεσης", h),
          Paragraph("Το POS δεν καταχωρεί την πώληση, δείχνει το μήνυμα και κρατά το καλάθι. Ελέγξτε την ταμειακή και πατήστε ξανά πληρωμή. Μην ξαναχρεώσετε κάρτα που έχει ήδη εγκριθεί.", p)]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Αναζήτηση πωλήσεων της βάρδιας", author="MyWorkStation").build(story)
print(OUT)
