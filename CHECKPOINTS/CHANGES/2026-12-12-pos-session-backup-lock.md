# POS session schema lock during backup

Production evidence, 12 December. The active database dump held locks and the POS route queued an exclusive ALTER on StoreOperatorSession even though terminalPos already existed. Prisma returned P2024 as connections queued. Nine waiting locks fell to zero after the approved cancellation. The operator confirmed login recovery. The backup cron remains suspended by owner instruction.

The request-time bootstrap skips the ALTER entirely when the column exists, retaining the existing additive upgrade for older databases. No schema mutation is necessary in the current production database. Focused source tests passed locally. Full CI, guarded deployment and an isolated concurrent backup/login check remain pending. Keep the production backup suspended until the fix is verified.
