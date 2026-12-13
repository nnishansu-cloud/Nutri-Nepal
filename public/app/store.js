let privateDatabase;
function openPrivateDatabase(){
  return privateDatabase??=new Promise((resolve,reject)=>{
  const request=indexedDB.open('nutrinepal-wellness',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('workspace');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
  });
}
async function storage(key,value=undefined) {
  const db=await openPrivateDatabase();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction('workspace',value===undefined?'readonly':'readwrite');
    const table=transaction.objectStore('workspace');
    const request=value===undefined?table.get(key):value===null?table.delete(key):table.put(value,key);
    transaction.oncomplete=()=>resolve(request.result);
    transaction.onerror=()=>reject(transaction.error);
    transaction.onabort=()=>reject(transaction.error);
  });
}
export async function api(path,{method='GET',body}={}) {
  const response=await fetch('/api/'+path,{method,body:body===undefined?undefined:JSON.stringify(body),headers:body===undefined?{}:{'Content-Type':'application/json'},cache:'no-store'});
  const data=await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error),{status:response.status,data});
  return data;
}
export class Workspace {
  user=null;
  records={};
  pending={};
  cursor=0;
  status='Synced';
  busy=false;
  trusted=false;
  constructor(update){this.update=update;}
  async init(){
    const saved=await storage('trusted');
    try {
      const user=await api('session');
      await this.start(user,saved);
    } catch(error) {
      if (saved && error.status!==401) await this.start(saved.user,saved);
      else if (error.status===401) await storage('trusted',null);
    }
  }
  async savedState(){return storage("trusted");}
  async start(user,saved){
    this.user=user;
    if (saved?.user.id===user.id) {
      Object.assign(this,{records:saved.records,pending:saved.pending,cursor:saved.cursor,trusted:true});
    } else {
      await storage('trusted',null);
      Object.assign(this,{records:{},pending:{},cursor:0,trusted:false});
    }
    await this.sync();
  }
  async setTrust(trusted) {
    if (!trusted && Object.keys(this.pending).length) throw new Error('Synchronise pending records first');
    this.trusted=trusted;
    await this.persist();
  }
  async persist(){
    if(this.trusted && this.user) await storage('trusted', {user:this.user,records:this.records,pending:this.pending,cursor:this.cursor});
    else await storage('trusted',null);
  }
  async logout(){
    if (Object.keys(this.pending).length) throw new Error('Synchronise or resolve pending records before signing out');
    await api('logout',{method:'POST',body:{}});
    await this.clear();
  }
  async clear(){
    Object.assign(this,{user:null,records:{},pending:{},cursor:0,trusted:false});
    await this.persist();
    this.update();
  }
  get(id){return this.pending[id] ?? this.records[id];}
  all(kind){
    return Object.values({...this.records,...this.pending}).filter(row=>row.kind===kind && row.body!==null);
  }
  async put(kind,body,id=crypto.randomUUID()) {
    if (!this.user) throw new Error('Sign in to save records');
    const previous=this.pending[id];
    if (previous?.conflict) throw new Error('Resolve the existing sync conflict first');
    this.pending[id]={id,kind,body,revision:previous?.revision ?? this.records[id]?.revision ?? 0,mutation:crypto.randomUUID()};
    try {await this.persist();} catch(error) {if(previous)this.pending[id]=previous;else delete this.pending[id];throw error;}
    this.update();
    void this.sync();
    return id;
  }
  async settle(id,useLocal){
    const item=this.pending[id];
    if(!item?.conflict)return;
    delete this.pending[id];
    if(useLocal) await this.put(item.kind,item.body,id);
    else await this.persist();
    this.update();
  }
  async sync(){
    if(!this.user||this.busy)return;
    this.busy=true;
    const account=this.user.id;
    const active=()=>this.user?.id===account;
    this.status='Syncing';this.update(false);
    let changed=false;
    try {
      for(const item of Object.values(this.pending)){
        if(item.conflict)continue;
        if(!active())return;
        try {
          const {id,kind,body,revision,mutation}=item;
          const row=await api('record',{method:'POST',body:{id,kind,body,revision,mutation}});
          if(!active())return;
          this.records[id]=row;
          if(this.pending[id]?.mutation===mutation)delete this.pending[id];
          else if (this.pending[id])this.pending[id].revision=row.revision;
          changed=true;
        } catch(error) {
          if(error.status===409) {
            if(!active())return;
            if(error.data.record)this.records[item.id]=error.data.record;
            if(this.pending[item.id])this.pending[item.id].conflict=true;
            changed=true;
          } else if(error.status===400 || error.status===404) {
            if(this.pending[item.id]) this.pending[item.id].conflict=true;
            changed=true;
          } else throw error;
        }
      }
      let more=true;
      for(let page=0;more&&page<10;page++){
        const response=await api('changes?since='+this.cursor);
        if(!active())return;
        for (const row of response.records) {
          if (!this.records[row.id] || this.records[row.id].revision<row.revision) {
            this.records[row.id]=row;
            changed=true;
          }
        }
        this.cursor=response.cursor;
        more=response.more;
      }
      await this.persist();
      this.status=Object.values(this.pending).some(item=>item.conflict)?'Failed':'Synced';
    } catch(error){
      this.status=navigator.onLine?'Failed':'Offline';
      if(error.status===401 && !Object.keys(this.pending).length) await this.clear();
    } finally {
      this.busy=false;
      this.update(changed);
    }
  }
}
