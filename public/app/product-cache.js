import {barcodeKey} from './barcode-data.js';

let database;
function open(){
  return database??=new Promise((resolve,reject)=>{
    const request=indexedDB.open('nutrinepal-products',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('cache',{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  }).catch(error=>{database=undefined;throw error;});
}

export async function cachedProduct(code){
  try{
    const db=await open();
    return await new Promise((resolve,reject)=>{
      const request=db.transaction('cache').objectStore('cache').get(barcodeKey(code));
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }catch{return undefined;}
}

export async function cacheProduct(product){
  try{
    const db=await open();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('cache','readwrite');
      const table=tx.objectStore('cache');
      table.put({id:barcodeKey(product.barcode),product,at:Date.now()});
      const rows=table.getAll();
      rows.onsuccess=()=>{
        for(const row of rows.result.sort((a,b)=>b.at-a.at).slice(128))table.delete(row.id);
      };
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
    });
  }catch{
    // Cache failure must not prevent online scanning or immediate diary logging.
  }
}
