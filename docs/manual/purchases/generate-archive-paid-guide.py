#!/usr/bin/env python3
"""Απλό PDF: αρχειοθέτηση παλιών πληρωμένων τιμολογίων πριν από την απογραφή (25/12/2026)."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Arxeiothetisi_Pliromenon_2026-12-25.pdf")
t = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
s = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=8, spaceAfter=3)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=14)
li = ParagraphStyle("l", parent=p, leftIndent=14, bulletIndent=2, spaceAfter=2)
story = [Paragraph("Παλιά πληρωμένα τιμολόγια: αρχειοθέτηση", t), Paragraph("25/12/2026 · Για ιδιοκτήτες που χρησιμοποιούν το Claude με το MyWorkStation.", s)]
for title, items in [
    ("Πότε το χρειάζεστε", ["Ένα πρόχειρο τιμολόγιο αγοράς είναι <b>πριν από την απογραφή</b> και έχει ήδη πληρωθεί. Τα είδη του μετρήθηκαν στην απογραφή, άρα δεν πρέπει να καταχωριστεί ξανά."]),
    ("Πώς γίνεται", ["Ζητήστε από το Claude: «Αρχειοθέτησε τα παλιά τιμολόγια πριν από την απογραφή, και τα πληρωμένα».",
                     "Ελέγξτε τη λίστα που δείχνει (προμηθευτής, αριθμός, ποσό, αιτιολογία).", "Απαντήστε «ναι». Αν κάποιο δεν επιτρέπεται, γράφει τον λόγο."]),
    ("Τι ισχύει", ["Τα πληρωμένα τα αρχειοθετεί μόνο ο ιδιοκτήτης ή ο Super Admin.", "Η ημερομηνία του τιμολογίου πρέπει να είναι πριν από οριστική απογραφή με τουλάχιστον 100 μετρημένα είδη.",
                   "Η πληρωμή <b>δεν αλλάζει</b>: μένει στη βάρδια και στην καρτέλα του προμηθευτή.", "Το απόθεμα δεν αλλάζει.", "Η αιτιολογία καταγράφεται. Αν έγινε λάθος, ζητήστε «επαναφορά από αρχειοθέτηση»."]),
    ("Μετά: υπόλοιπο προμηθευτή", ["Αφού η πληρωμή μένει χωρίς τιμολόγιο, ο προμηθευτής μπορεί να δείχνει πιστωτικό υπόλοιπο.",
                                    "Διορθώνεται στο BackOffice: Προμηθευτές → «Διόρθωση υπολοίπου». Συμφωνήστε πρώτα το ποσό με τον προμηθευτή."])]:
    story.append(Paragraph(title, h)); story += [Paragraph(x, li, bulletText="•") for x in items]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm, title="Αρχειοθέτηση πληρωμένων τιμολογίων", author="MyWorkStation").build(story)
print(OUT)
