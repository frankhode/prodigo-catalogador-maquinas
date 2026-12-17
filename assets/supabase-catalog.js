// Shared Supabase session, same project and origin as the inventory app.
const URL='https://wgtircsltokentekqgdq.supabase.co';
const KEY='sb_publishable_IiOilYnrWkqTHhvZSLeU_w_F2WS54gi';
let connection;
async function client(){
  connection??=import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/+esm')
    .then(({createClient})=>createClient(URL,KEY))
    .catch(error=>{connection=undefined;throw error;});
  const supabase=await connection;
  const {data,error}=await supabase.auth.getUser();
  if(error||!data.user)throw Error('Ingresá primero en la app de inventario con tu usuario de Pródigo y volvé a intentar.');
  return supabase;
}
function check(result){if(result.error)throw Error(result.error.message);return result.data;}
export async function readMachineInventory({allDestinations=false}={}){
  const c=await client(),items=[];
  for(let offset=0;;offset+=200){
    let query=c.from('inventory_items').select(globalThis.ProdigoObjectSearch.fields);
    if(!allDestinations)query=query.eq('destination','museo');
    const page=check(await query.order('code').range(offset,offset+199));
    items.push(...page.map(({photo_path,extra_photos,...item})=>({
      ...item,photo_path,photo_count:photo_path ? 1+(extra_photos?.length||0) : 0,
    })));
    if(page.length<200)return items;
  }
}
export async function readShared(){
  const c=await client(),rows=[];
  for(let offset=0;;offset+=200){
    const page=check(await c.from('machine_catalog_records').select('inventory_code,payload,revision').order('inventory_code').range(offset,offset+199));
    rows.push(...page);if(page.length<200)return rows;
  }
}
export async function writeShared(records){
  const c=await client();
  if(records.length>500)throw Error('El lote supera 500 fichas. Dividí la migración.');
  const result=await c.rpc('save_machine_catalog_shared',{p_records:records});
  if(result.error?.code==='PGRST202')throw Error('Falta activar la migración 202611260002 en Supabase. Los cambios todavía no se guardaron.');
  return check(result);
}

const relationPhotoCache=new Map(),relationPhotoQueue=new Map();
let relationPhotoScheduled=false;
async function flushRelationPhotos(){
  relationPhotoScheduled=false;
  const entries=[...relationPhotoQueue];relationPhotoQueue.clear();
  if(!entries.length)return;
  try{
    const c=await client();
    const rows=check(await c.storage.from('inventory-photos').createSignedUrls(entries.map(([path])=>path),300));
    const byPath=new Map(rows.map(row=>[row.path,row]));
    for(const [path,job] of entries){
      const row=byPath.get(path);
      if(row?.signedUrl&&!row.error){job.resolve(row.signedUrl);}
      else{relationPhotoCache.delete(path);job.reject(Error('Imagen no disponible'));}
    }
  }catch(e){for(const [path,job] of entries){relationPhotoCache.delete(path);job.reject(e);}}
}
export function relationPhoto(path){
  const cached=relationPhotoCache.get(path);
  if(cached&&cached.expires>Date.now())return cached.promise;
  const promise=new Promise((resolve,reject)=>{relationPhotoQueue.set(path,{resolve,reject});});
  relationPhotoCache.set(path,{promise,expires:Date.now()+240000});
  if(!relationPhotoScheduled){relationPhotoScheduled=true;queueMicrotask(flushRelationPhotos);}
  return promise;
}

let thumbnailClient;
export async function relationThumbnail(path){
 const c=await client();
 thumbnailClient??=globalThis.ProdigoThumbnails.create({
  readThumb:async p=>check(await c.storage.from('inventory-thumbnails').download(p)),
  readOriginal:async p=>check(await c.storage.from('inventory-photos').download(p)),
  writeThumb:async(p,b)=>check(await c.storage.from('inventory-thumbnails').upload(p,b,{contentType:'image/webp',upsert:false,cacheControl:'3600'}))
 });
 return thumbnailClient.get(path);
}

export async function collectionRequest(path,method='GET',body){
  const db=await client();
  if(method==='POST')return check(await db.from('collection_items').upsert(body,{onConflict:'collection_id,item_id',ignoreDuplicates:true}));
  const [table,params]=path.split('?'),query=new URLSearchParams(params);
  if(method==='DELETE')return check(await db.from(table).delete().eq('item_id',query.get('item_id').slice(3)).eq('collection_id',query.get('collection_id').slice(3)));
  if(table==='collections')return check(await db.from(table).select('id,name').order('name'));
  if(table==='inventory_items')return check(await db.from(table).select('id,code').eq('code',query.get('code').slice(3)).limit(2));
  return check(await db.from(table).select('collection_id').eq('item_id',query.get('item_id').slice(3)));
}
