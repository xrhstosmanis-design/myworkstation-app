"""Απλό PDF ενημέρωσης: Ασυνήθιστες Κινήσεις Χειριστών (κανόνας 30/11/2026)."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
pdfmetrics.registerFont(TTFont("DV", str(FONT_DIR / "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("DVB", str(FONT_DIR / "DejaVuSans-Bold.ttf")))

OUT = Path(__file__).with_name("MyWorkStation_Odigies_Asynithistes_Kiniseis_Xeiriston_2026-12-20.pdf")
BLUE = colors.HexColor("#1d4ed8")
GREY = colors.HexColor("#475569")

title = ParagraphStyle("t", fontName="DVB", fontSize=17, leading=21, textColor=BLUE, spaceAfter=2)
sub = ParagraphStyle("s", fontName="DV", fontSize=9.5, leading=13, textColor=GREY, spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11.5, leading=15, textColor=BLUE, spaceBefore=7, spaceAfter=3)
body = ParagraphStyle("b", fontName="DV", fontSize=10.5, leading=14.5)
bullet = ParagraphStyle("l", parent=body, leftIndent=12, bulletIndent=2, spaceAfter=1.5)


def bullets(items, numbered=False):
    return [Paragraph(text, bullet, bulletText=(f"{i}." if numbered else "•")) for i, text in enumerate(items, 1)]


story = [
    Paragraph("Ασυνήθιστες κινήσεις χειριστών", title),
    Paragraph("MyWorkStation · Οδηγίες χρήσης · 20/12/2026 · Διαθέσιμο μόνο στα καταστήματα όπου έχει ενεργοποιηθεί το module", sub),

    Paragraph("Τι κάνει", h),
    Paragraph("Δείχνει για κάθε χειριστή πόσες <b>αφαιρέσεις ειδών και ακυρώσεις καλαθιού</b>, "
              "<b>μειώσεις τιμής</b> στο POS και <b>επιστροφές</b> έκανε, και τις συγκρίνει με τους υπόλοιπους χειριστές "
              "του ίδιου καταστήματος. Η σύγκριση γίνεται ανά 100 είδη που πέρασε ο καθένας στο ταμείο, ώστε να είναι δίκαιη "
              "για όποιον δουλεύει περισσότερες ώρες. Όταν κάποιος έχει διπλάσιο ή μεγαλύτερο ποσοστό, εμφανίζεται ένδειξη για έλεγχο.", body),

    Paragraph("Ποιοι τη χρησιμοποιούν", h),
    *bullets([
        "<b>Ιδιοκτήτης και υπεύθυνος:</b> βλέπουν την προβολή για το κατάστημά τους.",
        "<b>Χειριστές:</b> δεν έχουν πρόσβαση. Δεν χρειάζεται να κάνουν κάτι διαφορετικό στο ταμείο· η καταγραφή γίνεται ήδη αυτόματα.",
    ]),

    Paragraph("Πού βρίσκεται", h),
    Paragraph("BackOffice → <b>Εμπορικές λειτουργίες</b> → καρτέλα <b>«Ασυνήθιστες κινήσεις χειριστών»</b>.", body),

    Paragraph("Πώς λειτουργεί", h),
    *bullets([
        "Επίλεξε το κατάστημα στο πάνω μέρος της σελίδας.",
        "Άνοιξε την καρτέλα «Ασυνήθιστες κινήσεις χειριστών». Εμφανίζονται αυτόματα οι τελευταίες 7 ημέρες.",
        "Για άλλη περίοδο, άλλαξε τα «Από» και «Έως» (έως 92 ημέρες) και πάτησε <b>Εμφάνιση</b>.",
        "Πάνω βλέπεις όσους χρειάζονται έλεγχο, με εξήγηση σε απλά λόγια. Κάτω υπάρχει πίνακας με όλους τους χειριστές.",
    ], numbered=True),
    Paragraph("Η σελίδα μόνο εμφανίζει στοιχεία. Δεν αλλάζει πωλήσεις, ταμείο ή απόθεμα.", body),

    Paragraph("Στο ημερήσιο email", h),
    Paragraph("Όπου είναι ενεργό το module, η αυτόματη <b>ημερήσια αναφορά ταμείων</b> έχει στο τέλος την ενότητα "
              "<b>«Ασυνήθιστες κινήσεις χειριστών»</b> για την ημέρα της αναφοράς. Γράφει μόνο τους χειριστές που αξίζει να "
              "ελεγχθούν, ή «Δεν βρέθηκαν ασυνήθιστες κινήσεις». Δεν χρειάζεται καμία ρύθμιση. Η ενότητα μετρά την ημέρα από την "
              "ώρα έναρξης του καταστήματος, ενώ η σελίδα μετρά 00:00–24:00, οπότε μικρές διαφορές για κινήσεις νωρίς το πρωί είναι φυσιολογικές.", body),

    Paragraph("Παράδειγμα", h),
    Table([[Paragraph("Ο χειριστής Α έκανε 6 μειώσεις τιμής σε 500 είδη, ενώ οι υπόλοιποι χειριστές καμία. Η σελίδα δείχνει: "
                      "<i>«Μειώσεις τιμής στο POS: 6 κινήσεις (12,00 €) ενώ οι υπόλοιποι χειριστές δεν έχουν καμία.»</i> "
                      "Ο ιδιοκτήτης ανοίγει το Audit για εκείνες τις ημέρες και ρωτά τον χειριστή τι συνέβη.", body)]],
          colWidths=[170 * mm],
          style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#eff6ff")),
                            ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#bfdbfe")),
                            ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                            ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)])),

    Paragraph("Τι να προσέξετε", h),
    *bullets([
        "Η ένδειξη <b>δεν είναι απόδειξη λάθους ή παράβασης</b>. Είναι σημείο για έλεγχο, με το Audit, την κάμερα ή τον ίδιο τον χειριστή.",
        "Οι αφαιρέσεις ειδών και οι ακυρώσεις καλαθιού μετριούνται μαζί, γιατί κάποιοι χειριστές ακυρώνουν όλο το καλάθι αντί να αφαιρούν ένα είδος.",
        "Ένδειξη εμφανίζεται μόνο όταν ο χειριστής έχει τουλάχιστον 5 τέτοιες κινήσεις και τουλάχιστον 30 είδη στην περίοδο.",
        "Αν βλέπεις μήνυμα ότι το module δεν είναι ενεργό, ζήτησε ενεργοποίηση από τη MyWorkStation.",
    ]),
]

doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=16 * mm, bottomMargin=14 * mm,
                        title="Ασυνήθιστες κινήσεις χειριστών — Οδηγίες", author="MyWorkStation")
doc.build(story)
print(OUT)
