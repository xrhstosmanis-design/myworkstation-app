// No SDK/database load or routes unless an operator explicitly enables the LAB.
export async function installChatgptLab(app, {env = process.env, db, authenticate, checkEntitlement, load = () => import('./integrations/chatgpt-lab/runtime.js')} = {}) {
  if (env.CHATGPT_LAB_PREVIEW_ENABLED !== 'true') return {enabled: false};
  // Bad/missing configuration must not take existing POS/BackOffice offline.
  if (!env.CHATGPT_LAB_PUBLIC_ORIGIN || !env.CHATGPT_LAB_ALLOWED_ACTOR_ID || !env.CHATGPT_LAB_CLIENT_ID || !env.CHATGPT_LAB_REDIRECT_URI) return {enabled: false, reason: 'configuration_required'};
  try {
    const {createRuntimeRouter} = await load();
    const router = createRuntimeRouter({env, db, authenticate, checkEntitlement});
    app.use(router);
    return {enabled: true};
  } catch {return {enabled: false, reason: 'configuration_rejected'};}
}
