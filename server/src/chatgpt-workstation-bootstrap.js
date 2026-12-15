// Separate opt-in real-data connector; the accepted synthetic LAB stays unchanged.
export async function installChatgptWorkstation(app, {env = process.env, db, authenticate,
  load = () => import('./integrations/chatgpt-workstation/runtime.js')} = {}) {
  if (env.CHATGPT_WORKSTATION_ENABLED !== 'true') return {enabled: false};
  for (const key of ['PUBLIC_ORIGIN', 'ALLOWED_ACTOR_ID', 'CLIENT_ID', 'REDIRECT_URI']) {
    if (!env['CHATGPT_WORKSTATION_' + key]) return {enabled: false, reason: 'configuration_required'};
  }
  try {
    const {createRuntimeRouter} = await load();
    app.use(createRuntimeRouter({env, db, authenticate}));
    return {enabled: true};
  } catch {return {enabled: false, reason: 'configuration_rejected'};}
}
