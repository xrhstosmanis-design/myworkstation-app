# Render history reconciliation

The guarded deployment for #4655 rejected the healthy Render revision because it was outside main history. This merge preserves the already-running Jumbo source and source ancestry, plus the already-merged credit-note warning. The clean three-way merge differs from the running revision in the margin calculation, its regression test and checkpoints only. It does not import pending camera or backup work. Full CI, guarded deployment and Super Admin verification of the draft remain pending. Do not finalize the draft.
