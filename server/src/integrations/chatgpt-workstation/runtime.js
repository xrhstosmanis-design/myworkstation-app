import {createWorkstationAuthority} from './authority.js';
import {workstationOAuthConfig} from './oauth-service.js';
import {createWorkstationHttpRouter} from './http-app.js';
import {createNativeReadSession, listNativeStores, realReadDefinitions} from './read-session.js';
import {buildAssistantReportFile} from '../../services/assistant-report-files.js';

export function createRuntimeRouter({env, db, authenticate}) {
  const config = workstationOAuthConfig({publicOrigin: env.CHATGPT_WORKSTATION_PUBLIC_ORIGIN,
    actorId: env.CHATGPT_WORKSTATION_ALLOWED_ACTOR_ID, clientId: env.CHATGPT_WORKSTATION_CLIENT_ID,
    additionalActorIds: env.CHATGPT_WORKSTATION_ADDITIONAL_ACTOR_IDS ? env.CHATGPT_WORKSTATION_ADDITIONAL_ACTOR_IDS.split(',').map(id => id.trim()) : [],
    redirectUri: env.CHATGPT_WORKSTATION_REDIRECT_URI});
  const authority = createWorkstationAuthority({authenticate, db, allowedActorIds: config.actorIds});
  return createWorkstationHttpRouter({config, authority, authenticate,
    createSession: createNativeReadSession, listStores: listNativeStores,
    buildFile: buildAssistantReportFile, definitions: realReadDefinitions});
}
