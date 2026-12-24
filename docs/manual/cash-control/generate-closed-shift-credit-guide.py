"""python3 generate-closed-shift-credit-guide.py <εικόνα οθόνης> <έξοδος.pdf>"""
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
w, h = ImageReader(image).getSize(); width = 140 * mm
steps = ['BackOffice → Πληρωμές → <b>Πιστωτικό σε κλειστή βάρδια</b>.', 'Βρες το πιστωτικό και την πληρωμή του και πάτησε <b>Επιλογή</b>.', 'Έλεγξε το ποσό «<b>πήρε ο πωλητής</b>» και τη νέα διαφορά της βάρδιας.', 'Γράψε αιτιολογία και πάτησε <b>Ναι, πήρε …</b>']
S = [P('Πιστωτικό σε κλειστή βάρδια', h1), P('MyWorkStation · Οδηγός για ιδιοκτήτες · 24/12/2026', t),
     P('Πότε το χρειάζεσαι', h2), P('Ο πωλητής πήρε λιγότερα μετρητά λόγω πιστωτικού, αλλά το πιστωτικό δεν πέρασε πριν κλείσει η βάρδια. Η βάρδια δείχνει πλεόνασμα που δεν υπάρχει.', t),
     P('Ποιος το κάνει', h2), P('Μόνο ο ιδιοκτήτης ή ο διαχειριστής της εταιρείας. Όσο η βάρδια είναι ανοιχτή, το πιστωτικό περνάει από το ταμείο.', t),
     P('Βήματα', h2)] + [P(f'<b>{i}.</b> {s}', t) for i, s in enumerate(steps, 1)] + [
     P('Παράδειγμα', h2), Image(image, width, width * h / w), Spacer(1, 4),
     P('Πρόσεξε', h2), P('• Τα μετρημένα μετρητά δεν αλλάζουν. Αλλάζει μόνο η διαφορά της βάρδιας.', t),
     P('• Αν βγει προειδοποίηση για έλλειμμα, ρώτησε πρώτα πόσα μετρητά δόθηκαν.', t),
     P('• <b>Μην</b> το περάσεις ως επιστροφή μετρητών σε νέα βάρδια. Θα βγάλει έλλειμμα εκεί.', t)]
SimpleDocTemplate(out, pagesize=A4, leftMargin=20*mm, rightMargin=20*mm, topMargin=14*mm, bottomMargin=12*mm, title='Πιστωτικό σε κλειστή βάρδια').build(S)
