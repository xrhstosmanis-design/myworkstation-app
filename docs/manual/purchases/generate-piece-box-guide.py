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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Kivotia_os_Temaxio_2026-12-23.pdf")
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)
B = lambda xs: [Paragraph(x, li, bulletText="•") for x in xs]
story = [Paragraph("Κιβώτια που ο προμηθευτής γράφει «τεμάχιο»", t),
         Paragraph("23/12/2026 · Για όσους ελέγχουν τιμολόγια αγορών στο BackOffice.", s),
         Paragraph("Τι συνέβαινε", h),
         Paragraph("Κάποιοι προμηθευτές δηλώνουν στο myDATA την κούτα ή το κιβώτιο ως «1 τεμάχιο». Το πρόχειρο έβγαινε "
                   "τεμάχιο × 1, το κόστος ανά τεμάχιο ήταν όσο όλο το κιβώτιο και το μαρκάπ έβγαινε αρνητικό.", p),
         Paragraph("Τι κάνει τώρα το σύστημα", h)]
story += B(["Αν το είδος έχει επιβεβαιωμένη αντιστοίχιση «κιβώτιο των N» από προηγούμενο τιμολόγιο του ίδιου προμηθευτή, "
            "το πρόχειρο βγαίνει αυτόματα <b>κιβώτιο × N</b>.",
            "Γίνεται μόνο όταν το δείχνει η τιμή: ως τεμάχιο το κόστος ξεπερνά τη λιανική, ενώ ως κιβώτιο × N όχι.",
            "Όταν ο προμηθευτής στέλνει μεμονωμένα τεμάχια (κόστος κάτω από τη λιανική), η γραμμή μένει τεμάχιο × 1.",
            "Σε πρόχειρα που υπάρχουν ήδη: «Εφαρμογή αποθηκευμένων αντιστοιχίσεων» προτείνει το κιβώτιο × N· εφαρμόζεται μετά από επιβεβαίωση."])
story += [Paragraph("Τι ελέγχω εγώ", h)]
story += B(["Είδη που έρχονται πρώτη φορά δεν έχουν αντιστοίχιση: διάλεξε καρτέλα και «Τεμάχια ανά κιβώτιο» μία φορά· από εκεί και πέρα γίνεται μόνο του.",
            "Γραμμές εγγυοδοσίας (π.χ. ΚΕΝΑ ΜΠΥΡΑΣ) δεν έχουν λιανική και φαίνονται κόκκινες· δεν είναι λάθος κόστους."])
story += [Paragraph("Παράδειγμα", h),
          Paragraph("HENNINGER 500ML ΚΟΥΤΙ 6*(3+1), 6 τεμάχια × 3,41 € και λιανική 1,30 €: πριν έβγαινε −62% μαρκάπ. "
                    "Τώρα βγαίνει 6 κιβώτια × 4 = 24 κουτάκια, 0,85 € το κουτάκι.", p)]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Κιβώτια ως τεμάχιο", author="MyWorkStation").build(story)
print(OUT)
