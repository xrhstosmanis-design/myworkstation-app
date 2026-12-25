// Upper bound of the input tokens of a self-contained text request, without a network call. Every token covers at least
// one UTF-8 byte of the request text, so the request's bytes bound its tokens. The wallet then holds the cost of this
// question instead of the model's full capacity (about 43 € per call). The final charge is always the measured usage.
const TEMPLATE_TOKENS=4096,REASONING_TOKENS=8192;
const ITEMS=new Set(['message','function_call','function_call_output','reasoning']),PARTS=new Set(['input_text','output_text','refusal']);
const parts=content=>content===undefined||typeof content==='string'||Array.isArray(content)&&content.every(part=>PARTS.has(part?.type));
export function boundTextInput(settings){
  const {input,tools=[]}=settings;
  // Anything the provider expands on its side (files, stored conversations, hosted tools) keeps the full-model hold.
  if(settings.previous_response_id||settings.conversation||settings.prompt||settings.truncation==='auto'||settings.background)return null;
  if(!Array.isArray(tools)||tools.some(tool=>tool?.type!=='function'))return null;
  if(typeof input!=='string'&&!(Array.isArray(input)&&input.every(item=>item&&ITEMS.has(item.type||'message')&&(item.type==='reasoning'||parts(item.content))&&(item.type!=='function_call_output'||parts(item.output)))))return null;
  const reasoning=Array.isArray(input)?input.filter(item=>item.type==='reasoning').length:0;
  return Buffer.byteLength(JSON.stringify(settings),'utf8')+TEMPLATE_TOKENS+REASONING_TOKENS*reasoning;
}
