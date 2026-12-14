# Jumbo LAB clip upload · 2026-12-14

The LAB-POS-01 return at 14:24:31 Athens triggered a CLIP command. The Windows Connector sent `CLIP` with `video/mp4` to `/chunks`, but the Jumbo validation accepted only JPEG snapshots and returned HTTP 400. The route now accepts MP4 for a claimed and event-linked Jumbo LAB clip under the existing feature flag, with device and camera binding and final size and checksum checks.

Node syntax and eight focused upload guard cases passed. CI, deployment, and 10-second silent playback from the same Audit row remain to be verified.
