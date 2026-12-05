import {CHAT_TOPICS} from "./chat-topics.mjs";
import {activateMobileChatPush} from "./chat-mobile-push.mjs";

import React,{useEffect,useRef,useState} from "react";
import StoreChatPanel from "./StoreChatPanel.jsx";
import ChatMobileLogin from "./ChatMobileLogin.jsx";
import ChatOperatorEntry from "./ChatOperatorEntry.jsx";
import ChatOperatorLogin from "./ChatOperatorLogin.jsx";
import ChatInstallControls from "./ChatInstallControls.jsx";
import {loadNotificationChatStore} from "./store-chat-notification-loader.mjs";
import {chatApi,chatSession,chatToken,saveChatSession,clearChatSession} from "./chat-mobile-session.mjs";
import {mobileChatUrl,registerChatWorker} from "./chat-mobile-install.mjs";
import "./chat-mobile-app.css";
const validReply=value=>value&&typeof value.messageId==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(value.messageId)&&CHAT_TOPICS.some(item=>item.id===value.topic)?value:null;
const replyFromUrl=()=>{const params=new URLSearchParams(location.search);return validReply({messageId:params.get("reply"),topic:params.get("topic")})};
export default function StoreChatNotificationPage({storeId}){
 const [session,setSession]=useState(chatSession),[loggedIn,setLoggedIn]=useState(()=>!!chatToken()),[stores,setStores]=useState([]),[store,setStore]=useState(null),[target,setTarget]=useState(storeId||""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[operatorLogin,setOperatorLogin]=useState(false),[push,setPush]=useState(""),[canSwitch,setCanSwitch]=useState(false);
 const [navigationVersion,setNavigationVersion]=useState(0);
 const [replyTarget,setReplyTarget]=useState(()=>storeId?replyFromUrl():null);
 useEffect(()=>{
  if(!store||!replyTarget)return;
  const url=new URL(location.href);
  if(url.searchParams.get("reply")!==replyTarget.messageId||url.searchParams.get("topic")!==replyTarget.topic)return;
  url.searchParams.delete("reply");
  url.searchParams.delete("topic");
  history.replaceState(history.state,"",url);
 },[store,replyTarget]);
 const sequence=useRef(0),draftDirty=useRef(false),selected=useRef({target,store});selected.current={target,store};
 useEffect(()=>{const viewport=window.visualViewport;if(!viewport)return;const update=()=>{document.documentElement.style.setProperty("--chat-viewport-height",viewport.height+"px");document.documentElement.style.setProperty("--chat-viewport-top",viewport.offsetTop+"px");document.documentElement.classList.toggle("chat-compact-viewport",viewport.height<560)};update();viewport.addEventListener("resize",update);viewport.addEventListener("scroll",update);return()=>{viewport.removeEventListener("resize",update);viewport.removeEventListener("scroll",update);document.documentElement.style.removeProperty("--chat-viewport-height");document.documentElement.style.removeProperty("--chat-viewport-top");document.documentElement.classList.remove("chat-compact-viewport")}},[]);
 useEffect(()=>{if("serviceWorker" in navigator)registerChatWorker().catch(()=>{})},[]);
 const api=async(path,options)=>{try{return await chatApi(path,options)}catch(e){if(e.status===401){sequence.current++;clearChatSession();setSession(null);setLoggedIn(false);setStore(null);setStores([])}throw e}};
 const login=async data=>{
  const registration=await navigator.serviceWorker?.getRegistration?.("/chat/"),subscription=await registration?.pushManager.getSubscription();
  if(subscription&&localStorage.getItem("chatPushUserId")!==data.user.id){if(!await subscription.unsubscribe())throw new Error("Δεν απενεργοποιήθηκαν οι ειδοποιήσεις του προηγούμενου λογαριασμού.");localStorage.removeItem("chatPushUserId")}
  if(data.user.chatOperator)localStorage.setItem("chatOperatorStoreLink",location.origin+mobileChatUrl(data.user.store.id));
  saveChatSession(data);setSession(chatSession());setLoggedIn(true);setError("");
 };
 const change=(id,reply=null)=>{if(id===selected.current.target&&selected.current.store){setReplyTarget(reply);history.replaceState(null,"",mobileChatUrl(id));return}if(draftDirty.current&&!window.confirm("Υπάρχει μήνυμα που δεν στάλθηκε. Να αλλάξω κατάστημα;"))return;draftDirty.current=false;setReplyTarget(reply);selected.current={target:id,store:null};sequence.current++;setStore(null);setError("");setTarget(id);setNavigationVersion(v=>v+1);history.pushState(null,"",mobileChatUrl(id))};
 useEffect(()=>{const pop=()=>{const match=location.pathname.match(/^\/chat\/([^/]+)\/?$/);setStore(null);setTarget(match?decodeURIComponent(match[1]):"");setReplyTarget(match?replyFromUrl():null);setNavigationVersion(v=>v+1)};window.addEventListener("popstate",pop);const open=e=>{if(e.data?.type==="STORE_CHAT_OPEN"&&typeof e.data.storeId==="string")change(e.data.storeId,validReply(e.data.reply))};navigator.serviceWorker?.addEventListener("message",open);return()=>{window.removeEventListener("popstate",pop);navigator.serviceWorker?.removeEventListener("message",open)}},[]);
 useEffect(()=>{if(!loggedIn)return;let active=true;setBusy(true);setError("");(async()=>{try{if(session?.user?.chatOperator){const own=session.user.store;if(target&&target!==own.id)throw new Error("Αυτός ο λογαριασμός αφορά άλλο κατάστημα.");setStores([own]);setCanSwitch(false);if(active&&!target)setTarget(own.id)}else{const data=await api("/api/store-chat/mobile/stores");if(active){setStores(data.stores);setCanSwitch(data.canSwitchCompany)}}}catch(e){if(active)setError(e.message)}finally{if(active)setBusy(false)}})();return()=>{active=false}},[loggedIn,session]);
 useEffect(()=>{if(!loggedIn||!target||!stores.length)return;let active=true;const seq=++sequence.current;setBusy(true);setError("");(async()=>{try{const selected=stores.find(s=>s.id===target);if(!selected)throw new Error("Δεν έχεις πρόσβαση στο κατάστημα αυτής της ειδοποίησης.");if(canSwitch&&selected.companyId!==(session?.user?.companyId||session?.user?.company?.id)){const result=await api("/api/auth/owner-companies/select",{method:"POST",body:JSON.stringify({companyId:selected.companyId})});if(!active||sequence.current!==seq)return;saveChatSession({...result,borrowed:session?.borrowed});setSession(chatSession())}const value=await loadNotificationChatStore(api,target);if(active&&sequence.current===seq)setStore(value)}catch(e){if(active&&sequence.current===seq)setError(e.message)}finally{if(active&&sequence.current===seq)setBusy(false)}})();return()=>{active=false}},[target,stores,canSwitch,navigationVersion]);
 const [pushState,setPushState]=useState("unknown");
 const subscribe=async(requestPermission=true)=>{if(requestPermission){setPushState("loading");setPush("")}try{const base=session?.user?.chatOperator?"/api/store-chat/stores/"+encodeURIComponent(session.user.store.id):"/api/store-chat/mobile";const subscription=await activateMobileChatPush(api,base,{requestPermission});if(!subscription){setPushState("unknown");return}localStorage.setItem("chatPushUserId",session?.user?.id||"");setPushState("granted");setPush("")}catch(e){setPushState("error");setPush(e.message)}};
 useEffect(()=>{if(loggedIn&&stores.length)subscribe(false)},[loggedIn,session,stores]);
 const logout=async()=>{setError("");try{const registration=await navigator.serviceWorker?.getRegistration("/chat/");const subscription=await registration?.pushManager.getSubscription();if(subscription&&!await subscription.unsubscribe())throw new Error("Δεν απενεργοποιήθηκαν οι ειδοποιήσεις της συσκευής.");try{if(session?.user?.chatOperator&&!session.user.legacy)await api("/api/store-chat/stores/"+encodeURIComponent(session.user.store.id)+"/mobile-logout",{method:"POST"});else if(session&&!session.borrowed&&!session.user.legacy)await api("/api/auth/logout",{method:"POST"})}catch(e){if(e.status!==401)throw e}localStorage.removeItem("chatPushUserId");clearChatSession();setSession(null);setLoggedIn(false);setStores([]);setStore(null)}catch(e){setError("Δεν ολοκληρώθηκε η αποσύνδεση: "+e.message)}};

 const controls=<ChatInstallControls storeId={target||undefined}/>;
 if(!loggedIn)return <main className="login-shell chat-mobile-shell">{operatorLogin?(target?<ChatOperatorLogin storeId={target} api={chatApi} onLogin={login}/>:<ChatOperatorEntry onChoose={id=>change(id)}/>):<ChatMobileLogin api={chatApi} onLogin={login}/>}<section className="login-card"><button type="button" onClick={()=>setOperatorLogin(v=>!v)}>{operatorLogin?"Σύνδεση ιδιοκτήτη":"Σύνδεση χειριστή με PIN"}</button><ChatInstallControls/>{error&&<p role="alert">{error}</p>}</section></main>;
 if(store)return <main className="chat-mobile-app"><StoreChatPanel key={store.id} api={api} store={store} replyTarget={replyTarget} onClose={()=>change("")} installation={<><button type="button" onClick={()=>change("")}>Τα καταστήματά μου</button>{controls}</>} onDraftChange={value=>{draftDirty.current=value}} mobileOwner={!session?.user?.chatOperator} onEnableNotifications={()=>subscribe()} notificationState={pushState} notificationError={push}/></main>;
 return <main className="login-shell chat-mobile-shell"><section className="login-card"><h1>Τα καταστήματά μου</h1><p>{session?.user?.fullName||"MyWorkStation Chat"}</p>{busy&&<p>Φόρτωση…</p>}{error&&<p role="alert">{error}</p>}<div className="chat-store-list">{stores.map(s=><button key={s.id} type="button" onClick={()=>change(s.id)}><strong>{s.name}</strong><span>{s.companyName}</span>{s.unread>0&&<b>{s.unread} αδιάβαστα</b>}</button>)}</div>{!busy&&!error&&!stores.length&&<p>Δεν υπάρχουν διαθέσιμα καταστήματα Chat.</p>}{controls}<button type="button" onClick={()=>subscribe()} disabled={pushState==="loading"}>{pushState==="granted"?"Ειδοποιήσεις ενεργές":pushState==="loading"?"Ενεργοποίηση…":"Ενεργοποίηση ειδοποιήσεων"}</button>{push&&<p role="alert">{push}</p>}<button type="button" onClick={logout}>Αποσύνδεση</button></section></main>;
}

