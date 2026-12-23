#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: αρίθμηση αποδείξεων ταμειακής στον έλεγχο ταμείων (22/12/2026)."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Arithmisi_Apodeixeon_2026-12-22.pdf")
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=8, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=14, bulletIndent=2)
steps = ["Ανοίξτε το κατάστημα στο BackOffice και πηγαίνετε στον έλεγχο ταμείων.",
         "Επιλέξτε την ημέρα ή το διάστημα που σας ενδιαφέρει.",
         "Βρείτε την ενότητα «Αρίθμηση αποδείξεων ταμειακής», κάτω από τις βάρδιες.",
         "Αν λείπουν αριθμοί, δείτε την ώρα του κενού και συγκρίνετε με το Ζ της ίδιας ημέρας."]
story = [Paragraph("Αρίθμηση αποδείξεων ταμειακής", t),
         Paragraph("22/12/2026 · Για ιδιοκτήτες και υπευθύνους που βλέπουν τον έλεγχο ταμείων στο BackOffice.", s),
         Paragraph("Τι κάνει", h),
         Paragraph("Δείχνει αν λείπουν αριθμοί αποδείξεων ανάμεσα σε όσες πέρασαν από το POS. Μόνο προβάλλει στοιχεία και δεν αλλάζει τίποτα.", p),
         Paragraph("Σε ποια καταστήματα εμφανίζεται", h),
         Paragraph("Όπου η ταμειακή επιστρέφει αριθμό απόδειξης στο πρόγραμμα (σύνδεση FTEXT, όπως στη Ριζαρείου). "
                   "Στις ταμειακές RBS δεν εμφανίζεται, γιατί δεν επιστρέφουν αριθμό. Εκεί ο έλεγχος γίνεται με το Ζ.", p),
         Paragraph("Πώς το βλέπετε", h)]
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story += [Paragraph("Παράδειγμα", h)]
tab = Table([["Τελευταία απόδειξη πριν", "Επόμενη στο POS", "Λείπουν"], ["Νο 68, 10:02", "Νο 87, 11:12", "69–86 (18 αποδείξεις)"]],
            colWidths=[55*mm, 50*mm, 55*mm])
tab.setStyle(TableStyle([("FONT", (0,0), (-1,-1), "DV", 9), ("FONT", (0,0), (-1,0), "DVB", 9), ("GRID", (0,0), (-1,-1), 0.4, "#999999"),
                         ("BACKGROUND", (0,0), (-1,0), "#eeeeee"), ("VALIGN", (0,0), (-1,-1), "MIDDLE")]))
story += [tab, Paragraph("Τι σημαίνει ένα κενό", h)]
story += [Paragraph(x, li, bulletText="•") for x in [
    "<b>Ένας αριθμός:</b> συνήθως κάρτα που δεν ολοκληρώθηκε.",
    "<b>Πολλοί συνεχόμενοι:</b> ίσως κόπηκαν αποδείξεις απευθείας στην ταμειακή. Τότε οι πωλήσεις λείπουν από το POS και το απόθεμα.",
    "Το κενό δεν αποδεικνύει λάθος του χειριστή. Χρειάζεται σύγκριση με το Ζ."]]
story += [Paragraph("Για τους χειριστές", h),
          Paragraph("Αν χρειαστεί να κόψετε απόδειξη απευθείας στην ταμειακή, σημειώστε ώρα και ποσό και ενημερώστε τον υπεύθυνο.", p)]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Αρίθμηση αποδείξεων ταμειακής", author="MyWorkStation").build(story)
print(OUT)
