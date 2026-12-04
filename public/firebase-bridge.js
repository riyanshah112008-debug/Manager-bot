(() => {
"use strict";
// Backend service for the website (Render). Can be overridden per page via window.STARRY_BACKEND_URL.
const RENDER_BACKEND=(window.STARRY_BACKEND_URL||"https://starry-il8g.onrender.com").replace(/\/+$/,"");
const isRenderBackend=/(^|\.)onrender\.com$/i.test(location.hostname);
// Use the Render API from Firebase Hosting and all Firebase custom domains.
const backendOrigin=isRenderBackend&&!window.STARRY_BACKEND_URL?location.origin:RENDER_BACKEND;
const sessionKey="starry_dashboard_session";
const nativeFetch=window.fetch.bind(window);
let sessionHandoffPromise=Promise.resolve();

function safeGet(storageName,key){try{return window[storageName].getItem(key)}catch(_){return null}}
function safeSet(storageName,key,value){try{window[storageName].setItem(key,value);return true}catch(_){return false}}
function safeRemove(storageName,key){try{window[storageName].removeItem(key)}catch(_){}}
function getStoredSession(){return safeGet("localStorage",sessionKey)||safeGet("sessionStorage",sessionKey)}
function storeSession(token){
 const tabSaved=safeSet("sessionStorage",sessionKey,token);
 const durableSaved=safeSet("localStorage",sessionKey,token);
 if(!durableSaved)safeRemove("localStorage",sessionKey);
 return durableSaved||tabSaved
}
function clearStoredSession(){safeRemove("localStorage",sessionKey);safeRemove("sessionStorage",sessionKey)}

(function captureOneTimeHandoff(){
 let params;
 try{params=new URLSearchParams(window.location.hash.startsWith("#")?window.location.hash.slice(1):"")}catch(_){return}
 if(!params.has("handoff"))return;
 const code=params.get("handoff")||"";
 params.delete("handoff");
 const cleanHash=params.toString();
 try{
  window.history.replaceState(window.history.state,document.title,
   window.location.pathname+window.location.search+(cleanHash?"#"+cleanHash:""));
 }catch(_){}
 let handoffFailed=false;
 sessionHandoffPromise=nativeFetch(backendOrigin+"/auth/exchange",{
  method:"POST",
  headers:{"Content-Type":"application/json","Accept":"application/json"},
  body:JSON.stringify({code}),
  cache:"no-store",
  redirect:"error"
 }).then(async response=>{
  if(!response.ok)throw new Error("OAuth handoff exchange rejected");
  const payload=await response.json();
  if(!payload||payload.success!==true||typeof payload.sessionToken!=="string"||!payload.sessionToken){
   throw new Error("OAuth handoff response was invalid");
  }
  if(!storeSession(payload.sessionToken))throw new Error("Browser session storage is unavailable");
 }).catch(error=>{
  handoffFailed=true;
  clearStoredSession();
  console.error("Starry sign-in handoff failed:",error&&error.message?error.message:"unknown error");
 });
 // The OAuth callback returns to dashboard.html. Complete the one-time exchange
 // before returning to the public homepage, where profile state is rendered.
 if(window.location.pathname.endsWith("/dashboard.html")){
  sessionHandoffPromise.then(()=>{
   window.location.replace(handoffFailed?"/?error=session_exchange_failed":"/");
  });
 }
})();

function isBackendPath(pathname){return pathname.startsWith("/api/")||pathname.startsWith("/auth/")||pathname==="/setup"||pathname.startsWith("/verify")||pathname==="/vote"||pathname==="/health"||pathname==="/ping"}
window.fetch=function(input,init){
 let rawUrl=typeof input==="string"?input:(input instanceof URL?input.href:input.url),parsed;
 try{parsed=new URL(rawUrl,location.href)}catch(_){return nativeFetch(input,init)}
 if(parsed.origin!==location.origin||!isBackendPath(parsed.pathname))return nativeFetch(input,init);
 const target=backendOrigin+parsed.pathname+parsed.search+parsed.hash;
 return sessionHandoffPromise.then(()=>{
  const headers=new Headers((init&&init.headers)||(input instanceof Request?input.headers:undefined));
  const token=getStoredSession();if(token)headers.set("Authorization","Bearer "+token);
  const requestInput=input instanceof Request?new Request(target,input):target;
  return nativeFetch(requestInput,{...(init||{}),headers,mode:"cors",cache:parsed.pathname==="/auth/exchange"?"no-store":(init&&init.cache)});
 }).then(response=>{
  // Only a failed canonical session check may invalidate the saved login.
  if(response.status===401&&parsed.pathname==="/auth/user")clearStoredSession();
  if(parsed.pathname==="/auth/logout"&&response.ok)clearStoredSession();
  if(parsed.pathname==="/auth/user"&&response.ok)response.clone().json().then(data=>{if(data&&data.authenticated===false)clearStoredSession()}).catch(()=>{});
  return response
 })
};
function rewriteBackendLinks(root){(root||document).querySelectorAll("a[href], form[action]").forEach(element=>{
 const attr=element.tagName==="FORM"?"action":"href",value=element.getAttribute(attr);if(!value||!value.startsWith("/"))return;
 const parsed=new URL(value,location.origin);
 if(isBackendPath(parsed.pathname))element.setAttribute(attr,backendOrigin+parsed.pathname+parsed.search+parsed.hash)
})}
document.addEventListener("DOMContentLoaded",()=>rewriteBackendLinks());
document.addEventListener("click",event=>{
 const link=event.target.closest&&event.target.closest("a[href]");if(!link)return;
 const parsed=new URL(link.href,location.href);
 if(parsed.origin===location.origin&&isBackendPath(parsed.pathname)){event.preventDefault();location.href=backendOrigin+parsed.pathname+parsed.search+parsed.hash}
},true);
})();
