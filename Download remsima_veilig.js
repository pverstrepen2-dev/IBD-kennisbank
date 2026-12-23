/* IBD kennisbank: optionele Remsima-correctiemodule. Geen automatische databasewijzigingen. */
(function () {
'use strict';
const $ = () => window.DatabaseService?.cache?.healthData;
const clone = x => structuredClone(x);
const remsima = x => /remsima/i.test(String(x?.medication || ''));
const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s+'T12:00:00').toISOString().slice(0,10) === s;
const sites = ['Linker bovenbeen','Rechter bovenbeen'];
const today = () => {const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
let busy=false, backupReady=false;
function logs(){const a=$()?.medicationLogs;if(!Array.isArray(a))throw Error('medicationLogs niet beschikbaar');return a;}
function downloadBackup(){
 const db=window.DatabaseService;
 if(!db?.cache)throw Error('Databasecache niet beschikbaar');
 const payload={type:'IBD_CACHE_BACKUP',createdAt:new Date().toISOString(),note:'Momentopname van lokale cache; geen bevestiging van OneDrive-versie',cache:clone(db.cache)};
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='IBD-cache-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 backupReady=false;
 return a.download;
}
function summary(days=30){
 const cutoff=new Date();cutoff.setHours(0,0,0,0);cutoff.setDate(cutoff.getDate()-days+1);
 const counts={taken:0,missed:0,planned:0,postponed:0,entry_error:0,unverified:0,other:0};
 for(const l of logs()) {const d=l.date||l.plannedDate;if(!validDate(d)||new Date(d+'T12:00:00')<cutoff)continue;const s=l.status;counts[s in counts?s:'other']++;}
 const verified=counts.taken+counts.missed;
 return {days,counts,documentedCompletionPercent:verified?Math.round(10000*counts.taken/verified)/100:null,warning:'Dit is enkel de verhouding uitgevoerde versus gemiste logs; geen therapietrouw tegenover alle voorgeschreven doses. Historische en verweesde logs kunnen inbegrepen zijn.'};
}
function rotation(){
 const candidates=logs().filter(l=>remsima(l)&&l.status==='taken'&&sites.includes(l.injectionSite)&&validDate(l.actualDate)&&l.confirmedInjection===true);
 candidates.sort((a,b)=>a.actualDate.localeCompare(b.actualDate)||String(a.id).localeCompare(String(b.id)));
 const last=candidates.at(-1);
 return {lastConfirmed:last?{id:last.id,date:last.actualDate,site:last.injectionSite}:null,suggestedSite:last?(last.injectionSite===sites[0]?sites[1]:sites[0]):null,warning:'Suggestie, geen bewijs van toediening. Oudere taken zonder expliciete bevestiging tellen niet mee.'};
}
function correctionPreview(id,input){
 const matches=logs().filter(l=>String(l.id)===String(id));if(matches.length!==1||!remsima(matches[0]))throw Error('Unieke Remsima-registratie niet gevonden');
 const original=clone(matches[0]);const status=input.status,reason=String(input.reason||'').trim();
 if(!['taken','missed','postponed','entry_error','unverified'].includes(status))throw Error('Ongeldige status');
 if(reason.length<8)throw Error('Vul een reden in (minstens 8 tekens)');
 if(status==='taken'&&(!validDate(input.actualDate)||input.actualDate>today()||!sites.includes(input.injectionSite)))throw Error('Bevestig een geldige uitvoeringsdatum en bovenbeen');
 const proposed=clone(original);proposed.status=status;
 if(status==='taken'){proposed.actualDate=input.actualDate;proposed.injectionSite=input.injectionSite;proposed.confirmedInjection=true;}
 else {proposed.actualDate=null;proposed.actualTime=null;proposed.takenAt=null;proposed.injectionSite=null;proposed.confirmedInjection=false;}
 if(status==='taken'){proposed.actualTime=null;proposed.takenAt=null;}
 proposed.correctionHistory=[...(Array.isArray(original.correctionHistory)?original.correctionHistory:[]),{at:new Date().toISOString(),reason,previous:original,newStatus:status}];
 return {original,proposed};
}
async function saveCorrection(id,input){
 if(busy)throw Error('Er loopt al een correctie');
 if(!backupReady)throw Error('Maak eerst een back-up en bevestig de download');
 if(typeof window.DatabaseService?.save!=='function')throw Error('Opslagmethode ontbreekt');
 const {original,proposed}=correctionPreview(id,input);
 if(!confirm('Registratie '+id+' wijzigen van '+original.status+' naar '+proposed.status+'?\nDit verandert medische gegevens.'))return false;
 busy=true;
 try{
   const matches=logs().filter(l=>String(l.id)===String(id));
   if(matches.length!==1||JSON.stringify(matches[0])!==JSON.stringify(original))throw Error('Registratie is intussen gewijzigd');
   const target=matches[0];const keys=Object.keys(target);
   Object.assign(target,proposed);
   try{await window.DatabaseService.save();}catch(e){for(const k of Object.keys(target))delete target[k];Object.assign(target,original);throw Error('Opslag mislukt; lokale cache hersteld. Controleer OneDrive vóór een nieuwe poging. '+e.message);}
   backupReady=false;return true;
 }finally{busy=false;}
}
function openForm(){
 if(document.getElementById('remsima-safe-dialog'))return;
 const dlg=document.createElement('dialog');dlg.id='remsima-safe-dialog';dlg.style.cssText='max-width:560px;width:90%;padding:24px;border:1px solid #aaa;border-radius:12px;';
 const title=document.createElement('h2');title.textContent='Remsima-registratie corrigeren';dlg.append(title);
 const form=document.createElement('form');form.method='dialog';
 const field=(label,el)=>{const wrap=document.createElement('label');wrap.style.cssText='display:block;margin:12px 0';wrap.append(document.createTextNode(label+' '),el);form.append(wrap);return el;};
 const select=document.createElement('select');const items=logs().filter(remsima).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 for(const l of items){const o=document.createElement('option');o.value=String(l.id);o.textContent=(l.date||l.plannedDate||'?')+' | '+l.status+' | '+l.medication+' | '+l.id;select.append(o);}field('Registratie',select);
 const status=document.createElement('select');for(const s of ['unverified','entry_error','missed','postponed','taken']){const o=document.createElement('option');o.value=s;o.textContent=s;status.append(o);}field('Nieuwe status',status);
 const date=document.createElement('input');date.type='date';field('Werkelijke injectiedatum (alleen bij taken)',date);
 const site=document.createElement('select');for(const s of ['',...sites]){const o=document.createElement('option');o.value=s;o.textContent=s||'Kies injectieplaats';site.append(o);}field('Injectieplaats (alleen bij taken)',site);
 const reason=document.createElement('textarea');reason.rows=3;reason.style.width='100%';field('Reden van correctie',reason);
 const backup=document.createElement('button');backup.type='button';backup.textContent='1. Download databasecache-back-up';form.append(backup);
 const check=document.createElement('label');check.style.display='block';check.style.margin='12px 0';const checkbox=document.createElement('input');checkbox.type='checkbox';check.append(checkbox,document.createTextNode(' Ik heb het back-upbestand gecontroleerd en veilig bewaard'));form.append(check);
 const preview=document.createElement('button');preview.type='button';preview.textContent='2. Controleer voorstel';form.append(preview);
 const save=document.createElement('button');save.type='button';save.textContent='3. Bevestig en sla op';save.disabled=true;form.append(save);
 const close=document.createElement('button');close.type='button';close.textContent='Sluiten';close.onclick=()=>dlg.close();form.append(close);
 const out=document.createElement('pre');out.style.cssText='white-space:pre-wrap;max-height:180px;overflow:auto';form.append(out);dlg.append(form);document.body.append(dlg);
 const input=()=>({status:status.value,actualDate:date.value,injectionSite:site.value,reason:reason.value});
 const reset=()=>{save.disabled=true;backupReady=false;checkbox.checked=false;};[select,status,date,site,reason].forEach(e=>e.addEventListener('input',reset));
 backup.onclick=()=>{try{out.textContent='Gedownload: '+downloadBackup()+'\nControleer het bestand voordat je bevestigt.';}catch(e){out.textContent=e.message;}};
 checkbox.onchange=()=>{backupReady=checkbox.checked;save.disabled=true;};
 preview.onclick=()=>{try{const p=correctionPreview(select.value,input());out.textContent=JSON.stringify({voor:p.original,na:p.proposed},null,2);save.disabled=!backupReady;}catch(e){save.disabled=true;out.textContent=e.message;}};
 save.onclick=async()=>{save.disabled=true;try{const ok=await saveCorrection(select.value,input());out.textContent=ok?'Correctie opgeslagen. Herlaad het overzicht en controleer de gegevens.':'Geannuleerd';}catch(e){out.textContent=e.message;}};
 dlg.showModal();
}
window.RemsimaSafety={openForm,downloadBackup,correctionPreview,saveCorrection,summary,rotation};
})();
