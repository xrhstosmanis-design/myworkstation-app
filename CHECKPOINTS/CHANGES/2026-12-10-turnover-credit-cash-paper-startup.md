# Turnover credit allocation startup compatibility

Owner /root, branch fix/turnover-credit-cash-paper-startup. After #4641, Render build completed but startup returned exit 1 for the existing SupplierTurnoverCreditAllocation relation introduced by #4636. Previous service revision 7ea54f9 continued to report healthy.

Review only the exact existing table in the reports-only POS cash-paper readiness profile. Validate columns, primary key, restrictive foreign keys, checks, index and absence of custom triggers. The compatibility projection does not add the relation to execution, alter enrolled manifest hashes or change invoice allocations or payments.

Six focused unit tests passed. The PostgreSQL 16 isolated startup scenario passed using a temporary local adapter for the embedded environment's pg_attver metadata. CI on the standard PostgreSQL runner and deployment health verification remain pending.
