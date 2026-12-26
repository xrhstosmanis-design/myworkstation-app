#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: έλεγχος προμηθευτών και μηνιαία καρτέλα πελάτη μέσω Claude (26/12/2026)."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Kartela_Promithefton_Claude_2026-12-26.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=6)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=6, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.2)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

intro = [
    ("Τι κάνει", ["Κάθε μήνα συγκρίνει τα τιμολόγια του MyWorkStation με το myDATA, τις πληρωμές και τα υπόλοιπα κάθε προμηθευτή. "
                  "Στο τέλος του μήνα ζητά από τους προμηθευτές την <b>καρτέλα πελάτη</b> και, όταν απαντήσουν, τη συγκρίνει μόνο του "
                  "και σας γράφει τι δεν συμφωνεί. Δεν αλλάζει κανένα στοιχείο."]),
    ("Ποιοι το χρησιμοποιούν", ["Ο <b>ιδιοκτήτης</b> και οι <b>υπεύθυνοι</b> που λαμβάνουν τις αναφορές, σε καταστήματα με ενεργή "
                                "«Σύνδεση με Claude». Οι χειριστές του POS δεν κάνουν τίποτα."]),
    ("Πού βρίσκεται", ["Στα email σας και στο Claude (claude.ai ή εφαρμογή Claude) συνδεδεμένο με το MyWorkStation. Τα email "
                       "προμηθευτών συμπληρώνονται και στο BackOffice, στην καρτέλα κάθε προμηθευτή (πεδίο e-mail)."]),
]
steps = ["<b>Email προμηθευτών:</b> για να φύγει αίτημα, ο προμηθευτής χρειάζεται email. Γράψτε στο Claude «Βρες τα email των "
         "προμηθευτών της Διαδόχου»: προτείνει όσα βρίσκει στα τιμολόγια και τα περνά με το «ναι» σας. Τα υπόλοιπα τα περνάτε στο BackOffice.",
         "<b>Τελευταία μέρα του μήνα, 20:00:</b> έρχεται email με τους προμηθευτές που είχαν κίνηση, ποιοι έχουν email, ποιοι όχι, "
         "και τις διαφορές με το myDATA (τιμολόγια που λείπουν από κάθε πλευρά, διαφορές ποσού).",
         "Γράψτε στο Claude «Στείλε τα αιτήματα καρτέλας της Διαδόχου για Δεκέμβριο». Βλέπετε τη λίστα και απαντάτε <b>«ναι»</b>. "
         "Φεύγει ένα email σε κάθε προμηθευτή, μία φορά τον μήνα.",
         "Όταν ο προμηθευτής απαντήσει με PDF ή Excel, το MyWorkStation τη διαβάζει μόνο του και σας στέλνει email: «συμφωνεί» "
         "ή «υπάρχουν διαφορές», με κάθε τιμολόγιο (αριθμός, ημερομηνία, ποσό), τις πληρωμές και το υπόλοιπο.",
         "Για όλη την εικόνα: «Δείξε μου τις καρτέλες προμηθευτών της Διαδόχου για Δεκέμβριο»."]
notes = ["Η καρτέλα διαβάζεται αυτόματα μόνο αν είναι <b>Excel ή PDF με κείμενο</b>. Αν είναι σκαναρισμένη εικόνα, το email σας το "
         "λέει· στείλτε τη στο Claude για σύγκριση.",
         "Ο προμηθευτής πρέπει να απαντήσει στο ίδιο email, κρατώντας στο θέμα τον κωδικό [ΚΑΡΤΕΛΑ …].",
         "Τιμολόγιο παλαιότερου μήνα που καταχωρίστηκε αργότερα δεν φαίνεται ως λάθος: η σύγκριση ψάχνει και στους προηγούμενους μήνες.",
         "Διαφορά στις πληρωμές σημαίνει συνήθως πληρωμή από τράπεζα που δεν έχει περαστεί στο MyWorkStation."]

story = [Paragraph("Έλεγχος προμηθευτών και καρτέλα πελάτη", title),
         Paragraph("26/12/2026 · Για καταστήματα με ενεργή «Σύνδεση με Claude» (Διαδόχου από 25/12/2026).", sub)]
for head, paras in intro:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("Ο ΜΑΝΤΖΙΛΑΣ απαντά με Excel. Το email γράφει: «Στην καρτέλα, λείπει από το MyWorkStation: ΜΑΝΤΖΙΛΑΣ ΤΔΑ 16641 της 20/12/2026 "
                       "(268,11 €)· Πληρωμές: καρτέλα 400,00 €, MyWorkStation 300,00 €». Ελέγχετε αν λείπει το τιμολόγιο και αν "
                       "μια πληρωμή 100 € έγινε από τράπεζα.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=17*mm, rightMargin=17*mm, topMargin=14*mm, bottomMargin=14*mm,
                  title="Έλεγχος προμηθευτών και καρτέλα πελάτη", author="MyWorkStation").build(story)
print(OUT)
