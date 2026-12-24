"""python3 generate-one-screen-payment-guide.py <εικόνα οθόνης> <έξοδος.pdf>"""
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
w, h = ImageReader(image).getSize(); width = 150 * mm
steps = ['Πληρωμές → <b>Πληρωμή προμηθευτή</b>. Διάλεξε ή φωτογράφισε το <b>τιμολόγιο</b>.', 'Πάτησε <b>ΠΛΗΡΩΜΕΝΟ</b> και «Μετρητά από ενεργή βάρδια».', 'Επέστρεψες κενά ή τελάρα; Γράψε το ποσό τους.', 'Έχεις πιστωτικό; <b>Τσέκαρέ το</b> στη λίστα. Αν δεν υπάρχει, πάτησε «Φωτογραφία πιστωτικού» και έλεγξε ποσό και αριθμό.', 'Δώσε στον πωλητή <b>ακριβώς το ποσό στο πράσινο πλαίσιο</b> και πάτησε ΠΛΗΡΩΜΗ.']
S = [P('Πληρωμή προμηθευτή σε μία οθόνη', h1), P('MyWorkStation · Οδηγός για χειριστές και ιδιοκτήτες · 24/12/2026', t),
     P('Τι κάνει', h2), P('Αφαιρεί κενά και πιστωτικό από το τιμολόγιο και δείχνει πόσα μετρητά δίνεις. Δεν χρειάζεται δεύτερη οθόνη ή ξεχωριστός συμψηφισμός.', t),
     P('Ποιος τη χρησιμοποιεί', h2), P('Χειριστής με δικαίωμα πληρωμών προμηθευτή και πληρωμών ίδιας βάρδιας, με ανοιχτή βάρδια.', t),
     P('Βήματα', h2)] + [P(f'<b>{i}.</b> {s}', t) for i, s in enumerate(steps, 1)] + [
     P('Παράδειγμα', h2), Image(image, width, width * h / w), Spacer(1, 4),
     P('Πρόσεξε', h2), P('• Το πιστωτικό της ίδιας ημέρας μπαίνει μόνο του. Αν ο πωλητής δεν το αφαίρεσε, βγάλε το τσεκ.', t),
     P('• Αν δεις «ΞΑΝΑ ΤΟ ΠΙΣΤΩΤΙΚΟ», πάτησέ το. <b>Μην ξανακάνεις πληρωμή.</b>', t),
     P('• Με τράπεζα ή κάρτα το πιστωτικό δεν αφαιρείται εδώ.', t)]
SimpleDocTemplate(out, pagesize=A4, leftMargin=20*mm, rightMargin=20*mm, topMargin=14*mm, bottomMargin=12*mm, title='Πληρωμή προμηθευτή σε μία οθόνη').build(S)
