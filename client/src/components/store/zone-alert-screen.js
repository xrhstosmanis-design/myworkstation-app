// Second-screen window for camera zone alerts. Shows the existing operator clip of the
// detection (never a live image). Pure helpers first, so placement is testable without a browser.

// Pick the screen the POS window is not on. Prefers a non-primary screen, then any other one.
export function pickZoneScreen(screens=[],current={left:0,top:0}){
  const inside=s=>current.left>=s.left&&current.left<s.left+s.width&&current.top>=s.top&&current.top<s.top+s.height;
  const others=screens.filter(s=>!inside(s));
  return others.find(s=>!s.isPrimary)||others[0]||null;
}

export function zoneWindowFeatures(screen){
  if(!screen)return "width=640,height=420";
  return `left=${screen.availLeft??screen.left},top=${screen.availTop??screen.top},width=${Math.min(screen.availWidth??screen.width,1280)},height=${Math.min(screen.availHeight??screen.height,900)}`;
}

// Opens the window. Must be called from a click, or the browser blocks it.
export async function openZoneWindow(win=globalThis.window){
  let features=zoneWindowFeatures(null);
  try{
    if(typeof win.getScreenDetails==="function"){
      const details=await win.getScreenDetails();
      features=zoneWindowFeatures(pickZoneScreen(details.screens,{left:win.screenLeft,top:win.screenTop}));
    }
  }catch{/* Permission refused: a normal popup opens instead. */}
  const zone=win.open("about:blank","MWS_ZONE_ALERT",features);
  if(zone)zone.document.write('<!doctype html><meta charset="utf-8"><title>Κάμερες</title><body style="margin:0;background:#000;color:#fff;font:600 20px sans-serif"><p style="padding:12px">Αναμονή για κίνηση στη ζώνη…</p></body>');
  return zone||null;
}

// Puts a downloaded clip into the open window. Muted autoplay is allowed by every browser.
export function showClipInZoneWindow(zone,blobUrl,label){
  if(!zone||zone.closed)return false;
  const doc=zone.document;
  doc.body.innerHTML="";
  const title=doc.createElement("p");title.textContent=label;title.style.cssText="margin:8px 12px;font-size:22px";
  const video=doc.createElement("video");video.src=blobUrl;video.controls=true;video.autoplay=true;video.muted=true;video.playsInline=true;video.style.cssText="width:100%;height:calc(100% - 48px)";
  doc.body.append(title,video);
  return true;
}
