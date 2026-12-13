// Fictional data only. This module does not read bank files or application data.
export const FIXTURE_ID = 'synthetic-bank-v1';

export function syntheticFixture() {
  return {
    suppliers: [
      {id: 'fixture-supplier-a', name: 'Fictional Supplier A'},
      {id: 'fixture-supplier-b', name: 'Fictional Supplier B'},
      {id: 'fixture-supplier-c', name: 'Fictional Supplier B'},
    ],
    rows: [
      {accountRef: 'fixture-account', reference: 'LAB-OUT-001', date: '2026-12-13', direction: 'OUTGOING', amount: '250.00', currency: 'EUR', beneficiary: 'Fictional Supplier A'},
      {accountRef: 'fixture-account', reference: 'LAB-IN-001', date: '2026-12-13', direction: 'INCOMING', amount: '250.00', currency: 'EUR', beneficiary: 'Fictional Supplier A'},
      {accountRef: 'fixture-account', reference: 'LAB-AMB-001', date: '2026-12-13', direction: 'OUTGOING', amount: '100.00', currency: 'EUR', beneficiary: 'Fictional Supplier B'},
      {accountRef: 'fixture-account', reference: 'LAB-BAD-DATE', date: '2026-02-31', direction: 'OUTGOING', amount: '10.00', currency: 'EUR', beneficiary: 'Fictional Supplier A'},
      ...[1, 2].map(() => ({accountRef: 'fixture-account', reference: 'LAB-DUP-001', date: '2026-12-13', direction: 'OUTGOING', amount: '20.00', currency: 'EUR', beneficiary: 'Fictional Supplier A'})),
    ],
  };
}
