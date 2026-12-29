"""python3 generate-excise-split-guide.py <εικόνα οθόνης> <έξοδος.pdf>"""
import sys
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle as St
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph as P, Spacer, Image

F = '/usr/share/fonts/truetype/dejavu/DejaVuSans'
pdfmetrics.registerFont(TTFont('D', F + '.ttf')); pdfmetrics.registerFont(TTFont('B', F + '-Bold.ttf'))
pdfmetrics.registerFontFamily('D', normal='D', bold='B', italic='D', boldItalic='B')
green = HexColor('#0b6249')
h1, h2, t = St('1', fontName='B', fontSize=19, leading=25, textColor=green), St('2', fontName='B', fontSize=13, leading=18, spaceBefore=9, spaceAfter=3, textColor=green), St('t', fontName='D', fontSize=11.5, leading=17)
image, out = sys.argv[1:3]
w, h = ImageReader(image).getSize(); width = 145 * mm
S = [P('Τιμολόγιο με γραμμή ΕΦΚ', h1), P('MyWorkStation · Οδηγός για όσους περνούν τιμολόγια · 28/12/2026', t),
     P('Τι είναι', h2), P('Ο Ειδικός Φόρος Κατανάλωσης είναι φόρος των ειδών, όχι προϊόν. Το ποσό του μπαίνει στα είδη και η γραμμή φεύγει.', t),
     P('Βήματα', h2)] + [P(f'<b>{i}.</b> {x}', t) for i, x in enumerate([
         'Στη γραμμή του ΕΦΚ πάτησε <b>Μοίρασε τον ΕΦΚ</b>.',
         'Γράψε σε κάθε είδος τον ΕΦΚ που γράφει το χαρτί στη στήλη Ε.Φ.Κ.',
         'Όταν γράψει <b>Μοιράστηκε όλος ο ΕΦΚ</b>, πάτησε <b>Αποθήκευση</b>.',
         'Συνέχισε κανονικά με την οριστικοποίηση.'], 1)] + [
     P('Παράδειγμα', h2), Image(image, width, width * h / w), Spacer(1, 4),
     P('Καλό είναι να ξέρεις', h2), P('• Το σύνολο του τιμολογίου μένει ίδιο. Αλλάζει το κόστος κάθε είδους.', t),
     P('• Αν το χαρτί δεν γράφει ΕΦΚ ανά είδος, τσέκαρε τα είδη που τον έχουν και πάτησε <b>Μοίρασμα ανά τεμάχιο</b>. Ταιριάζει μόνο σε είδη ίδιου μεγέθους.', t),
     P('• Αν δεν ξέρεις ποια είδη έχουν ΕΦΚ, ρώτησε τον υπεύθυνο.', t)]
SimpleDocTemplate(out, pagesize=A4, leftMargin=20*mm, rightMargin=20*mm, topMargin=14*mm, bottomMargin=12*mm, title='Τιμολόγιο με γραμμή ΕΦΚ').build(S)
