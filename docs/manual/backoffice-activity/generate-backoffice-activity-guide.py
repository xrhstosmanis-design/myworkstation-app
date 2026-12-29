#!/usr/bin/env python3
"""Απλό PDF για ιδιοκτήτες και χρήστες BackOffice: εβδομαδιαία αναφορά BackOffice (26/12/2026)."""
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
pdfmetrics.registerFontFamily("DV", normal="DV", bold="DVB", italic="DV", boldItalic="DVB")
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Evdomadiaia_Anafora_BackOffice_2026-12-26.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=6)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.4)
li = ParagraphStyle("l", parent=p, leftIndent=14, bulletIndent=2)

S = [
    ("Τι κάνει", None, ["Κάθε Δευτέρα πρωί ο ιδιοκτήτης λαμβάνει email με PDF: τι έκανε κάθε χρήστης του BackOffice την προηγούμενη εβδομάδα, "
        "πόσο χρόνο είχε ενέργειες και πόσο ήταν συνδεδεμένος χωρίς καταγεγραμμένη ενέργεια."]),
    ("Ποιος τη χρησιμοποιεί", None, ["Μόνο ο ιδιοκτήτης, σε καταστήματα με ενεργό module «Σύνδεση με Claude». Αφορά όσους μπαίνουν στο BackOffice με δικό τους λογαριασμό. "
        "Η δουλειά στο ταμείο δεν μετράει."]),
    ("Πού βρίσκεται", None, ["BackOffice, στο μενού «Προσωπικό & Πρόγραμμα», κάτω από τους εργαζόμενους, στην ενότητα «Εβδομαδιαία αναφορά BackOffice — χρόνος και εργασίες»."]),
    ("Πώς ενεργοποιείται", "n", ["Ενημερώστε πρώτα τους εργαζόμενους ότι θα καταγράφεται ο χρόνος τους στο BackOffice.",
        "Επιλέξτε κατάστημα, ελέγξτε το email σας, βάλτε το τικ της ενημέρωσης και πατήστε «Ενεργοποίηση».",
        "Κάθε χρήστης βλέπει ένα μήνυμα όταν ξανανοίξει το BackOffice και πατά «Το διάβασα». Η καταγραφή του αρχίζει από εκείνη τη στιγμή.",
        "Με το «Τελευταίες 7 ημέρες» βλέπετε τα στοιχεία χωρίς να περιμένετε τη Δευτέρα."]),
    ("Τι σημαίνουν οι χρόνοι", "b", ["<b>Ενεργός χρόνος:</b> διαστήματα με ενέργειες, με κενό έως 10 λεπτά.",
        "<b>Χωρίς καταγεγραμμένη ενέργεια:</b> η σελίδα ήταν ανοιχτή, αλλά δεν έγινε κάτι στο πρόγραμμα. <b>Δεν σημαίνει ότι ο εργαζόμενος δεν εργαζόταν.</b> "
        "Μπορεί να παραλάμβανε εμπόρευμα, να μιλούσε με προμηθευτή ή να εξυπηρετούσε πελάτη."]),
    ("Παράδειγμα", None, ["Η Μαρία κάνει ενέργειες από 09:00 έως 09:30 και αφήνει τη σελίδα ανοιχτή έως τις 10:31, όταν ανοίγει το επόμενο τιμολόγιο. "
        "Η αναφορά γράφει περίπου 32 λεπτά ενεργό χρόνο και 1 ώρα χωρίς καταγεγραμμένη ενέργεια (09:31–10:31). Ο ιδιοκτήτης τη ρωτά και μαθαίνει ότι έκανε παραλαβή."]),
    ("Τι ισχύει για τους εργαζόμενους", "b", ["Δεν καταγράφεται η οθόνη, η πληκτρολόγηση ή τι κάνουν σε άλλα προγράμματα.",
        "Τα στοιχεία τα βλέπει ο ιδιοκτήτης και, μόνο για τεχνική υποστήριξη, το MyWorkStation. Για ερωτήσεις ή για τα στοιχεία που τους αφορούν, απευθύνονται σε αυτόν.",
        "Ο χρόνος ανά ημέρα διαγράφεται από το πρόγραμμα μετά από 90 ημέρες. Τα PDF που έχουν σταλεί μένουν στο email του ιδιοκτήτη."]),
    ("Προσοχή", "b", ["Τα στοιχεία είναι προσωπικά δεδομένα. Μην προωθείτε την αναφορά σε άλλους.",
        "Συμβουλευτείτε τον νομικό ή τον λογιστή σας για την ενημέρωση των εργαζομένων πριν την ενεργοποίηση.",
        "Αν κάποιος λείπει από τους χρόνους, συνήθως δεν έχει πατήσει ακόμη «Το διάβασα»."]),
]
story = [Paragraph("Εβδομαδιαία αναφορά BackOffice", title), Paragraph("26/12/2026 · Κλειστή αρχικά σε όλα τα καταστήματα. Την ανοίγει ο ιδιοκτήτης.", sub)]
for head, kind, rows in S:
    story.append(Paragraph(head, h))
    for i, x in enumerate(rows, 1):
        story.append(Paragraph(x, li if kind else p, **({"bulletText": f"{i}." if kind == "n" else "•"} if kind else {})))
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=14*mm, bottomMargin=12*mm,
                  title="Εβδομαδιαία αναφορά BackOffice", author="MyWorkStation").build(story)
print(OUT)
