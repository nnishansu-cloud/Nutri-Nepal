import {scale} from './nutrition.js';
import {validateRecord} from './record-schema.js';

export function olderDeviceData(){
  const data={};
  for(const key of Object.keys(localStorage).filter(key=>key.startsWith('nutrinepal-'))){
    data[key]=localStorage.getItem(key);
  }
  return data;
}

function entries(data,key){
  try{
    const value=JSON.parse(data[key]??'[]');
    return Array.isArray(value)?value:[];
  }catch{return [];}
}

export async function compatibleHistory(data,foods=[]){
  const pending=[
    ...entries(data,'nutrinepal-weight-v2').filter(Boolean).map(({date,kg})=>({kind:'weight',body:{date,kg}})),
    ...entries(data,'nutrinepal-activity-v1').filter(Boolean).map(row=>row.kind==='water'
      ?{source:row.id,kind:'water',body:{date:row.date,ml:row.millilitres}}
      :{source:row.id,kind:'activity',body:{date:row.date,name:row.kind,minutes:row.minutes,steps:0}}),
    ...entries(data,'nutrinepal-meals-v1').filter(Boolean).flatMap(row=>{
      const food=foods.find(item=>item.id===row.foodId);
      const name=row.snapshot?.en??food?.en;
      const nutrients=row.snapshot?.values??(food?scale(food.per100,row.grams):null);
      if(!name||!nutrients)return [];
      return [{source:row.id,kind:'meal',body:{...nutrients,date:row.date,name,grams:row.grams}}];
    })
  ];
  return Promise.all(pending.filter(row=>validateRecord(row.kind,row.body)).map(async({kind,body,source})=>{
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([kind,body,source??null])));
    const id='earlier-'+Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('').slice(0,40);
    return {kind,body,id};
  }));
}
