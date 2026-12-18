import {claudeWorkstationConfig} from './config.js';
import {createClaudeAuthority} from './authority.js';
import {createNativeClient} from './native-client.js';
import {createClaudeWorkstationRouter} from './http-app.js';

export function createRuntimeRouter({env, db, authenticate}) {
  const config = claudeWorkstationConfig({publicOrigin: env.CLAUDE_WORKSTATION_PUBLIC_ORIGIN,
    nativeOrigin: `http://127.0.0.1:${Number(env.PORT) || 8080}`});
  return createClaudeWorkstationRouter({config, authority: createClaudeAuthority({authenticate, db}),
    native: createNativeClient({nativeOrigin: config.nativeOrigin})});
}
