# Jumbo LAB Connector startup repair

The installed #4710 script failed parsing before heartbeat. The two HLS regex anchors were corrupted by JavaScript replacement expansion inserting duplicate copies of the old script. Restore the anchors and keep one complete command handler and heartbeat loop. Verify the repaired package with the Windows PowerShell parser before a physical LAB test.
