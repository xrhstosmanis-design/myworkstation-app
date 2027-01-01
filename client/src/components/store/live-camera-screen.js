// Second-screen window with the cameras that see movement now. The pictures come from the camera program
// of this PC (127.0.0.1), so neither the server nor the internet line carries any video.
export const LIVE_BASE="http://127.0.0.1:17862";
const WINDOW_NAME="MWS_LIVE_CAMERAS";

// The screen that the POS is not on. Prefers a non-primary screen.
export function pickSecondScreen(screens=[],current={left:0,top:0}){
  const inside=s=>current.left>=s.left&&current.left<s.left+s.width&&current.top>=s.top&&current.top<s.top+s.height;
  const others=screens.filter(s=>!inside(s));
  return others.find(s=>!s.isPrimary)||others[0]||null;
}
export function screenFeatures(screen){
  if(!screen)return "popup,width=960,height=600";
  return `popup,left=${screen.availLeft??screen.left},top=${screen.availTop??screen.top},width=${screen.availWidth??screen.width},height=${screen.availHeight??screen.height}`;
}
// 1 camera fills the screen, 2 share it, 3-4 make two columns, 5-9 make three.
export const gridColumns=count=>count<=1?1:count<=4?2:3;

// Call it from a click, or the browser blocks the window.
export async function openSecondScreen(win){
  let features=screenFeatures(null);
  try{
    if(typeof win.getScreenDetails==="function"){
      const details=await win.getScreenDetails();
      features=screenFeatures(pickSecondScreen(details.screens,{left:win.screenX+20,top:win.screenY+20}));
    }
  }catch{/* Permission refused: a normal window opens and can be dragged to the other screen. */}
  return win.open("about:blank",WINDOW_NAME,features)||null;
}

const wait=ms=>new Promise(done=>setTimeout(done,ms));

export function createLiveScreen({target,access,fetcher=(...args)=>fetch(...args),urls=URL,pollMs=400,retryMs=3000}){
  const doc=target.document,tiles=new Map();
  let running=false,turn=0,key=null;
  doc.title="Κάμερες · MyWorkStation";
  doc.documentElement.lang="el";
  doc.body.style.cssText="margin:0;height:100vh;overflow:hidden;background:#0b1b2b;color:#fff;font:600 22px system-ui,sans-serif";
  const grid=doc.createElement("main"),note=doc.createElement("p");
  grid.style.cssText="display:grid;gap:4px;height:100vh;box-sizing:border-box";
  note.setAttribute("role","status");note.style.cssText="position:fixed;inset:0;display:grid;place-items:center;margin:0;padding:24px;text-align:center;pointer-events:none";
  doc.body.replaceChildren(grid,note);
  const say=text=>{if(note.textContent!==text)note.textContent=text};
  const local=path=>fetcher(LIVE_BASE+path,{credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",headers:{"X-MWS-Live":key}});
  const drop=tile=>{tile.open=false;tile.box.remove();if(tile.url)urls.revokeObjectURL(tile.url);tiles.delete(tile.key)};
  const layout=()=>{const columns=gridColumns(tiles.size);grid.style.gridTemplateColumns=`repeat(${columns},minmax(0,1fr))`;grid.style.gridAutoRows="minmax(0,1fr)"};
  function add(camera){
    const box=doc.createElement("figure"),image=doc.createElement("img"),label=doc.createElement("figcaption"),tile={key:camera.key,box,image,open:true,frame:0,url:null};
    box.style.cssText="position:relative;margin:0;overflow:hidden;background:#000";
    image.alt="";image.style.cssText="position:absolute;inset:0;width:100%;height:100%;object-fit:contain";
    label.textContent=camera.name||`Κάμερα ${camera.key}`;label.style.cssText="position:absolute;left:0;top:0;padding:6px 12px;background:#0b1b2bcc";
    box.append(image,label);tiles.set(camera.key,tile);follow(tile);
  }
  // Each camera asks for its next picture only when the last one arrived, so a slow PC simply shows fewer.
  async function follow(tile){
    while(running&&tile.open&&!target.closed){
      try{
        const response=await local(`/frame?camera=${encodeURIComponent(tile.key)}&after=${tile.frame}`);
        if(response.status===200){
          const url=urls.createObjectURL(await response.blob());
          if(!tile.open){urls.revokeObjectURL(url);return}
          const old=tile.url;tile.frame=Number(response.headers.get("X-Frame"))||0;tile.url=url;tile.image.src=url;
          if(old)setTimeout(()=>urls.revokeObjectURL(old),1000);
        }else await wait(150);
      }catch{await wait(1000)}
    }
  }
  function show(cameras){
    const wanted=new Map(cameras.map(camera=>[camera.key,camera]));
    for(const tile of [...tiles.values()])if(!wanted.has(tile.key))drop(tile);
    for(const camera of cameras)if(!tiles.has(camera.key))add(camera);
    cameras.forEach((camera,index)=>{const box=tiles.get(camera.key).box;if(grid.children[index]!==box)grid.insertBefore(box,grid.children[index]||null)});
    layout();
  }
  async function run(mine){
    const live=()=>running&&turn===mine&&!target.closed;
    while(live()){
      let pause=pollMs;
      try{
        if(!key){
          const answer=await access();
          if(!live())return;
          if(!answer?.ready){show([]);say("Οι κάμερες δεν είναι συνδεδεμένες αυτή τη στιγμή.");await wait(retryMs*3);continue}
          key=answer.key;
        }
        const response=await local("/live");
        if(!live())return;
        if(response.status===401){key=null;pause=retryMs;say("Σύνδεση με τις κάμερες…")}
        else if(!response.ok)throw new Error("LIVE_UNAVAILABLE");
        else{
          const data=await response.json();
          if(!live())return;
          show(data.cameras||[]);
          say(data.paused?"Το καταγραφικό δεν δέχτηκε τη σύνδεση. Ειδοποίησε τον υπεύθυνο.":tiles.size?"":"Αναμονή για κίνηση");
        }
      }catch(error){
        if(!live())return;
        show([]);pause=retryMs;
        say(error?.status===403?error.message:"Δεν απαντά το πρόγραμμα καμερών σε αυτό το PC. Αν ο browser ζητήσει πρόσβαση στο τοπικό δίκτυο, πάτησε «Αποδοχή».");
      }
      await wait(pause);
    }
  }
  return {
    get closed(){return target.closed},
    start(nextAccess){if(nextAccess)access=nextAccess;running=true;key=null;say("Σύνδεση με τις κάμερες…");run(++turn)},
    // After the operator signs out nothing stays visible.
    stop(){running=false;turn++;key=null;if(!target.closed){show([]);say("Συνδέσου στο ταμείο για να δεις τις κάμερες.")}},
    focus(){target.focus?.()},
    close(){running=false;turn++;if(!target.closed)target.close()}
  };
}
