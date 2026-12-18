// CLAUDE-MWS-01: separate opt-in connector for the customer's own Claude.
// Default OFF. The ChatGPT connector (CHATGPT-MWS-REAL-01) is not touched.
export async function installClaudeWorkstation(app, {env = process.env, db, authenticate,
  load = () => import('./integrations/claude-workstation/runtime.js')} = {}) {
  if (env.CLAUDE_WORKSTATION_ENABLED !== 'true') return {enabled: false};
  if (!env.CLAUDE_WORKSTATION_PUBLIC_ORIGIN) return {enabled: false, reason: 'configuration_required'};
  try {
    const {createRuntimeRouter} = await load();
    app.use(createRuntimeRouter({env, db, authenticate}));
    return {enabled: true};
  } catch {return {enabled: false, reason: 'configuration_rejected'};}
}
