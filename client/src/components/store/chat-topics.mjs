export const CHAT_TOPICS=Object.freeze([{id:"GENERAL",label:"Συνομιλία",icon:"☰"},{id:"CASH",label:"Ταμεία",icon:"€"},{id:"INVOICE",label:"Τιμολόγια",icon:"▤"},{id:"CLEANING_TASKS",label:"Καθαριότητες – Εκκρεμότητες",icon:"✓"}]);
export const chatTopic=category=>category==="CASH"||category==="SHIFT"?"CASH":category==="INVOICE"||category==="CLEANING_TASKS"?category:"GENERAL";
export const topicCategory=topic=>CHAT_TOPICS.some(item=>item.id===topic)?topic:"GENERAL";
export const topicLabel=topic=>CHAT_TOPICS.find(item=>item.id===topic)?.label||"Συνομιλία";
