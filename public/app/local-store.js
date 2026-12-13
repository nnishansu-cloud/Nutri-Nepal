import {barcodeKey,validProduct} from './barcode-data.js';
import {idPattern, kinds, validateRecord} from './record-schema.js';

const format = 'nutrinepal-local-v1';
export const backupLimit = 32 * 1024 * 1024;
const maxRecords = 20000;
const allowedId = id => typeof id === 'string' && idPattern.test(id) &&
  !['__proto__', 'constructor', 'prototype'].includes(id);

function validEntry({id,kind,body}) {
  if(kind==='barcode-product')return validProduct(body)&&id==='barcode-'+barcodeKey(body.barcode)&&
    typeof body.favorite==='boolean'&&JSON.stringify(body).length<=16000;
  if(id==='appearance')return kind==='appearance'&&['light','dark'].includes(body?.theme)&&['en','ne'].includes(body?.language);
  return allowedId(id) && kinds.includes(kind) && (id === 'profile') === (kind === 'profile') &&
    validateRecord(kind,body) && JSON.stringify(body).length <= 100000 &&
    (kind !== 'profile' || Number.isInteger(body.meals));
}

export function decodeBackup(data) {
  if (data?.format !== format || !Array.isArray(data.records) || data.records.length > maxRecords) {
    throw new Error('Choose a valid NutriNepal local backup.');
  }
  const records = Object.create(null);
  for (const [index,row] of data.records.entries()) {
    if (!row || !validEntry(row) || Object.hasOwn(records,row.id)) throw new Error('The backup contains an invalid or duplicate record.');
    records[row.id] = {id:row.id,kind:row.kind,body:row.body,sequence:index+1};
  }
  return records;
}

function openDatabase() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('nutrinepal-local',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('workspace');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

export class LocalWorkspace {
  user = null;
  pending = {};
  records = Object.create(null);
  status = 'On this device';

  constructor(update){
    this.update=update;
  }

  async init(){
    this.db=await openDatabase();
    await this.reload();
    if ('BroadcastChannel' in globalThis) {
      this.channel=new BroadcastChannel('nutrinepal-local');
      this.channel.onmessage=()=>void this.reload().then(()=>this.update()).catch(()=>{});
    }
  }

  async reload(){
    this.records=await this.transaction();
  }

  transaction(change){
    if(!this.db) return Promise.reject(new Error('Local storage is unavailable in this browser.'));
    return new Promise((resolve,reject)=>{
      const tx=this.db.transaction('workspace',change?'readwrite':'readonly');
      const table=tx.objectStore('workspace');
      const request=table.get('records');
      let records,error;
      request.onsuccess=()=>{
        try{
          records=Object.assign(Object.create(null),request.result);
          if(change){
            records=change(records);
            table.put(records,'records');
          }
        }catch(cause){error=cause;tx.abort();}
      };
      tx.oncomplete=()=>resolve(records);
      tx.onabort=()=>reject(error??tx.error??new Error('Local storage could not be saved.'));
    });
  }

  get(id){return this.records[id];}
  all(kind){return Object.values(this.records).filter(row=>row.kind===kind);}
  async sync(){}

  async put(kind,body,id=crypto.randomUUID()){
    if(body!==null&&!validEntry({id,kind,body})) throw new Error('Check the values before saving.');
    await this.commit(records=>{
      if(body===null){delete records[id];return records;}
      if(!Object.hasOwn(records,id)&&Object.keys(records).length>=maxRecords) throw new Error('Local record limit reached. Export your data before removing older entries.');
      records[id]={id,kind,body,sequence:Math.max(0,...Object.values(records).map(row=>row.sequence))+1};
      return records;
    });
    return id;
  }

  backup(){
    return {format,records:Object.values(this.records).sort((a,b)=>a.sequence-b.sequence)};
  }

  async restore(file){
    if(!file?.size||file.size>backupLimit) throw new Error('Choose a NutriNepal backup under 32 MB.');
    const records=decodeBackup(JSON.parse(await file.text()));
    await this.commit(()=>records);
  }

  async commit(change){
    this.records=await this.transaction(change);
    this.channel?.postMessage('changed');
    this.update();
  }
}
