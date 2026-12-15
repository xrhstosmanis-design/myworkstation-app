# Store Chat photo QR

Claim #4733. The web Chat attachment sheet adds a QR link to the selected store and category. The phone signs in through the existing mobile Chat, opens the attachment sheet, and submits through the existing authenticated message route. The QR contains only a navigation URL. Camera capture uses the existing chat attachment constraints, permissions, and cash-date input.

Pending CI and LAB. Verify on a phone that scanning opens the selected LAB store and category, the captured image appears there after Send, and disabled photo permissions still prevent sending. No production deployment is part of this source change.
