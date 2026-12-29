#!/usr/bin/env python3
"""Απλό PDF για ιδιοκτήτες/συνεργάτες: η σύνδεση MyWorkStation με το Claude."""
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
OUT = Path(__file__).with_name("MyWorkStation_Odigies_Syndesi_Claude_2026-12-26.pdf")
title = ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=3)
sub = ParagraphStyle("s", fontName="DV", fontSize=9, leading=12, textColor="#555555", spaceAfter=8)
h = ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=7, spaceAfter=2)
p = ParagraphStyle("p", fontName="DV", fontSize=10, leading=13.5)
li = ParagraphStyle("l", parent=p, leftIndent=12, bulletIndent=2)

sections = [
    ("Τι κάνει", ["Μιλάτε στο Claude όπως σε συνεργάτη και εκείνος δουλεύει μέσα στο MyWorkStation: αναφορές και έλεγχοι ταμείων, "
                  "τιμολόγια αγορών (διορθώσεις, οριστικοποίηση, τιμολόγηση, αρχειοθέτηση, πιστωτικά), είδη και τιμές λιανικής, "
                  "ετικέτες ραφιού, Price Checker, γραμμές από το myDATA χωρίς χρέωση βοηθού, πληρωμές προμηθευτών μέσα στο πρόγραμμα."]),
    ("Ποιος το χρησιμοποιεί", ["Ο ιδιοκτήτης, σε καταστήματα με ενεργό το module «Σύνδεση με Claude».",
                               "Συνεργάτες, μόνο με «Χρήση του Claude» και με τα δικά τους δικαιώματα."]),
    ("Πώς δίνει ο ιδιοκτήτης πρόσβαση", ["BackOffice → «Προσωπικό & Πρόγραμμα» → κάτω από τους εργαζόμενους, «Σύνδεση συνεργατών με Claude — οδηγίες». "
                               "Επιλέγετε κατάστημα και πατάτε «Δώσε σε όλους». Για έναν μόνο: κάρτα εργαζομένου → «Δικαιώματα» → «Backoffice» → «Χρήση του Claude»."]),
    ("Πού συνδέεται", ["Στο Claude: Ρυθμίσεις → Συνδέσεις → προσθήκη MyWorkStation με τη διεύθυνση "
                       "<b>https://myworkstation-app.onrender.com/claude-workstation/mcp</b> και σύνδεση με τον λογαριασμό σας."]),
]
exclusive = [
    "<b>Μαζικά:</b> οριστικοποίηση και τιμολόγηση έως 50 τιμολογίων μαζί, αρχειοθέτηση με αιτιολογία, αλλαγή λιανικής σε έως 200 είδη ή με ποσοστό, έως 50 νέα είδη μαζί.",
    "<b>Διορθώσεις τιμολογίων:</b> σύνολο επικεφαλίδας, «δεν είναι διπλό» με MARK, επαναφορά από αρχειοθέτηση, πιστωτικό «μόνο αξίας», πρόχειρο ως έξοδο.",
    "<b>Προμηθευτές:</b> αντιστοιχίσεις κωδικών απευθείας, συγχώνευση διπλού προμηθευτή.",
    "<b>myDATA χωρίς χρέωση βοηθού:</b> λήψη πρωτοτύπων και γραμμές από το PDF, το XML ή τη σελίδα του παρόχου.",
    "<b>Ετικέτες ραφιού:</b> έναρξη παρακολούθησης και αναφορά εκκρεμών (νέα είδη, αλλαγές τιμών).",
    "<b>Αναφορές:</b> αναλύσεις και email για όποια καταστήματα και όποιο διάστημα θέλετε.",
]
steps = ["Γράψτε τι θέλετε, π.χ. «Τιμολόγησε το τιμολόγιο Χ χωρίς κίνηση αποθήκης, γιατί παραδόθηκε σε άλλο κατάστημα».",
         "Ο Claude δείχνει πρώτα <b>προεπισκόπηση</b>: τι θα αλλάξει, ποσά, πριν και μετά.",
         "Αν συμφωνείτε, απαντήστε «ναι». Χωρίς ρητό ναι δεν αλλάζει τίποτα.",
         "Ο Claude εκτελεί και επιβεβαιώνει το αποτέλεσμα. Κάθε ενέργεια καταγράφεται με χρήστη και αιτιολογία."]
example = ("Παράδειγμα: «Ανέβασε 5% τη λιανική στο νερό Χ». Ο Claude δείχνει κόστος, παλιά και νέα τιμή και περιθώριο. Μετά το «ναι» "
           "η τιμή αλλάζει και η ετικέτα του ραφιού μπαίνει στις εκκρεμείς. Στο POS πατάτε «ετικέτες για εκτύπωση» (επάνω μπάρα) → "
           "«Πρόσθεσε τις εκκρεμείς» → «Εκτύπωση όλων» → «Ναι, σημείωσέ τες ως τυπωμένες».")
notes = ["Μετά από ενημέρωση του MyWorkStation αποσυνδέστε και ξανασυνδέστε το MyWorkStation στο Claude, για να φανούν τα νέα.",
         "Αν ο Claude πει «η προετοιμασία έληξε», ζητήστε του να την ξαναετοιμάσει.",
         "Τράπεζες και πληρωμές εκτός προγράμματος δεν γίνονται από τον Claude."]

story = [Paragraph("Σύνδεση MyWorkStation με Claude", title),
         Paragraph("Οδηγίες για ιδιοκτήτες και συνεργάτες · 26/12/2026", sub)]
for head, paras in sections:
    story.append(Paragraph(head, h))
    story += [Paragraph(x, p) for x in paras]
story.append(Paragraph("Μόνο με το module Claude", h))
story.append(Paragraph("Τα παρακάτω δεν έχουν κουμπί στο πρόγραμμα. Γίνονται μόνο μέσω Claude.", p))
story += [Paragraph("• " + x, li) for x in exclusive]
story.append(Paragraph("Πώς λειτουργεί", h))
story += [Paragraph(f"{i}. {x}", li) for i, x in enumerate(steps, 1)]
story.append(Paragraph("Παράδειγμα", h))
story.append(Paragraph(example, p))
story.append(Paragraph("Καλό να ξέρετε", h))
story += [Paragraph("• " + x, li) for x in notes]
SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm).build(story)
print(OUT)
