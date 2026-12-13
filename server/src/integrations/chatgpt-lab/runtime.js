import {createLabAuthority} from './authority.js';
import {labOAuthConfig} from './oauth-service.js';
import {createLabHttpRouter} from './http-app.js';

export function createRuntimeRouter({env, db, authenticate, checkEntitlement}) {
  const config = labOAuthConfig({publicOrigin: env.CHATGPT_LAB_PUBLIC_ORIGIN, actorId: env.CHATGPT_LAB_ALLOWED_ACTOR_ID,
    clientId: env.CHATGPT_LAB_CLIENT_ID, redirectUri: env.CHATGPT_LAB_REDIRECT_URI});
  const authority = createLabAuthority({db, actorId: config.actorId, checkEntitlement});
  return createLabHttpRouter({config, authority, authenticate});
}
