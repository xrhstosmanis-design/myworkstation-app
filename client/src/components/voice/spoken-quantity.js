// Μετατρέπει φωνητική ή γραπτή ποσότητα σε ακέραιο 1–99. Επιστρέφει null αν δεν αναγνωρίζεται.
const WORDS = {
  "ένα": 1, "ενα": 1, "μία": 1, "μια": 1, "ένας": 1, "ενας": 1,
  "δύο": 2, "δυο": 2, "τρία": 3, "τρια": 3, "τέσσερα": 4, "τεσσερα": 4, "τέσσερις": 4, "τεσσερις": 4,
  "πέντε": 5, "πεντε": 5, "έξι": 6, "εξι": 6, "επτά": 7, "επτα": 7, "οκτώ": 8, "οκτω": 8,
  "εννιά": 9, "εννια": 9, "εννέα": 9, "εννεα": 9, "δέκα": 10, "δεκα": 10,
};

function stripAccents(text) {
  return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function parseSpokenQuantity(text) {
  const raw = String(text ?? "").trim();
  const digits = raw.match(/\d+/);
  if (digits) {
    const n = Number(digits[0]);
    return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
  }
  const words = stripAccents(raw).replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter(Boolean);
  for (const word of words) {
    if (Object.prototype.hasOwnProperty.call(WORDS, word)) return WORDS[word];
  }
  return null;
}
