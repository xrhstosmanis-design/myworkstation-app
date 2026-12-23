// Models offered by the Super Admin comparison. Prices are USD per 1M tokens
// (standard tier, checked 23/12/2026) and only estimate the cost of the test.
// A provider becomes selectable when its own key exists on the server.
export const MODEL_TEST_CATALOG=Object.freeze([
  {id:'gpt-5.6-sol',provider:'OPENAI',label:'OpenAI GPT-5.6 Sol (σημερινό)',price:{input:5,cached:.5,write:6.25,output:30}},
  {id:'gpt-6.2-sol',provider:'OPENAI',label:'OpenAI GPT-6.2 Sol',price:{input:2,cached:.1,write:2.5,output:10}},
  {id:'gpt-6.1-terra',provider:'OPENAI',label:'OpenAI GPT-6.1 Terra',price:{input:1,cached:.05,write:1.25,output:5}},
  {id:'gpt-6-luna',provider:'OPENAI',label:'OpenAI GPT-6 Luna',price:{input:.1,cached:.01,write:.125,output:.5}},
  {id:'gemini-3.5-flash-lite',provider:'GOOGLE',label:'Google Gemini 3.5 Flash-Lite',price:{input:.3,cached:.03,write:.3,output:2.5}},
  {id:'claude-haiku-5-5',provider:'ANTHROPIC',label:'Anthropic Claude Haiku 5.5',price:{input:.1,cached:.01,write:.125,output:.5}},
  {id:'claude-sonnet-5-6',provider:'ANTHROPIC',label:'Anthropic Claude Sonnet 5.6',price:{input:2,cached:.1,write:2.5,output:10}}
]);
const KEYS={OPENAI:'OPENAI_API_KEY',GOOGLE:'GEMINI_API_KEY',ANTHROPIC:'ANTHROPIC_API_KEY'};
export const modelTestKeyName=provider=>KEYS[provider];
export const modelTestAvailable=(model,env=process.env)=>Boolean(env[KEYS[model.provider]]);
const count=value=>Number.isFinite(Number(value))&&Number(value)>0?Number(value):0;
export function modelTestCost(price,usage){
  const fresh=Math.max(0,count(usage?.input)-count(usage?.cached)-count(usage?.write));
  return (fresh*price.input+count(usage?.cached)*price.cached+count(usage?.write)*price.write+count(usage?.output)*price.output)/1e6;
}
const dataUrl=value=>{
  const match=/^data:([a-z]+\/[a-z0-9.+-]+);base64,(.+)$/is.exec(String(value||''));
  if(!match)throw new Error('Μη έγκυρο αρχείο δοκιμής.');
  return {mimeType:match[1],data:match[2]};
};
const parts=settings=>settings.input.flatMap(message=>message.content);
function googleRequest(settings,key){
  return {url:`https://generativelanguage.googleapis.com/v1beta/models/${settings.model}:generateContent`,
    headers:{'x-goog-api-key':key},
    body:{contents:[{role:'user',parts:parts(settings).map(part=>{
      if(part.type==='input_text')return {text:part.text};
      const file=dataUrl(part.type==='input_image'?part.image_url:part.file_data);
      return {inlineData:{mimeType:file.mimeType,data:file.data}};
    })}],generationConfig:{maxOutputTokens:settings.max_output_tokens,responseFormat:{text:{mimeType:'application/json',schema:settings.text.format.schema}}}}};
}
function anthropicRequest(settings,key){
  return {url:'https://api.anthropic.com/v1/messages',headers:{'x-api-key':key,'anthropic-version':'2026-10-21'},
    body:{model:settings.model,max_tokens:settings.max_output_tokens,messages:[{role:'user',content:parts(settings).map(part=>{
      if(part.type==='input_text')return {type:'text',text:part.text};
      const file=dataUrl(part.type==='input_image'?part.image_url:part.file_data);
      return {type:part.type==='input_image'?'image':'document',source:{type:'base64',media_type:file.mimeType,data:file.data}};
    })}],output_config:{format:{type:'json_schema',schema:settings.text.format.schema}}}};
}
const openAiText=body=>typeof body?.output_text==='string'?body.output_text:(body?.output||[]).flatMap(item=>item.content||[]).find(part=>part.type==='output_text')?.text||'';
const normalized={
  OPENAI:body=>({text:openAiText(body),usage:{input:count(body?.usage?.input_tokens),cached:count(body?.usage?.input_tokens_details?.cached_tokens),write:count(body?.usage?.input_tokens_details?.cache_write_tokens),output:count(body?.usage?.output_tokens)}}),
  GOOGLE:body=>({text:(body?.candidates?.[0]?.content?.parts||[]).filter(part=>!part.thought).map(part=>part.text||'').join(''),usage:{input:count(body?.usageMetadata?.promptTokenCount),cached:count(body?.usageMetadata?.cachedContentTokenCount),write:0,output:count(body?.usageMetadata?.candidatesTokenCount)+count(body?.usageMetadata?.thoughtsTokenCount)}}),
  ANTHROPIC:body=>{const u=body?.usage||{},cached=count(u.cache_read_input_tokens),write=count(u.cache_creation_input_tokens);return {text:(body?.content||[]).filter(part=>part.type==='text').map(part=>part.text).join(''),usage:{input:count(u.input_tokens)+cached+write,cached,write,output:count(u.output_tokens)}}}
};
// Returns a fetch-compatible function for the shared invoice reader. It accepts
// only the reader's own OpenAI Responses request and always answers in that shape.
export function createModelTestRequest(model,{env=process.env,transport=(...args)=>globalThis.fetch(...args),onUsage=()=>{}}={}){
  const key=env[KEYS[model.provider]];
  if(!key)throw new Error('Λείπει το κλειδί του παρόχου.');
  return async(url,options)=>{
    if(url!=='https://api.openai.com/v1/responses')throw new Error('Μη επιτρεπτή διεύθυνση δοκιμής.');
    const settings=JSON.parse(options.body);
    if(settings.model!==model.id)throw new Error('Λάθος μοντέλο δοκιμής.');
    const target=model.provider==='OPENAI'?{url,headers:{Authorization:`Bearer ${key}`},body:settings}:model.provider==='GOOGLE'?googleRequest(settings,key):anthropicRequest(settings,key);
    const response=await transport(target.url,{method:'POST',headers:{...target.headers,'Content-Type':'application/json'},signal:options.signal,body:JSON.stringify(target.body)});
    const body=await response.json().catch(()=>({}));
    if(!response.ok){
      const code=String(body?.error?.code||body?.error?.type||body?.error?.status||'').slice(0,60);
      throw new Error(`Ο πάροχος απάντησε ${response.status}${code?` (${code})`:''}.`);
    }
    const result=normalized[model.provider](body);
    onUsage(result.usage);
    if(!result.text)throw new Error('Ο πάροχος δεν επέστρεψε ανάγνωση.');
    return {ok:true,status:200,json:async()=>({output_text:result.text})};
  };
}
