const CACHE_NAME="myworkstation-shell-v1";
self.addEventListener("install",event=>{event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.add("/chat-offline.html")));self.skipWaiting()});
self.addEventListener("activate",event=>{event.waitUntil(self.clients.claim())});

const applicationUrl=value=>{
  try{
    const url=new URL(value||"/",self.location.origin);
    if(url.origin===self.location.origin)return url;
  }catch{}
  return new URL("/",self.location.origin);
};
const isChatWorker=()=>self.registration.scope&&new URL(self.registration.scope).pathname==="/chat/";
const sameStore=(client,storeId)=>{
  if(!storeId)return false;
  try{
    const url=new URL(client.url);
    return url.origin===self.location.origin&&[`/store/${encodeURIComponent(String(storeId))}`,`/chat/${encodeURIComponent(String(storeId))}`].includes(url.pathname.replace(/\/$/,""));
  }catch{return false}
};
const replyTarget=(messageId,topic)=>typeof messageId==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(messageId)&&["GENERAL","CASH","INVOICE","CLEANING_TASKS"].includes(topic)?{messageId,topic}:null;
self.addEventListener("push",event=>{
  let data={};
  try{data=event.data?.json()||{}}catch{}
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(windows=>{
    const visibleStoreWindows=windows.filter(client=>client.visibilityState==="visible"&&sameStore(client,data.storeId));
    if(visibleStoreWindows.length&&data.requiresSystemNotification!==true){
      visibleStoreWindows.forEach(client=>client.postMessage({...data,type:"STORE_CHAT_PUSH"}));
      return;
    }
    const reply=data.storeId?replyTarget(data.messageId,data.topic):null;
    return self.registration.showNotification(data.title||"MyWorkStation · Chat",{
      body:data.body||"Νέο μήνυμα στο Chat",icon:"/pwa-192.png",badge:"/pwa-192.png",
      tag:`store-chat-${data.storeId||"message"}`,renotify:true,silent:false,vibrate:[200,100,200],
      ...(reply?{actions:[{action:"reply",title:"Απάντηση"}]}:{}),
      data:{reply,url:applicationUrl(data.storeId?`/chat/${encodeURIComponent(String(data.storeId))}${isChatWorker()?"/":""}`:data.url).href}
    });
  }));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const original=applicationUrl(event.notification.data?.url);
  const legacyStore=original.pathname.match(/^\/store\/([^/]+)\/?$/);
  const target=legacyStore?applicationUrl(`/chat/${legacyStore[1]}`):original;
  const reply=event.action==="reply"&&/^\/chat\/[^/]+\/?$/.test(target.pathname)
    ?replyTarget(event.notification.data?.reply?.messageId,event.notification.data?.reply?.topic):null;
  if(reply){target.searchParams.set("reply",reply.messageId);target.searchParams.set("topic",reply.topic)}
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(windows=>{
    const chatScope=isChatWorker();
    const existing=windows.find(client=>{
      try{const url=new URL(client.url);return url.origin===target.origin&&(url.pathname.replace(/\/$/,"")===target.pathname.replace(/\/$/,"")||(chatScope&&target.pathname.startsWith("/chat/")&&url.pathname.startsWith("/chat/")))}catch{return false}
    });
    if(existing){
      if(target.pathname.startsWith("/chat/"))existing.postMessage({type:"STORE_CHAT_OPEN",storeId:decodeURIComponent(target.pathname.split("/")[2]),...(reply?{reply}:{})});
      return existing.focus();
    }
    return clients.openWindow(target.href);
  }));
});
self.addEventListener("fetch",event=>{if(event.request.method!=="GET"||new URL(event.request.url).origin!==self.location.origin)return;if(event.request.mode==="navigate"&&new URL(event.request.url).pathname.startsWith("/chat/"))event.respondWith(fetch(event.request).catch(()=>caches.match("/chat-offline.html")));});
