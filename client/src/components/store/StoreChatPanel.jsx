import StoreChatGroups from "./StoreChatGroups.jsx";
import ChatTopicMute from "./ChatTopicMute.jsx";
import {CHAT_TOPICS,chatTopic,topicCategory,topicLabel} from "./chat-topics.mjs";
import ChatPhotoViewer,{ChatActionSheet} from "./ChatPhotoViewer.jsx";
import {ChatHistorySearch,ChatForwardDialog} from "./ChatHistoryTools.jsx";
import DocumentScanButton from "./DocumentScanButton.jsx";
import ChatVideoAttachment from "./ChatVideoAttachment.jsx";
import ChatVoicePreview from "./ChatVoicePreview.jsx";
import NativeChatDownload from "./NativeChatDownload.jsx";
import {chatToken} from "./chat-mobile-session.mjs";
import {registerChatWorker,mobileChatUrl} from "./chat-mobile-install.mjs";
import React,{useEffect,useRef,useState} from "react";
import {BadgeCheck,Bot,CheckCircle2,ClipboardList,Download,Eye,FileText,Image,MessageCircle,Paperclip,Pin,QrCode,RefreshCw,RotateCcw,Send,Settings,X,Star} from "lucide-react";
import "./store-chat.css";
import {pushSubscriptionFailure} from "./store-chat-push-diagnostic.mjs";

const labels={CLEANING_TASKS:"Καθαριότητες – Εκκρεμότητες",GENERAL:"Γενικό",SHIFT:"Βάρδια",CASH:"Ταμείο",INVOICE:"Τιμολόγιο",PAYMENT:"Πληρωμή",STOCK_SHORTAGE:"Έλλειψη προϊόντος",EQUIPMENT:"Βλάβη",ORDER:"Παραγγελία",ANNOUNCEMENT:"Ανακοίνωση",INCIDENT:"Συμβάν"};
const photoMimeTypes="image/jpeg,image/png,image/webp";

function initialPhotoCategory(storeId){
  if(location.pathname.replace(/\/$/,"")!==mobileChatUrl(storeId).replace(/\/$/,""))return null;
  const category=new URLSearchParams(location.search).get("photo");
  return Object.hasOwn(labels,category)&&category!=="ANNOUNCEMENT"?category:null;
}

function ChatPhotoQr({storeId,category}){
  const [qr,setQr]=useState(""),[failed,setFailed]=useState(false);
  async function showQr(){
    const url=new URL(mobileChatUrl(storeId),location.origin);
    url.searchParams.set("photo",category);
    try{
      const {default:QRCode}=await import("qrcode");
      setQr(await QRCode.toDataURL(url.href,{width:200,margin:4}));
      setFailed(false);
    }
    catch{setFailed(true)}
  }
  return <div>
    <button type="button" className="store-chat-file" onClick={qr?()=>setQr(""):showQr} aria-expanded={!!qr}><QrCode/>Φωτογραφία με QR</button>
    {qr&&<div role="status"><img src={qr} width={200} height={200} alt="QR αποστολής φωτογραφίας στο Chat"/><p>Σκάναρε με το κινητό, συνδέσου αν σου ζητηθεί και πάτησε «Λήψη φωτογραφίας» και «Αποστολή».</p></div>}
    {failed&&<p role="alert">Δεν δημιουργήθηκε το QR. Δοκίμασε ξανά.</p>}
  </div>;
}

const readerNames=readers=>{if(Array.isArray(readers))return readers;if(typeof readers==="string"){try{const parsed=JSON.parse(readers);return Array.isArray(parsed)?parsed:[]}catch{return[]}}return[]};
const readFile=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("Δεν διαβάστηκε το αρχείο."));reader.readAsDataURL(file)});
const authToken=()=>/^\/chat(?:\/|$)/.test(location.pathname)?chatToken():localStorage.getItem("token")||sessionStorage.getItem("storeOperatorToken")||"";
const pushKeyBytes=value=>{const padded=value+"=".repeat((4-value.length%4)%4),raw=atob(padded.replace(/-/g,"+").replace(/_/g,"/"));return Uint8Array.from([...raw].map(char=>char.charCodeAt(0)))};
const subscribeToPush=async(publicKey,storeId)=>{let registration=await registerChatWorker(storeId),subscription=await registration.pushManager.getSubscription();if(subscription)return subscription;const options={userVisibleOnly:true,applicationServerKey:pushKeyBytes(publicKey)};try{return await registration.pushManager.subscribe(options)}catch(firstError){await registration.update().catch(()=>{});registration=await registerChatWorker(storeId);await new Promise(resolve=>setTimeout(resolve,500));subscription=await registration.pushManager.getSubscription();if(subscription)return subscription;try{return await registration.pushManager.subscribe(options)}catch(retryError){throw new Error(pushSubscriptionFailure(firstError,retryError),{cause:retryError})}}};
const pdfPreview=async blob=>{const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");pdfjs.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs",import.meta.url).toString();const pdf=await pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer())}).promise,page=await pdf.getPage(1),viewport=page.getViewport({scale:1.5}),canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;const rendered=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.9));return {url:URL.createObjectURL(rendered),pageCount:pdf.numPages}};

function StoreChatContents({api,store,onClose,installation=null,mobileOwner=false,onDraftChange,onEnableNotifications,notificationState,notificationError,replyTarget}){
  const [photoCategory]=useState(()=>initialPhotoCategory(store.id));
  const[rows,setRows]=useState([]),[permissions,setPermissions]=useState({canPin:false,canDownload:false,canComplete:false,canCreateTask:false,canManageTask:false,canManageSettings:false}),[settings,setSettings]=useState({invoiceAiReaderEnabled:false,announcementAcknowledgementRequired:false,photosEnabled:true,pdfEnabled:true,downloadsEnabled:true,employeeDownloadsEnabled:false,employeeTaskCreationEnabled:true}),[body,setBody]=useState(""),[category,setCategory]=useState(photoCategory||"GENERAL"),[query,setQuery]=useState(""),[dateFilter,setDateFilter]=useState(""),[senderFilter,setSenderFilter]=useState(""),[taskFilter,setTaskFilter]=useState(false),[busy,setBusy]=useState(true),[error,setError]=useState(""),[notifications,setNotifications]=useState("unknown"),[openingId,setOpeningId]=useState(null),[attachment,setAttachment]=useState(null),[previews,setPreviews]=useState({});
  useEffect(()=>{onDraftChange?.(!!(body.trim()||attachment));return()=>onDraftChange?.(false)},[body,attachment]);
  const [groupsOpen,setGroupsOpen]=useState(false);
  const [historyOpen,setHistoryOpen]=useState(false),[forwardRow,setForwardRow]=useState(null),[searchForwardReady,setSearchForwardReady]=useState(false),[forwardNotice,setForwardNotice]=useState(""),[forwardWarning,setForwardWarning]=useState(false),[chatStore,setChatStore]=useState(null);
  const [replyTo,setReplyTo]=useState(null),[uncertain,setUncertain]=useState(false),[interactionsReady,setInteractionsReady]=useState(false);
  const [topicsReady,setTopicsReady]=useState(false);
  const [topic,setTopic]=useState(chatTopic(photoCategory)),[pinnedAnnouncements,setPinnedAnnouncements]=useState([]),[announcementsOpen,setAnnouncementsOpen]=useState(false);
  const topicRef=useRef(topic),loadSequence=useRef(0);
  const [menuRow,setMenuRow]=useState(null),[toolsOpen,setToolsOpen]=useState(false),[attachOpen,setAttachOpen]=useState(!!photoCategory),[photo,setPhoto]=useState(null);
  const previewEpoch=useRef(0),press=useRef(null),suppressPreview=useRef(null);
  const mounted=useRef(true),interactionBusy=useRef(false),unknownSend=useRef(false),session=useRef(authToken());
  const composer=useRef(null),handledReply=useRef(null);
  const messageList=useRef(null),photoReads=useRef(new Set()),replyGesture=useRef(null);
  const active=()=>mounted.current&&session.current===authToken();
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
  const topicToolsReady=topic==="GENERAL"||topicsReady;
  const beginForward=row=>{if(!active()||!chatStore)return false;if(!topicToolsReady){setError("Η αναζήτηση και η προώθηση αυτής της ενότητας απαιτούν ενημερωμένο server. Ανανέωσε τη συνομιλία.");return false;}if(forwardWarning&&!window.confirm("Η προηγούμενη προώθηση δεν επιβεβαιώθηκε. Έλεγξες τη συνομιλία προορισμού πριν κάνεις νέα προώθηση;"))return false;setForwardWarning(false);setForwardRow(row);return true};
  const reactTo=async(row,reaction)=>{if(!active()||interactionBusy.current)return;interactionBusy.current=true;setBusy(true);try{
    const result=await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}/reaction`,{method:"PUT",body:JSON.stringify({reaction})});
    if(!active())return;if(!result?.ok)throw new Error("Δεν επιβεβαιώθηκε η αντίδραση.");await load(true);
  }catch(e){if(active())setError(e.message)}finally{interactionBusy.current=false;if(active())setBusy(false)}};
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [pushError,setPushError]=useState("");
  const [searchOpen,setSearchOpen]=useState(false);
  const pushStatus=notificationState||notifications,pushFailure=notificationError||pushError;
  const [mentionChoices,setMentionChoices]=useState([]);
  const mentionMatch=body.match(/(?:^|\s)@([\p{L}\p{M}\p{N}_.-]*)$/u);
  const mentionQuery=mentionMatch?.[1];
  const choosingMention=mentionQuery!==undefined;
  useEffect(()=>{
    let current=true;
    setMentionChoices([]);
    if(!choosingMention)return;
    api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/mention-choices`)
      .then(data=>{if(current&&active())setMentionChoices(data.members||[]);})
      .catch(()=>{});
    return()=>{current=false;};
  },[store.id,choosingMention]);
  const suggestedMentions=mentionQuery===undefined?[]:mentionChoices.filter(
    member=>member.name.toLocaleLowerCase("el").startsWith(mentionQuery.toLocaleLowerCase("el"))
  ).slice(0,6);
  const [assignees,setAssignees]=useState([]),[assigningTaskId,setAssigningTaskId]=useState(null);
  const previousIds=useRef(new Set()),loading=useRef(false),previewRef=useRef({});
  const enableNotifications=async()=>{if(onEnableNotifications)return onEnableNotifications();setPushError("");try{if(!("Notification" in window)||!("serviceWorker" in navigator)||!("PushManager" in window)){setNotifications("unsupported");setPushError("Η συσκευή ή ο browser δεν υποστηρίζει Push ειδοποιήσεις.");return}const permission=await Notification.requestPermission();if(permission!=="granted"){setNotifications(permission);setPushError(permission==="denied"?"Οι ειδοποιήσεις είναι αποκλεισμένες στις ρυθμίσεις του Chrome.":"");return}setNotifications("loading");const{publicKey}=await api(mobileOwner?"/api/store-chat/mobile/push-key":`/api/store-chat/stores/${encodeURIComponent(store.id)}/push-key`),subscription=await subscribeToPush(publicKey,store.id);await api(mobileOwner?"/api/store-chat/mobile/push-subscription":`/api/store-chat/stores/${encodeURIComponent(store.id)}/push-subscription`,{method:"POST",body:JSON.stringify({subscription:subscription.toJSON()})});setNotifications("granted");setPushError("")}catch(e){setNotifications("error");setPushError(e.message||"Δεν ενεργοποιήθηκαν οι ειδοποιήσεις.")}};
  useEffect(()=>{let active=true;if(!("Notification" in window)){setNotifications("unsupported");return()=>{active=false}}if(Notification.permission==="denied"){setNotifications("denied");return()=>{active=false}}if("serviceWorker" in navigator&&"PushManager" in window)(async()=>{try{const registration=await registerChatWorker(store.id),subscription=await registration.pushManager.getSubscription();if(active)setNotifications(subscription?"granted":"unknown")}catch{if(active)setNotifications("unknown")}})();return()=>{active=false}},[]);
  const load=async(force=false)=>{if(!active()||(loading.current&&!force))return;const selectedTopic=topicRef.current,generation=++loadSequence.current;loading.current=true;setBusy(true);try{
    const data=await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages?topic=${selectedTopic}&_ts=${Date.now()}`);if(!active()||generation!==loadSequence.current||selectedTopic!==topicRef.current)return;
    if(data.topicsAvailable===true&&(data.topic!==selectedTopic||!Array.isArray(data.rows)||data.rows.some(row=>chatTopic(row.category)!==selectedTopic)))throw new Error("Δεν επιβεβαιώθηκε η ενότητα συνομιλίας.");
    if(data.store&&(data.store.id!==store.id||(store.companyId&&data.store.companyId!==store.companyId)))throw new Error("Ασυμφωνία καταστήματος.");
    if((data.interactionsAvailable||data.searchForwardAvailable)&&(!data.store?.companyId||!Array.isArray(data.rows)))throw new Error("Δεν επιβεβαιώθηκε η συνομιλία.");
    setTopicsReady(data.topicsAvailable===true);if(data.topicsAvailable!==true&&selectedTopic!=="GENERAL"){setHistoryOpen(false);setForwardRow(null);}setInteractionsReady(data.interactionsAvailable===true);setSearchForwardReady(data.searchForwardAvailable===true);setChatStore(data.searchForwardAvailable===true?data.store:null);
    const pins=data.pinnedAnnouncements===undefined?(data.rows||[]).filter(row=>row.category==="ANNOUNCEMENT"&&row.pinned):data.pinnedAnnouncements;
    if(!Array.isArray(pins)||pins.some(row=>row.category!=="ANNOUNCEMENT"||!row.pinned||typeof row.id!=="string"))throw new Error("Δεν επιβεβαιώθηκαν οι ανακοινώσεις.");setPinnedAnnouncements(pins);
    const nextRows=(data.rows||[]).filter(row=>chatTopic(row.category)===selectedTopic);previousIds.current=new Set(nextRows.map(row=>row.id));setRows(nextRows);setAssignees(data.assignees||[]);setSettings(data.settings||{invoiceAiReaderEnabled:false,announcementAcknowledgementRequired:false,photosEnabled:true,pdfEnabled:true,downloadsEnabled:true,employeeDownloadsEnabled:false,employeeTaskCreationEnabled:true});setPermissions(data.permissions||{canPin:false,canDownload:false,canComplete:false,canCreateTask:false,canManageTask:false,canManageSettings:false});setError("");
    // Explicit client receipt after accepting the actual response. It never marks read.
    const messageIds=data.interactionsAvailable?nextRows.filter(row=>!row.ownMessage&&!row.deliveredByMe).map(row=>row.id):[];
    if(messageIds.length&&active())await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/delivered`,{method:"POST",body:JSON.stringify({messageIds})});
  }catch(e){if(active()&&generation===loadSequence.current)setError(e.message)}finally{if(generation===loadSequence.current){loading.current=false;if(active())setBusy(false)}}};
  useEffect(()=>{load();const timer=window.setInterval(()=>load(),15000);return()=>window.clearInterval(timer)},[store.id]);
  useEffect(()=>{previewRef.current=previews},[previews]);
  useEffect(()=>()=>Object.values(previewRef.current).forEach(preview=>URL.revokeObjectURL(preview.url)),[]);
  useEffect(()=>{const clear=()=>{if(!document.hidden)return;previewEpoch.current++;setMenuRow(null);setToolsOpen(false);setAttachOpen(false);setAnnouncementsOpen(false);setGroupsOpen(false);setPhoto(null);setPreviews(values=>{Object.values(values).forEach(p=>URL.revokeObjectURL(p.url));return{}})};document.addEventListener("visibilitychange",clear);return()=>{previewEpoch.current++;clearTimeout(press.current);document.removeEventListener("visibilitychange",clear)}},[]);
  useEffect(()=>()=>{if(photo)URL.revokeObjectURL(photo.url)},[photo]);
  const canChangeOwn=row=>row.ownMessage&&!row.taskId&&!row.aiReaderJobId&&row.body!=="Το μήνυμα διαγράφηκε.";
  const changeOwnMessage=async(row,remove)=>{
    if(!canChangeOwn(row)||!active())return;
    const body=remove?null:window.prompt("Διόρθωση μηνύματος",row.body);
    if(remove?!window.confirm("Να διαγραφεί αυτό το μήνυμα για όλους;"):body===null||!body.trim()||body.trim()===row.body)return;
    setError("");
    try{
      const result=await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}/own-content`,{
        method:remove?"DELETE":"PATCH",...(remove?{}:{body:JSON.stringify({body})})
      });
      if(!active())return;
      if(remove){setPhoto(null);setReplyTo(current=>current?.id===row.id?null:current);}
      setRows(current=>current.map(message=>message.id===row.id?{...message,...result.message,...(remove?{hasAttachment:false,pinned:false,important:false}: {})}:message));
      await load(true);
    }catch(error){if(active())setError(error.message);}
  };
  const openMenu=row=>{if(active()&&row.body!=="Το μήνυμα διαγράφηκε."){clearTimeout(press.current);setMenuRow(row.id)}};
  const openMessage=async row=>{if(row.readByMe||openingId)return;setOpeningId(row.id);try{await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}/read`,{method:"POST"});await load(true)}catch(e){setError(e.message)}finally{setOpeningId(null)}};
  const pickAttachment=(event,close=false)=>{
    const file=event.target.files?.[0]||null;
    if(file&&file.size>7*1024*1024){
      setError("Το αρχείο πρέπει να είναι έως 7 MB.");
      event.target.value="";
      setAttachment(null);
      return;
    }
    setAttachment(file);
    if(file&&close)setAttachOpen(false);
  };
  const cashAttachment=attachment&&topic==="CASH";
  const athensDate=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Athens",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const suggestedCashDay=new Date(Date.parse(athensDate+"T12:00:00Z")-86400000).toISOString().slice(0,10);
  const send=async e=>{e.preventDefault();if(!active()||interactionBusy.current||unknownSend.current||(!body.trim()&&!attachment))return;if(replyTo&&!interactionsReady){setError("Οι απαντήσεις δεν είναι διαθέσιμες. Ανανέωσε τη συνομιλία.");return;}
    interactionBusy.current=true;setBusy(true);const form=e.currentTarget,draft=body,fileDraft=attachment,quote=replyTo,cashDay=cashAttachment?new FormData(form).get('cashDay'):null;
    try{const file=fileDraft?{name:fileDraft.name,mimeType:fileDraft.type,dataUrl:await readFile(fileDraft)}:null;if(!active())return;
      unknownSend.current=true;setUncertain(true);
      const result=await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages`,{method:"POST",body:JSON.stringify({body:draft,category:quote?.category||category,topic:topicRef.current,attachment:file,...(cashDay?{cashDay}:{}),replyToId:quote?.id})});
      if(!active())return;if(!result?.ok||!result.id)throw new Error("Δεν επιβεβαιώθηκε η αποστολή. Έλεγξε το ιστορικό πριν από νέα αποστολή.");
      unknownSend.current=false;setUncertain(false);setBody(current=>current===draft?"":current);setAttachment(current=>current===fileDraft?null:current);setReplyTo(current=>current?.id===quote?.id?null:current);form.reset();await load(true);
    }catch(e){if(active())setError(e.message)}finally{interactionBusy.current=false;if(active())setBusy(false)}};
  const fetchAttachment=async(row,download=false)=>{const token=authToken(),response=await fetch(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}/attachment${download?"?download=1":""}`,{headers:{...(token?{Authorization:`Bearer ${token}`}:{})},cache:"no-store"});if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||"Δεν άνοιξε το αρχείο.")}return response.blob()};
  const viewAttachment=async row=>{const generation=++previewEpoch.current;try{if(!active())return;if(row.attachmentMimeType?.startsWith("image/")){const blob=await fetchAttachment(row);if(!active()||generation!==previewEpoch.current||document.hidden)return;const url=URL.createObjectURL(blob);setPhoto({url,name:row.attachmentName});return;}if(previews[row.id]){URL.revokeObjectURL(previews[row.id].url);setPreviews(values=>{const next={...values};delete next[row.id];return next});return}const blob=await fetchAttachment(row),preview=row.attachmentMimeType==="application/pdf"?await pdfPreview(blob):{url:URL.createObjectURL(blob),pageCount:null};if(!active()||generation!==previewEpoch.current||document.hidden){URL.revokeObjectURL(preview.url);return}setPreviews(values=>({...values,[row.id]:preview}))}catch(e){setError(e.message)}};
  const downloadAttachment=async row=>{try{const blob=await fetchAttachment(row,true),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=row.attachmentName||"chat-file";link.click();setTimeout(()=>URL.revokeObjectURL(url),0)}catch(e){setError(e.message)}};
  const toggleAiReader=async()=>{setBusy(true);try{const result=await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/settings`,{method:"PUT",body:JSON.stringify({invoiceAiReaderEnabled:!settings.invoiceAiReaderEnabled})});setSettings(result.settings);setError("")}catch(e){setError(e.message)}finally{setBusy(false)}};
  const toggleAnnouncementAcknowledgement=async()=>{setBusy(true);try{const result=await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/settings`,{method:"PUT",body:JSON.stringify({announcementAcknowledgementRequired:!settings.announcementAcknowledgementRequired})});setSettings(result.settings);setError("")}catch(e){setError(e.message)}finally{setBusy(false)}};
  const toggleAttachmentSetting=async key=>{setBusy(true);try{const result=await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/settings`,{method:"PUT",body:JSON.stringify({[key]:!settings[key]})});setSettings(result.settings);setAttachment(null);setError("");await load(true)}catch(e){setError(e.message)}finally{setBusy(false)}};
  const sendToAiReader=async row=>{try{await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}/ai-reader`,{method:"POST",body:"{}"});await load(true)}catch(e){setError(e.message)}};
  const acknowledgeAnnouncement=async row=>{try{await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}/acknowledge`,{method:"POST",body:"{}"});await load(true)}catch(e){setError(e.message)}};
  const assignTask=async(row,employeeId)=>{if(assigningTaskId)return;setAssigningTaskId(row.taskId);try{await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/tasks/${encodeURIComponent(row.taskId)}`,{method:"PATCH",body:JSON.stringify({assigneeEmployeeId:employeeId||null})});await load(true)}catch(e){setError(e.message)}finally{setAssigningTaskId(null)}};
  const selectTopic=next=>{if(next===topicRef.current||!active())return;if(unknownSend.current||interactionBusy.current){setError("Έλεγξε την προηγούμενη αποστολή πριν αλλάξεις ενότητα.");return;}if((body.trim()||attachment||replyTo)&&!window.confirm("Υπάρχει προσχέδιο που δεν στάλθηκε. Να διαγραφεί για να αλλάξεις ενότητα;"))return;
    previewEpoch.current++;loadSequence.current++;loading.current=false;topicRef.current=next;setTopic(next);setCategory(topicCategory(next));setRows([]);setPinnedAnnouncements([]);setAnnouncementsOpen(false);setBody("");setAttachment(null);setReplyTo(null);setMenuRow(null);setPhoto(null);setToolsOpen(false);setAttachOpen(false);setHistoryOpen(false);setForwardRow(null);setQuery("");setDateFilter("");setSenderFilter("");setError("");setPreviews(values=>{Object.values(values).forEach(p=>URL.revokeObjectURL(p.url));return{}});load(true);
  };
  const beginReply=row=>{if(!active()||chatTopic(row.category)!==topicRef.current)return;setCategory(row.category==="ANNOUNCEMENT"?"GENERAL":row.category||topicCategory(topicRef.current));setReplyTo({id:row.id,senderName:row.senderName,body:(row.body||row.attachmentName||"Μήνυμα").slice(0,280),category:row.category==="ANNOUNCEMENT"?"GENERAL":row.category||topicCategory(topicRef.current)});};
  useEffect(()=>{
    if(!replyTarget||handledReply.current===replyTarget||!active()||busy)return;
    if(body.trim()||attachment||replyTo||uncertain||groupsOpen){
      handledReply.current=replyTarget;
      setError("Κλείσε την τρέχουσα ενέργεια ή στείλε το προσχέδιο και άνοιξε ξανά την απάντηση από την ειδοποίηση.");
      return;
    }
    if(replyTarget.topic!==topicRef.current){
      if(!topicsReady)return;
      selectTopic(replyTarget.topic);
      return;
    }
    if(!interactionsReady)return;
    handledReply.current=replyTarget;
    const row=rows.find(item=>item.id===replyTarget.messageId&&!item.ownMessage);
    if(!row){setError("Το μήνυμα της ειδοποίησης δεν βρέθηκε στην ενότητα.");return;}
    beginReply(row);
    composer.current?.focus();
  },[replyTarget,rows,topic,busy,topicsReady,interactionsReady]);
  const senders=[...new Map(rows.map(row=>[row.senderId,row.senderName||row.senderId])).entries()].sort((a,b)=>a[1].localeCompare(b[1],"el"));
  const visibleRows=rows.filter(row=>(!query.trim()||`${row.body} ${row.attachmentName||""} ${row.senderName||""} ${labels[row.category]||row.category}`.toLocaleLowerCase("el-GR").includes(query.trim().toLocaleLowerCase("el-GR")))&&(!dateFilter||new Date(row.createdAt).toLocaleDateString("en-CA",{timeZone:"Europe/Athens"})===dateFilter)&&(!senderFilter||row.senderId===senderFilter)&&(!taskFilter||row.taskId)),unreadCount=rows.filter(row=>!row.readByMe).length,taskCount=rows.filter(row=>row.taskId&&row.taskStatus==="OPEN").length;

  useEffect(()=>{
    const list=messageList.current;
    if(!list||!window.IntersectionObserver||photo||announcementsOpen||menuRow||historyOpen||groupsOpen)return;
    const pending=photoReads.current;
    const observer=new IntersectionObserver(entries=>{
      if(document.hidden||!active())return;
      for(const entry of entries){
        const id=entry.target.dataset.photoReadId;
        if(!entry.isIntersecting||entry.intersectionRatio<0.5||pending.has(id))continue;
        pending.add(id);
        observer.unobserve(entry.target);
        api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(id)}/read`,{method:"POST"})
          .then(()=>{if(active())setRows(current=>current.map(row=>row.id===id?{...row,readByMe:true}:row))})
          .catch(()=>{})
          .finally(()=>pending.delete(id));
      }
    },{threshold:0.5});
    const observeVisiblePhotos=()=>{
      observer.disconnect();
      if(!document.hidden)list.querySelectorAll("[data-photo-read-id]").forEach(message=>observer.observe(message));
    };
    observeVisiblePhotos();
    document.addEventListener("visibilitychange",observeVisiblePhotos);
    return()=>{
      observer.disconnect();
      document.removeEventListener("visibilitychange",observeVisiblePhotos);
    };
  },[rows,query,dateFilter,senderFilter,taskFilter,store.id,photo,announcementsOpen,menuRow,historyOpen,groupsOpen]);

  return <div className="shift-overlay"><section className="store-chat-modal">
    <header><div><small>MYWORKSTATION · CHAT ΚΑΤΑΣΤΗΜΑΤΟΣ</small><h2><MessageCircle/>{store.name}</h2><p>Η ομάδα του καταστήματος, σε μία συνομιλία</p></div><button type="button" className="chat-overflow" aria-label="Περισσότερα εργαλεία συνομιλίας" aria-expanded={toolsOpen} onClick={()=>setToolsOpen(v=>!v)}>⋮</button><button type="button" className="store-chat-close" aria-label="Επιστροφή στα καταστήματα" onClick={()=>{if(!onDraftChange&&(body.trim()||attachment)&&!window.confirm("Υπάρχει μήνυμα που δεν στάλθηκε. Θέλεις να το αφήσεις και να αλλάξεις κατάστημα;"))return;onClose()}}><X/></button></header>
    <nav className="store-chat-topics" aria-label="Ενότητες Chat">{CHAT_TOPICS.map(item=><button type="button" key={item.id} aria-pressed={topic===item.id} onClick={()=>selectTopic(item.id)}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}</nav>
    <div className="store-chat-toolbar" hidden={!toolsOpen}>{toolsOpen&&<ChatTopicMute key={`${store.id}:${topic}`} api={api} storeId={store.id} topic={topic}/>} {installation||<a className="chat-app-link" href={mobileChatUrl(store.id)} target="_blank" rel="noopener noreferrer">Εφαρμογή κινητού</a>}<button type="button" onClick={()=>{setGroupsOpen(true);setToolsOpen(false)}}>Ομάδες προσωπικού</button>{!/^\/chat(?:\/|$)/.test(location.pathname)&&<NativeChatDownload store={permissions.canManageSettings?store:null}/>}<button type="button" onClick={()=>{setAnnouncementsOpen(true);setToolsOpen(false)}}><Pin/>Ανακοινώσεις καταστήματος ({pinnedAnnouncements.length})</button><b>Συνομιλία καταστήματος {unreadCount>0&&<span className="store-chat-unread-count">{unreadCount} αδιάβαστα</span>}</b><button type="button" className={taskFilter?"is-active":""} onClick={()=>{setTaskFilter(value=>!value);setToolsOpen(false)}}><ClipboardList/>Εκκρεμότητες ({taskCount})</button>{permissions.canManageSettings&&<button type="button" className="store-chat-settings-toggle" aria-expanded={settingsOpen} aria-controls="store-chat-settings" onClick={()=>setSettingsOpen(value=>!value)}><Settings/>Ρυθμίσεις Chat</button>}<div id="store-chat-settings" className={settingsOpen?"store-chat-settings is-open":"store-chat-settings"}>{permissions.canManageSettings&&<button type="button" className={settings.employeeTaskCreationEnabled?"store-chat-setting-toggle is-enabled":"store-chat-setting-toggle"} onClick={()=>toggleAttachmentSetting("employeeTaskCreationEnabled")} disabled={busy} title="Ειδική άδεια δημιουργίας εκκρεμοτήτων από μηνύματα για υπαλλήλους"><ClipboardList/>Εκκρεμότητες υπαλλήλων: {settings.employeeTaskCreationEnabled?"Επιτρέπονται":"Απαγορεύονται"}</button>}{permissions.canManageSettings&&<button type="button" className={settings.invoiceAiReaderEnabled?"store-chat-ai-toggle is-enabled":"store-chat-ai-toggle"} onClick={toggleAiReader} disabled={busy} title="Ενεργοποίηση ή απενεργοποίηση της σύνδεσης τιμολογίων Chat με το AI Reader"><Settings/>AI Reader: {settings.invoiceAiReaderEnabled?"Ενεργό":"Ανενεργό"}</button>}{permissions.canManageSettings&&<button type="button" className={settings.announcementAcknowledgementRequired?"store-chat-ack-toggle is-enabled":"store-chat-ack-toggle"} onClick={toggleAnnouncementAcknowledgement} disabled={busy} title="Απαίτηση ρητής επιβεβαίωσης ανάγνωσης στις ανακοινώσεις"><BadgeCheck/>Επιβεβαίωση: {settings.announcementAcknowledgementRequired?"Ενεργή":"Ανενεργή"}</button>}{permissions.canManageSettings&&<button type="button" className={settings.photosEnabled?"store-chat-setting-toggle is-enabled":"store-chat-setting-toggle"} onClick={()=>toggleAttachmentSetting("photosEnabled")} disabled={busy} title="Ενεργοποίηση ή απενεργοποίηση φωτογραφιών στο Chat"><Image/>Φωτογραφίες: {settings.photosEnabled?"Ενεργές":"Ανενεργές"}</button>}{permissions.canManageSettings&&<button type="button" className={settings.pdfEnabled?"store-chat-setting-toggle is-enabled":"store-chat-setting-toggle"} onClick={()=>toggleAttachmentSetting("pdfEnabled")} disabled={busy} title="Ενεργοποίηση ή απενεργοποίηση PDF στο Chat"><FileText/>PDF: {settings.pdfEnabled?"Ενεργά":"Ανενεργά"}</button>}{permissions.canManageSettings&&<button type="button" className={settings.downloadsEnabled?"store-chat-setting-toggle is-enabled":"store-chat-setting-toggle"} onClick={()=>toggleAttachmentSetting("downloadsEnabled")} disabled={busy} title="Γενική ενεργοποίηση ή απενεργοποίηση λήψεων αρχείων"><Download/>Λήψεις: {settings.downloadsEnabled?"Ενεργές":"Ανενεργές"}</button>}{permissions.canManageSettings&&<button type="button" className={settings.employeeDownloadsEnabled&&settings.downloadsEnabled?"store-chat-setting-toggle is-enabled":"store-chat-setting-toggle"} onClick={()=>toggleAttachmentSetting("employeeDownloadsEnabled")} disabled={busy||!settings.downloadsEnabled} title="Ειδική άδεια λήψης αρχείων για υπαλλήλους"><Download/>Υπάλληλοι: {settings.employeeDownloadsEnabled&&settings.downloadsEnabled?"Λήψη επιτρέπεται":"Λήψη απαγορεύεται"}</button>}</div><button type="button" className={pushStatus==="granted"?"is-active":""} onClick={enableNotifications} disabled={pushStatus==="loading"}>🔔 {pushStatus==="granted"?(onEnableNotifications?"Ειδοποιήσεις ενεργές":"Push ενεργό"):pushStatus==="loading"?"Ενεργοποίηση…":onEnableNotifications?"Ειδοποιήσεις":"Ενεργοποίηση Push"}</button><button type="button" className="store-chat-search-toggle" aria-expanded={searchOpen} onClick={()=>{setSearchOpen(v=>!v);setToolsOpen(false)}}>Αναζήτηση</button><button type="button" className="store-chat-refresh" onClick={()=>load(true)} disabled={busy}><RefreshCw/> {busy?"Ανανέωση…":"Ανανέωση"}</button>{pushFailure&&(onEnableNotifications?<details className="store-chat-error store-chat-push-help" role="alert"><summary>Οι ειδοποιήσεις δεν ενεργοποιήθηκαν · Βοήθεια</summary><p>Άνοιξε την εφαρμογή από το εικονίδιό της ή με Chrome, έλεγξε την άδεια ειδοποιήσεων και δοκίμασε ξανά με ενεργή σύνδεση.</p><small>{pushFailure}</small></details>:<div className="store-chat-error" role="alert">{pushFailure}</div>)}</div>
    {groupsOpen&&<StoreChatGroups key={store.id} api={api} storeId={store.id} onClose={()=>setGroupsOpen(false)} isCurrentSession={active}/>}
    {error&&<div className="store-chat-error">{error}</div>}
    <div className={searchOpen?"store-chat-search is-open":"store-chat-search"}>{onEnableNotifications&&<button type="button" className="store-chat-search-refresh" onClick={()=>load(true)} disabled={busy}><RefreshCw/>Ανανέωση</button>}<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Αναζήτηση μηνυμάτων…"/><input type="date" value={dateFilter} onChange={e=>setDateFilter(e.target.value)} aria-label="Φίλτρο ημερομηνίας"/><select value={senderFilter} onChange={e=>setSenderFilter(e.target.value)} aria-label="Φίλτρο αποστολέα"><option value="">Όλοι οι αποστολείς</option>{senders.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>{(query||dateFilter||senderFilter)&&<button type="button" onClick={()=>{setQuery("");setDateFilter("");setSenderFilter("")}}>Καθαρισμός</button>}</div>
    {searchOpen&&searchForwardReady&&chatStore&&<button type="button" className="store-chat-history-open" disabled={!topicToolsReady} title={!topicToolsReady?"Ανανέωσε τη συνομιλία για να ενεργοποιηθεί η αναζήτηση ενότητας.":undefined} onClick={()=>{if(active()){setForwardNotice("");setHistoryOpen(true)}}}>Αναζήτηση στο ιστορικό</button>}
    {searchOpen&&!topicToolsReady&&<p className="store-chat-error" role="status">Η αναζήτηση και η προώθηση αυτής της ενότητας απαιτούν ενημερωμένο server. Ανανέωσε τη συνομιλία.</p>}
    {forwardNotice&&<p role="status">{forwardNotice}</p>}
    {historyOpen&&chatStore&&topicToolsReady&&<ChatHistorySearch api={api} store={chatStore} getToken={authToken} initialQuery={query} canForward={!!permissions.canForward} onClose={()=>setHistoryOpen(false)} topic={topicsReady?topic:null} onReply={beginReply} onForward={row=>{if(beginForward(row))setHistoryOpen(false)}}/>}
    {forwardRow&&chatStore&&topicToolsReady&&<ChatForwardDialog api={api} store={chatStore} row={forwardRow} topic={topicsReady?topic:null} getToken={authToken} onClose={()=>setForwardRow(null)} onUncertain={setForwardWarning} onSent={target=>setForwardNotice("Προωθήθηκε στο "+target.name)} />}

    <div className="store-chat-messages" ref={messageList}>{busy&&!rows.length?<div>Φόρτωση…</div>:!visibleRows.length?<div className="store-chat-empty"><MessageCircle/><b>{query||dateFilter||senderFilter||taskFilter?"Δεν βρέθηκαν μηνύματα.":"Δεν υπάρχουν ακόμη μηνύματα στην ενότητα."}</b><span>{topicLabel(topic)} · {store.name}</span></div>:visibleRows.map(row=>{const readers=readerNames(row.readers),acknowledgements=readerNames(row.acknowledgements),unread=!row.readByMe;return <article key={row.id} data-photo-read-id={unread&&!row.ownMessage&&row.hasAttachment&&row.attachmentMimeType?.startsWith("image/")?row.id:undefined} className={`${row.ownMessage?"is-own ":""}${row.important?"is-important ":""}${row.pinned?"is-pinned ":""}${row.completed?"is-completed ":""}${unread?"is-unread":""}`} role="button" tabIndex={0} aria-label="Μήνυμα · ενέργειες" onClick={e=>{if(replyGesture.current?.handled){replyGesture.current=null;e.preventDefault();return}openMenu(row)}} onContextMenu={e=>{e.preventDefault();suppressPreview.current=e.target.closest('.store-chat-attachment button');openMenu(row)}} onClickCapture={e=>{const media=e.target.closest('.store-chat-attachment button');if(suppressPreview.current&&(media===suppressPreview.current||(e.detail>0&&e.target.closest('.chat-action-sheet')))){e.preventDefault();e.stopPropagation();suppressPreview.current=null}}} onPointerDown={e=>{suppressPreview.current=null;clearTimeout(press.current);const media=e.target.closest('.store-chat-attachment button');replyGesture.current=null;if(!media&&e.target.closest('button,input,select,a,video,audio'))return;if(e.pointerType==="touch"&&interactionsReady&&!media)replyGesture.current={id:e.pointerId,x:e.clientX,y:e.clientY};press.current=setTimeout(()=>{replyGesture.current=null;suppressPreview.current=media;openMenu(row)},500)}}
      style={{touchAction:"pan-y pinch-zoom"}}
      onPointerMove={e=>{
        clearTimeout(press.current);
        const gesture=replyGesture.current;
        if(!gesture||gesture.id!==e.pointerId||gesture.handled)return;
        const horizontal=e.clientX-gesture.x,vertical=Math.abs(e.clientY-gesture.y);
        if(vertical>24){replyGesture.current=null;return}
        if(horizontal>=56){
          gesture.handled=true;
          setReplyTo(row);
        }
      }}
      onPointerUp={()=>clearTimeout(press.current)}
      onPointerCancel={()=>{clearTimeout(press.current);replyGesture.current=null}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();openMenu(row)}}}>
      <ChatMessageSummary row={row} unread={unread}/>
      {row.ownMessage&&readerNames(row.deliveries).length>0&&<small className="store-chat-read">Παραδόθηκε σε εφαρμογή: {readerNames(row.deliveries).map(item=>item.name||"Χρήστης").join(", ")}</small>}
      {row.hasAttachment&&(row.attachmentMimeType==="video/mp4"?<div className="store-chat-attachment"><b>Βίντεο</b><small>{Math.ceil(Number(row.attachmentSize||0)/1024)} KB · προσωρινή προβολή</small><ChatVideoAttachment key={`${store.id}:${row.id}`} storeId={store.id} messageId={row.id} sessionKey={authToken()} getToken={authToken}/></div>:<div className="store-chat-attachment"><b>{row.attachmentMimeType?.startsWith("image/")?<Image/>:<FileText/>}{row.attachmentName}</b><small>{Math.ceil(Number(row.attachmentSize||0)/1024)} KB · προσωρινή προβολή</small><div><button type="button" onClick={e=>{e.stopPropagation();viewAttachment(row)}}><Eye/>{previews[row.id]?"Κλείσιμο":"Προβολή"}</button>{permissions.canDownload&&<button type="button" onClick={e=>{e.stopPropagation();downloadAttachment(row)}}><Download/>Κατέβασμα</button>}</div>{previews[row.id]&&<>{row.attachmentMimeType==="audio/wav"?<ChatVoicePreview url={previews[row.id].url} onClose={()=>{URL.revokeObjectURL(previews[row.id].url);setPreviews(values=>{const next={...values};delete next[row.id];return next})}}/>:<img src={previews[row.id].url} alt={row.attachmentName}/>}{previews[row.id].pageCount&&<small>Προεπισκόπηση πρώτης σελίδας · {previews[row.id].pageCount} σελίδες συνολικά</small>}</>}</div>)}
      {unread?<small className="store-chat-open-hint">{openingId===row.id?"Άνοιγμα…":"Νέο μήνυμα"}</small>:readers.length>0&&<small className="store-chat-read">Διαβάστηκε από: {readers.map(reader=>reader.name||reader.email||reader.id).filter(Boolean).join(", ")}</small>}
      {row.completed&&<small className="store-chat-completed"><CheckCircle2/>Ολοκληρώθηκε από: {row.completedByName||row.completedBy} · {new Date(row.completedAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}</small>}
      {row.taskId&&<small className={`store-chat-task-badge ${row.taskStatus==="COMPLETED"?"is-completed":""}`}><ClipboardList/>Εκκρεμότητα · {row.taskStatus==="OPEN"?"Ανοιχτή":`Ολοκληρώθηκε από: ${row.taskCompletedByName||row.taskCompletedBy} · ${new Date(row.taskCompletedAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}`}</small>}
      {row.taskId&&<div className="store-chat-task-assignment" onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
        <small>Υπεύθυνος: {row.taskAssigneeName||(row.taskAssigneeEmployeeId?"Μη διαθέσιμος υπάλληλος":"Χωρίς ανάθεση")}</small>
        {permissions.canManageTask&&<label>Ανάθεση υπευθύνου<select aria-label={`Υπεύθυνος εκκρεμότητας: ${row.taskTitle||row.body}`} value={row.taskAssigneeEmployeeId||""} disabled={Boolean(assigningTaskId)||busy} onChange={e=>assignTask(row,e.target.value)}>
          <option value="">Χωρίς ανάθεση</option>
          {row.taskAssigneeEmployeeId&&!assignees.some(employee=>employee.id===row.taskAssigneeEmployeeId)&&<option value={row.taskAssigneeEmployeeId} disabled>{row.taskAssigneeName||"Μη διαθέσιμος υπάλληλος"} (μη ενεργός)</option>}
          {assignees.map(employee=><option key={employee.id} value={employee.id}>{employee.fullName}</option>)}
        </select></label>}
        {assigningTaskId===row.taskId&&<small role="status">Αποθήκευση ανάθεσης…</small>}
      </div>}
      {row.aiReaderJobId&&<small className="store-chat-ai-badge"><Bot/>Στάλθηκε στο AI Reader από: {row.aiReaderSentByName||row.aiReaderSentBy} · {new Date(row.aiReaderSentAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}</small>}
      {row.category==="ANNOUNCEMENT"&&settings.announcementAcknowledgementRequired&&acknowledgements.length>0&&<small className="store-chat-ack-list"><BadgeCheck/>Επιβεβαίωσαν: {acknowledgements.map(item=>item.name||item.id).filter(Boolean).join(", ")}</small>}
      <div hidden={menuRow!==row.id}>{menuRow===row.id&&<ChatActionSheet label="Ενέργειες μηνύματος" onClose={()=>{suppressPreview.current=null;setMenuRow(null)}}><div onClickCapture={e=>{if(e.target.closest('button')){suppressPreview.current=null;setMenuRow(null)}}}>
      {canChangeOwn(row)&&<div className="store-chat-actions">
        <button type="button" disabled={busy} onClick={()=>changeOwnMessage(row,false)}>Διόρθωση μηνύματος</button>
        <button type="button" disabled={busy} onClick={()=>changeOwnMessage(row,true)}>Διαγραφή μηνύματος</button>
      </div>}
      {interactionsReady&&<div className="store-chat-interactions" onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
        <button type="button" disabled={busy} onClick={()=>beginReply(row)}>Απάντηση</button>
        {searchForwardReady&&permissions.canForward&&<button type="button" disabled={busy||!topicToolsReady} title={!topicToolsReady?"Ανανέωσε τη συνομιλία για να ενεργοποιηθεί η προώθηση ενότητας.":undefined} onClick={()=>beginForward(row)}>Προώθηση</button>}
        {["👍","✅","❤️"].map(emoji=>{const list=readerNames(row.reactions).filter(item=>item.reaction===emoji),mine=list.some(item=>item.mine);return <button type="button" key={emoji} aria-label={`Αντίδραση ${emoji}`} aria-pressed={mine} title={list.map(item=>item.name||"Χρήστης").join(", ")} disabled={busy} onClick={()=>reactTo(row,mine?null:emoji)}>{emoji}{list.length>0?` ${list.length}`:""}</button>})}
      </div>}
      <div className="store-chat-actions"><button type="button" className="store-chat-important" onClick={async e=>{e.stopPropagation();await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}`,{method:"PATCH",body:JSON.stringify({important:!row.important})});await load(true)}}><Star/> {row.important?"Σημαντικό":"Σήμανση σημαντικού"}</button>{settings.announcementAcknowledgementRequired&&row.category==="ANNOUNCEMENT"&&!row.acknowledgedByMe&&<button type="button" className="store-chat-acknowledge" onClick={async e=>{e.stopPropagation();await acknowledgeAnnouncement(row)}}><BadgeCheck/>Επιβεβαίωση ανάγνωσης</button>}{settings.invoiceAiReaderEnabled&&row.category==="INVOICE"&&row.hasAttachment&&!row.aiReaderJobId&&<button type="button" className="store-chat-ai-send" onClick={async e=>{e.stopPropagation();await sendToAiReader(row)}}><Bot/>Αποστολή στο AI Reader</button>}{permissions.canPin&&row.category==="ANNOUNCEMENT"&&<button type="button" className="store-chat-pin" onClick={async e=>{e.stopPropagation();await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}`,{method:"PATCH",body:JSON.stringify({pinned:!row.pinned})});await load(true)}}><Pin/> {row.pinned?"Ξεκαρφίτσωμα":"Καρφίτσωμα"}</button>}{permissions.canComplete&&<button type="button" className="store-chat-complete" onClick={async e=>{e.stopPropagation();await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}`,{method:"PATCH",body:JSON.stringify({completed:!row.completed})});await load(true)}}>{row.completed?<RotateCcw/>:<CheckCircle2/>}{row.completed?"Επαναφορά":"Ολοκληρώθηκε"}</button>}{permissions.canCreateTask&&!row.taskId&&<button type="button" className="store-chat-task" onClick={async e=>{e.stopPropagation();try{await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}/task`,{method:"POST"});await load(true)}catch(err){setError(err.message)}}}><ClipboardList/>Δημιουργία εκκρεμότητας</button>}{permissions.canManageTask&&row.taskId&&<button type="button" className="store-chat-task-manage" onClick={async e=>{e.stopPropagation();try{await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/tasks/${encodeURIComponent(row.taskId)}`,{method:"PATCH",body:JSON.stringify({completed:row.taskStatus==="OPEN"})});await load(true)}catch(err){setError(err.message)}}}>{row.taskStatus==="OPEN"?<CheckCircle2/>:<RotateCcw/>}{row.taskStatus==="OPEN"?"Κλείσιμο εκκρεμότητας":"Επαναφορά εκκρεμότητας"}</button>}</div>
      {unread&&<button type="button" onClick={()=>openMessage(row)}>Σημείωση ως διαβασμένο</button>}
      </div></ChatActionSheet>}</div>
      {readerNames(row.reactions).length>0&&<small className="chat-reaction-summary">{["👍","✅","❤️"].map(emoji=>{const count=readerNames(row.reactions).filter(r=>r.reaction===emoji).length;return count?`${emoji} ${count} `:""})}</small>}

    </article>})}</div>
    {uncertain&&<div className="store-chat-error" role="status">Η τελευταία αποστολή μπορεί να έχει ολοκληρωθεί. Έλεγξε το ιστορικό πριν στείλεις ξανά.<button type="button" disabled={busy} onClick={()=>{unknownSend.current=false;setUncertain(false);setBody("");setAttachment(null);setReplyTo(null)}}>Απόρριψη παλιού προσχεδίου</button></div>}
    {replyTo&&<div className="store-chat-reply-draft"><span>Απάντηση σε {replyTo.senderName||"Χρήστης"}: {replyTo.body}</span><button type="button" aria-label="Ακύρωση απάντησης" onClick={()=>setReplyTo(null)}><X/></button></div>}
    {suggestedMentions.length>0&&<div className="store-chat-toolbar" aria-label="Αναφορά μέλους προσωπικού">
      {suggestedMentions.map(member=><button key={member.id} type="button" onClick={()=>{
        setBody(current=>current.replace(/@[^\s@]*$/u,()=>`@${member.name} `).slice(0,5000));
      }}>{member.name}</button>)}
    </div>}
    <form className="store-chat-compose" onSubmit={send}><button type="button" className="chat-add" aria-label="Προσθήκη συνημμένου και κατηγορία" aria-expanded={attachOpen} onClick={()=>setAttachOpen(v=>!v)}>+</button><input ref={composer} value={body} onChange={e=>setBody(e.target.value)} aria-label={`Μήνυμα · ${topicLabel(topic)}`} placeholder={topic==="GENERAL"?"Γράψε μήνυμα για το κατάστημα…":`Μήνυμα · ${topicLabel(topic)}…`} maxLength={5000}/>{attachOpen&&<ChatActionSheet label="Προσθήκη" onClose={()=>setAttachOpen(false)}><select value={category} onChange={e=>setCategory(e.target.value)}>{Object.entries(labels).filter(([key])=>chatTopic(key)===topic).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>{(settings.photosEnabled||settings.pdfEnabled)?<label className="store-chat-file"><Paperclip/>{settings.photosEnabled&&settings.pdfEnabled?"Φωτογραφία / PDF":settings.photosEnabled?"Φωτογραφία":"PDF"}<input type="file" accept={[settings.photosEnabled&&photoMimeTypes,settings.pdfEnabled&&"application/pdf"].filter(Boolean).join(",")} onChange={e=>pickAttachment(e)}/></label>:<span className="store-chat-files-disabled"><Paperclip/>Αρχεία ανενεργά</span>}{settings.photosEnabled&&photoCategory&&<label className="store-chat-file"><Image/>Λήψη φωτογραφίας<input type="file" accept={photoMimeTypes} capture="environment" onChange={e=>pickAttachment(e,true)}/></label>}{settings.photosEnabled&&!photoCategory&&category!=="ANNOUNCEMENT"&&<ChatPhotoQr key={category} storeId={store.id} category={category}/>}
    {settings.photosEnabled&&["INVOICE","PAYMENT","CASH"].includes(category)&&<DocumentScanButton scopeKey={`${store.id}:${category}`} onFiles={files=>setAttachment(files[0])} disabled={busy} maxPages={1}/>}</ChatActionSheet>}{attachment&&<small className="store-chat-selected-file">{attachment.name}</small>}{cashAttachment&&<label>Ημερομηνία ταμείου<input type="date" name="cashDay" defaultValue={suggestedCashDay} max={athensDate} required disabled={busy}/></label>}<button disabled={busy||uncertain||(!!replyTo&&!interactionsReady)||(!body.trim()&&!attachment)}><Send/>Αποστολή</button></form>
    {announcementsOpen&&<ChatActionSheet label="Ανακοινώσεις καταστήματος" onClose={()=>setAnnouncementsOpen(false)}><div className="store-chat-announcements">{!pinnedAnnouncements.length?<p>Δεν υπάρχουν καρφιτσωμένες ανακοινώσεις.</p>:pinnedAnnouncements.map(row=><article key={row.id}><b>{row.senderName||"Χρήστης"}</b><p>{row.body||row.attachmentName||"Ανακοίνωση"}</p><small>{new Date(row.createdAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}</small><div>{row.hasAttachment&&(row.attachmentMimeType==="video/mp4"?<ChatVideoAttachment key={`${store.id}:${row.id}:announcement`} storeId={store.id} messageId={row.id} sessionKey={authToken()} getToken={authToken}/>:<button type="button" onClick={()=>viewAttachment(row)}>{previews[row.id]?"Κλείσιμο συνημμένου":"Προβολή συνημμένου"}</button>)}{!row.readByMe&&<button type="button" disabled={!!openingId} onClick={()=>openMessage(row)}>Σημείωση ως διαβασμένο</button>}{settings.announcementAcknowledgementRequired&&!row.acknowledgedByMe&&<button type="button" onClick={()=>acknowledgeAnnouncement(row)}>Επιβεβαίωση ανάγνωσης</button>}</div>{previews[row.id]&&(row.attachmentMimeType==="audio/wav"?<ChatVoicePreview url={previews[row.id].url} onClose={()=>{URL.revokeObjectURL(previews[row.id].url);setPreviews(values=>{const next={...values};delete next[row.id];return next})}}/>:<img className="store-chat-announcement-preview" src={previews[row.id].url} alt={row.attachmentName||"Συνημμένο ανακοίνωσης"}/>)}</article>)}</div></ChatActionSheet>}
    {photo&&<ChatPhotoViewer url={photo.url} name={photo.name} onClose={()=>setPhoto(null)}/>}
  </section></div>
}



// A store/account change remounts all private drafts, previews and pending interaction state.
function StoreChatEditable(props){
 const token=authToken(),binding=useRef({store:props.store.id,company:props.store.companyId,token,key:0});
 if(binding.current.store!==props.store.id||binding.current.company!==props.store.companyId||binding.current.token!==token)binding.current={store:props.store.id,company:props.store.companyId,token,key:binding.current.key+1};
 return <StoreChatContents key={binding.current.key} {...props}/>;
}

function ChatMessageSummary({row,unread}){return <>
      <small>{row.pinned&&<b className="store-chat-pinned-label"><Pin/>ΚΑΡΦΙΤΣΩΜΕΝΗ · </b>}{unread&&<b className="store-chat-new">ΝΕΟ · </b>}<b className="store-chat-category">{labels[row.category]||row.category}</b> · {new Date(row.createdAt).toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}</small><b className="store-chat-sender">Από: {row.senderName||row.senderId}</b>{row.body&&<p>{row.body}</p>}
      {row.forwarded&&row.body!=="Το μήνυμα διαγράφηκε."&&<small className="store-chat-read">Προωθημένο μήνυμα</small>}
      {row.replyTo&&<blockquote className="store-chat-quote"><b>Απάντηση σε: {row.replyTo.senderName||"Χρήστης"}</b><p>{row.replyTo.body||row.replyTo.attachmentName||"Μήνυμα"}</p></blockquote>}

</>}
export default function StoreChatPanel(props){return props.readOnly?<StoreChatReadView {...props}/>:<StoreChatEditable {...props}/>}
function StoreChatReadView({api,companyId,store,onClose}){
 const [topic,setTopic]=useState('GENERAL'),[query,setQuery]=useState(''),[search,setSearch]=useState(null),[refresh,setRefresh]=useState(0),[result,setResult]=useState(null),[loadedScope,setLoadedScope]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const sequence=useRef(0),currentScope=useRef(''),scope=JSON.stringify([companyId,store.id,topic,search,refresh]);currentScope.current=scope;
 const visible=loadedScope===scope?result:null;
 const [preview,setPreview]=useState(null),[previewBusy,setPreviewBusy]=useState(''),previewSequence=useRef(0),previewController=useRef(null),previewLocked=useRef(false),previewUrl=useRef(null);
 const clearPreview=()=>{previewSequence.current++;previewController.current?.abort();previewController.current=null;previewLocked.current=false;if(previewUrl.current){URL.revokeObjectURL(previewUrl.current);previewUrl.current=null}setPreview(null);setPreviewBusy('')};
 useEffect(()=>{const hide=()=>{if(document.hidden)clearPreview()};document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',clearPreview);return()=>{document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',clearPreview);previewSequence.current++;previewController.current?.abort();if(previewUrl.current)URL.revokeObjectURL(previewUrl.current)}},[]);
 const openAttachment=async row=>{
  if(previewLocked.current)return;
  const current=++previewSequence.current,own=scope,controller=new AbortController();previewController.current=controller;previewLocked.current=true;if(previewUrl.current){URL.revokeObjectURL(previewUrl.current);previewUrl.current=null}setPreview(null);setPreviewBusy(row.id);setError('');
  try{
   const value=await api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages/${encodeURIComponent(row.id)}/attachment`,{cache:'no-store',signal:controller.signal});
   if(controller.signal.aborted||current!==previewSequence.current||own!==currentScope.current)return;
   const match=/^data:(application\/pdf|image\/(?:jpeg|png|webp)|audio\/wav|video\/mp4);base64,[A-Za-z0-9+/=\r\n]+$/.exec(value?.dataUrl||'');
   if(value?.companyId!==companyId||value.storeId!==store.id||value.messageId!==row.id||!match||value.mimeType!==match[1]||value.mimeType!==row.attachmentMimeType||value.dataUrl.length>60000000)throw Error('Δεν επιβεβαιώθηκε το συνημμένο της συνομιλίας.');
   if(value.mimeType==='application/pdf'){
    const raw=atob(value.dataUrl.slice(value.dataUrl.indexOf(',')+1).replace(/[\r\n]/g,'')),bytes=Uint8Array.from(raw,char=>char.charCodeAt(0)),rendered=await pdfPreview(new Blob([bytes],{type:'application/pdf'}));
    if(controller.signal.aborted||current!==previewSequence.current||own!==currentScope.current){URL.revokeObjectURL(rendered.url);return}
    if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);previewUrl.current=rendered.url;
    setPreview({scope:own,mimeType:'image/jpeg',filename:value.filename,viewUrl:rendered.url,pageCount:rendered.pageCount});
   }else setPreview({...value,scope:own});
  }catch(e){if(!controller.signal.aborted&&current===previewSequence.current&&own===currentScope.current){setResult(null);setLoadedScope('');setPreview(null);setError(e.message)}}
  finally{if(current===previewSequence.current){previewLocked.current=false;setPreviewBusy('')}}
 };

 useEffect(()=>{
  const current=++sequence.current,own=scope;clearPreview();setResult(null);setLoadedScope('');setError('');setBusy(true);
  const params=new URLSearchParams({topic,...(search?{q:search.q,...(search.before?{before:search.before}:{})}:{})});
  api(`/api/store-chat/stores/${encodeURIComponent(store.id)}/messages${search?'/search':''}?${params}`,{cache:'no-store'}).then(value=>{
   if(current!==sequence.current||own!==currentScope.current)return;
   if(value?.companyId!==companyId||value.storeId!==store.id||value.store?.id!==store.id||value.store.companyId!==companyId||value.topic!==topic||!Array.isArray(value.rows)||value.rows.some(row=>chatTopic(row.category)!==topic||(row.companyId!==undefined&&row.companyId!==companyId)||(row.storeId!==undefined&&row.storeId!==store.id)))throw Error('Δεν επιβεβαιώθηκε η συνομιλία του καταστήματος.');
   if(search&&(value.q!==search.q||(value.nextCursor!==null&&value.nextCursor!==value.rows.at(-1)?.id)))throw Error('Δεν επιβεβαιώθηκε η αναζήτηση συνομιλίας.');
   setResult(value);setLoadedScope(own);
  }).catch(e=>{if(current===sequence.current&&own===currentScope.current)setError(e.message)}).finally(()=>{if(current===sequence.current&&own===currentScope.current)setBusy(false)});
  return()=>{sequence.current++};
 },[api,scope]);
 const selectTopic=value=>{clearPreview();sequence.current++;setTopic(value);setQuery('');setSearch(null);setResult(null)};
 const submit=event=>{event.preventDefault();const q=query.trim().normalize('NFC');if([...q].length<2||[...q].length>120)return;setQuery(q);setSearch({q})};
 return <div className="shift-overlay"><section className="store-chat-modal"><header><div><small>MYWORKSTATION · CHAT ΚΑΤΑΣΤΗΜΑΤΟΣ</small><h2><MessageCircle/>{store.name}</h2><p>Προβολή μηνυμάτων του επιλεγμένου καταστήματος.</p></div><button type="button" className="store-chat-close" aria-label="Επιστροφή στα καταστήματα" onClick={onClose}><X/></button></header><nav className="store-chat-topics" aria-label="Ενότητες Chat">{CHAT_TOPICS.map(item=><button type="button" key={item.id} aria-pressed={topic===item.id} onClick={()=>selectTopic(item.id)}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}</nav><div className="store-chat-search is-open"><form onSubmit={submit}><input aria-label="Κείμενο αναζήτησης ιστορικού" maxLength={120} value={query} onChange={event=>{clearPreview();setQuery(event.target.value);if(search){sequence.current++;setResult(null);setLoadedScope('');setBusy(false)}}}/><button disabled={busy||[...query.trim()].length<2}>Αναζήτηση ιστορικού</button></form><button type="button" disabled={busy} onClick={()=>setRefresh(value=>value+1)}>Ανανέωση μηνυμάτων</button>{search&&<button type="button" onClick={()=>{setSearch(null);setQuery('')}}>Τρέχοντα μηνύματα</button>}</div>{error&&<p role="alert" className="store-chat-error">{error}</p>}<div className="store-chat-messages">{busy&&<p role="status">Φόρτωση μηνυμάτων…</p>}{visible?.rows.map(row=><article key={row.id} className={`${row.ownMessage?'is-own ':''}${row.important?'is-important ':''}${row.pinned?'is-pinned ':''}${row.completed?'is-completed ':''}`}><ChatMessageSummary row={row} unread={false}/>{row.hasAttachment&&<div className="store-chat-attachment"><b>{row.attachmentName||'Συνημμένο'}</b><small>{row.attachmentMimeType||''} · {Math.ceil(Number(row.attachmentSize||0)/1024)} KB</small><button type="button" disabled={Boolean(previewBusy)} onClick={()=>openAttachment(row)}>Προβολή συνημμένου</button></div>}{row.completed&&<small className="store-chat-completed">Ολοκληρώθηκε από: {row.completedByName||'Χρήστης'}</small>}{row.taskId&&<small className="store-chat-task-badge">Εκκρεμότητα · {row.taskStatus==='OPEN'?'Ανοιχτή':'Ολοκληρωμένη'}</small>}</article>)}{visible&&!visible.rows.length&&<div className="store-chat-empty"><MessageCircle/><b>Δεν βρέθηκαν μηνύματα.</b><span>{topicLabel(topic)} · {store.name}</span></div>}</div>{preview?.scope===scope&&(preview.mimeType.startsWith('image/')?<><ChatPhotoViewer url={preview.viewUrl||preview.dataUrl} name={preview.filename} onClose={clearPreview}/>{preview.pageCount&&<small>Προεπισκόπηση πρώτης σελίδας · {preview.pageCount} σελίδες συνολικά</small>}</>:<ChatActionSheet label="Προβολή συνημμένου" onClose={clearPreview}>{preview.mimeType==='audio/wav'?<ChatVoicePreview url={preview.dataUrl} onClose={clearPreview}/>:<video src={preview.dataUrl} controls preload="none" controlsList="nodownload noplaybackrate" style={{maxWidth:'100%'}}/>}</ChatActionSheet>)}{visible&&search&&visible.nextCursor&&<button type="button" disabled={busy} onClick={()=>setSearch({q:search.q,before:visible.nextCursor})}>Επόμενα αποτελέσματα</button>}</section></div>;
}
