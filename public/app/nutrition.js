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
export function estimate(profile,kg=profile?.weight){
  if(!profile||!Number.isFinite(profile.age)||profile.age<18||profile.age>120||profile.safety||
    !Number.isFinite(profile.height)||profile.height<80||profile.height>250||
    !Number.isFinite(kg)||kg<25||kg>350||profile.target && profile.target/(profile.height/100)**2<18.5||
    kg/(profile.height/100)**2<18.5) return null;
  const offset={male:5,female:-161,estimate:-78}[profile.bmrBasis];
  const activity={low:1.2,light:1.375,moderate:1.55,high:1.725}[profile.activity];
  if(!Number.isFinite(offset)||!Number.isFinite(activity))return null;
  const bmr=10*kg+6.25*profile.height-5*profile.age+offset;
  const tdee=bmr*activity;
  const delta=profile.goal==='lose'?-Math.min(300,tdee*.12):['gain','muscle'].includes(profile.goal)?Math.min(250,tdee*.11):0;
  const calories=Math.round(Math.max(1500,bmr,tdee+delta)/10)*10;
  const protein=Math.round(Math.min(kg*(profile.goal==='muscle'||profile.diet==='high-protein'?1.55:1.2),calories*.32/4));
  const fat=Math.round(calories*.28/9);
  return {bmr:Math.round(bmr),tdee:Math.round(tdee),calories,protein,fat,carbs:Math.round((calories-protein*4-fat*9)/4),fibre:Math.round(calories*.014)};
}
export const scale=(values,grams)=>Object.fromEntries(nutrients.map(k=>[k,round((Number(values[k])||0)*grams/100)]));
export const sum=rows=>Object.fromEntries(nutrients.map(k=>[k,rows.some(row=>row[k]===null)?null:round(rows.reduce((total,row)=>total+(Number(row[k])||0),0))]));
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
const slotFoods={
  early:['banana','apple','guava','papaya','black-tea-unsweetened','orange'],
  breakfast:['aloo-paratha','plain-bara','tingmo','chiura','kodo-dhido','makki-roti','yomari'],
  morning:['guava','orange','roasted-chana','pear','banana'],
  lunch:['dal-bhat-tarkari','vegetable-pulao','dal-khichadi','kwati','chana-tarkari','rajma-curry'],
  afternoon:['roasted-chana','sel-roti','boiled-corn','guava','apple','plain-dahi','mohi'],
  dinner:['gundruk-soup','aloo-tama','mixed-vegetable-tarkari','mushroom-curry','rato-masuro-dal','thenthuk','vegetable-momo'],
  evening:['banana','plain-dahi','apple','papaya','pear']
};
const plantMeals=new Set(['rato-masuro-dal','chana-tarkari','saag-bhuteko','aloo-bhanta','aloo-gobi']);
const standardPortions=[70,150,95,220,100,210,90];
const counts={3:[1,3,5],4:[1,3,4,5],5:[0,1,3,4,5],6:[0,1,2,3,4,5],7:[0,1,2,3,4,5,6]};

export function plannerMode(profile,targets){
  if(profile&&(profile.safety||Number.isFinite(profile.age)&&profile.age<18||profile.allergies?.length||
    Number.isFinite(profile.age)&&Number.isFinite(profile.height)&&Number.isFinite(profile.weight)&&!targets))return 'supported';
  return targets?'personalised':'general';
}

export function eligibleFoods(profile,foods){
  const vegan=profile?.diet==='vegan';
  const vegetarian=profile?.diet==='vegetarian';
  const exclusions=(profile?.allergies??[]).map(value=>value.trim().toLowerCase()).filter(Boolean);
  return foods.filter(food=>{
    if(!Number.isFinite(food.per100?.calories)||food.per100.calories<=0)return false;
    if(vegan&&!plantFoods.has(food.id)&&!plantMeals.has(food.id))return false;
    if(vegetarian&&!vegetarianFoods.has(food.id)&&!plantMeals.has(food.id))return false;
    const ingredients=[food.en,food.ne,...(food.recipe?.en.recipeIngredient??[]),...(food.recipe?.ne.recipeIngredient??[])].join(' ').toLowerCase();
    return !exclusions.some(value=>ingredients.includes(value));
  });
}

export function mealOptions(profile,foods,slot){
  const pool=eligibleFoods(profile,foods);
  const curated=slotFoods[slot]??[];
  const preferred=curated.map(id=>pool.find(food=>food.id===id)).filter(Boolean);
  const mains=pool.filter(food=>food.category==='mains');
  const extras=['lunch','dinner'].includes(slot)?mains:pool;
  return [...new Set([...preferred,...extras,...pool])];
}

export function generatePlan(profile,targets,foods,start,length,offset=0,mode=plannerMode(profile,targets)){
  const personalised=mode==='personalised'&&plannerMode(profile,targets)==='personalised';
  const indexes=personalised?(counts[profile.meals]??counts[5]):counts[5];
  const weightFor=index=>[.35,1.1,.4,1.35,.4,1.2,.35][index];
  const divisor=indexes.reduce((total,index)=>total+weightFor(index),0);
  const options=indexes.map(index=>mealOptions(profile,foods,slots[index]).slice(0,8));
  return Array.from({length},(_,day)=>({date:shift(start,day),mode:personalised?'personalised':mode==='supported'?'supported':'general',
    meals:indexes.flatMap((index,order)=>{
      const candidates=options[order];
      if(!candidates.length)return [];
      const food=candidates[((day+offset)*13+order*7)%candidates.length];
      const desired=personalised?targets.calories*weightFor(index)/divisor:null;
      const grams=desired?Math.max(20,Math.min(600,Math.round(desired/food.per100.calories*20)*5)):standardPortions[index];
      return [{slot:slots[index],time:profile?.mealTimes?.[index]||defaultTimes[index],grams,food:food.id}];
    })
  }));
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
