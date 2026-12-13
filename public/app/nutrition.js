const round = number => Math.round(number*10)/10;
export const nutrients=['calories','protein','carbs','fat','fibre'];
export function localDay(timezone,date=new Date()){
  const fields=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date).map(x=>[x.type,x.value]));
  return [fields.year,fields.month,fields.day].join('-');
}
export function shift(day,days) {
  const date=new Date(day+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}
export function estimate(profile,kg=profile.weight){
  if(profile.age<18 || profile.safety || profile.target && profile.target/(profile.height/100)**2<18.5 || kg/(profile.height/100)**2<18.5) return null;
  const offset={male:5,female:-161,estimate:-78}[profile.bmrBasis];
  const bmr=10*kg+6.25*profile.height-5*profile.age+offset;
  const tdee=bmr*{low:1.2,light:1.375,moderate:1.55,high:1.725}[profile.activity];
  const delta=profile.goal==='lose'?-Math.min(300,tdee*.12):['gain','muscle'].includes(profile.goal)?Math.min(250,tdee*.11):0;
  const calories=Math.round(Math.max(1500,bmr,tdee+delta)/10)*10;
  const protein=Math.round(Math.min(kg*(profile.goal==='muscle'||profile.diet==='high-protein'?1.55:1.2),calories*.32/4));
  const fat=Math.round(calories*.28/9);
  return {bmr:Math.round(bmr),tdee:Math.round(tdee),calories,protein,fat,carbs:Math.round((calories-protein*4-fat*9)/4),fibre:Math.round(calories*.014)};
}
export const scale=(values,grams)=>Object.fromEntries(nutrients.map(k=>[k,round((Number(values[k])||0)*grams/100)]));
export const sum=rows=>Object.fromEntries(nutrients.map(k=>[k,round(rows.reduce((total,row)=>total+(Number(row[k])||0),0))]));
export function goalProgress(start,current,target){
  if(!target||start===target)return null;
  return Math.max(0,Math.min(100,Math.round((current-start)/(target-start)*100)));
}
export const slots=['early','breakfast','morning','lunch','afternoon','dinner','evening'];
const defaultTimes=['06:30','08:00','10:30','12:30','15:30','18:30','20:00'];
const plantFoods=new Set([
  'steamed-white-rice','cooked-brown-rice','chiura','puffed-rice','kodo-dhido','makai-dhido','phapar-dhido','whole-wheat-roti',
  'boiled-black-chickpeas','boiled-black-eyed-peas','boiled-soybeans','boiled-yam','boiled-sweet-potato','boiled-potato','boiled-corn',
  'roasted-chana','roasted-peanuts','plain-popcorn','apple','banana','guava','orange','mango','papaya','litchi','pomegranate','pear',
  'cucumber','carrot','tomato','radish','cauliflower','green-peas','mustard-greens','spinach','chayote','bottle-gourd','bitter-gourd',
  'okra','eggplant','green-beans','taro-corm-cooked','black-tea-unsweetened'
]);
const vegetarianFoods=new Set([...plantFoods,
  'dal-bhat-tarkari','aloo-gobi','aloo-bhanta','saag-bhuteko','paneer-tarkari','pumpkin-tarkari','chana-tarkari',
  'rajma-curry','mushroom-curry','mixed-vegetable-tarkari','plain-dahi','paneer','juju-dhau','whole-cow-milk','buffalo-milk'
]);
export function eligibleFoods(profile,foods) {
  if (profile.allergies.length) return [];
  let pool=foods.filter(food=>food.per100.calories>=35);
  if(profile.diet==='vegetarian')pool=pool.filter(food=>vegetarianFoods.has(food.id));
  if(profile.diet==='vegan')pool=pool.filter(food=>plantFoods.has(food.id));
  if(profile.diet==='high-protein')pool=pool.filter(food=>food.per100.protein>=5);
  if(profile.cuisine.toLowerCase().includes('nepali')) {
    const local=pool.filter(food=>food.recipe);
    if(local.length>=3)pool=local;
  }
  return pool;
}
export function generatePlan(profile,targets,foods,start,length,offset=0) {
  if(!targets) return [];
  const pool=eligibleFoods(profile,foods);
  if(!pool.length)return [];
  const indexes={3:[1,3,5],4:[1,3,4,5],5:[1,2,3,4,5],6:[0,1,2,3,4,5],7:[0,1,2,3,4,5,6]}[profile.meals];
  const weightFor=index=>[.35,1.1,.4,1.35,.4,1.2,.35][index];
  const divisor=indexes.reduce((total,index)=>total+weightFor(index),0);
  return Array.from({length},(_,day)=>({date:shift(start,day),meals:indexes.map((index,order)=>{
    const meals=pool.filter(food=>food.category==='mains');
    const snacks=pool.filter(food=>food.category!=='mains');
    const choices=([1,3,5].includes(index)?meals:snacks);
    const candidates=choices.length?choices:pool;
    const food=candidates[((day+offset)*13+order*7)%candidates.length];
    const desired=targets.calories*weightFor(index)/divisor;
    return {slot:slots[index],time:profile.mealTimes[index]||defaultTimes[index],grams:Math.max(20,Math.min(600,Math.round(desired/food.per100.calories*20)*5)),food:food.id};
  })}));
}

export function weightGoal(profile,current){
  const {weight:start,target,goal}=profile;
  if(goal==='maintain'){
    return {mode:'maintain',percent:null,onTrack:Math.abs(current-(target??start))<=0.5};
  }
  const mode=goal==='lose'?'lose':goal==='gain'||goal==='muscle'?'gain':null;
  if(!mode||!target||(mode==='lose'?target>=start:target<=start))return {mode:null,percent:null};
  return {mode,percent:goalProgress(start,current,target)};
}
