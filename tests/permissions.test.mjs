import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import worker from '../src/worker.ts';

function setup(){
  const database=new DatabaseSync(':memory:');
  for(const file of ['0001_wellness.sql','0002_passkeys.sql'])database.exec(readFileSync('migrations/'+file,'utf8'));
  const actors=['admin','provider','client','outsider'];
  const tokens=Object.fromEntries(actors.map(actor=>[actor,crypto.randomUUID()+crypto.randomUUID()]));
  const user=database.prepare('INSERT INTO wellness_users(id,email,salt,password_hash,role) VALUES(?,?,?,?,?)');
  const token=database.prepare('INSERT INTO wellness_sessions VALUES(?,?,?)');
  for(const actor of actors){
    user.run(actor,actor+'@example.test','unused','unused',actor==='admin'?'admin':'user');
    token.run(createHash('sha256').update(tokens[actor]).digest('hex'),actor,Date.now()+60000);
  }
  const DB={prepare(sql){
    const stmt=database.prepare(sql);
    const make=args=>({
      bind:(...params)=>make(params),
      first:async()=>stmt.get(...args)??null,
      all:async()=>({results:stmt.all(...args)}),
      run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}})
    });
    return make([]);
  }};
  const origin='https://nutrinepal.example.test';
  const call=async(actor,path,body,method=body===undefined?'GET':'POST')=>{
    const request=new Request(origin+'/api/'+path,{method,headers:{
      origin,'content-type':'application/json',...(actor?{cookie:'__Host-nn_session='+tokens[actor]}:{})
    },body:body===undefined?undefined:JSON.stringify(body)});
    const response=await worker.fetch(request,{DB});
    return {status:response.status,data:await response.json()};
  };
  return {call,database};
}
test('professional verification requires an administrator and record access requires current consent',async()=>{
  const {call,database}=setup();
  try{
    assert.equal((await call('provider','professional-request',{})).status,200);
    assert.equal((await call('outsider','admin-verify',{id:'provider'})).status,404);
    assert.equal((await call('client','consent',{professional:'provider'})).status,404);
    assert.equal((await call('admin','admin-verify',{id:'provider'})).status,200);
    assert.equal((await call('provider','care-detail?id=client')).status,403);
    const record=(id,kind,body)=>({id,kind,body:{date:'2026-12-13',...body},mutation:id+'-first',revision:0});
    assert.equal((await call('client','record',record('weight','weight',{kg:70}))).status,200);
    assert.equal((await call('client','record',record('activity','activity',{minutes:7,steps:400,name:'Walk'}))).status,200);
    assert.equal((await call('client','consent',{professional:'provider'})).status,200);
    const access=await call('provider','care-detail?id=client');
    assert.equal(access.status,200);
    assert.deepEqual(access.data.progress.map(row=>row.kind),['weight']);
    assert.equal((await call('outsider','care-detail?id=client')).status,403);
    assert.equal((await call('client','care-detail',{id:'provider',kind:'recommendation',body:'Fake'})).status,400);
    assert.equal((await call('provider','care-detail',{id:'client',kind:'plan',body:'Sample permitted consultation plan'})).status,200);
    assert.equal((await call('client','care-detail?id=provider')).data.entries.length,1);
    assert.equal((await call('client','consent',{professional:'provider'},'DELETE')).status,200);
    assert.equal((await call('provider','care-detail?id=client')).status,403);
    assert.equal((await call('provider','care-detail',{id:'client',kind:'message',body:'Revoked'})).status,403);
    assert.equal((await call('client','account',{proof:'forged'},'DELETE')).status,403);
  }finally{database.close();}
});
