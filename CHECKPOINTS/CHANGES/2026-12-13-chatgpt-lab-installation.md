# CHATGPT-PRO-LAB-02 — installation continuation

Owner /root retained. 13/12/2026 Europe/Athens. Module OPEN.

Source #4665 is live at 8f122c3b5b663eb49b936974bc2058f798507542 through the normal guarded deploy, dep-dcfb246gekts73agd6ng. Public /api/health returned ok=true and that revision. Main source CI 49121573079 SUCCESS; #4666 receipt merged c06f31c4874593dd2c15b9f667503490c25aa379 after docs CI 49121788590 SUCCESS. Existing configuration remains disabled. No direct deploy or guard bypass.

The user completed secure MyWorkStation login/2FA. The live canonical Platform Admin visibly identifies Χρήστος Μάνης. A narrow read-only query on User.fullName plus SUPER_ADMIN found exactly one actor with totpEnabled=true and mustChangePassword=false; no passwords, seeds, session tokens or cookies were read. The pinned actor configuration will use that verified ID, not an inferred email/default administrator.

The user then signed into ChatGPT web. The Plugins screen visibly shows χρηστος Μανης / Pro and Add custom MCP server. Its live OAuth form provided the exact callback; a predefined public client ID was filled. No secret/client password is needed (token auth none). Initial Google invalid-identifier error was resolved by the user and fresh ChatGPT page proves success. No final Create/Install/Allow action or account grant occurred.

The current official Help Center describes custom MCP availability for Business/Enterprise/Edu, whereas the actual personal Pro UI offers creation. This UI observation proves only availability of the form. Do not claim a working personal Pro connection until OAuth and tool calls succeed. Current sources: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt and https://developers.openai.com/plugins/deploy/connect-chatgpt .

Added a credential-free installation check for exact HTTPS health revision, OAuth/resource JSON discovery and anonymous MCP 401. Syntax check passed; actual enabled-endpoint smoke remains pending. It calls no authenticated tools or financial action.

Configuration remains service-specific in user-confirmed Render My Workspace. Use merge-only/save-only deploy:false for only five CHATGPT_LAB keys, preserving all other values; changes apply only to a later guarded deployment. render.yaml omits these keys; do not add real credentials to git. Exact callback comes from the live ChatGPT setup, not a guessed stable callback. Follow full CI before merge/deploy. No extra service, schema, backup or real-store data.

Next: complete full CI for installation check, save the verified fixed-LAB configuration without deploying, merge through normal guarded deployment, run the read-only installation check, then finish the official ChatGPT consent flow with action-time confirmation where required. Keep real files and payment writes out of this synthetic acceptance. If user input is required retain /root and preserve the setup tab. No LAB PASS/manual/store activation PDF until actually observed.
