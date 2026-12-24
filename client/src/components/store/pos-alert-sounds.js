// Which pending job may ring now. Pure, so the rhythm is testable without sound.
export const ALERTS={
  chat:{label:'Chat',every:60_000,notes:[880,1175]},
  barcode:{label:'Barcode',every:15*60_000,notes:[660,660,660]},
  labels:{label:'Ταμπελάκια',every:15*60_000,notes:[523,392]},
};
export const createAlertClock=()=>({count:{},at:{}});
// At most one alert per call, Chat first. A job that reaches zero is forgotten, so
// it goes silent at once and the next new one rings immediately.
export function nextAlert(clock,counts,{now,blocked={},muted=false}){
  let due=null;
  for(const [kind,{every}] of Object.entries(ALERTS)){
    if(counts[kind]==null)continue; // unknown (offline): neither rings nor counts as done
    const count=Number(counts[kind])||0,last=clock.count[kind]||0;
    if(count<=0){delete clock.count[kind];delete clock.at[kind];continue}
    if(count<last)clock.count[kind]=count;
    if(due||muted||blocked[kind]===true)continue;
    if(count>last||blocked[kind]!=='repeat'&&now-(clock.at[kind]||0)>=every){due=kind;clock.count[kind]=count;clock.at[kind]=now}
  }
  return due;
}
const muteKey=storeId=>`myworkstation:pos-alert-mute:${storeId}`;
export const mutedUntil=(storeId,now=Date.now())=>{try{const until=Number(localStorage.getItem(muteKey(storeId)));return until>now&&until<=now+3_600_000?until:0}catch{return 0}};
export const setMuted=(storeId,until)=>{try{if(until)localStorage.setItem(muteKey(storeId),String(until));else localStorage.removeItem(muteKey(storeId))}catch{/* the till still works without storage */}};
let shared=null;
// Browsers keep sound off until the first click; until then nothing is marked as rung.
export function audioReady(){
  try{
    const Context=window.AudioContext||window.webkitAudioContext;if(!Context)return false;
    shared||=new Context();if(shared.state==='running')return true;
    shared.resume?.()?.catch?.(()=>{});return false;
  }catch{return false}
}
export function playAlert(kind){
  try{
    ALERTS[kind].notes.forEach((frequency,index)=>{
      const start=shared.currentTime+index*.24,tone=shared.createOscillator(),gain=shared.createGain();
      tone.frequency.value=frequency;gain.gain.setValueAtTime(.0001,start);gain.gain.exponentialRampToValueAtTime(.2,start+.02);gain.gain.exponentialRampToValueAtTime(.0001,start+.2);
      tone.connect(gain);gain.connect(shared.destination);tone.start(start);tone.stop(start+.22);
    });
  }catch{/* no sound device must never affect the till */}
}
// One long beep for a camera zone message. It follows the same mute button.
export function playCameraBeep(storeId){
  if(mutedUntil(storeId)||!audioReady())return false;
  try{
    const start=shared.currentTime,tone=shared.createOscillator(),gain=shared.createGain();
    tone.frequency.value=1000;gain.gain.setValueAtTime(.0001,start);gain.gain.exponentialRampToValueAtTime(.25,start+.02);gain.gain.setValueAtTime(.25,start+.45);gain.gain.exponentialRampToValueAtTime(.0001,start+.55);
    tone.connect(gain);gain.connect(shared.destination);tone.start(start);tone.stop(start+.57);return true;
  }catch{return false}
}
