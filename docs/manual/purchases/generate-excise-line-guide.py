#!/usr/bin/env python3
"""PDF για καταστήματα: κιβώτια που ο προμηθευτής δηλώνει «τεμάχιο» (23/12/2026)."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate
F = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", F + "DejaVuSans.ttf")); pdfmetrics.registerFont(TTFont("DVB", F + "DejaVuSans-Bold.ttf"))
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Grammi_EFK_2026-12-23.pdf")
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)
B = lambda xs: [Paragraph(x, li, bulletText="•") for x in xs]
story = [Paragraph("Γραμμή «Ειδικός Φόρος Κατανάλωσης» στο τιμολόγιο", t),
         Paragraph("23/12/2026 · Για όσους ελέγχουν τιμολόγια αγορών στο BackOffice.", s),
         Paragraph("Τι είναι", h),
         Paragraph("Κάποιοι προμηθευτές (ποτά, υγρά ηλεκτρονικού τσιγάρου) γράφουν τον ΕΦΚ σε δική του γραμμή, π.χ. "
                   "«Ειδικός Φόρος Κατανάλωσης (Ποσότητα * αξία ΕΦΚ Είδους)». Δεν είναι είδος: είναι φόρος των άλλων ειδών "
                   "και ανεβάζει το κόστος τους.", p),
         Paragraph("Τι κάνει τώρα το σύστημα", h)]
story += B(["Δεν αφήνει τη γραμμή ΕΦΚ να γίνει νέα καρτέλα είδους ή να αντιστοιχιστεί σε υπάρχον είδος· βγάζει σχετικό μήνυμα.",
            "Αν παλιότερα είχε αντιστοιχιστεί σε είδος, στα νέα τιμολόγια δεν ξανασυνδέεται."])
story += [Paragraph("Τι κάνω εγώ", h)]
story += B(["Στις γραμμές των ειδών που έχουν ΕΦΚ, γράψε το ποσό στη στήλη «ΕΦΚ» της γραμμής. Το άθροισμα να είναι ίσο με το ποσό της γραμμής ΕΦΚ.",
            "Διέγραψε τη γραμμή ΕΦΚ. Το σύνολο του τιμολογίου μένει ίδιο.",
            "Αν δεν ξέρεις πώς μοιράζεται (π.χ. τιμολόγιο με πολλά διαφορετικά είδη), άφησε το τιμολόγιο πρόχειρο και ζήτησε βοήθεια."])
story += [Paragraph("Παράδειγμα", h),
          Paragraph("Τσίπουρο 48 × 50ml και 48 × 200ml, ΕΦΚ 61,44 €. Τα λίτρα είναι 2,4 και 9,6, άρα ο ΕΦΚ μοιράζεται 12,29 € "
                    "και 49,15 €. Το κρασί του ίδιου τιμολογίου δεν παίρνει ΕΦΚ.", p)]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Γραμμή ΕΦΚ στο τιμολόγιο", author="MyWorkStation").build(story)
print(OUT)
