# Credit-note negative margin warning

NEGATIVE-MARGIN-WARNINGS-01 remains with /root. LIVE FAIL before this change. Super Admin opened the Diadochou draft and saw negative markup without a margin notice. Read-only inspection verified an actual myDATA 5.2 credit note and retail VAT present on matched items. The shared invoice calculation excluded credit notes before checking line economics.

The change applies the existing calculation to eligible credit-note lines, retaining the existing gift, matching, cost, VAT and quantity checks. No change to posting, inventory or document classification. Focused local assertions verified the notice and cancellation for a synthetic credit-note line with the observed economics. Full CI and LAB are pending. Verify the notice on the existing draft as Super Admin without clicking finalization or changing any lines.
