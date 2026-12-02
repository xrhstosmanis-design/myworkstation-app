# RFID exit pilot

Ownership claim #4464. Status: source and local checks only. Physical hardware and LAB acceptance remain open. No store was enabled.

## Flow

- BackOffice → Αποθήκη → Ετικέτες RFID. In an enabled pilot store an owner or manager associates each EPC with its active catalogue product and can load recent exit readings.
- At POS, scan each tag into Ετικέτες RFID καλαθιού before checkout. The UI links the matching EPCs only after the POS confirms the same checkout. The server verifies store, checkout ID, completed payment, unreversed retail sale and line quantities. Sale, financial posting and stock writes stay in the existing POS flow. Tag-link errors leave the completed sale intact and show a reminder to check the sale.
- An exit observation records the EPC, product if found, exit device name and event time. The POS warns about new, registered tags without a payment association. Unknown EPCs, reviewed/reversed sales and paid EPCs are visible to managers in history. A read does not prove a theft.

## Connector contract

- Pilot rollout requires the intended isolated store ID in `MWS_RFID_STORE_IDS` and an active `STORE_MODE` entitlement.
- Pair the gateway using the existing store pairing process and platform `MWS_RFID_EXIT`. Give it the exit name to display. The inbound endpoint uses the resulting revocable store-device bearer token. No application JWT or checkout credential should be installed on the reader gateway.
- The vendor adapter posts to `POST /api/cloud/v1/device/rfid-exit/reads` with a JSON body containing an `eventId` UUID, a hexadecimal `epc` and an `occurredAt` ISO 8601 timestamp with timezone. Submit a crossing observation from a configured exit read zone. Retry the same observation with its original event ID. The response is `PAID_TAG`, `UNPAID_TAG`, `UNKNOWN_TAG` or `REVIEW_SALE`.
- A physical adapter needs the purchased reader model, documented protocol, read-zone configuration, and synchronized clocks. Test the same product with two separate EPCs, one linked to a completed paid sale and one unlinked. Verify product naming, the correct exit, nearby shelf exclusion, debounce, disconnected operation, delayed payment, and reversals. No physical reader adapter was selected or tested here.
