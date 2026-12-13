// Local, synthetic demonstration only. This authorizer is deliberately a fixture;
// it is NOT account linking and this script must never be mounted as an endpoint.
import {createLabPreviewCore, LAB_AUDIENCE} from '../src/integrations/chatgpt-lab/preview-core.js';
import {FIXTURE_ID} from '../src/integrations/chatgpt-lab/synthetic-fixture.js';

const core = createLabPreviewCore({
  binding: {environment: 'MYWORKSTATION_LAB', companyId: 'fixture-company', storeId: 'fixture-store', actorId: 'fixture-owner'},
  authorize: async () => ({grantId: 'fixture-grant', audience: LAB_AUDIENCE, environment: 'MYWORKSTATION_LAB', revoked: false,
    companyId: 'fixture-company', storeId: 'fixture-store', subject: 'fixture-owner', scopes: ['lab:preview'], expiresAt: Date.now() + 60_000}),
});
console.log(JSON.stringify({notice: 'SYNTHETIC LOCAL DEMO — no OAuth, account connection, database, HTTP server or financial writes.',
  preview: await core.callTool(null, 'lab_preview_bank_rows', {fixtureId: FIXTURE_ID})}, null, 2));
