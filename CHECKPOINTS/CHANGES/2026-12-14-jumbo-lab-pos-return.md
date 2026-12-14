# LAB POS 1 Jumbo return capture

Read-only Render DB check: the 07:45:52 refund created an Audit RETURN with no terminal and a MAIN video event. The POS_RETURN transaction had a LAB-POS-01 shift, but its video event was created on demand at 07:47:47; neither event had a video command.

The existing video trigger now recognizes inserted POS_RETURN transactions for the exact LAB store and POS 1 shift. It uses the transaction source ID already opened by Audit, without remapping generic MAIN events. JavaScript syntax checked. CI, release, and new real-event playback remain pending.
