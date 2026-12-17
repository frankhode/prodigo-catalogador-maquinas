import * as shared from './supabase-catalog.js?v=collections1';
import {sharedPatch,stripSharedFields,applyCommonFields,hydrateSharedRecord} from './shared-fields.js?v=1.6.1';
import {vocabularyFor} from './vocabulary.js?v=1.6.4';
import {attachCombo,closePicker} from './combo.js?v=1.4.2';
import {incorporateInventory} from './inventory.js?v=1.6.1';
import {centralFields,fields,fieldMap,bulkFields,manufactureFields,standaloneDocumentFields,optionalFields,observationFields} from './schema.js?v=1.6.1';
import {emptyCatalog,newRecord,identificationDraft,title,machineCardTitle,missing,normalize,validateRecord,parseCatalog,serialize,saveRecord,filterRecords,mergeCatalogs} from './core.js?v=1.6.3';
import {readLocal,writeLocal,download} from './storage.js?v=1.4.2';
import * as github from './github.js?v=1.4.2';
import {prepareImage,rotateImage} from './media.js?v=1.4.2';
const $=id=>document.getElementById(id);
const state={catalog:emptyCatalog(),remoteSha:null,remoteDirty:false,sharedReady:false,localRevision:null,inventoryCheckedAt:null,selected:new Set(),draft:null,image:0,dirty:false,visible:[],queue:[],size:1,busy:false,zoom:1,x:0,y:0};
function node(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function option(value,label=value){const e=node('option','',label);e.value=value;return e;}
function notice(message,error=false){$('notice').textContent=message;$('notice').classList.toggle('error',error);}
async function action(fn,errorId='notice'){
  if(state.busy)return;state.busy=true;document.body.classList.add('busy');$(errorId).textContent='';
  try{await fn();}catch(e){if(errorId==='notice')notice(e.message,true);else $(errorId).textContent=e.message;}finally{state.busy=false;document.body.classList.remove('busy');}
}
async function commit(catalog,{sha=state.remoteSha,remoteDirty=true}={}){
  const revision=crypto.randomUUID();const value={catalog,remoteSha:sha,remoteDirty,revision};
  try{await writeLocal(value,state.localRevision);}catch(e){throw Error(e.message==='LOCAL_CONFLICT'?'Otra pestaña modificó la copia local. Descargá tu respaldo de cambios antes de recargar.':'No se pudo guardar en este navegador (espacio o permisos). Conservá la ficha abierta y descargá un respaldo antes de salir.');}
  state.localRevision=revision;state.catalog=catalog;state.remoteSha=sha;state.remoteDirty=remoteDirty;render();
}
function vocabulary(key){return vocabularyFor(state.catalog,key,state.draft);}
function filters(){return {q:$('search').value,brand:$('brand-filter').value,status:$('status-filter').value,pending:$('pending').value};}
function render(){
  const c=state.catalog;const museumRecords=c.records.filter(r=>!Object.hasOwn(r,'destination')||r.destination==='Museo');$('new').hidden=true;$('empty-new').hidden=true;$('total').textContent=museumRecords.length;$('complete').textContent=museumRecords.filter(r=>r.status==='Catalogada').length;$('drafts').textContent=museumRecords.filter(r=>r.status!=='Catalogada').length;
  const prev=$('brand-filter').value;$('brand-filter').replaceChildren(option('','Todas las marcas'),...[...new Set(museumRecords.map(r=>r.brand).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es')).map(v=>option(v)));$('brand-filter').value=prev;
  const status=$('status-filter').value;$('status-filter').replaceChildren(option('','Todos los estados'),...vocabulary('status').map(v=>option(v)));$('status-filter').value=status;
  const visible=filterRecords(museumRecords,filters());const sort=$('sort').value;
  visible.sort((a,b)=>{
    if(sort==='updatedAt')return String(b.updatedAt||'').localeCompare(String(a.updatedAt||''));
    if(sort==='year'){const ay=String(a.year||'').match(/\d{4}/)?.[0],by=String(b.year||'').match(/\d{4}/)?.[0];return (Number(ay||99999)-Number(by||99999))||a.id.localeCompare(b.id,'es',{numeric:true});}
    return String(sort==='brand'?title(a):a.id).localeCompare(String(sort==='brand'?title(b):b.id),'es',{numeric:true});
  });state.visible=visible;
  const visibleIds=new Set(visible.map(r=>r.id));for(const id of state.selected)if(!visibleIds.has(id))state.selected.delete(id);
  $('count').textContent=`${visible.length} de ${museumRecords.length} objetos${state.selected.size?` · ${state.selected.size} seleccionadas`:''}`;
  $('bulk-open').disabled=!state.sharedReady||!state.selected.size;
  $('image-bulk-open').disabled=!state.sharedReady||!visible.some(r=>r.images.length);
  $('gallery').replaceChildren(...visible.map(card));$('gallery').classList.toggle('images-only',$('images-only').checked);
  $('gallery').style.setProperty('--card-size',['155px','230px','320px','440px'][state.size]);$('size').textContent=`Miniaturas: ${['pequeñas','medianas','grandes','muy grandes'][state.size]}`;
  $('empty').hidden=visible.length>0;$('empty-title').textContent=c.records.length?'Sin coincidencias':'La colección empieza acá';$('empty-text').textContent=c.records.length?'Probá con otros filtros o términos.':'Leé las máquinas del inventario o recuperá tu catálogo JSON.';$('empty-new').hidden=true;
  $('storage-status').textContent=`${state.sharedReady?'Supabase conectado':'Supabase sin conexión'} · copia local${c.updatedAt?` · ${new Date(c.updatedAt).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}`:''}`;
  $('github-state').textContent=`${github.connected()?'Conectado para escritura':'Sin conexión de escritura'}${state.remoteSha?' · versión de partida leída':''}`;
  $('save-online').textContent='Actualizar catálogo';
  $('connect-github').textContent=github.connected()?'Desconectar GitHub':'Conectar GitHub';
}
function card(r){
  const isDocument=r.recordKind==='document',year=String(r.year??'').trim(),serial=String(r.serial??'').trim();
  const cardTitle=machineCardTitle(r);
  const cardCode=isDocument?r.id:(serial||'Sin nº de serie');
  const c=node('article','card'+(state.selected.has(r.id)?' selected':''));const label=node('label','card-check');const check=node('input');check.type='checkbox';check.checked=state.selected.has(r.id);check.setAttribute('aria-label',`Seleccionar ${r.id}`);check.onchange=()=>{check.checked?state.selected.add(r.id):state.selected.delete(r.id);render();};label.append(check);c.append(label);
  const b=node('button','card-open');b.setAttribute('aria-label',`Editar ${r.inventory||cardCode}, ${cardTitle}`);b.onclick=()=>openRecord(r.id);
  const image=node('div','card-image'),primary=r.images.find(i=>i.id===r.primaryImageId)||r.images[0];if(primary){const img=node('img');img.src=primary.thumb||primary.src;img.alt=primary.caption||cardTitle;img.loading='lazy';image.append(img);}else image.append(node('span','placeholder','⌨'));
  const body=node('div','card-body'),code=node('div','card-code');code.append(node('span','',cardCode),node('span','badge'+(r.status==='Catalogada'?' done':''),r.status||'Borrador'));body.append(code,node('h2','',cardTitle),node('p','card-info',[isDocument?year:'',r.country,r.type].filter(Boolean).join(' · ')||(year?'':'Datos por completar')));
  const foot=node('div','card-foot');foot.append(node('span','',r.inventory||'Sin inventario'),node('span','',`${r.images.length} ${r.images.length===1?'imagen':'imágenes'}`));body.append(foot);b.append(image,body);c.append(b);return c;
}
function isDirty(){return state.draft&&state.dirty;}
function closeEditor(){closePicker();if(state.busy)return;if(isDirty()&&!confirm('Hay cambios sin guardar en esta ficha. ¿Descartarlos?'))return;state.draft=null;state.dirty=false;$('editor').close();}
function openRecord(id,queue){
  if(!state.sharedReady){notice('Conectá Supabase antes de catalogar. Ingresá al inventario y actualizá.',true);return;}
  if(!id){notice('Inventariá el objeto primero en la app de inventario.',true);return;}
  state.draft=identificationDraft(state.catalog.records.find(r=>r.id===id)||newRecord(state.catalog.records));state.dirty=false;state.tab=0;state.pendingDocs=[];document.querySelector('.media').classList.remove('photo-collapsed');$('mobile-photo-toggle').setAttribute('aria-expanded','true');$('mobile-photo-toggle').textContent='Foto ▾';
  state.queue=queue||state.visible.map(r=>r.id);
  state.image=Math.max(0,state.draft.images.findIndex(im=>im.id===state.draft.primaryImageId));
  $('editor-error').textContent='';$('record-id').textContent=`${state.draft.inventory||'SIN INVENTARIO'} · FICHA ${state.draft.id}`;$('editor-title').textContent=title(state.draft);$('delete-record').hidden=true;
  $('record-source').hidden=!state.draft.inventorySource;$('record-source').textContent=`Inventario ${state.draft.inventory} · Podés corregir los datos en esta ficha. Los datos comunes se guardan directamente en el inventario.`;
  membership?.box.remove();
  membership=collectionPicker('code=eq.'+encodeURIComponent(state.draft.inventory),markDirty);
  $('fields').after(membership.box);
  renderIdentification();renderMedia();if(!$('editor').open)$('editor').showModal();if(!matchMedia('(max-width:700px)').matches)focusField();
}
function focusField(){requestAnimationFrame(()=>{$('fields').querySelector('input,select,textarea,button')?.focus({preventScroll:true});});}
function markDirty(){state.dirty=true;}
function fieldControl(def,value,onchange,prefix='f'){
  const locked=prefix==='f'&&![0,1,4].includes(state.tab);
  const [key,label,type,choices]=def;const mandatory=prefix==='f'&&state.tab===0&&(state.draft?.recordKind==='document'?['documentType','documentTitle']:['inventory','denomination','brand','model']).includes(key);const wrapper=node('div','field-control'+(type==='area'||type==='destination'||key==='denomination'?' wide':''));const caption=node('label');caption.htmlFor=`${prefix}-${key}`;caption.append(node('span','',label+(mandatory?' *':'')));wrapper.append(caption);
  if(type==='destination'){
    const controls=node('div','identification-destinations');controls.id=`${prefix}-${key}`;controls.setAttribute('role','group');controls.setAttribute('aria-label',label);
    const buttons=choices.map(choice=>{
      const button=node('button','destination-choice',choice);button.type='button';
      button.setAttribute('aria-pressed',String(choice===value));button.disabled=locked;
      return button;
    });
    const clear=node('button','subtle clear-destination','Dejar sin destino');clear.type='button';clear.disabled=locked;
    const change=choice=>{onchange(choice);for(const button of buttons)button.setAttribute('aria-pressed',String(button.textContent===choice));};
    for(const [i,button] of buttons.entries())button.onclick=()=>change(choices[i]);
    clear.onclick=()=>change('');controls.append(...buttons);wrapper.append(clear,controls);return wrapper;
  }
  const input=node(type==='area'?'textarea':type==='fixed'?'select':'input');
  if(type==='fixed'){
    input.append(option('','Sin especificar'),...choices.map(choice=>option(choice)));
    if(value&&!choices.includes(value))input.append(option(value,value+' (anterior)'));
  }input.id=`${prefix}-${key}`;input.name=key;input.value=value||'';
  if(key==='inventory'||key==='denomination'&&prefix==='f'){input.readOnly=true;input.title='Dato conservado del inventario de Pródigo';}
  input.addEventListener('input',()=>onchange(input.value));wrapper.append(input);
  const vocabularyKey=prefix.startsWith('doc-')?`document.${key}`:key;
  if(locked){input.disabled=true;return wrapper;}
  if(type==='fixed'||input.readOnly||key==='inventoryNotes')return wrapper;
  if(!key.startsWith('observations'))attachCombo(input,{label,getOptions:()=>vocabulary(vocabularyKey),onChange:onchange});else input.rows=5;return wrapper;
}
const tabs=['Identificación','Fabricación','Comercialización','Procedencia y trayectoria','Documentación','Conservación','Museografía','Gestión y validación'];
const docTypes=['Manual de uso','Manual de reparación','Libro','Catálogo comercial','Publicidad','Factura','Garantía','Fotografía histórica','Correspondencia','Ephemera','Documento mecanografiado','Fuente bibliográfica','Investigación propia'];
function allDocuments(){return [...state.catalog.records,...(state.pendingDocs||[])];}
const relationTypes=['Pertenece al ejemplar','No pertenece al ejemplar'];
function addLink(target,type,relation){if(target===state.draft.id)return;const links=state.draft.documents; const existing=links.find(d=>d.targetId===target||allDocuments().some(r=>r.id===d.targetId&&r.inventory===target));if(existing){existing.relation=relation;markDirty();}else{links.push({targetId:target,type,relation});markDirty();}renderIdentification();}
function relationPreview(candidate){
  const hasPhoto=Boolean(candidate.photoPath||candidate.photo);
  const photo=node('span','relation-photo'),placeholder=node('span','relation-placeholder',hasPhoto?'Cargando…':'Sin foto');
  photo.append(placeholder);
  if(hasPhoto){
    const img=node('img');img.alt='';img.loading='lazy';img.decoding='async';img.style.opacity='0';
    const fail=()=>{img.remove();placeholder.textContent='Imagen no disponible';};
    img.onload=()=>{placeholder.hidden=true;img.style.opacity='1';};
    img.onerror=fail;photo.append(img);
    if(candidate.photoPath)shared.relationThumbnail(candidate.photoPath).then(blob=>{if(img.isConnected){const url=URL.createObjectURL(blob);const release=()=>URL.revokeObjectURL(url);img.addEventListener('load',release,{once:true});img.addEventListener('error',release,{once:true});img.src=url;}}).catch(fail);
    else img.src=candidate.photo;
  }
  const info=node('span','relation-info');info.append(node('strong','',candidate.label));
  if(candidate.detail)info.append(node('small','',candidate.detail));
  return [photo,info];
}
function chooseRelation(target,type,picker,candidate){
  const form=$('fields'),panel=node('div','field-control wide'),select=node('select'),save=node('button','','Confirmar relación');select.append(option('','Seleccionar tipo de relación'),...relationTypes.map(t=>option(t)));save.type='button';
  if(candidate){const preview=node('div','relation-result relation-selected');preview.append(...relationPreview(candidate));panel.append(preview);}
  save.onclick=()=>{if(!relationTypes.includes(select.value)){$('editor-error').textContent='Seleccioná el tipo de relación.';return;}$('editor-error').textContent='';addLink(target,type,select.value);};
  const cancel=node('button','subtle','Cancelar');cancel.type='button';cancel.onclick=()=>{$('editor-error').textContent='';renderIdentification();};
  panel.append(node('label','','Tipo de relación'),select,save,cancel);
  if(picker)picker.replaceWith(panel);else form.append(panel);select.focus();
}
async function linkCode(code){const draft=state.draft;try{const items=await shared.readMachineInventory({allDestinations:true});if(state.draft!==draft)return;const item=items.find(i=>i.code===code);if(!item||code===draft.inventory)throw Error('El objeto no está vigente o es la misma ficha.');const n=ProdigoObjectSearch.makeNodes([item])[0];chooseRelation(code,n.type,null,{...n,label:code+' · '+n.title,photoPath:item.photo_path});}catch(e){$('editor-error').textContent=e.message;}}
function renderDocuments(form){
 const intro=node('div','field-control wide');const description=node('em','','Material complementario, manuales, garantías, otros objetos de la colección vinculados, etc.');description.style.fontSize='13px';description.style.color='var(--muted)';intro.append(description);form.append(intro);
 const links=state.draft.documents||[];
 for(const d of links){const target=allDocuments().find(r=>r.id===d.targetId||r.inventory===d.targetId);const row=node('div','field-control wide');row.append(node('strong','',target?(target.inventory||target.id)+' · '+(target.documentTitle||title(target)):d.title||d.reference||d.targetId||'Documento anterior'),node('span','',[d.type,d.relation||'Relación sin especificar'].filter(Boolean).join(' · ')));const edit=node('button','','Editar relación');edit.type='button';edit.onclick=()=>{const select=node('select');select.append(option('','Seleccionar tipo de relación'),...relationTypes.map(t=>option(t)));select.value=relationTypes.includes(d.relation)?d.relation:'';select.onchange=()=>{if(relationTypes.includes(select.value)){d.relation=select.value;markDirty();renderIdentification();}};edit.replaceWith(select);select.focus();};row.append(edit);const remove=node('button','','Desvincular');remove.type='button';remove.onclick=()=>{state.draft.documents=links.filter(x=>x!==d);markDirty();renderIdentification();};row.append(remove);form.append(row);}
 for(const r of allDocuments().filter(r=>r.id!==state.draft.id&&r.documents?.some(d=>d.targetId===state.draft.id||d.targetId===state.draft.inventory))){const row=node('div','field-control wide');row.append(node('span','','Relación entrante: '+(r.inventory||r.id)+' · '+(r.documentTitle||title(r))));form.append(row);}
 const actions=node('div','field-control wide');const create=node('button','','＋ Nuevo inventario documental'),link=node('button','','Vincular inventario existente');create.type=link.type='button';actions.append(create,link);form.append(actions);
 create.onclick=()=>{const request=crypto.randomUUID(),source=state.draft.id;const url=new URL('https://frankhode.github.io/Prodigo_inventario/');url.searchParams.set('derived',request);const popup=window.open(url.href,'_blank');if(!popup){$('editor-error').textContent='Permití abrir una nueva pestaña para inventariar.';return;}const receive=event=>{if(event.origin!==url.origin||event.source!==popup||event.data?.type!=='prodigo-inventory-created'||event.data.request!==request||!/^P\\d{6}$/.test(event.data.code))return;window.removeEventListener('message',receive);if(state.draft?.id!==source)return;state.tab=4;renderIdentification();linkCode(event.data.code);};window.addEventListener('message',receive);const panel=node('div','field-control wide'),code=node('input'),manual=node('button','','Vincular número asignado');code.placeholder='P000000';manual.type='button';manual.onclick=()=>{if(!/^P\\d{6}$/.test(code.value.trim())){$('editor-error').textContent='Ingresá un código P válido.';return;}window.removeEventListener('message',receive);linkCode(code.value.trim());};panel.append(node('p','','Inventariá en la nueva pestaña. Al guardar se recuperará el número P. Si no vuelve automáticamente, ingresalo acá.'),code,manual);actions.after(panel);};
 link.onclick=()=>action(async()=>{
   const draft=state.draft;let items=[];
   try{items=await shared.readMachineInventory({allDestinations:true});}catch(e){$('editor-error').textContent='No se pudo consultar el inventario vigente. Reintentá.';return;}
   if(state.draft!==draft||!actions.isConnected)return;
   const panel=node('div','field-control wide relation-picker'),search=node('input'),results=node('div','relation-results'),count=node('div','relation-count'),more=node('button','subtle','Ver más resultados'),cancel=node('button','subtle','Cancelar');
   search.type='search';search.placeholder='Buscar en todos los campos…';search.setAttribute('aria-label','Buscar objetos relacionados');
   search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();}};
   results.setAttribute('aria-label','Objetos relacionados');count.setAttribute('aria-live','polite');more.type=cancel.type='button';
   cancel.onclick=()=>{$('editor-error').textContent='';renderIdentification();};
   const paths=new Map(items.map(i=>[i.code,i.photo_path]));const candidates=ProdigoObjectSearch.makeNodes(items).filter(n=>n.id!==draft.inventory).map(n=>({...n,type:n.type,label:n.id+' · '+n.title,photoPath:paths.get(n.id)}));let limit=30;
   const render=()=>{
     const matches=candidates.filter(c=>ProdigoObjectSearch.nodeMatches(c,search.value)),visible=matches.slice(0,limit);
     results.replaceChildren(...visible.map(c=>{
       const button=node('button','relation-result');button.type='button';button.append(...relationPreview(c));button.onclick=()=>chooseRelation(c.id,c.type,panel,c);return button;
     }));
     count.textContent=matches.length?('Mostrando '+visible.length+' de '+matches.length):'Sin coincidencias';
     more.hidden=visible.length===matches.length;
   };
   more.onclick=()=>{limit+=30;render();};search.oninput=()=>{limit=30;render();};
   panel.append(search,count,results,more,cancel);actions.replaceWith(panel);render();search.focus();
 },'editor-error');
}
function renderLegacyFields(form){
  const alternatives=Object.entries(state.draft.legacySharedFields||{});
  if(!alternatives.length)return;
  const panel=node('div','field-control wide');
  panel.append(node('strong','','Correcciones anteriores a la unificación'),node('p','','Estos valores anteriores se conservaron para revisar. El campo muestra el dato actual del inventario.'));
  for(const [key,value] of alternatives){
    const row=node('div','field-control wide');
    row.append(node('span','',(fieldMap.get(key)?.[1]||key)+': '+(value||'(vacío)')));
    const use=node('button','','Usar valor anterior'),discard=node('button','','Conservar valor actual');
    use.type=discard.type='button';
    const previousSystem=({mecanica:'Mecánico',mecanico:'Mecánico',electromecanica:'Electromecánico',electromecanico:'Electromecánico',electronica:'Electrónico',electronico:'Electrónico'})[normalize(value).trim()];
    if(key==='mechanism'&&!previousSystem)use.disabled=true;
    const resolve=apply=>{if(apply)state.draft[key]=key==='mechanism'?previousSystem:value;delete state.draft.legacySharedFields[key];markDirty();renderIdentification();};
    use.onclick=()=>resolve(true);discard.onclick=()=>resolve(false);row.append(use,discard);panel.append(row);
  }
  form.append(panel);
}
function renderIdentification(){
  closePicker();
  const form=$('fields');form.replaceChildren();
  form.classList.toggle('inventory-identification',state.tab===0&&state.draft.recordKind!=='document');
  let nav=$('catalog-tabs');if(!nav){nav=node('nav','catalog-tabs');nav.id='catalog-tabs';form.before(nav);}nav.replaceChildren();for(const [i,label] of tabs.entries()){const b=node('button',state.tab===i?'primary':'',String(i+1)+'. '+label);if(![0,1,4].includes(i)){b.classList.add('preview-tab');b.title='Solo consulta';}b.setAttribute('data-tab-number',String(i+1));b.setAttribute('aria-label',label+(![0,1,4].includes(i)?' (solo consulta)':''));b.setAttribute('aria-current',state.tab===i?'true':'false');b.type='button';b.disabled=state.draft.recordKind==='document'&&i===1;b.onclick=()=>{state.tab=i;renderIdentification();};nav.append(b);}
 $('identification-title').textContent=tabs[state.tab||0]+(state.tab===0?' · Obligatoria':[1,4].includes(state.tab)?' · Optativa':' · Solo consulta');
 if(state.tab===4)renderDocuments(form);else for(const def of (state.tab===0?(state.draft.recordKind==='document'?standaloneDocumentFields:centralFields):state.tab===1?manufactureFields:optionalFields[state.tab]))form.append(fieldControl(def,state.draft[def[0]],value=>{state.draft[def[0]]=value;markDirty();}));
  if(state.tab===0)renderLegacyFields(form);
  const note=observationFields[state.tab||0];if(state.tab!==0||state.draft.recordKind==='document'||state.draft[note[0]])form.append(fieldControl(note,state.draft[note[0]],value=>{state.draft[note[0]]=value;markDirty();}));
  document.querySelector('.entry').scrollTo(0,0);
}
function currentImage(){return state.draft?.images[state.image];}
function transformImage(){$('main-image').style.transform=`translate(${state.x}px,${state.y}px) scale(${state.zoom})`;}
function resetZoom(){state.zoom=1;state.x=0;state.y=0;transformImage();}
function renderMedia(){
  closePicker();
  const image=currentImage();$('main-image').hidden=!image;$('no-image').hidden=Boolean(image);$('image-details').hidden=!image;
  if(image){$('main-image').src=image.src;$('main-image').alt=image.caption||image.name||'Máquina en catalogación';$('image-view').value=image.view||'General';$('image-caption').value=image.caption||'';$('set-primary').disabled=image.id===state.draft.primaryImageId;$('set-primary').textContent=image.id===state.draft.primaryImageId?'★ Imagen principal':'Usar como principal';}else $('main-image').removeAttribute('src');
  $('thumbnails').replaceChildren(...state.draft.images.map((im,i)=>{const b=node('button','thumb'+(state.image===i?' active':''));b.title=`${im.view}: ${im.name}`;b.setAttribute('aria-label',`Ver imagen ${i+1}: ${im.name}`);const img=node('img');img.src=im.thumb||im.src;img.alt=im.name;b.append(img);if(im.id===state.draft.primaryImageId)b.append(node('span','star','★'));b.onclick=()=>{state.image=i;renderMedia();};return b;}));
  for(const id of ['zoom-out','zoom-in','zoom-fit','rotate-image','fullscreen-image'])$(id).disabled=!image;resetZoom();
}
async function persistDraft(next=false){
  const r=structuredClone(state.draft);for(const [key] of fields)if(typeof r[key]==='string')r[key]=r[key].trim();
  const required=r.recordKind==='document'?['documentType','documentTitle']:['inventory','denomination','brand','model'];const absent=required.filter(k=>!String(r[k]||'').trim());if(absent.length){state.tab=0;renderIdentification();throw Error('Completá los campos de identificación obligatorios: '+absent.map(k=>fieldMap.get(k)?.[1]||k).join(', ')+'.');}r.status='Catalogada';
  validateRecord(r,state.catalog.records);await membership.save();await saveProduction(saveRecord(state.catalog,r),[r]);state.dirty=false;
  const index=state.queue.indexOf(r.id);const nextId=index>=0?state.queue[index+1]:null;
  if(next&&nextId&&nextId!==r.id){openRecord(nextId,state.queue);}else{state.draft=null;$('editor').close();notice(next?'Ficha guardada. Terminaste el recorrido.':'Ficha guardada en Supabase.');}
}
function exportCatalog(){let c=state.catalog;if(state.draft&&state.dirty){const draft=structuredClone(state.draft);draft.status=missing(draft).length?'Borrador':draft.status;for(const doc of state.pendingDocs||[])if(draft.documents.some(d=>d.targetId===doc.id))c=saveRecord(c,doc);c=saveRecord(c,draft);}download(serialize(c),`prodigo-maquinas-${new Date().toLocaleDateString('en-CA')}.json`);}
function requestGithubConnection(){state.saveAfterConnect=true;$('token').value='';$('connection-error').textContent='';$('connection').showModal();}
async function saveOnline(errorId='notice'){
  if(!github.connected()){requestGithubConnection();return;}
  await action(async()=>{const sha=await github.writeRemote(state.catalog,state.remoteSha);await commit(state.catalog,{sha,remoteDirty:false});notice('Catalogación guardada en data/catalogo.json de GitHub.');},errorId);
}
function sharedPayload(r,catalog){
  const payload=stripSharedFields(r);delete payload.id;delete payload.updatedAt;delete payload.createdAt;
  payload.documents=(payload.documents||[]).map(d=>{if(!d.targetId)return d;const target=catalog.records.find(x=>x.id===d.targetId);const code=target?.inventory||d.targetId;if(!/^P[0-9]{6}$/.test(code))throw Error('La ficha '+r.inventory+' tiene una relación sin número P definitivo.');return {...d,targetId:code};});
  return payload;
}
async function refreshProduction(){
  state.sharedReady=false;
  $('inventory-state').textContent='Leyendo máquinas del inventario…';
  try{
    const [rows,items]=await Promise.all([shared.readShared(),shared.readMachineInventory({allDestinations:true})]);
    const c=structuredClone(state.catalog);
    c.sharedRevisions={};
    const itemsByCode=new Map(items.map(item=>[item.code,item]));
    for(const row of rows){
      const index=c.records.findIndex(r=>r.inventory===row.inventory_code);
      const existing=c.records[index]||newRecord(c.records);
      const record={...existing,...row.payload,inventory:row.inventory_code};
      if(row.payload.sharedInventoryVersion)record.legacySharedFields=row.payload.legacySharedFields||{};
      if(!row.payload.inventorySource && state.catalog.sharedRevisions?.[row.inventory_code]!==row.revision) {
        delete record.inventorySource;
      }
      hydrateSharedRecord(record,itemsByCode.get(row.inventory_code));
      if(index>=0)c.records[index]=record;else c.records.push(record);
      c.sharedRevisions[row.inventory_code]=row.revision;
    }
    const linked=new Set(c.records.map(r=>r.inventory));
    const {catalog,summary}=incorporateInventory(c,items.filter(item=>item.destination==='museo'||linked.has(item.code)));
    await commit(catalog,{remoteDirty:false});
    try{await shared.writeShared([]);}catch(e){
      $('shared-state').textContent='Guardado compartido todavía no disponible.';
      $('inventory-state').textContent=catalog.records.filter(r=>r.destination==='Museo').length+' máquinas del Museo · solo lectura';
      notice(e.message,true);render();return;
    }
    state.sharedReady=true;render();
    state.inventoryCheckedAt=new Date().toISOString();
    $('inventory-state').textContent=`${catalog.records.filter(r=>r.destination==='Museo').length} máquinas en Museo · ${summary.added} nuevas · ${summary.updated} actualizadas`;
    $('shared-state').textContent=rows.length+' fichas compartidas · conexión activa.';
    notice('Inventario y catálogo compartido actualizados.');
  }catch(e){
    $('inventory-state').textContent='Inventario no disponible. Tu catálogo local se conserva.';
    throw e;
  }
}
async function saveProduction(c,records){
  if(!state.sharedReady)throw Error('Conexión al catálogo compartido no confirmada.');
  c.sharedRevisions??={};
  const entries=records.map(r=>({code:r.inventory,revision:c.sharedRevisions[r.inventory]||0,payload:sharedPayload(r,c),...sharedPatch(r)}));
  if(entries.some(e=>!/^P[0-9]{6}$/.test(e.code||'')))throw Error('Cada ficha debe tener un número P definitivo.');
  const saved=await shared.writeShared(entries);
  if(!Array.isArray(saved)||saved.length!==entries.length)throw Error('No se pudo confirmar el guardado en Supabase.');
  for(const row of saved){
    c.sharedRevisions[row.inventory_code]=row.revision;
    const r=c.records.find(record=>record.inventory===row.inventory_code);
    if(!r||!row.inventory)throw Error('Respuesta de inventario incompleta. Actualizá antes de seguir.');
    const values=applyCommonFields(r,row.inventory);
    r.inventorySource={...r.inventorySource,scope:row.inventory.destination||'',fields:values,revision:row.inventory.revision};
  }
  try{await commit(c,{remoteDirty:false});}catch(e){state.catalog=c;state.sharedReady=false;throw Error('Supabase confirmó el guardado, pero falló la copia local. Recargá antes de continuar.');}
}
// Image selection is separate from machine selection; no inferred classification.
let authorImages=[];
const authorSelection=new Set();
function imageKey(record,image){return JSON.stringify([record.id,image.id]);}
function renderAuthorImages(){
  const scope=$('image-bulk-scope').value;
  const visible=authorImages.filter(({image})=>scope==='all'||(image.view||'General')===scope);
  const keys=new Set(visible.map(({key})=>key));for(const key of authorSelection)if(!keys.has(key))authorSelection.delete(key);
  const update=()=>{$('image-bulk-count').textContent=authorSelection.size+' seleccionadas / '+visible.length+' imágenes';$('image-bulk-apply').disabled=!authorSelection.size||state.busy;};
  $('image-bulk-grid').replaceChildren(...visible.map(({record,image,key})=>{
    const label=node('label','image-bulk-card');const check=node('input');check.type='checkbox';check.checked=authorSelection.has(key);check.setAttribute('aria-label',record.inventory+' · '+image.name);
    check.onchange=()=>{check.checked?authorSelection.add(key):authorSelection.delete(key);update();};
    const img=node('img');img.src=image.thumb||image.src;img.alt=image.name||'Fotografía';img.loading='lazy';
    label.append(check,img,node('span','',record.inventory+' · '+(image.view||'General')));return label;
  }));update();
}
function openAuthorImages(){
  if(!state.sharedReady)return;
  authorSelection.clear();
  authorImages=state.visible.filter(r=>!state.selected.size||state.selected.has(r.id)).flatMap(record=>record.images.filter(image=>image.view!=='De autor').map(image=>({record,image,key:imageKey(record,image)})));
  $('image-bulk-scope').replaceChildren(option('all','Todas las vistas'),...[...new Set(authorImages.map(({image})=>image.view||'General'))].sort((a,b)=>a.localeCompare(b,'es')).map(v=>option(v)));
  $('image-bulk-error').textContent='';renderAuthorImages();$('image-bulk-dialog').showModal();
}
async function applyAuthorImages(){
  if(!authorSelection.size)return;
  const chosen=authorImages.filter(({key})=>authorSelection.has(key));
  if(!confirm('¿Clasificar '+chosen.length+' imágenes como «De autor»?'))return;
  let next=state.catalog;const changes=new Map();
  for(const {record,image} of chosen){
    const original=state.catalog.records.find(r=>r.id===record.id);
    const current=original?.images.find(im=>im.id===image.id);
    if(!current||JSON.stringify(current)!==JSON.stringify(image))throw Error('Las imágenes cambiaron. Cerrá y volvé a abrir la selección.');
    const r=changes.get(record.id)||structuredClone(original);
    r.images.find(im=>im.id===image.id).view='De autor';changes.set(record.id,r);
  }
  for(const r of changes.values())next=saveRecord(next,r);
  await saveProduction(next,[...changes.values()]);
  authorSelection.clear();authorImages=[];$('image-bulk-dialog').close();notice(chosen.length+' imágenes clasificadas como De autor.');
}
function bind(){
  $('image-bulk-open').onclick=openAuthorImages;
  $('image-bulk-scope').onchange=renderAuthorImages;
  $('image-bulk-select').onclick=()=>{const scope=$('image-bulk-scope').value;for(const {image,key} of authorImages)if(scope==='all'||(image.view||'General')===scope)authorSelection.add(key);renderAuthorImages();};
  $('image-bulk-clear').onclick=()=>{authorSelection.clear();renderAuthorImages();};
  $('image-bulk-apply').onclick=()=>action(applyAuthorImages,'image-bulk-error');
  $('image-bulk-dialog').addEventListener('cancel',e=>{if(state.busy)e.preventDefault();});
  const mobile=matchMedia('(max-width:700px)');const filterPanel=document.querySelector('.mobile-filters');const photoToggle=$('mobile-photo-toggle');const photoPanel=document.querySelector('.media');if(mobile.matches)filterPanel.open=false;mobile.addEventListener('change',e=>{filterPanel.open=!e.matches;});photoToggle.onclick=()=>{const collapsed=photoPanel.classList.toggle('photo-collapsed');photoToggle.setAttribute('aria-expanded',String(!collapsed));photoToggle.textContent=collapsed?'Foto ▸':'Foto ▾';};
  $('shared-read').onclick=()=>action(refreshProduction,'data-error');
  $('shared-write').hidden=true;
  $('inventory-refresh').onclick=()=>action(refreshProduction);
  $('save-online').onclick=()=>action(refreshProduction);
  $('new').onclick=$('empty-new').onclick=()=>openRecord();$('close-editor').onclick=closeEditor;
  $('editor').addEventListener('cancel',e=>{e.preventDefault();closeEditor();});
  $('search').oninput=render;for(const id of ['brand-filter','status-filter','pending','sort','images-only'])$(id).onchange=render;
  $('clear').onclick=()=>{for(const id of ['search','brand-filter','status-filter','pending'])$(id).value='';render();};
  $('size').onclick=()=>{state.size=(state.size+1)%4;render();};
  $('select-all').onclick=()=>{state.visible.forEach(r=>state.selected.add(r.id));render();};$('select-none').onclick=()=>{state.selected.clear();render();};
  $('review-start').onclick=()=>{const queue=state.visible.filter(r=>!state.selected.size||state.selected.has(r.id)).map(r=>r.id);if(queue.length)openRecord(queue[0],queue);else notice('No hay máquinas que coincidan con los filtros.');};
  $('save-record').onclick=()=>action(()=>persistDraft(),'editor-error');$('save-next').onclick=()=>action(()=>persistDraft(true),'editor-error');
  $('fields').onsubmit=e=>e.preventDefault();
  $('fields').onkeydown=e=>{if(e.key!=='Enter'||e.ctrlKey||e.metaKey||e.shiftKey||e.isComposing||e.target.tagName==='TEXTAREA'||e.target.tagName==='BUTTON')return;e.preventDefault();const inputs=[...$('fields').querySelectorAll('input,select,textarea')].filter(input=>!input.closest('.value-picker')&&!input.disabled);const next=inputs[inputs.indexOf(e.target)+1];if(next)next.focus();else $('save-record').focus();};
  $('editor').addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();action(()=>persistDraft(e.shiftKey),'editor-error');}});
  $('delete-record').onclick=()=>action(async()=>{if(!confirm(`¿Eliminar ${state.draft.id} y todas sus imágenes? Esta acción se aplica a la copia local.`))return;const c=structuredClone(state.catalog);c.records=c.records.filter(r=>r.id!==state.draft.id);for(const r of c.records)r.documents=r.documents.filter(d=>d.targetId!==state.draft.id);c.updatedAt=new Date().toISOString();await commit(c);state.draft=null;state.dirty=false;$('editor').close();notice('Ficha eliminada de la copia local.');},'editor-error');
  $('image-files').onchange=()=>{const files=[...$('image-files').files];$('image-files').value='';action(async()=>{let added=0;try{for(const file of files){$('editor-error').textContent=`Preparando imagen ${added+1} de ${files.length}…`;const im=await prepareImage(file);state.draft.images.push(im);state.image=state.draft.images.length-1;if(!state.draft.primaryImageId)state.draft.primaryImageId=im.id;markDirty();added++;}}finally{renderMedia();}$('editor-error').textContent='';},'editor-error');};
  $('image-view').oninput=()=>{currentImage().view=$('image-view').value;markDirty();};$('image-caption').oninput=()=>{currentImage().caption=$('image-caption').value;markDirty();};
  $('set-primary').onclick=()=>{state.draft.primaryImageId=currentImage().id;markDirty();renderMedia();};
  $('remove-image').onclick=()=>{if(!confirm('¿Quitar esta imagen de la ficha?'))return;const [removed]=state.draft.images.splice(state.image,1);if(removed.id===state.draft.primaryImageId)state.draft.primaryImageId=state.draft.images[0]?.id||'';state.image=Math.max(0,state.image-1);markDirty();renderMedia();};
  $('rotate-image').onclick=()=>action(async()=>{state.draft.images[state.image]=await rotateImage(currentImage());markDirty();renderMedia();},'editor-error');
  $('zoom-in').onclick=()=>{state.zoom=Math.min(6,state.zoom*1.3);transformImage();};$('zoom-out').onclick=()=>{state.zoom=Math.max(.5,state.zoom/1.3);transformImage();};$('zoom-fit').onclick=resetZoom;
  let pointer=null;$('image-stage').onpointerdown=e=>{if(!currentImage())return;pointer={id:e.pointerId,x:e.clientX,y:e.clientY,ox:state.x,oy:state.y};$('image-stage').setPointerCapture(e.pointerId);};$('image-stage').onpointermove=e=>{if(!pointer)return;state.x=pointer.ox+e.clientX-pointer.x;state.y=pointer.oy+e.clientY-pointer.y;transformImage();};$('image-stage').onpointerup=$('image-stage').onpointercancel=()=>pointer=null;
  $('fullscreen-image').onclick=()=>{$('lightbox-image').src=currentImage().src;$('lightbox').showModal();};
  $('data-open').onclick=()=>{$('data-error').textContent='';$('data-dialog').showModal();};
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>{if(state.busy)return;$(b.dataset.close).close();if(b.dataset.close==='connection')$('token').value='';});
  $('export-json').onclick=()=>action(()=>exportCatalog(),'data-error');$('editor-backup').onclick=()=>action(()=>exportCatalog(),'editor-error');
  $('import-json').onchange=()=>{const file=$('import-json').files[0];$('import-json').value='';if(!file)return;action(async()=>{const incoming=parseCatalog(await file.text()),mode=$('import-mode').value;if(mode==='replace'&&state.catalog.records.length&&!confirm('¿Reemplazar la copia local por este JSON? Descargá un respaldo antes si necesitás conservarla.'))return;const c=mode==='merge'?mergeCatalogs(state.catalog,incoming):incoming;await commit(c,{remoteDirty:true});state.sharedReady=false;state.selected.clear();render();$('data-dialog').close();notice('Respaldo recuperado localmente. Actualizá desde Supabase antes de editar.');},'data-error');};
  $('connect-github').onclick=()=>{state.saveAfterConnect=false;if(github.connected()){github.disconnect();render();return;}$('token').value='';$('connection-error').textContent='';$('connection').showModal();};
  $('connection-form').onsubmit=e=>{e.preventDefault();const token=$('token').value;$('token').value='';action(async()=>{await github.connect(token);if(state.saveAfterConnect){const sha=await github.writeRemote(state.catalog,state.remoteSha);await commit(state.catalog,{sha,remoteDirty:false});notice('Catalogación guardada en data/catalogo.json de GitHub.');}state.saveAfterConnect=false;$('connection').close();render();},'connection-error');};
  $('read-github').onclick=()=>action(async()=>{if(state.catalog.records.length&&!confirm('¿Reemplazar tu copia local por la de GitHub? Descargá antes tu JSON si tenés cambios que querés conservar.'))return;const remote=await github.readRemote();await commit(remote.catalog,{sha:remote.sha,remoteDirty:false});state.selected.clear();render();$('data-error').textContent='Versión de GitHub cargada en la copia local.';await refreshProduction();},'data-error');
  $('save-github').onclick=()=>saveOnline('data-error');
  $('bulk-open').onclick=()=>{$('bulk-summary').textContent=`${state.selected.size} máquinas seleccionadas: ${[...state.selected].slice(0,6).join(', ')}${state.selected.size>6?'…':''}`;$('bulk-error').textContent='';$('bulk-value').value='';bulkOptions();$('bulk-dialog').showModal();};
  $('bulk-field').onchange=bulkOptions;
  $('bulk-form').onsubmit=e=>{e.preventDefault();action(async()=>{const key=$('bulk-field').value,value=$('bulk-value').value.trim();if(!value)throw Error('Ingresá un valor.');if(!confirm(`¿Aplicar «${value}» a ${state.selected.size} máquinas?`))return;let next=state.catalog;for(const id of state.selected){const r=structuredClone(next.records.find(r=>r.id===id));r[key]=value;next=saveRecord(next,r);}await saveProduction(next,next.records.filter(r=>state.selected.has(r.id)));state.selected.clear();$('bulk-dialog').close();render();notice('Cambio aplicado a las fichas seleccionadas.');},'bulk-error');};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!state.busy&&!$('editor').open&&!$('bulk-dialog').open&&!$('image-bulk-dialog').open)action(refreshProduction);});
  window.addEventListener('beforeunload',e=>{if(isDirty()){e.preventDefault();e.returnValue='';}});
}
function bulkOptions(){closePicker();}
async function init(){
  state.busy=true;document.body.classList.add('busy');
  $('pending').append(...[...new Map([...centralFields,...manufactureFields,...standaloneDocumentFields,].map(f=>[f[0],f])).values()].map(f=>option(f[0],f[1])));$('bulk-field').append(...bulkFields.map(k=>option(k,fieldMap.get(k)[1])));attachCombo($('image-view'),{label:'Vista de imagen',getOptions:()=>vocabulary('image.view'),onChange:value=>{if(currentImage()){currentImage().view=value;markDirty();renderMedia();}}});
  attachCombo($('image-caption'),{label:'Descripción de imagen',getOptions:()=>vocabulary('image.caption'),onChange:value=>{if(currentImage()){currentImage().caption=value;markDirty();}}});
  attachCombo($('bulk-value'),{label:'Valor para seleccionadas',getOptions:()=>vocabulary($('bulk-field').value),onChange:()=>{}});bind();
  try{const saved=await readLocal();if(saved){state.localRevision=saved.revision||null;state.catalog=parseCatalog(saved.catalog);state.remoteSha=saved.remoteSha||null;state.remoteDirty=false;}}catch(e){notice(`No se pudo recuperar la copia local: ${e.message}. Podés importar un respaldo.`,true);}
  render();
  // Always consult the source, even when IndexedDB or GitHub already has records.
  try{await refreshProduction();}catch(e){notice('No se pudo conectar al catálogo compartido: '+e.message,true);}
  state.busy=false;document.body.classList.remove('busy');
}

let membership;
function collectionPicker(filter,changed){
  const box=document.createElement('fieldset');
  box.style.cssText='grid-column:1/-1;min-width:0;margin:12px 0;border:1px solid #9996;border-radius:8px;padding:12px';
  box.textContent='Cargando colecciones…';
  const inputs=[];
  let item;
  async function load(){
    const rows=await collectionRequest('inventory_items?select=id,code&'+filter+'&limit=2');
    if(rows.length!==1){box.textContent='Colecciones · Sin vínculo único con Inventario';return;}
    item=rows[0];
    const [list,links]=await Promise.all([collectionRequest('collections?select=id,name&order=name'),collectionRequest('collection_items?select=collection_id&item_id=eq.'+item.id)]);
    box.replaceChildren();
    const title=document.createElement('legend');
    title.textContent='Colecciones · '+item.code;box.append(title);
    for(const c of list){
      const label=document.createElement('label'),input=document.createElement('input');
      input.type='checkbox';input.style.cssText='width:auto;height:auto;margin:0';
      label.style.cssText='display:inline-flex;align-items:center;gap:7px;padding:8px';
      input.checked=input.defaultChecked=links.some(l=>l.collection_id===c.id);
      input.onchange=changed;inputs.push(input);label.append(input,c.name);box.append(label);
      input.value=c.id;
    }
  }
  load().catch(()=>{box.textContent='No se pudieron leer las colecciones. Volvé a abrir la ficha para editarlas.';});
  return {box,filter,async save(){
    for(const input of inputs){
      const value=input.checked;
      if(input.defaultChecked===value)continue;
      const link={item_id:item.id,collection_id:input.value};
      if(value)await collectionRequest('collection_items?on_conflict=collection_id,item_id','POST',link);
      else await collectionRequest('collection_items?item_id=eq.'+item.id+'&collection_id=eq.'+input.value,'DELETE');
      input.defaultChecked=value;
    }
  }};
}
const collectionRequest=shared.collectionRequest;
init();
