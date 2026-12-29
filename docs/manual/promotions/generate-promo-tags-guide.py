#!/usr/bin/env python3
"""PDF για καταστήματα: ταμπελάκια προσφορών από τις ετικέτες του POS (27/12/2026)."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate
F = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("DV", F + "DejaVuSans.ttf")); pdfmetrics.registerFont(TTFont("DVB", F + "DejaVuSans-Bold.ttf"))
HERE = Path(__file__).parent
OUT = HERE / "MyWorkStation_Odigies_Tampelakia_Prosforon_2026-12-27.pdf"
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)
B = lambda xs: [Paragraph(x, li, bulletText="•") for x in xs]
story = [Paragraph("Ταμπελάκια προσφορών", t),
         Paragraph("27/12/2026 · Για το ταμείο (POS) και για το προσωπικό με δικαίωμα «Εκτύπωση ειδών και ετικετών».", s),
         Paragraph("Τι είναι", h),
         Paragraph("Από τις «Ετικέτες προϊόντων» του POS τυπώνονται πλέον και ταμπελάκια για τις προσφορές του καταστήματος, "
                   "στον ίδιο εκτυπωτή ετικετών και στο ίδιο μέγεθος.", p),
         Paragraph("Τι γράφει κάθε ταμπελάκι", h)]
story += B(["Την προσφορά πάνω πάνω: «-25%», «-0,40 €», «ΠΡΟΣΦΟΡΑ» ή «2+1 ΔΩΡΟ».",
            "Το είδος, την κανονική τιμή διαγραμμένη και την τιμή προσφοράς με μεγάλα γράμματα.",
            "Το διάστημα που ισχύει (π.χ. «1/1 – 31/1») και την εταιρεία της προσφοράς."])
story += [Image(str(HERE / "promo-tag-sample.png"), width=60*mm, height=60*mm*380/500, hAlign="LEFT"),
          Paragraph("Πώς τυπώνω", h)]
story += B(["POS → «Ετικέτες προϊόντων» → «Ταμπελάκια προσφορών».",
            "Εμφανίζονται οι προσφορές που ισχύουν σήμερα και όσες ξεκινούν τις επόμενες 14 ημέρες. Είναι όλες επιλεγμένες· βγάλε το τικ από όσες δεν θέλεις.",
            "«Εκτύπωση ταμπελακιών». Ανοίγει η προεπισκόπηση και η εκτύπωση. Έως 50 ταμπελάκια τη φορά."])
story += [Paragraph("Να προσέξεις", h)]
story += B(["Η τιμή προσφοράς βγαίνει από την τρέχουσα τιμή του είδους στο κατάστημα. Αν η τιμή του είδους αλλάξει, τύπωσε ξανά το ταμπελάκι.",
            "Βάλε τα ταμπελάκια στο ράφι όταν ξεκινά η προσφορά και βγάλ' τα όταν λήγει.",
            "Αν λείπει μια προσφορά ή η τιμή δεν είναι σωστή, ρωτήστε τον υπεύθυνο."])
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Ταμπελάκια προσφορών", author="MyWorkStation").build(story)
print(OUT)
