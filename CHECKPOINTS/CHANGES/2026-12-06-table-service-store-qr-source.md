# Table service store QR · source candidate · 06/12/2026

Ownership claim #4559 merged at a88906f54404d0925deb50e9cfea9054cd38ee9b after successful CI 47688572247. Source branch: `fix/table-service-qr-20261206`.

The BackOffice table-service view offers a QR for the selected store. The QR image is generated in the browser and encodes the existing Store Mode URL without credentials. A direct link and PNG download are available. The read-only view does not show the control. Store selection no longer resets to the default immediately after a manual selection.

Acceptance remains NOT TESTED on an installed device. After release, scan the QR for two eligible stores and confirm Store Mode opens the matching store and still applies personal PIN, operator rights and the existing mobile waiter entry. No transaction or data mutation is required by this QR acceptance.
