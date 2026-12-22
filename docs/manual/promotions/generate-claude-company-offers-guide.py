#!/usr/bin/env python3
"""Απλό PDF για καταστήματα: προσφορές εταιρειών μέσω Claude (22/12/2026)."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Prosfores_Etaireion_Claude_2026-12-22.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

S = [
    ("Τι κάνει", ["Οι εταιρείες (π.χ. PepsiCo, Coca-Cola) στέλνουν προσφορές για τους πελάτες: έκπτωση %, έκπτωση σε €, "
                  "τελική τιμή ή «αγοράζεις 2, παίρνεις 1 δώρο». Το Claude τις περνά στο MyWorkStation και από την πρώτη "
                  "ημέρα το <b>POS τις εφαρμόζει αυτόματα</b> στο ταμείο. Η τιμή καταλόγου του είδους <b>δεν αλλάζει</b>."]),
    ("Ποιοι το χρησιμοποιούν", ["<b>Ιδιοκτήτης, διαχειριστής ή υπεύθυνος</b>, σε καταστήματα με ενεργή «Σύνδεση με Claude». "
                                "Ο χειριστής του POS δεν χρειάζεται να κάνει τίποτα: βλέπει την έκπτωση στην απόδειξη."]),
    ("Πού βρίσκεται", ["Στη συζήτηση με το Claude (claude.ai ή εφαρμογή Claude), όταν είναι συνδεδεμένο με το MyWorkStation. "
                       "Οι προσφορές φαίνονται μετά στο BackOffice → <b>Προσφορές</b>, όπου και απενεργοποιούνται."]),
]
steps = ["Στείλτε στο Claude την προσφορά: <b>φωτογραφία ή PDF του φυλλαδίου</b>, το <b>Excel της εταιρείας</b>, ή γράψτε την "
         "(π.χ. «Lay's 90γρ −20% από 1/1 έως 31/1 σε Αχαρνών και Ριζαρείου»).",
         "Πείτε σε ποια καταστήματα ισχύει και για ποιες ημερομηνίες.",
         "Το Claude βρίσκει κάθε είδος στον κατάλογο (κάθε γεύση και συσκευασία χωριστά) και δείχνει προεπισκόπηση: "
         "είδος, σημερινή τιμή, τιμή με την προσφορά, ημερομηνίες, καταστήματα.",
         "Γραμμές που δεν μπορούν να περάσουν φαίνονται χωριστά με τον λόγο: είδος που δεν βρέθηκε, ανενεργό, "
         "ήδη σε άλλη προσφορά τις ίδιες ημέρες, ή τελική τιμή που δεν είναι χαμηλότερη από τη σημερινή.",
         "Ελέγξτε την προεπισκόπηση και απαντήστε <b>«ναι»</b>. Μόνο τότε καταχωρίζονται. Περνούν όλες μαζί ή καμία."]
notes = ["Καταστήματα <b>διαφορετικών εταιρειών</b> έχουν δικά τους είδη: το Claude ετοιμάζει μία προεπισκόπηση ανά κατάστημα "
         "και εγκρίνετε όλες μαζί με ένα «ναι».",
         "Είδος χωρίς barcode ή που δεν υπάρχει στον κατάλογο δεν μπαίνει σε προσφορά· πρώτα πρέπει να δημιουργηθεί το είδος.",
         "Αν υπάρχει ήδη προσφορά ίδιου τύπου στο ίδιο είδος για τις ίδιες ημέρες, η νέα δεν περνά. Απενεργοποιήστε την παλιά "
         "ή αλλάξτε τις ημερομηνίες.",
         "Χωρίς ημερομηνία λήξης η προσφορά ισχύει μέχρι να την απενεργοποιήσετε.",
         "Αν το Claude δεν βλέπει τα νέα εργαλεία προσφορών, ξεκινήστε νέα συζήτηση (η λίστα εργαλείων ανανεώνεται ανά συζήτηση)."]

story = [Paragraph("Προσφορές εταιρειών μέσω Claude", title),
         Paragraph("22/12/2026 · Κεντρική λειτουργία για όλα τα καταστήματα με ενεργή «Σύνδεση με Claude».", sub)]
for head, paras in S:
    story.append(Paragraph(head, h)); story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(x, li, bulletText=f"{i}.") for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph("Φυλλάδιο: «Lay's Αλάτι 90γρ −20%, Coca-Cola 330ml 2+1, 1–31 Ιανουαρίου». Το Claude δείχνει: Lay's 2,20 € → 1,76 €, "
                       "Coca-Cola 2+1 δώρο (≈0,80 € το τεμάχιο). Μετά το «ναι», από 1/1 το POS χρεώνει 1,76 € το Lay's και στα 3 κουτάκια "
                       "Coca-Cola χρεώνει τα 2. Στις 31/1 στις 23:59 οι προσφορές λήγουν μόνες τους.", p))
story.append(Paragraph("Τι να προσέξετε", h))
story += [Paragraph(x, li, bulletText="•") for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                  title="Προσφορές εταιρειών μέσω Claude", author="MyWorkStation").build(story)
print(OUT)
