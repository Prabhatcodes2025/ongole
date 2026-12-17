"use client";

import {FormEvent,useEffect,useRef,useState} from "react";
import {useRouter} from "next/navigation";
import {CaptchaWidget} from "@/src/components/captcha-widget";
import {PropertyPostingFields} from "@/src/components/property-posting-fields";
import type {PropertyCatalogData} from "@/src/config/property-catalog";

const STORAGE_KEY="ongoleproperty.pending-property";
const MAX_AGE_MS=14*24*60*60*1000;
const MEDIA_DB="ongoleproperty-guest-media",MEDIA_STORE="pending-property";
type Values=Record<string,string>;
type ApiFailure={error?:string;message?:string;fields?:Record<string,string|string[]>};
type MediaUploadResponse={result?:string;redirectTo?:string;error?:string};
type StoredDraft={version:number;savedAt:number;values:Values};

function valuesFrom(form:HTMLFormElement){
  const values:Values={};
  for(const[key,value]of new FormData(form).entries())if(typeof value==="string"&&key!=="cf-turnstile-response")values[key]=value;
  return values;
}

function draftKey(){return crypto.randomUUID()}
function savePropertyDraft(values:Values){try{sessionStorage.setItem(STORAGE_KEY,JSON.stringify(values));localStorage.setItem(STORAGE_KEY,JSON.stringify({version:1,savedAt:Date.now(),values} satisfies StoredDraft))}catch{/* Storage restrictions must not prevent form use. */}}
function readPropertyDraft(){try{const local=localStorage.getItem(STORAGE_KEY);if(local){const parsed=JSON.parse(local) as StoredDraft;if(parsed.version===1&&Date.now()-parsed.savedAt<MAX_AGE_MS&&parsed.values&&typeof parsed.values==="object")return parsed.values;localStorage.removeItem(STORAGE_KEY)}const legacy=sessionStorage.getItem(STORAGE_KEY);return legacy?JSON.parse(legacy) as Values:{}}catch{return{}}}
function mediaDatabase(){return new Promise<IDBDatabase>((resolve,reject)=>{if(!window.indexedDB){reject(new Error("IndexedDB unavailable"));return}const request=window.indexedDB.open(MEDIA_DB,2);request.onupgradeneeded=()=>{for(const store of ["pending-pg",MEDIA_STORE])if(!request.result.objectStoreNames.contains(store))request.result.createObjectStore(store)};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}
async function storeGuestMedia(files:File[]){const db=await mediaDatabase();await new Promise<void>((resolve,reject)=>{const transaction=db.transaction(MEDIA_STORE,"readwrite");transaction.objectStore(MEDIA_STORE).put(files,"files");transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error)});db.close()}
async function readGuestMedia(){const db=await mediaDatabase();const files=await new Promise<File[]>((resolve,reject)=>{const request=db.transaction(MEDIA_STORE,"readonly").objectStore(MEDIA_STORE).get("files");request.onsuccess=()=>resolve(Array.isArray(request.result)?request.result:[]);request.onerror=()=>reject(request.error)});db.close();return files}
async function clearGuestMedia(){const db=await mediaDatabase();await new Promise<void>((resolve,reject)=>{const transaction=db.transaction(MEDIA_STORE,"readwrite");transaction.objectStore(MEDIA_STORE).delete("files");transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error)});db.close()}
async function uploadGuestMedia(propertyId:string,files:File[],fallback:string){
  if(!files.length)return{destination:fallback,completed:true};
  const body=new FormData();for(const file of files)body.append("image",file);
  const admin=fallback.startsWith(`/admin/properties/${propertyId}`);
  const response=await fetch(`/api/properties/${propertyId}/media${admin?"?returnTo=admin":""}`,{method:"POST",headers:{accept:"application/json"},body,redirect:"error"}).catch(()=>null);
  if(!response)return{destination:`/dashboard/properties/${propertyId}?media=failed`,completed:false};
  const payload=await response.json().catch(()=>({})) as MediaUploadResponse;
  const expectedPrefix=admin?`/admin/properties/${propertyId}`:`/dashboard/properties/${propertyId}`;
  const destination=typeof payload.redirectTo==="string"&&(payload.redirectTo===expectedPrefix||payload.redirectTo.startsWith(`${expectedPrefix}?`))?payload.redirectTo:`${expectedPrefix}?media=${response.ok?"uploaded":"failed"}`;
  return{destination,completed:response.ok&&payload.result==="uploaded"};
}

export function PublicPropertyPostingForm({catalog,initialTransaction="sale",isAuthenticated=false}:{catalog:PropertyCatalogData;initialTransaction?:"sale"|"rent";isAuthenticated?:boolean}){
  const formRef=useRef<HTMLFormElement>(null),saveTimer=useRef<number|undefined>(undefined),[defaults,setDefaults]=useState<Values|null>(null),[submitting,setSubmitting]=useState(false),[message,setMessage]=useState(""),[errors,setErrors]=useState<Record<string,string>>({}),[mediaCount,setMediaCount]=useState(0);
  useEffect(()=>{const timeout=window.setTimeout(()=>{const saved=readPropertyDraft(),compatible=saved.transactionType===initialTransaction;const values={...(compatible?saved:{}),transactionType:initialTransaction};setDefaults(values);void readGuestMedia().then(files=>setMediaCount(files.length)).catch(()=>undefined)},0);return()=>window.clearTimeout(timeout)},[initialTransaction]);
  function autosave(){window.clearTimeout(saveTimer.current);saveTimer.current=window.setTimeout(()=>{if(formRef.current)savePropertyDraft(valuesFrom(formRef.current))},250)}
  async function continuePosting(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setSubmitting(true);setMessage("");setErrors({});
    const form=event.currentTarget;
    if(!form.reportValidity()){setSubmitting(false);return}
    const values=valuesFrom(form);values.draftKey=values.draftKey||draftKey();
    savePropertyDraft(values);
    const returnTo=`/post-property?transaction=${initialTransaction}&resume=1`;
    if(!isAuthenticated){window.location.assign(`/login?returnTo=${encodeURIComponent(returnTo)}`);return}
    try{
      const body=new FormData(form);body.set("draftKey",values.draftKey);
      const response=await fetch("/api/properties",{method:"POST",headers:{accept:"application/json"},body});
      const result=await response.json().catch(()=>({})) as ApiFailure&{editUrl?:string;id?:string};
      if(response.status===401){window.location.assign(`/login?returnTo=${encodeURIComponent(returnTo)}`);return}
      if(response.ok&&result.editUrl){const files=await readGuestMedia().catch(()=>[]),media=result.id?await uploadGuestMedia(result.id,files,result.editUrl):{destination:result.editUrl,completed:files.length===0};if(media.completed){sessionStorage.removeItem(STORAGE_KEY);localStorage.removeItem(STORAGE_KEY);await clearGuestMedia().catch(()=>undefined)}window.location.assign(media.destination);return}
      const fieldErrors=Object.fromEntries(Object.entries(result.fields||{}).map(([key,value])=>[key,Array.isArray(value)?value[0]:value]));setErrors(fieldErrors);setMessage(result.message||result.error||"The property draft could not be saved.");const first=Object.keys(fieldErrors)[0];const control=first?form.elements.namedItem(first):null;if(control instanceof HTMLElement){control.focus();control.scrollIntoView({behavior:"smooth",block:"center"})}
    }catch{setMessage("Your details are saved in this browser. Check your connection and try again.")}finally{setSubmitting(false)}
  }
  async function chooseMedia(event:React.ChangeEvent<HTMLInputElement>){const files=Array.from(event.target.files||[]);if(files.length>6||files.some(file=>file.size>15*1024*1024)){setMessage("Choose up to 6 JPG, PNG or WebP photos, each no larger than 15 MB.");event.target.value="";return}try{await storeGuestMedia(files);setMediaCount(files.length);setMessage(files.length?`${files.length} photo${files.length===1?"":"s"} saved in this browser until sign-in.`:"")}catch{setMessage("This browser cannot retain selected photos across sign-in. Your form is saved, but you may need to select photos again.")}}
  if(!defaults)return <p role="status">Preparing the property form…</p>;
  return <form ref={formRef} className="submission-form property-posting-form" onInput={autosave} onChange={autosave} onSubmit={continuePosting} aria-busy={submitting}><PropertyPostingFields key={initialTransaction} catalog={catalog} defaults={defaults}/><input type="hidden" name="draftKey" value={defaults.draftKey||""}/><label className="wide guest-media-field">Property photos <span>(optional at this step)</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={chooseMedia}/><small className="form-note">Note: You can upload a maximum of 2 photos at a time. To add more photos, upload them in separate batches. Maximum 6 photos per property.</small></label>{mediaCount>0&&<p className="form-note">{mediaCount} photo{mediaCount===1?"":"s"} ready to upload after the draft is saved.</p>}<label className="consent"><input required type="checkbox" name="declaration" value="accepted" defaultChecked={defaults.declaration==="accepted"}/> I confirm that I am authorised to submit this property and that the information is accurate.</label><CaptchaWidget/>{message&&<div className="form-message error" role="alert"><p>{message}</p>{Object.entries(errors).length>0&&<ul>{Object.entries(errors).map(([field,error])=><li key={field}><button type="button" onClick={()=>formRef.current?.elements.namedItem(field) instanceof HTMLElement&&(formRef.current.elements.namedItem(field) as HTMLElement).focus()}>{error}</button></li>)}</ul>}</div>}<button className="button posting-primary-action" type="submit" disabled={submitting} aria-busy={submitting}>{submitting&&<i className="pending-spinner" aria-hidden="true"/>}{submitting?"Saving property…":isAuthenticated?"Save & Continue to Photos":"Continue to Sign In / Register"}</button><p className="form-note">{isAuthenticated?<><strong>Next:</strong> Review uploaded photos, add more if needed, then select <strong>Submit Your Property</strong> for administrator review.</>:<><strong>Sign-in required:</strong> Your entries and selected photos are kept temporarily in this browser, and you will return to this posting flow after authentication.</>}</p></form>;
}

export function DashboardPropertyDraftForm({catalog,ownerId,adminContext=false}:{catalog:PropertyCatalogData;ownerId?:string;adminContext?:boolean}){
  const router=useRouter(),formRef=useRef<HTMLFormElement>(null);
  const[defaults,setDefaults]=useState<Values|null>(null),[submitting,setSubmitting]=useState(false),[message,setMessage]=useState(""),[errors,setErrors]=useState<Record<string,string>>({});
  useEffect(()=>{const timeout=window.setTimeout(()=>{const parsed=readPropertyDraft();const values={...parsed,draftKey:parsed.draftKey||draftKey()};setDefaults(values);savePropertyDraft(values)},0);return()=>window.clearTimeout(timeout)},[]);
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const form=event.currentTarget;if(!form.reportValidity())return;setSubmitting(true);setMessage("");setErrors({});
    const body=new FormData(form);const current=valuesFrom(form);savePropertyDraft(current);
    try{
      const response=await fetch("/api/properties",{method:"POST",headers:{accept:"application/json"},body});const result=await response.json().catch(()=>({})) as ApiFailure&{editUrl?:string;id?:string};
      if(response.status===401){window.location.assign(adminContext?"/login?returnTo=%2Fadmin%2Fproperties%2Fnew":"/login?returnTo=%2Fdashboard%2Fproperties%2Fnew%3Frestore%3D1");return}
      if(response.ok&&result.editUrl){const files=await readGuestMedia().catch(()=>[]),media=result.id?await uploadGuestMedia(result.id,files,result.editUrl):{destination:result.editUrl,completed:files.length===0};if(media.completed){sessionStorage.removeItem(STORAGE_KEY);localStorage.removeItem(STORAGE_KEY);await clearGuestMedia().catch(()=>undefined)}router.push(media.destination);return}
      const fieldErrors=Object.fromEntries(Object.entries(result.fields||{}).map(([key,value])=>[key,Array.isArray(value)?value[0]:value]));setErrors(fieldErrors);setMessage(result.message||result.error||"The draft could not be saved.");
      const first=Object.keys(fieldErrors)[0];const control=first?form.elements.namedItem(first):null;if(control instanceof HTMLElement){control.focus();control.scrollIntoView({behavior:"smooth",block:"center"})}
    }catch{setMessage("The draft could not be saved. Check your connection and try again.")}finally{setSubmitting(false)}
  }
  if(!defaults)return <p role="status">Restoring your property details…</p>;
  return <form ref={formRef} className="submission-form compact-form property-posting-form" onSubmit={save} aria-busy={submitting}><PropertyPostingFields catalog={catalog} defaults={defaults}/><input type="hidden" name="draftKey" value={defaults.draftKey}/>{ownerId&&<input type="hidden" name="ownerId" value={ownerId}/>} {adminContext&&<input type="hidden" name="adminContext" value="true"/>}<label className="consent"><input required type="checkbox" name="declaration" value="accepted" defaultChecked={defaults.declaration==="accepted"}/> I confirm that I am authorised to submit this property and that the information is accurate.</label><CaptchaWidget/>{message&&<div className="form-message error" role="alert"><p>{message}</p>{Object.entries(errors).length>0&&<ul>{Object.entries(errors).map(([field,error])=><li key={field}><button type="button" onClick={()=>formRef.current?.elements.namedItem(field) instanceof HTMLElement&&(formRef.current.elements.namedItem(field) as HTMLElement).focus()}>{error}</button></li>)}</ul>}</div>}<button className="button" type="submit" disabled={submitting} aria-busy={submitting}>{submitting&&<i className="pending-spinner" aria-hidden="true"/>}{submitting?"Saving draft…":"Save property draft"}</button></form>;
}

export function AsyncPropertyForm({action,children,successUrl,cancelUrl}:{action:string;children:React.ReactNode;successUrl:string;cancelUrl?:string}){
  const router=useRouter(),formRef=useRef<HTMLFormElement>(null);const[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false),[message,setMessage]=useState(""),[errors,setErrors]=useState<Record<string,string>>({});
  useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(dirty&&!busy)event.preventDefault()};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn)},[dirty,busy]);
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget;if(!form.reportValidity())return;setBusy(true);setMessage("");setErrors({});try{const response=await fetch(action,{method:"POST",headers:{accept:"application/json"},body:new FormData(form)});const result=await response.json().catch(()=>({})) as ApiFailure;if(response.ok){setDirty(false);router.push(successUrl);router.refresh();return}const fieldErrors=Object.fromEntries(Object.entries(result.fields||{}).map(([key,value])=>[key,Array.isArray(value)?value[0]:value]));setErrors(fieldErrors);setMessage(result.message||result.error||"Please correct the form and try again.");const first=Object.keys(fieldErrors)[0];const control=first?form.elements.namedItem(first):null;if(control instanceof HTMLElement){control.focus();control.scrollIntoView({behavior:"smooth",block:"center"})}}catch{setMessage("The request could not be completed. Check your connection and try again.")}finally{setBusy(false)}}
  function cancel(){if(!dirty||window.confirm("Discard your unsaved property changes?"))router.push(cancelUrl!)}
  return <form ref={formRef} className="submission-form compact-form property-posting-form" onSubmit={submit} onInput={()=>setDirty(true)} onChange={()=>setDirty(true)} aria-busy={busy}>{children}{message&&<div className="form-message error" role="alert"><p>{message}</p>{Object.values(errors).map(error=><small className="field-error" key={error}>{error}</small>)}</div>}<div className="button-row"><button className="button" type="submit" disabled={busy} aria-busy={busy}>{busy&&<i className="pending-spinner" aria-hidden="true"/>}{busy?"Saving…":"Save changes"}</button>{cancelUrl&&<button className="button button-light" type="button" disabled={busy} onClick={cancel}>Cancel</button>}</div></form>;
}

export function AsyncSubmitProperty({action,successUrl}:{action:string;successUrl:string}){
  const router=useRouter();const[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setBusy(true);setMessage("");try{const response=await fetch(action,{method:"POST",headers:{accept:"application/json"},body:new FormData(event.currentTarget)});const result=await response.json().catch(()=>({})) as ApiFailure;if(response.ok){router.push(successUrl);router.refresh()}else setMessage(result.error||"The property could not be submitted.")}catch{setMessage("The property could not be submitted. Check your connection and try again.")}finally{setBusy(false)}}
  return <form className="final-property-submit" onSubmit={submit} aria-busy={busy}><CaptchaWidget/>{message&&<p className="form-message error" role="alert">{message}</p>}<button className="button posting-primary-action" type="submit" disabled={busy} aria-busy={busy}>{busy&&<i className="pending-spinner" aria-hidden="true"/>}{busy?"Submitting Your Property…":"Submit Your Property"}</button></form>;
}
