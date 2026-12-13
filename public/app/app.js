import {LocalWorkspace} from './local-store.js';
import {parseLabel} from './ocr.js';
import {api,Workspace} from './store.js';
import {eligibleFoods,estimate,generatePlan,weightGoal,localDay,nutrients,scale,shift,sum} from './nutrition.js';

const $=selector=>document.querySelector(selector);
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const symbols={home:'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',diet:'M5 3v7m3-7v17m3-17v7H5m13-7c-3 0-3 9 0 9v8',fitness:'M3 9v6m3-9v12m12-12v12m3-9v6M6 12h12',progress:'M3 3v18h18M6 16l5-5 4 2 6-7',more:'M4 12h1m6 0h1m6 0h1'};
const dashboardIcons={
  drop:'M12 22a7 7 0 0 0 7-7c0-4-7-12-7-12s-7 8-7 12a7 7 0 0 0 7 7z',
  steps:'M5 15c-2-1-2-5-1-8s3-4 5-3c2 1 2 5 0 8M5 18l3 1m9-4c-2-1-3-5-2-8s4-4 5-2c2 2 1 6-1 8m-2 5 3-1',
  scan:'M8 3H4v4m12-4h4v4M4 17v4h4m12-4v4h-4M3 12h18',
  scale:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M7 9a7 7 0 0 1 10 0l-2 4H9z m5 2 2-3',
  bag:'M5 8h14l2 13H3z M9 8V6a3 3 0 0 1 6 0v2',
  arrow:'M5 12h14m-6-6 6 6-6 6',
  bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0',
  sun:'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 22v-3a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v3'
};
Object.assign(symbols,dashboardIcons);
const nav={home:['Home','गृह'],diet:['Diet Plan','आहार योजना'],fitness:['Fitness','व्यायाम'],progress:['Progress','प्रगति'],more:['More','थप']};
const copy={
  recipes:['Recipes','परिकारहरू'],diary:['Food diary','खानाको डायरी'],water:['Water','पानी'],steps:['Steps','पाइला'],settings:['Settings','सेटिङ'],grocery:['Grocery list','किनमेल सूची'],assistant:['Nutrition assistant','पोषण सहायक'],
  add:['Add','थप्नुहोस्'],edit:['Edit','सम्पादन'],remove:['Delete','मेटाउनुहोस्'],save:['Save','सेभ गर्नुहोस्'],close:['Close','बन्द गर्नुहोस्'],today:['Today','आज'],meals:['Meals','खाना'],workout:['Workout','व्यायाम'],
  early:['Early morning','बिहान सबेरै'],breakfast:['Breakfast','बिहानको खाजा'],morning:['Morning snack','बिहानको हल्का खाजा'],lunch:['Lunch','दिउँसोको खाना'],afternoon:['Afternoon snack','दिउँसोको खाजा'],dinner:['Dinner','बेलुकाको खाना'],evening:['Evening snack','रातको खाजा']
};
let language=localStorage.getItem('nn-language')||'en';
const tr=(en,ne)=>language==='ne'?ne:en;
const label=key=>tr(...(copy[key]??nav[key]??[key,key]));
const fmt=new Intl.NumberFormat(undefined,{maximumFractionDigits:1});
const icons=key=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+symbols[key]+'"/></svg>';
const action=(name,label,data='',quiet=false)=>'<button type="button" '+(quiet?'class="quiet" ':'')+'data-action="'+name+'" data-id="'+escape(data)+'">'+escape(label)+'</button>';
const link=(href,name)=>'<a href="'+escape(href)+'">'+escape(name)+'</a>';
const card=(title,body)=>'<section class="card"><h2>'+escape(title)+'</h2>'+body+'</section>';
const msg=(en,ne)=>'<p class="muted">'+escape(tr(en,ne))+'</p>';
const field=(name,title,value='',type='text',attrs='')=>'<label>'+escape(title)+'<input name="'+name+'" type="'+type+'" value="'+escape(value)+'" '+attrs+'></label>';
const select=(name,title,options,value)=>'<label>'+escape(title)+'<select name="'+name+'">'+options.map(([key,text])=>'<option value="'+escape(key)+'" '+(key===value?'selected':'')+'>'+escape(text)+'</option>').join('')+'</select></label>';
const form=(body,caption=label('save'),className='')=>'<form class="'+className+'">'+body+'<button type="submit">'+escape(caption)+'</button><p class="error" role="alert"></p></form>';
const route=()=>location.hash.slice(1).split('/')[0]||'home';
function toast(value){$('#toast').textContent=value;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').textContent='',3600);}
let ready=false,recipes=[],foods=[],selected='',query='',planSeed=0,deferredRender=false,renderedDay;
function workspaceChanged(changed){
  updateStatus();
  if (changed!==false&&ready) {
    if ($('#main').contains(document.activeElement)||$('#dialog').open||$('#scan-form input')?.files.length)deferredRender=true;
    else render();
  }
}
const localStore=new LocalWorkspace(()=>{if(store===localStore)workspaceChanged();});
let store=localStore;
const profile=()=>store.get('profile')?.body;
const zone=()=>profile()?.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone;
const today=()=>localDay(zone());
const rows=(kind,date)=>store.all(kind).filter(row=>!date||row.body.date===date).sort((a,b)=>b.body.date?.localeCompare(a.body.date) || (b.sequence??0)-(a.sequence??0));
const values=(kind,date)=>rows(kind,date).map(row=>row.body);
const current=()=>values('weight')[0]?.kg??profile()?.weight;
const targets=()=>profile()&&estimate(profile(),current());
const pt=key=>({calories:'kcal',protein:tr('Protein','प्रोटिन'),carbs:tr('Carbs','कार्बोहाइड्रेट'),fat:tr('Fat','बोसो'),fibre:tr('Fibre','फाइबर')})[key];
const list=(kind,formatter,date)=>rows(kind,date).map(row=>'<div class="row"><div>'+formatter(row.body)+'</div><div class="actions">'+action('edit',label('edit'),row.id,true)+action('delete',label('remove'),row.id,true)+'</div></div>').join('')||msg('No records yet.','रेकर्डहरू छैनन्।');
function updateStatus(){ $('#status').textContent=store.user ? tr(store.status,({Syncing:'सिंक हुँदैछ',Synced:'सिंक भयो',Offline:'अफलाइन',Failed:'सिंक असफल'})[store.status]) : tr('On this device','यो उपकरणमा'); }
function modal(title,body,submit){
  const dialog=$('#dialog');
  $('#modal').innerHTML='<div class="row"><h2>'+escape(title)+'</h2>'+action('close',label('close'),' ',true)+'</div>'+body;
  if(!dialog.open)dialog.showModal();
  const element=$('#modal form');
  element?.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=element.querySelector('[type=submit]');
    button.disabled=true;
    try{await submit(Object.fromEntries(new FormData(element)));if(dialog.open)dialog.close();render();}
    catch(error){element.querySelector('.error').textContent=error.message;}
    finally{button.disabled=false;}
  });
}
const scripts=new Map();
function loadScript(path){
  if(!scripts.has(path))scripts.set(path,new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=path;script.onload=resolve;
    script.onerror=()=>{scripts.delete(path);script.remove();reject(new Error(tr('Resource unavailable. Try online again.','स्रोत उपलब्ध छैन। इन्टरनेटमा फेरि प्रयास गर्नुहोस्।')));};
    document.head.append(script);
  }));
  return scripts.get(path);
}
async function passkeyFlow(mode,email){
  await loadScript('/vendor/webauthn.js');
  const lib=window.SimpleWebAuthnBrowser;
  if(!lib?.browserSupportsWebAuthn())throw new Error(tr('Passkeys require a compatible browser and screen lock.','पासकीका लागि मिल्ने ब्राउजर र स्क्रिन लक चाहिन्छ।'));
  const registering=mode==='register';
  const path='passkey-'+mode;
  const {id,options}=await api(path+'-begin',{method:'POST',body:{email}});
  const response=registering?await lib.startRegistration({optionsJSON:options}):await lib.startAuthentication({optionsJSON:options});
  return api(path+'-finish',{method:'POST',body:{id,response}});
}
function createPrivateWorkspace(){
  const privateStore=new Workspace(changed=>{
    if(store!==privateStore)return;
    if(!privateStore.user){
      sessionStorage.removeItem('nn-private-mode');
      store=localStore;
    }
    workspaceChanged(changed);
  });
  return privateStore;
}
async function initWorkspace(){
  await localStore.init().catch(()=>toast(tr('Local storage is unavailable. Changes cannot be saved.','स्थानीय भण्डारण उपलब्ध छैन। परिवर्तन सुरक्षित गर्न सकिँदैन।')));
  if(sessionStorage.getItem('nn-private-mode')!=='1')return;
  const privateStore=createPrivateWorkspace();
  await privateStore.init().catch(()=>{});
  if(privateStore.user)store=privateStore;
  else sessionStorage.removeItem('nn-private-mode');
}
function openPrivateAccount(){
  modal(tr('Existing private account','पुरानो निजी खाता'),
    msg('Use your existing passkey to open your private account. Device-only records stay separate.','पुरानो पासकीले निजी खाता खोल्नुहोस्। उपकरणका रेकर्ड अलग रहन्छन्।')+
    form('',tr('Unlock existing account','पुरानो खाता खोल्नुहोस्')),async()=>{
      const assertion=await passkeyFlow('login');
      const account=assertion.proof?await api('session'):assertion;
      const privateStore=createPrivateWorkspace();
      await privateStore.start(account,await privateStore.savedState());
      sessionStorage.setItem('nn-private-mode','1');
      store=privateStore;
      selected='';
      location.hash='home';
    });
}
const goals=[['maintain','Maintain weight','तौल कायम राख्ने'],['lose','Lose weight','तौल घटाउने'],['gain','Gain weight','तौल बढाउने'],['muscle','Build muscle','मांसपेशी बनाउने'],['fitness','General fitness','सामान्य फिटनेस'],['habits','Eating habits','खाने बानी']];
const translateOptions=options=>options.map(([id,en,ne])=>[id,tr(en,ne)]);
function profileEdit(){
  const p=profile()??{};
  const heading=(icon,title)=>`<h3 class="profile-section"><span class="icon-chip">${icons(icon)}</span>${escape(title)}</h3>`;
  modal(tr('Wellness profile','स्वास्थ्य प्रोफाइल'),form(
    heading('user',tr('About you','तपाईंको विवरण'))+
    field('name',tr('Name','नाम'),p.name,'text','required maxlength="80"')+
    field('age',tr('Age','उमेर'),p.age,'number','required min="13" max="120"')+
    field('height',tr('Height (cm)','उचाइ (सेमि)'),p.height,'number','required min="80" max="250" step="0.1"')+
    field('weight',tr('Starting weight (kg)','सुरुको तौल (केजि)'),p.weight,'number','required min="25" max="350" step="0.1"')+
    heading('progress',tr('Your goals','तपाईंका लक्ष्य'))+
    field('target',tr('Target weight (optional)','लक्षित तौल (वैकल्पिक)'),p.target,'number','min="25" max="350" step="0.1"')+
    select('goal',tr('Goal','लक्ष्य'),translateOptions(goals),p.goal)+
    select('bmrBasis',tr('BMR formula','BMR गणना'),translateOptions([['estimate','Midpoint estimate','औसत अनुमान'],['female','Female coefficient','महिला गुणाङ्क'],['male','Male coefficient','पुरुष गुणाङ्क']]),p.bmrBasis)+
    select('activity',tr('Activity level','सक्रियता'),translateOptions([['low','Mostly sedentary','प्रायः निष्क्रिय'],['light','Light','हल्का'],['moderate','Moderate','मध्यम'],['high','High','उच्च']]),p.activity)+
    select('experience',tr('Fitness experience','व्यायाम अनुभव'),translateOptions([['beginner','Beginner','सुरुआती'],['intermediate','Intermediate','मध्यम'],['advanced','Advanced','उन्नत']]),p.experience)+
    select('equipment',tr('Equipment','उपकरण'),translateOptions([['home','Home','घर'],['gym','Gym','जिम']]),p.equipment)+
    heading('diet',tr('Food preferences','खाना प्राथमिकता'))+
    select('diet',tr('Dietary preference','आहार प्राथमिकता'),translateOptions([['any','Any','जुनसुकै'],['vegetarian','Vegetarian','शाकाहारी'],['vegan','Vegan','पूर्ण वनस्पति'],['high-protein','High protein','उच्च प्रोटिन']]),p.diet)+
    field('allergies',tr('Allergies and intolerances (comma separated)','एलर्जी (अल्पविरामले छुट्याउनुहोस्)'),p.allergies?.join(', '),'text','maxlength="300"')+
    select('cuisine',tr('Cuisine','पाकशैली'),translateOptions([['any','Any','जुनसुकै'],['nepali','Nepali','नेपाली']]),p.cuisine)+
    field('meals',tr('Meals per day','दैनिक खाना'),p.meals??3,'number','required min="3" max="7"')+
    field('mealTimes',tr('Preferred times in meal order (HH:MM, comma separated)','खाने समय (HH:MM)'),p.mealTimes?.join(', '),'text','maxlength="75"')+
    field('budget',tr('Weekly budget in local currency (optional)','साप्ताहिक बजेट (वैकल्पिक)'),p.budget||'','number','min="0" max="100000" step="0.01"')+
    heading('drop',tr('Daily settings','दैनिक सेटिङ'))+
    field('country',tr('Country','देश'),p.country||'','text','maxlength="80"')+
    field('timezone',tr('Timezone (IANA name)','समय क्षेत्र'),p.timezone||zone(),'text','required maxlength="80"')+
    field('waterGoal',tr('Water goal (ml)','पानी लक्ष्य (मिलि)'),p.waterGoal??2000,'number','required min="500" max="4000"')+
    field('stepGoal',tr('Step goal','पाइला लक्ष्य'),p.stepGoal??7000,'number','required min="500" max="40000"')+
    '<label class="profile-safety"><input type="checkbox" name="safety" '+(p.safety?'checked':'')+'>'+escape(tr('Pregnant, managing a medical condition or eating disorder, or advised to avoid automated meal targets','गर्भावस्था, स्वास्थ्य अवस्था वा खानपान समस्या छ'))+'</label>',
  label('save'),'form-grid profile-form'),async data=>{
    new Intl.DateTimeFormat('en',{timeZone:data.timezone});
    const split=value=>value.split(',').map(x=>x.trim()).filter(Boolean);
    const mealTimes=split(data.mealTimes);
    if(mealTimes.length>7||mealTimes.some(time=>!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)))throw new Error(tr('Enter valid meal times','सही समय हाल्नुहोस्'));
    await store.put('profile',{...data,age:+data.age,height:+data.height,weight:+data.weight,target:data.target?+data.target:null,meals:+data.meals,budget:+data.budget,waterGoal:+data.waterGoal,stepGoal:+data.stepGoal,mealTimes,allergies:split(data.allergies),safety:!!data.safety,language},'profile');
  });
}
function ring(value,limit,text){return '<div class="ring" style="--part:'+Math.min(100,value/(limit||1)*100)+'%"><span>'+escape(text)+'</span></div>';}
function spark(items,key,interactive=false){
  if(interactive&&items.length){
    const numbers=items.map(row=>row[key]);
    const low=Math.min(...numbers),span=Math.max(...numbers)-low||1;
    const points=numbers.map((value,index)=>{
      const x=items.length===1?170:12+index*316/(items.length-1);
      const y=56-(value-low)*40/span;
      return [x,y];
    });
    const caption=row=>row.date+' · '+fmt.format(row[key])+' kg';
    const line=points.map(point=>point.join(',')).join(' ');
    return `<figure class="weight-history">
      <svg viewBox="0 0 340 68" aria-label="${tr('Weight history graph','तौलको ग्राफ')}">
        <path d="M10 18h320M10 39h320M10 60h320" class="chart-grid"/>
        ${points.length>1?`<polygon points="12,67 ${line} 328,67" class="chart-area"/><polyline points="${line}" class="chart-line"/>`:''}
        ${points.map(([x,y],index)=>`<g tabindex="0" role="button" data-chart-point="${escape(caption(items[index]))}" aria-label="${escape(caption(items[index]))}">
          <circle class="chart-hit" cx="${x}" cy="${y}" r="11"/><circle class="chart-dot" cx="${x}" cy="${y}" r="3.5"/>
        </g>`).join('')}
      </svg>
      <figcaption aria-live="polite">${escape(caption(items.at(-1)))}</figcaption>
    </figure>`;
  }
  if(items.length<2)return msg('Log at least two records to see a trend.','प्रवृत्ति हेर्न दुई रेकर्ड थप्नुहोस्।');
  const numbers=items.map(row=>row[key]);const low=Math.min(...numbers),span=Math.max(...numbers)-low||1;
  const points=numbers.map((n,i)=>(10+i*280/(numbers.length-1))+','+(100-(n-low)*80/span));
  return '<svg class="chart" viewBox="0 0 300 115" role="img" aria-label="'+escape(numbers.join(', '))+'"><polyline points="'+points.join(' ')+'" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>'+points.map((point,i)=>{const [x,y]=point.split(',');return '<circle tabindex="0" cx="'+x+'" cy="'+y+'" r="5" fill="currentColor"><title>'+escape(items[i].date+' · '+numbers[i])+'</title></circle>';}).join('')+'</svg>';
}
function macros(n,t){
 return '<div class="stack">'+nutrients.map(key=>'<div><div class="row"><small>'+pt(key)+'</small><strong>'+fmt.format(n[key])+(t?' / '+fmt.format(t[key]):'')+'</strong></div>'+(t?'<progress aria-label="'+pt(key)+'" value="'+Math.min(n[key],t[key])+'" max="'+t[key]+'"></progress>':'')+'</div>').join('')+'</div>';
}
function healthCard(key,title,content){
  return `<section class="card wellness-card ${key}-card" aria-labelledby="${key}-heading"><h2 id="${key}-heading">${escape(title)}</h2>${content}</section>`;
}
const percentage=(value,goal)=>goal>0?Math.round(100*value/goal):null;
function dashboardRing(value,goal,title,tone,inside){
  const percent=percentage(value,goal);
  return `<div class="dashboard-ring ${tone}" role="img" aria-label="${escape(title)}" style="--part:${Math.min(100,percent??0)}%">
    <div>${inside}</div>
  </div>`;
}
function weightJourney(p){
  const kg=current(),change=(Math.round((kg-p.weight)*10)/10),goal=weightGoal(p,kg);
  const metrics=[
    [tr('Start','सुरु'),fmt.format(p.weight)+' kg'],
    [tr('Current','हाल'),fmt.format(kg)+' kg'],
    [tr('Target','लक्ष्य'),p.target?fmt.format(p.target)+' kg':'—'],
    [tr('Change','परिवर्तन'),(change>0?'+':'')+fmt.format(change)+' kg']
  ];
  const history=values('weight').reverse().slice(-14);
  const tracking=goal.mode==='maintain'
    ? tr('Maintenance','तौल कायम')
    : goal.mode==='lose'?tr('Weight loss','तौल घटाउने')
    : goal.mode==='gain'?tr('Weight gain','तौल बढाउने'):tr('Weight tracking','तौल रेकर्ड');
  return `<section class="card wellness-card journey-card" aria-labelledby="journey-heading">
    <div class="panel-heading">
      <div class="title-with-icon"><span class="icon-chip">${icons('progress')}</span><h2 id="journey-heading">${tr('Weight journey','तौलको यात्रा')}</h2></div>
      ${action('add-record',tr('Log weight','तौल लेख्नुहोस्'),'weight',true)}
    </div>
    <dl class="journey-metrics">${metrics.map(([title,value])=>`<div><dt>${escape(title)}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
    <div class="journey-chart">${spark(history,'kg',true)}</div>
    <div class="journey-goal"><span>${escape(tracking)}</span><strong>${goal.percent===null
      ?(goal.mode==='maintain'?goal.onTrack?tr('In range','दायराभित्र'):tr('Outside range','दायराबाहिर'):tr('No directional target','लक्षित दिशा छैन'))
      :goal.percent+'%'}</strong></div>
    ${goal.percent===null?'':`<progress aria-label="${tr('Weight goal completion','तौल लक्ष्य प्रगति')}" value="${goal.percent}" max="100"></progress>`}
  </section>`;
}
function dailyMetrics(p,day){
  const water=values('water',day).reduce((total,row)=>total+row.ml,0);
  const steps=values('activity',day).reduce((total,row)=>total+row.steps,0);
  const tracked=[
    ['hydration',label('water'),'drop',water,p.waterGoal,'ml',action('quick-water','+ 250 ml',250,true)],
    ['movement',label('steps'),'steps',steps,p.stepGoal,'',action('quick-steps',tr('+ Add steps','+ पाइला थप्नुहोस्'),'',true)]
  ];
  return `<div class="daily-metrics" aria-label="${tr('Daily activity','दैनिक गतिविधि')}">${tracked.map(([key,title,icon,value,goal,unit,button])=>`
    <section class="card wellness-card metric-card ${key}-card" aria-labelledby="${key}-heading">
      <div class="metric-heading"><h2 id="${key}-heading">${title}</h2><span class="icon-chip">${icons(icon)}</span></div>
      ${dashboardRing(value,goal,title,key,`<strong>${percentage(value,goal)}%</strong>`)}
      <strong class="metric-number">${fmt.format(value)}${unit?' '+unit:''}</strong>
      <small>${tr('Goal','लक्ष्य')} ${fmt.format(goal)}${unit?' '+unit:''}</small>
      ${button}
    </section>`).join('')}</div>`;
}
function dailyNutrition(day,target){
  const used=sum(values('meal',day));
  const remaining=target?Math.max(0,target.calories-used.calories):null;
  return healthCard('nutrition',tr('Daily nutrition','दैनिक पोषण'),`
    <div class="calorie-layout">
      ${dashboardRing(used.calories,target?.calories,tr('Calorie goal','क्यालोरी लक्ष्य'),'calories',`<strong>${fmt.format(used.calories)}</strong><small>${tr('kcal logged','क्यालोरी लेखियो')}</small>`)}
      <dl class="calorie-values">
        <div><dt>${tr('Daily target','दैनिक लक्ष्य')}</dt><dd>${target?fmt.format(target.calories)+' kcal':'—'}</dd></div>
        <div><dt>${tr('Remaining','बाँकी')}</dt><dd>${remaining===null?'—':fmt.format(remaining)+' kcal'}</dd></div>
      </dl>
    </div>
    ${target?'':msg('Calorie targets are unavailable for this profile.','यो प्रोफाइलमा क्यालोरी लक्ष्य उपलब्ध छैन।')}
    <div class="macro-grid">${['protein','carbs','fat'].map(key=>`
      <div><div class="row"><span>${pt(key)}</span><strong>${fmt.format(used[key])}${target?' / '+fmt.format(target[key]):''} g</strong></div>
        ${target?`<progress max="${target[key]}" value="${Math.min(used[key],target[key])}" aria-label="${pt(key)}"></progress>`:''}</div>`).join('')}</div>
    ${action('choose-food',tr('Log food','खाना लेख्नुहोस्'))}`);
}
function dailyPlan(day,target,clock){
  const scheduled=(values('plan',day)[0]?.meals??[]).slice().sort((a,b)=>a.time.localeCompare(b.time));
  const next=scheduled.find(entry=>entry.time>=clock);
  const image=getFood((next??scheduled[0])?.food)?.recipe?.[language]?.image?.find(src=>src.startsWith('/images/'))??'/images/thali.jpg';
  return `<section class="wellness-card feature-card diet-feature" aria-labelledby="meal-heading">
    <img src="${escape(image)}" alt="" loading="lazy">
    <div class="feature-copy">
      <h2 id="meal-heading">${tr('Today’s diet plan','आजको आहार योजना')}</h2>
      <p>${scheduled.length?`${scheduled.length} ${tr('meals scheduled','खाना तय छन्')}`:tr('No meals scheduled yet','खाना तय भएको छैन')}</p>
      ${next?`<p class="next-meal"><strong>${escape(next.time)}</strong> ${escape(foodName(next.food))}</p>`:scheduled.length?`<p>${tr('No more meals scheduled today','आज अरू खाना तय छैन')}</p>`:''}
      ${target?`<p class="feature-targets">${fmt.format(target.calories)} kcal · ${fmt.format(target.protein)} g ${pt('protein')} · ${fmt.format(target.carbs)} g ${pt('carbs')} · ${fmt.format(target.fat)} g ${pt('fat')}</p>`:''}
      <a class="button-link gold-button" href="#diet">${tr('View diet plan','आहार योजना हेर्नुहोस्')} ${icons('arrow')}</a>
    </div>
  </section>`;
}
function dailyWorkout(p,day){
  const item=suggestedWorkout(p,day);
  const logs=values('workout',day);
  const completed=logs.some(log=>log.workoutId===item.id||item.name.includes(log.name));
  const difficulty=workoutLevel(item.level);
  return `<section class="card wellness-card feature-card workout-feature" aria-labelledby="workout-heading">
    <img src="/app/workout.webp" alt="" loading="lazy">
    <div class="feature-copy">
      <h2 id="workout-heading">${tr('Today’s workout','आजको व्यायाम')}</h2>
      <p class="feature-name">${escape(tr(...item.name))}</p>
      <p>${item.minutes} ${tr('min','मिनेट')} · ${escape(difficulty)}</p>
      <p class="workout-status">${completed?tr('Completed','पूरा भयो'):tr('Suggested · Not completed','सुझाव · बाँकी')}</p>
      ${action('start-workout',completed?tr('View workout','व्यायाम हेर्नुहोस्'):tr('Start workout','व्यायाम सुरु गर्नुहोस्'),item.id)}
    </div>
  </section>`;
}
function dashboardActions(day){
  const habit=values('habit',day).find(row=>row.name==='daily');
  const weekly=shift(day,-6);
  const shortcuts=[
    ['diet',tr('Log food','खाना लेख्नुहोस्'),'choose-food'],
    ['scan',tr('Scan label','लेबल स्क्यान'),'#scanner'],
    ['drop',tr('Add water','पानी थप्नुहोस्'),'water-dialog'],
    ['scale',tr('Log weight','तौल लेख्नुहोस्'),'add-record','weight'],
    ['bag',tr('Grocery list','किनमेल सूची'),'#grocery']
  ];
  return healthCard('shortcuts',tr('Quick actions','छिटो कार्यहरू'),`<div class="quick-actions">${shortcuts.map(([icon,title,destination,id])=>{
    const content=`<span class="icon-chip">${icons(icon)}</span><span>${escape(title)}</span>`;
    return destination.startsWith('#')?`<a href="${destination}">${content}</a>`:
      `<button type="button" data-action="${destination}" data-id="${id??''}">${content}</button>`;
  }).join('')}</div><details class="weekly-summary"><summary>${tr('Habits and weekly summary','बानी र साप्ताहिक सारांश')}</summary>
    <p>${rows('meal').filter(r=>r.body.date>=weekly&&r.body.date<=day).length} ${tr('meals logged','खाना रेकर्ड')} · ${rows('workout').filter(r=>r.body.date>=weekly&&r.body.date<=day).length} ${tr('workouts completed','व्यायाम पूरा')}</p>
    ${action('habit',habit?.done?tr('Completed ✓','पूरा ✓'):tr('I took a movement break','मैले सक्रिय विश्राम लिएँ'),'',true)}
  </details>`);
}
function home(){
  const p=profile();
  const day=today();
  const setup=p?'':healthCard('setup',tr('Make it yours','आफ्नो विवरण राख्नुहोस्'),
    msg('Add your profile for a weight journey and personalised meal targets.','तौल र व्यक्तिगत खाना लक्ष्यका लागि प्रोफाइल थप्नुहोस्।')+
    action('profile',tr('Set up your profile','प्रोफाइल बनाउनुहोस्')));
  return `<div class="wellness-dashboard">${setup}${p?weightJourney(p):''}${dailyMetrics(p??{waterGoal:2000,stepGoal:7000},day)}${dailyNutrition(day,targets())}${dailyPlan(day,targets(),localClock())}${dailyWorkout(p,day)}${dashboardActions(day)}</div>`;
}
function localClock(){
  return new Intl.DateTimeFormat('en-GB',{timeZone:zone(),hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format();
}
function updateHeader(active){
  const p=profile();
  const welcome=$('#welcome');
  welcome.hidden=active!=='home';
  if(!welcome.hidden){
    const hour=Number(localClock().split(':')[0]);
    const greeting=hour<12?tr('Good morning','शुभ प्रभात'):hour<18?tr('Good afternoon','शुभ दिउँसो'):tr('Good evening','शुभ साँझ');
    const messages=[
      tr('Small choices today build lasting habits.','आजका साना प्रयासले दिगो बानी बनाउँछन्।'),
      tr('Make time for one meal you enjoy today.','आज मनपर्ने एउटा खानाका लागि समय निकाल्नुहोस्।'),
      tr('A short walk is a good place to start.','छोटो हिँडाइ राम्रो सुरुआत हो।')
    ];
    welcome.innerHTML=`<p class="welcome-date">${escape(new Intl.DateTimeFormat(language,{timeZone:zone(),weekday:'long',month:'short',day:'numeric'}).format())}</p>
      <h1>${escape(p?greeting+', '+p.name:tr('Your wellness dashboard','तपाईंको स्वास्थ्य ड्यासबोर्ड'))}</h1><p class="welcome-message">${escape(messages[Number(today().slice(-2))%3])}</p>`;
  }
  $('#profile-control').hidden=false;
  $('#notification-control').hidden=false;
  const initials=p?.name.trim().split(/\s+/).slice(0,2).map(part=>Array.from(part)[0]).join('').toUpperCase();
  $('#profile-control').innerHTML=initials?escape(initials):icons('user');
  $('#profile-control').setAttribute('aria-label',tr('Profile','प्रोफाइल'));
  $('#notification-control').setAttribute('aria-label',tr('Notifications','सूचनाहरू'));
  $('#notification-control').innerHTML=icons('bell');
  $('#theme').innerHTML=icons('sun');
}
const getFood=id=>foods.find(food=>food.id===id)??rows('food').map(r=>({id:r.id,en:r.body.name,ne:r.body.name,per100:r.body,portions:{}})).find(f=>f.id===id);
const foodName=id=>getFood(id)?.[language]??id;
const foodOptions=(includeCustom=true)=>(includeCustom?[...foods,...rows('food').map(r=>({id:r.id,en:r.body.name,ne:r.body.name}))]:foods).map(f=>[f.id,f[language]]);
function nutritionLine(n){return nutrients.slice(0,4).map(key=>fmt.format(n[key])+' '+pt(key)).join(' · ');}
function dateField(date=today()){return field('date',tr('Date','मिति'),date,'date','required');}
function recordDialog(kind,id,initial={}){
  const previous=store.get(id)?.body??initial;
  const numberField=(key,name,min,max,step=1)=>field(key,name,previous[key]??(kind==='water'?250:''),'number','required min="'+min+'" max="'+max+'" step="'+step+'"');
  let fields=dateField(previous.date);
  if(kind==='water')fields+=numberField('ml',tr('Volume (ml)','मात्रा (मिलि)'),1,3000);
  if(kind==='weight')fields+=numberField('kg',tr('Weight (kg)','तौल (केजि)'),25,350,0.1)+field('waist',tr('Waist (cm, optional)','कमर (सेमि, वैकल्पिक)'),previous.waist,'number','min="30" max="300" step="0.1"');
  if(kind==='activity'||kind==='workout'){
    fields+=field('name',tr('Activity name','गतिविधिको नाम'),previous.name,'text','required maxlength="80"')+numberField('minutes',tr('Duration (minutes)','समय (मिनेट)'),kind==='workout'?1:0,kind==='workout'?240:1440);
    if(kind==='activity')fields+=numberField('steps',label('steps'),0,100000);
  }
  if(kind==='grocery')fields+=field('name',tr('Item and quantity','सामग्री र मात्रा'),previous.name,'text','required maxlength="150"')+field('category',tr('Category','वर्ग'),previous.category??tr('Other','अन्य'),'text','required maxlength="40"');
  if(kind==='meal'||kind==='food'){
    fields+=field('name',tr('Food name','खानाको नाम'),previous.name,'text','required maxlength="100"');
    if(kind==='meal')fields+=numberField('grams',tr('Portion (g)','मात्रा (ग्राम)'),1,3000,0.1);
    else fields=fields.replace(dateField(previous.date),'');
    fields+='<p class="muted">'+escape(kind==='food'?tr('Enter label values per 100 g.','प्रति १०० ग्रामको मान हाल्नुहोस्।'):tr('Enter nutrition for the whole logged portion.','पूरै मात्राको पोषण मान हाल्नुहोस्।'))+'</p>'+nutrients.map(key=>field(key,pt(key),previous[key]??(key==='fibre'?0:''),'number','required min="0" max="'+(key==='calories'?15000:1200)+'" step="0.1"')).join('');
    if(kind==='meal')fields+='<label>'+tr('Meal photo (optional)','खानाको फोटो (वैकल्पिक)')+'<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label>';
  }
  modal((id?label('edit'):label('add'))+' · '+label(({water:'water',weight:'progress',activity:'fitness',workout:'workout',meal:'diary',grocery:'grocery',food:'diary'})[kind]),form(fields),async data=>{
    for(const key of ['ml','kg','waist','steps','minutes','grams',...nutrients])if(key in data)data[key]=data[key]===''&&key==='waist'?null:+data[key];
    if(kind==='grocery')data.done=previous.done??false;
    if(kind==='meal')data.photo=data.photo?.size?await photo(data.photo):previous.photo??null;
    await store.put(kind,data,id);
  });
}
async function photo(file){
  if(file.size>12_000_000||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error(tr('Choose a JPEG, PNG or WebP under 12 MB.','१२ MB भन्दा सानो JPEG, PNG वा WebP छान्नुहोस्।'));
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');
    const factor=Math.min(1,500/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*factor));canvas.height=Math.max(1,Math.round(bitmap.height*factor));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    for(const quality of [.65,.48,.28]){
      const encoded=canvas.toDataURL('image/jpeg',quality);
      if(encoded.length<=85000)return encoded;
    }
    throw new Error(tr('This photo is too large after compression.','कम्प्रेस गरेपछि पनि फोटो ठूलो छ।'));
  }finally{bitmap.close();}
}
function water(){
  const day=today(), total=values('water',day).reduce((a,x)=>a+x.ml,0);
  const trend=Array.from({length:7},(_,index)=>{
    const date=shift(day,index-6);
    return {date,ml:values('water',date).reduce((a,x)=>a+x.ml,0)};
  });
  return '<h1>'+label('water')+'</h1><div class="grid">'+card(label('today'),'<div class="row">'+ring(total,(profile()?.waterGoal??2000),fmt.format(total)+' ml')+'<p>'+tr('Daily goal','दैनिक लक्ष्य')+' '+(profile()?.waterGoal??2000)+' ml</p></div><div class="actions">'+[100,250,500,1000].map(ml=>action('quick-water','+'+ml+' ml',ml,true)).join('')+action('add-record',tr('Custom','अनुकूल'), 'water')+'</div>')+
    card(tr('Last seven days','पछिल्ला सात दिन'),spark(trend,'ml'))+'</div>'+card(tr('Intake history','पानीको इतिहास'),list('water',x=>x.ml+' ml · '+escape(x.date)));
}
const library=[
  {id:'walk',name:['Brisk walk','छिटो हिँडाइ'],group:['Cardio','कार्डियो'],level:'beginner',place:'home',minutes:20,sets:'1 × 20 min',instruction:['Start at an easy pace. Increase to a pace at which you can still speak.','बिस्तारै सुरु गर्नुहोस्। बोल्न सक्ने गतिसम्म बढाउनुहोस्।']},
  {id:'chair',name:['Chair squat','कुर्सी स्क्वाट'],group:['Legs','खुट्टा'],level:'beginner',place:'home',minutes:12,sets:'3 × 8',instruction:['Use a stable chair. Sit back slowly, then stand through your heels.','बलियो कुर्सी प्रयोग गर्नुहोस्। बिस्तारै बसेर कुर्कुच्चाको बलले उठ्नुहोस्।']},
  {id:'stretch',name:['Mobility and stretching','गतिशीलता र स्ट्रेचिङ'],group:['Whole body','पूरै शरीर'],level:'beginner',place:'home',minutes:12,sets:'2 × 30 s',instruction:['Move gently through ankle, hip and shoulder circles. Stay within a comfortable range.','गोलीगाँठो, कम्मर र काँध हल्का घुमाउनुहोस्। सहज सीमाभित्र गर्नुहोस्।']},
  {id:'push',name:['Incline push-up','ढल्केको पुसअप'],group:['Chest and arms','छाती र हात'],level:'intermediate',place:'home',minutes:15,sets:'3 × 10',instruction:['Use a sturdy counter and keep a straight line from head to heels.','बलियो काउन्टर प्रयोग गर्नुहोस् र शरीर सीधा राख्नुहोस्।']},
  {id:'row',name:['Dumbbell row','डम्बेल रो'],group:['Back','ढाड'],level:'intermediate',place:'gym',minutes:18,sets:'3 × 10',instruction:['Support your free hand on a bench. Pull the weight toward your hip without twisting.','खाली हात बेन्चमा राख्नुहोस्। शरीर नघुमाई तौल कम्मरतिर तान्नुहोस्।']},
  {id:'bike',name:['Stationary bike intervals','स्टेसनरी साइकल'],group:['Cardio','कार्डियो'],level:'advanced',place:'gym',minutes:24,sets:'6 × 1 min',instruction:['Warm up for five minutes. Alternate controlled hard effort with two minutes easy.','पाँच मिनेट वार्मअप गर्नुहोस्। एक मिनेट तीव्र र दुई मिनेट हल्का गति गर्नुहोस्।']}
];
function slider(title,entries){return card(title,entries.map(([name,value])=>'<div class="row"><small>'+escape(name)+'</small><strong>'+escape(value)+'</strong></div>').join(''));}
const workoutLevel=level=>({beginner:tr('Beginner','सुरुआती'),intermediate:tr('Intermediate','मध्यम'),advanced:tr('Advanced','उन्नत')})[level];
const availableWorkouts=p=>p?library.filter(item=>(p.equipment==='gym'||item.place==='home')&&
  ['beginner','intermediate','advanced'].indexOf(item.level)<=['beginner','intermediate','advanced'].indexOf(p.experience)):library;
function suggestedWorkout(p,day){
  const available=availableWorkouts(p);
  return available[Math.floor((Number(day.slice(-2))-1)/2)%available.length];
}
function fitness(){
  const p=profile(),day=today(),all=values('activity'),steps=all.filter(x=>x.date===day).reduce((a,x)=>a+x.steps,0);
  const trend=length=>Array.from({length},(_,i)=>{const date=shift(day,i-length+1);return {date,steps:all.filter(x=>x.date===date).reduce((a,x)=>a+x.steps,0)};});
  const distance=steps*(p?.height??165)*.00415/1000;
  return '<h1>'+label('fitness')+'</h1>'+(p?dailyWorkout(p,day)+'<div class="grid">'+slider(label('today'),[[label('steps'),fmt.format(steps)+' / '+p.stepGoal],[tr('Estimated distance','अनुमानित दूरी'),fmt.format(distance)+' km'],[tr('Estimated walking energy','हिँडाइ ऊर्जा अनुमान'),fmt.format(distance*current()*.5)+' kcal']])+card(tr('Activity log','गतिविधि रेकर्ड'),action('add-record',label('add'),'activity')+list('activity',x=>escape(x.name)+' · '+x.steps+' · '+escape(x.date)))+card(tr('Weekly steps','साप्ताहिक पाइला'),spark(trend(7),'steps'))+card(tr('Monthly steps','मासिक पाइला'),spark(trend(30),'steps'))+'</div>'+card(tr('Workout history','व्यायाम इतिहास'),list('workout',x=>escape(x.name)+' · '+x.minutes+' min · '+escape(x.date)))+card(tr('Weekly workout schedule','साप्ताहिक व्यायाम तालिका'),Array.from({length:7},(_,i)=>'<p>'+shift(day,i)+' · '+(i%2===0?escape(tr(...suggestedWorkout(p,shift(day,i)).name)):tr('Rest or a gentle walk','आराम वा हल्का हिँडाइ'))+'</p>').join('')):'')+
    '<div class="grid">'+library.map(item=>card(tr(...item.name),'<p class="muted">'+escape(tr(...item.group))+' · '+escape(item.sets)+' · '+item.minutes+' min</p><p>'+escape(tr(...item.instruction))+'</p>'+msg('Stop if you feel pain, faintness or unusual breathlessness.','दुखाइ, चक्कर वा सास फेर्न गाह्रो भए रोक्नुहोस्।')+
    '<div class="actions">'+action('workout',tr('Log workout','व्यायाम लेख्नुहोस्'),item.id)+action('timer',tr('60-second rest','६० सेकेन्ड विश्राम'),item.id,true)+'</div>')).join('')+'</div>';
}
function progress(){
  const p=profile(),weight=values('weight').reverse();
  const trend=days=>weight.filter(x=>x.date>=shift(today(),1-days));
  return '<h1>'+label('progress')+'</h1>'+(p?weightJourney(p):'')+'<div class="grid">'+
    card(tr('Weekly trend','साप्ताहिक प्रवृत्ति'),spark(trend(7),'kg'))+card(tr('Monthly trend','मासिक प्रवृत्ति'),spark(trend(30),'kg'))+'</div>'+
    card(tr('Weight records','तौल रेकर्ड'),action('add-record',label('add'),'weight')+list('weight',x=>fmt.format(x.kg)+' kg · '+escape(x.date)+(x.waist?' · '+x.waist+' cm':'')));
}
function recipeGrid(){
  return '<h1>'+label('recipes')+'</h1><label>'+tr('Search recipes','परिकार खोज्नुहोस्')+'<input id="search" type="search" value="'+escape(query)+'"></label><div class="grid" id="results">'+recipeResults()+'</div>';
}
function recipeResults(){
  const items=recipes.filter(item=>[item.en.name,item.ne.name].some(name=>name.toLowerCase().includes(query.toLowerCase())));
  return items.map(item=>{
    const recipe=item[language], image=recipe.image?.find(value=>value.startsWith('/images/'));
    return '<article class="card">'+(image?'<img alt="" class="cover" loading="lazy" decoding="async" src="'+escape(image)+'">':'')+'<h2>'+escape(recipe.name)+'</h2><p>'+escape(recipe.description)+'</p><small>'+escape(recipe.nutrition?.calories)+' · '+tr('per serving','प्रति सर्भिङ')+'</small><div class="actions">'+action('recipe',tr('Recipe details','परिकार विवरण'),item.id,true)+link((language==='ne'?'/ne':'')+'/recipes/'+item.id,tr('Original recipe','मूल परिकार'))+'</div></article>';
  }).join('')||msg('No results found.','नतिजा भेटिएन।');
}
function recipeDetails(id){
  const recipe=recipes.find(item=>item.id===id)?.[language];
  if(!recipe)return;
  modal(recipe.name,'<p>'+escape(recipe.description)+'</p><h3>'+tr('Ingredients','सामग्री')+'</h3><ul>'+recipe.recipeIngredient.map(i=>'<li>'+escape(i)+'</li>').join('')+'</ul><h3>'+tr('Preparation','तयारी')+'</h3><ol>'+recipe.recipeInstructions.map(i=>'<li>'+escape(i.text)+'</li>').join('')+'</ol>');
}
function diary(){
  const day=today();
  return '<h1>'+label('diary')+'</h1><div class="grid">'+card(label('today'),macros(sum(values('meal',day)),targets()))+
  card(tr('Log a meal','खाना लेख्नुहोस्'),'<div class="actions">'+action('choose-food',tr('Search foods','खाना खोज्नुहोस्'))+action('add-record',tr('Manual meal','आफैँ खाना लेख्नुहोस्'),'meal',true)+action('add-record',tr('New food','नयाँ खाना'),'food',true)+'</div>'+msg('Confirm the food and portion yourself when using a photo.','फोटो प्रयोग गर्दा खाना र मात्रा आफैँ पुष्टि गर्नुहोस्।'))+'</div>'+
  card(tr('History','इतिहास'),rows('meal').map(row=>'<article class="row"><div><strong>'+escape(row.body.name)+'</strong><p>'+escape(row.body.date)+' · '+row.body.grams+' g · '+row.body.calories+' kcal</p>'+(row.body.photo?'<img alt="'+escape(row.body.name)+'" width="80" loading="lazy" src="'+escape(row.body.photo)+'">':'')+'</div><div class="actions">'+action('copy-meal',tr('Copy','प्रतिलिपि'),row.id,true)+action('edit',label('edit'),row.id,true)+action('delete',label('remove'),row.id,true)+'</div></article>').join('')||msg('No meals logged yet.','खाना रेकर्ड छैन।'));
}
function chooseFood(){
  modal(tr('Find a food','खाना खोज्नुहोस्'),form('<label>'+tr('Food name','खानाको नाम')+'<input required list="food-list" name="choice" autocomplete="off"><datalist id="food-list">'+foodOptions().map(([id,name])=>'<option value="'+escape(name)+'"></option>').join('')+'</datalist></label>'+field('grams',tr('Portion (g)','मात्रा (ग्राम)'),100,'number','required min="1" max="3000"')+dateField()),async data=>{
    const found=foodOptions().find(([,name])=>name.toLowerCase()===data.choice.trim().toLowerCase());
    if(!found)throw new Error(tr('Select a food from the list or use manual entry.','सूचीबाट खाना छान्नुहोस् वा आफैँ लेख्नुहोस्।'));
    const food=getFood(found[0]);
    await store.put('meal',{name:food[language],date:data.date,grams:+data.grams,...scale(food.per100,+data.grams)});
  });
}
function diet(){
  const p=profile();
  if(!p)return '<h1>'+label('diet')+'</h1>'+card(tr('Meal planning','खाना योजना'),msg('Complete your profile to generate a personalised plan.','व्यक्तिगत योजना बनाउन प्रोफाइल पूरा गर्नुहोस्।')+action('profile',tr('Set up your profile','प्रोफाइल बनाउनुहोस्'))+' · '+link((language==='ne'?'/ne':'')+'/planner',tr('Original planner','मूल योजना')));
  const target=targets(), plans=rows('plan').sort((a,b)=>a.body.date.localeCompare(b.body.date));
  const date=selected||today(),day=plans.find(x=>x.body.date===date);
  const planned=day?.body.meals??[];
  const totals=sum(planned.flatMap(entry=>{const food=getFood(entry.food);return food?[scale(food.per100,entry.grams)]:[];}));
  const picker='<div class="days" aria-label="'+tr('Plan date','योजनाको मिति')+'">'+(plans.length?plans.map(x=>x.body.date):Array.from({length:7},(_,i)=>shift(today(),i))).map(value=>{
    const title=new Intl.DateTimeFormat(language,{weekday:'short',day:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
    return `<button type="button" data-action="day" data-id="${value}" aria-pressed="${value===date}">${escape(title)}</button>`;
  }).join('')+'</div>';
  const summary=target?[
    [tr('Planned calories','योजनाको क्यालोरी'),fmt.format(totals.calories),'kcal'],
    [pt('protein'),fmt.format(totals.protein),'g'],
    [tr('Meals planned','योजनाको खाना'),planned.length,'']
  ]:[];
  const controls='<div class="grid planner-tools">'+card(tr('Nutrition estimates','पोषण अनुमान'),
    target?'<p>BMR '+target.bmr+' kcal · TDEE '+target.tdee+' kcal</p><p>'+tr('Daily planning range','दैनिक योजना दायरा')+' '+Math.max(1500,target.calories-100)+'–'+(target.calories+100)+' kcal</p>'+macros(totals,target)+msg('Estimates vary with ingredients and preparation.','सामग्री र तयारीअनुसार अनुमान फरक हुन सक्छ।'):msg('A qualified health professional can help set appropriate nutrition goals. Automated targets are paused for this profile.','उपयुक्त पोषण लक्ष्यका लागि स्वास्थ्य विशेषज्ञसँग परामर्श गर्नुहोस्।'))+
    card(tr('Generate a plan','योजना तयार गर्नुहोस्'),(target&&!p.allergies.length?'<div class="actions">'+[7,14,30].map(n=>action('generate',n+' '+tr('days','दिन'),n)).join('')+'</div>':msg('Automatic planning is unavailable for this profile. Use the diary to log meals you have checked yourself.','यो प्रोफाइलका लागि स्वचालित योजना उपलब्ध छैन। जाँच गरेको खाना डायरीमा लेख्नुहोस्।'))+
    link('#grocery',label('grocery'))+' · '+link((language==='ne'?'/ne':'')+'/planner',tr('Original planner','मूल योजना')))+'</div>';
  return '<h1>'+label('diet')+'</h1>'+(summary.length?'<dl class="card planner-summary">'+summary.map(([name,value,unit])=>`<div><dt>${escape(name)}</dt><dd>${value} <small>${unit}</small></dd></div>`).join('')+'</dl>':'')+picker+(planned.length?'':controls)+
    '<div class="grid meal-list">'+planned.map((entry,i)=>{
      const food=getFood(entry.food),recipe=food?.recipe?.[language],portion=food?.portions?.serving;
      const favorite=rows('favourite').some(item=>item.body.food===entry.food);
      return card(label(entry.slot)+' · '+entry.time,'<h3>'+escape(foodName(entry.food))+'</h3><p>'+entry.grams+' g'+(portion?' · '+fmt.format(entry.grams/portion)+' '+tr('estimated servings','अनुमानित सर्भिङ'):'')+'</p><p>'+escape(food?nutritionLine(scale(food.per100,entry.grams)):'')+'</p>'+
        (recipe?action('recipe',tr('Ingredients and preparation','सामग्री र तयारी'),food.recipe.id,true):'')+'<div class="actions">'+action('eat',tr('Mark as eaten','खाएको चिन्ह'),day.id+':'+i)+action('replace',tr('Replace or edit','बदल्नुहोस् वा सम्पादन'),day.id+':'+i,true)+action('favourite',favorite?'★':'☆',entry.food,true)+'</div>');
    }).join('')+(planned.length?'':msg('No meals planned for this day.','यो दिनका लागि खाना योजना छैन।'))+'</div>'+(planned.length?controls:'');
}
function replaceMeal(value){
  const [id,index]=value.split(':');
  const row=store.get(id),meal=row?.body.meals[index];
  if(!meal)return;
  const options=eligibleFoods(profile(),foods).map(f=>[f.id,f[language]]);
  if(!options.length){toast(tr('Meal suggestions are paused for this profile.','यो प्रोफाइलका लागि खाना सुझाव बन्द छन्।'));return;}
  modal(tr('Edit planned meal','योजनाको खाना सम्पादन'),form(select('food',tr('Food','खाना'),options,meal.food)+field('time',tr('Time','समय'),meal.time,'time','required')+field('grams',tr('Portion (g)','मात्रा (ग्राम)'),meal.grams,'number','required min="1" max="800"')),async data=>{
    const meals=row.body.meals.map((entry,i)=>i===+index?{...entry,...data,grams:+data.grams}:entry);
    await store.put('plan',{date:row.body.date,meals},id);
  });
}
function grocery(){
  return '<h1>'+label('grocery')+'</h1>'+card(tr('From your meal plan','खाना योजनाबाट'),'<div class="actions">'+[1,7,14].map(n=>action('shopping',n+' '+tr('days','दिन'),n,true)).join('')+action('add-record',tr('Add item','सामग्री थप्नुहोस्'),'grocery')+action('share-grocery',tr('Share list','सूची साझा गर्नुहोस्'))+'</div>')+
  '<div class="grid">'+Array.from(new Set(values('grocery').map(i=>i.category))).map(category=>card(category,rows('grocery').filter(row=>row.body.category===category).map(row=>'<div class="row"><span>'+escape(row.body.name)+'</span><div class="actions">'+action('toggle-grocery',row.body.done?'✓':tr('Mark purchased','किनेको चिन्ह'),row.id,true)+action('delete',label('remove'),row.id,true)+'</div></div>').join(''))).join('')+'</div>';
}
async function shopping(length){
  const weights=new Map(), unresolved=new Set();
  for(const day of values('plan').filter(day=>day.date>=today()&&day.date<=shift(today(),length-1))){
    for(const meal of day.meals){
      const found=getFood(meal.food),recipe=found?.recipe?.[language];
      if(!recipe) {unresolved.add(foodName(meal.food));continue;}
      for(const item of recipe.recipeIngredient){
        const match=item.match(/^(\d+(?:\.\d+)?)\s+g\s+(.+)$/);
        if(!match||!found.portions.serving){unresolved.add(item);continue;}
        const ingredient=match[2].toLowerCase();
        weights.set(ingredient,(weights.get(ingredient)??0)+Number(match[1])*meal.grams/found.portions.serving/recipe.recipeYield);
      }
    }
  }
  for(const [name,weight] of weights)await store.put('grocery',{date:today(),name:name+' · '+Math.round(weight)+' g',category:tr('From meal plan','खाना योजनाबाट'),done:false},'gro-'+language+'-'+await digest(name));
  for(const name of unresolved)await store.put('grocery',{date:today(),name:name.slice(0,150),category:tr('Check quantity','मात्रा जाँच गर्नुहोस्'),done:false},'gro-'+language+'-'+await digest(name));
  if(!weights.size&&!unresolved.size)toast(tr('Generate a meal plan first.','पहिले खाना योजना बनाउनुहोस्।'));
}
async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);}
function more(){
  const links=[...['recipes','diary','water','grocery','assistant','settings'].map(key=>['#'+key,label(key)]),['#scanner',tr('Food scanner','खाना स्क्यानर')],...(store.user?[['#care',tr('Consultations','परामर्श')]]:[]),['/calculators',tr('Original calculators','मूल क्याल्कुलेटर')],['/legacy-home',tr('Original NutriNepal','मूल NutriNepal')],['#privacy',tr('Privacy','गोपनीयता')]];
  return '<h1>'+label('more')+'</h1><div class="grid menu">'+links.map(([url,name])=>'<div class="card">'+link(url,name)+'</div>').join('')+'</div>';
}
function settings(){
  if(!store.user)return '<h1>'+label('settings')+'</h1><div class="grid">'+
    card(tr('On this device','यो उपकरणमा'),msg('Your wellness records are saved in this browser. Download a backup before clearing browser data.','तपाईंका रेकर्ड यो ब्राउजरमा सुरक्षित छन्। ब्राउजरको डेटा हटाउनुअघि ब्याकअप लिनुहोस्।')+
    '<div class="actions">'+action('profile',tr('Edit profile','प्रोफाइल सम्पादन'))+
    action('export-local',tr('Export local backup','स्थानीय ब्याकअप निर्यात'),'',true)+
    action('import-local',tr('Import local backup','स्थानीय ब्याकअप आयात'),'',true)+'</div>')+
    card(tr('Existing private account','पुरानो निजी खाता'),msg('Consultations and cross-device sync are available only in an existing private account.','परामर्श र अन्य उपकरणमा सिंक गर्न पुरानो निजी खाता चाहिन्छ।')+
    action('open-private',tr('Open existing private account','पुरानो निजी खाता खोल्नुहोस्'),'',true))+'</div>';

  return '<h1>'+label('settings')+'</h1><div class="grid">'+card(tr('Account','खाता'),'<p>'+escape(store.user.email)+'</p><div class="actions">'+action('profile',tr('Edit profile','प्रोफाइल सम्पादन'))+action('add-passkey',tr('Add another passkey','अर्को पासकी थप्नुहोस्'),'',true)+action('logout',tr('Sign out','साइन आउट'),'',true)+action('export',tr('Export my records','रेकर्ड निर्यात'),'',true)+action('erase',tr('Delete account','खाता मेटाउनुहोस्'),'',true)+'</div>')+
    card(tr('Offline logging','अफलाइन रेकर्ड'),msg('On a private device, enable offline storage to retain your signed-in records and pending changes between app launches. Sign out to clear them from this device.','निजी उपकरणमा अफलाइन रेकर्ड र बाँकी परिवर्तन राख्न अफलाइन भण्डारण खोल्नुहोस्। हटाउन साइन आउट गर्नुहोस्।')+
    action('trust',store.trusted?tr('Disable offline storage','अफलाइन भण्डारण बन्द'):tr('Enable offline storage','अफलाइन भण्डारण खोल्नुहोस्')))+
    card(tr('Sync status','सिंक अवस्था'),'<p>'+escape($('#status').textContent)+'</p>'+action('sync',tr('Sync now','अहिले सिंक'),'',true)+
    Object.values(store.pending).filter(record=>record.conflict).map(record=>'<p>'+escape(record.body?.name||record.kind)+'</p><div class="actions">'+action('local',tr('Retry local change','स्थानीय परिवर्तन पठाउनुहोस्'),record.id)+action('remote',tr('Keep synced copy','सिंक गरिएको प्रतिलिपि राख्नुहोस्'),record.id,true)+'</div>').join(''))+'</div>';
}
function assistant(){
  return '<h1>'+label('assistant')+'</h1>'+card(tr('Ask about food and recipes','खाना र परिकार सोध्नुहोस्'),msg('Uses the local NutriNepal catalogue for general information. Ask about calories, protein, ingredients or preparation.','सामान्य जानकारीका लागि NutriNepal सूची प्रयोग हुन्छ। क्यालोरी, प्रोटिन, सामग्री वा तयारी सोध्नुहोस्।')+
    '<form id="assistant-form">'+field('question',tr('Your question','तपाईंको प्रश्न'),'','text','required maxlength="250"')+'<button>'+tr('Find answer','उत्तर खोज्नुहोस्')+'</button></form><section id="answer" aria-live="polite"></section>');
}
function answer(question){
  const normalized=question.toLowerCase();
  const found=recipes.find(item=>[item.en.name,item.ne.name].some(name=>normalized.includes(name.toLowerCase())));
  if(found){const r=found[language];return '<h3>'+escape(r.name)+'</h3><p>'+escape(r.nutrition.calories)+' · '+tr('per serving','प्रति सर्भिङ')+'</p>'+action('recipe',tr('Ingredients and preparation','सामग्री र तयारी'),found.id,true);}
  if(/protein|प्रोटिन/.test(normalized))return '<ul>'+foods.filter(x=>x.per100.protein>=10).sort((a,b)=>b.per100.protein-a.per100.protein).slice(0,8).map(f=>'<li>'+escape(f[language])+' · '+f.per100.protein+' g / 100 g</li>').join('')+'</ul>';
  if(/rice|भात/.test(normalized))return msg('Try roti, millet, or boiled potatoes as a carbohydrate side, checking the chosen portion and your dietary needs.','रोटी, कोदो वा उसिनेको आलु रोज्न सक्नुहुन्छ। मात्रा र आफ्नो आहार आवश्यकता जाँच गर्नुहोस्।');
  if(/today|आज/.test(normalized)){
    const meals=values('plan',today())[0]?.meals;
    return meals?'<ul>'+meals.map(meal=>'<li>'+escape(foodName(meal.food)+' · '+meal.grams+' g')+'</li>').join('')+'</ul>':msg('Create a diet plan to see your meals for today.','आजको खाना हेर्न आहार योजना बनाउनुहोस्।');
  }
  const words=normalized.split(/[\s,?]+/).filter(word=>word.length>2);
  const matches=recipes.filter(item=>words.some(word=>item[language].recipeIngredient.some(ingredient=>ingredient.toLowerCase().includes(word)))).slice(0,6);
  return matches.map(item=>action('recipe',item[language].name,item.id,true)).join(' ')||msg('No matching catalogue answer. Try a recipe name or ingredient.','मिल्ने उत्तर छैन। परिकार वा सामग्रीको नाम लेख्नुहोस्।');
}
function care(){
  return '<h1>'+tr('Consultations','परामर्श')+'</h1>'+card(tr('Professional care','व्यावसायिक परामर्श'),msg('Share selected progress records only with a professional you authorise.','आफूले अनुमति दिएको विशेषज्ञसँग मात्र चयन गरेका रेकर्ड साझा गर्नुहोस्।')+'<div id="care-content" aria-live="polite"></div>');
}
function privacy(){
  return '<h1>'+tr('Privacy','गोपनीयता')+'</h1>'+card(tr('Your wellness records','तपाईंको स्वास्थ्य रेकर्ड'),(store.user?msg('Your private account records are stored in Cloudflare D1.','निजी खाताका रेकर्ड Cloudflare D1 मा सुरक्षित छन्।'):msg('Device-only records stay in this browser. Backups download directly to your device.','रेकर्ड यही ब्राउजरमा रहन्छन्। ब्याकअप सीधै उपकरणमा डाउनलोड हुन्छ।'))+msg('Food labels are read on this device. A professional can see your weight and water history only while you grant consent. Review the recipients under Consultations.','खानाको लेबल यही उपकरणमा पढिन्छ। तपाईंको तौल र पानी रेकर्ड विशेषज्ञले तपाईंको अनुमतिमा मात्र हेर्न सक्छन्।')+link('#settings',label('settings')));
}
function scanner(){
  return '<h1>'+tr('Food scanner','खाना स्क्यानर')+'</h1>'+card(tr('Scan a nutrition label','पोषण लेबल स्क्यान'),msg('Use a clear photo of an English nutrition panel. Check every value against the packaging and confirm that the numbers are per 100 g before saving.','अङ्ग्रेजी पोषण लेबलको स्पष्ट फोटो लिनुहोस्। सेभ गर्नुअघि सबै मान र प्रति १०० ग्रामको आधार जाँच गर्नुहोस्।')+
    '<form id="scan-form"><label>'+tr('Choose or take a label photo','लेबल फोटो छान्नुहोस् वा खिच्नुहोस्')+'<input required name="image" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"></label><button>'+tr('Read label','लेबल पढ्नुहोस्')+'</button><p id="scan-status" role="status"></p></form>');
}
async function scan(event){
  event.preventDefault();
  const element=event.currentTarget,button=element.querySelector('button'),status=$('#scan-status'),image=new FormData(element).get('image');
  if(!image?.size||image.size>12_000_000||!['image/jpeg','image/png','image/webp'].includes(image.type)) {
    status.textContent=tr('Use a JPEG, PNG or WebP image no larger than 12 MB.','१२ MB सम्मको JPEG, PNG वा WebP प्रयोग गर्नुहोस्।');return;
  }
  let worker;
  button.disabled=true;
  status.textContent=tr('Loading the on-device scanner…','उपकरणमा स्क्यानर खुल्दैछ…');
  try{
    await loadScript('/vendor/tesseract.js');
    const bitmap=await createImageBitmap(image);
    const canvas=document.createElement('canvas');
    try{
      const ratio=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    }finally{bitmap.close();}
    worker=await window.Tesseract.createWorker('eng',1,{workerPath:'/vendor/ocr-worker.js',langPath:'/vendor',corePath:'/vendor/tesseract-core-lstm.wasm.js',workerBlobURL:false,logger:update=>{
      if(update.status==='recognizing text')status.textContent=tr('Reading label','लेबल पढ्दै')+' · '+Math.round(update.progress*100)+'%';
    }});
    const result=await worker.recognize(canvas);
    canvas.width=0;canvas.height=0;
    const parsed=parseLabel(result.data.text);
    status.textContent=parsed.per100?tr('Review the detected values.','भेटिएका मान जाँच गर्नुहोस्।'):tr('Confirm the per-100 g column manually. The scanner could not verify it.','स्क्यानरले प्रति १०० ग्राम पुष्टि गर्न सकेन। आफैँ जाँच गर्नुहोस्।');
    if(route()==='scanner')recordDialog('food',undefined,parsed.per100?parsed.values:{});
  }catch{status.textContent=tr('Could not read that label. Try a clearer photo or enter the values manually.','लेबल पढ्न सकिएन। स्पष्ट फोटो वा म्यानुअल प्रविष्टि प्रयोग गर्नुहोस्।');}
  finally{await worker?.terminate();button.disabled=false;}
}
function render(){
  deferredRender=false;
  renderedDay=today();
  const active=route();const primary=Object.hasOwn(nav,active)?active:'more';
  document.documentElement.lang=language;
  $('#language').textContent=tr('नेपाली','English');
  updateStatus();
  updateHeader(active);
  $('#nav').innerHTML=Object.keys(nav).map(key=>'<a href="#'+key+'" '+(key===primary?'aria-current="page"':'')+'>'+icons(key)+escape(label(key))+'</a>').join('');
  if(!ready){$('#main').innerHTML='<div class="card" role="status">'+tr('Loading NutriNepal…','NutriNepal खुल्दैछ…')+'</div>';return;}
  const views={home,diet,fitness,progress,more,recipes:recipeGrid,water,diary,grocery,settings,assistant,care,scanner,privacy};
  if(active==='care'&&!store.user){
    $('#main').innerHTML=card(tr('Consultations','परामर्श'),msg('Consultations are unavailable in device-only mode.','उपकरण मोडमा परामर्श उपलब्ध छैन।')+link('#settings',label('settings')));
    return;
  }
  $('#main').dataset.page=active;
  $('#main').innerHTML=(Object.hasOwn(views,active)?views[active]:home)();
  if(active==='care')void renderCare();
  $('#scan-form')?.addEventListener('submit',scan);
  $('#search')?.addEventListener('input',event=>{query=event.target.value;$('#results').innerHTML=recipeResults();});
  $('#assistant-form')?.addEventListener('submit',event=>{
    event.preventDefault();
    $('#answer').innerHTML=answer(new FormData(event.target).get('question'));
  });
}
function download(name,content,type){
  const url=URL.createObjectURL(new Blob([content],{type}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const handlers={
  profile:profileEdit,
  'open-private':openPrivateAccount,
  'export-local':()=>download('nutrinepal-local-backup.json',JSON.stringify(localStore.backup()),'application/json'),
  'import-local':()=>modal(tr('Restore local backup','स्थानीय ब्याकअप फर्काउनुहोस्'),
    msg('Import replaces the wellness records in this browser. Export a copy first if you want to keep the current records.','आयातले यो ब्राउजरका रेकर्ड बदल्छ। हालका रेकर्ड राख्न पहिले निर्यात गर्नुहोस्।')+
    form('<label>JSON <input name="backup" type="file" accept=".json,application/json" required></label>',tr('Replace local records','स्थानीय रेकर्ड बदल्नुहोस्')),async data=>{
      await localStore.restore(data.backup);
      selected='';
      const restored=localStore.get('profile')?.body;
      const appearance=localStore.get('appearance')?.body;
      if(appearance)document.documentElement.dataset.theme=appearance.theme;
      if(appearance||restored)language=appearance?.language??restored.language;
      localStorage.setItem('nn-language',language);
      localStorage.setItem('nn-theme',document.documentElement.dataset.theme);
    }),
  close:()=>$('#dialog').close(),
  logout:()=>store.logout(),
  'add-record':kind=>recordDialog(kind),
  edit:id=>recordDialog(store.get(id).kind,id),
  delete:id=>{modal(tr('Delete this record?','यो रेकर्ड मेटाउने?'),form('',label('remove')),()=>store.put(store.get(id).kind,null,id));},
  'water-dialog':()=>recordDialog('water'),
  'quick-steps':()=>modal(tr('Add steps','पाइला थप्नुहोस्'),form(field('steps',label('steps'),'','number','required min="1" max="100000" step="1"')),data=>
    store.put('activity',{date:today(),name:tr('Steps','पाइला'),steps:+data.steps,minutes:0})),
  notifications:()=>{
    const conflicts=Object.values(store.pending).filter(item=>item.conflict).length;
    modal(tr('Notifications','सूचनाहरू'), conflicts
      ? msg('Some records need your attention before they can sync.','केही रेकर्ड सिंक गर्न ध्यान दिनुहोस्।')+link('#settings',label('settings'))
      : msg('You’re all caught up.','नयाँ सूचना छैन।'));
  },
  'start-workout':id=>{
    const item=library.find(workout=>workout.id===id);
    if(!item)return;
    const date=today();
    const done=values('workout',date).some(log=>log.workoutId===id||item.name.includes(log.name));
    const details=`<p>${item.minutes} min · ${escape(workoutLevel(item.level))} · ${escape(item.sets)}</p><p>${escape(tr(...item.instruction))}</p>`;
    modal(tr(...item.name),details+(done?msg('Workout completed today.','आजको व्यायाम पूरा भयो।'):form('',tr('Complete workout','व्यायाम पूरा गर्नुहोस्'))),
      ()=>store.put('workout',{date,name:tr(...item.name),minutes:item.minutes,workoutId:id},'workout-'+date+'-'+id));
  },
  'quick-water':ml=>store.put('water',{date:today(),ml:+ml}),
  recipe:recipeDetails,
  'choose-food':chooseFood,
  'copy-meal':id=>recordDialog('meal',undefined,{...store.get(id).body,date:today()}),
  day:date=>{selected=date;},
  async generate(length){
    const generated=generatePlan(profile(),targets(),foods,today(),+length,planSeed++);
    if(!generated.length){toast(tr('No suitable foods available.','मिल्दो खाना उपलब्ध छैन।'));return;}
    modal(tr('Replace plans for the selected days?','छानेका दिनको योजना बदल्ने?'),form('',tr('Generate plan','योजना बनाउनुहोस्')),async()=>{
      for(const plan of generated)await store.put('plan',plan,'plan-'+plan.date);
      selected=today();
    });
  },
  replace:replaceMeal,
  eat:value=>{
    const [id,index]=value.split(':');const plan=store.get(id).body,entry=plan.meals[index];const food=getFood(entry.food);
    if(!food)return;
    return store.put('meal',{name:food[language],date:plan.date,grams:entry.grams,...scale(food.per100,entry.grams)},'meal-'+id+'-'+index);
  },
  async favourite(food){
    const id='fav-'+await digest(food);
    await store.put('favourite',store.get(id)?.body?null:{date:today(),food},id);
  },
  habit:()=>{const id='habit-'+today();return store.put('habit',{name:'daily',date:today(),done:!store.get(id)?.body?.done},id);},
  workout:id=>{const item=library.find(x=>x.id===id);recordDialog('workout',undefined,{name:tr(...item.name),minutes:item.minutes});},
  timer:()=>{
    modal(tr('Rest timer','विश्राम टाइमर'),'<p id="timer" role="timer">60 s</p>');
    const deadline=Date.now()+60000;
    const clock=setInterval(()=>{const target=$('#timer');const remaining=Math.max(0,Math.ceil((deadline-Date.now())/1000));if(!target||!$('#dialog').open||!remaining)clearInterval(clock);if(target)target.textContent=remaining+' s';},250);
  },
  shopping:length=>shopping(+length),
  'toggle-grocery':id=>{const data=store.get(id).body;return store.put('grocery',{...data,done:!data.done},id);},
  async 'share-grocery'(){
    const text=values('grocery').map(item=>(item.done?'☑ ':'☐ ')+item.name).join('\n');
    if(navigator.share&&text)await navigator.share({title:label('grocery'),text});
    else download('nutrinepal-groceries.txt',text,'text/plain');
  },
  sync:()=>store.sync(),
  trust:()=>store.setTrust(!store.trusted),
  local:id=>store.settle(id,true),
  remote:id=>store.settle(id,false),
  export:()=>download('nutrinepal-export.json',JSON.stringify({account:store.user,records:Object.values({...store.records,...store.pending}).filter(row=>row.body!==null)},null,2),'application/json'),
  'add-passkey':()=>modal(tr('Add another passkey','अर्को पासकी थप्नुहोस्'),form('',tr('Create passkey','पासकी बनाउनुहोस्')),async()=>{await passkeyFlow('register');toast(tr('Passkey added','पासकी थपियो'));}),
  erase:()=>modal(tr('Permanently delete your account?','खाता स्थायी रूपमा मेटाउने?'),form('',tr('Confirm with passkey','पासकीबाट पुष्टि गर्नुहोस्')),async()=>{
    const {proof}=await passkeyFlow('login');
    await api('account',{method:'DELETE',body:{proof}});await store.clear();location.hash='home';
  }),
  requestProfessional:()=>api('professional-request',{method:'POST',body:{}}).then(()=>toast(tr('Verification requested.','प्रमाणीकरण अनुरोध गरियो।'))),
  shareCare:id=>api('consent',{method:'POST',body:{professional:id}}),
  revokeCare:id=>api('consent',{method:'DELETE',body:{professional:id}}),
  manageCare:id=>careDialog(id),
  verifyCare:id=>api('admin-verify',{method:'POST',body:{id}})
};
let actorDirectory=[];
async function renderCare(){
  const target=$('#care-content');
  try{
    const data=await api('care');
    if(!target.isConnected)return;
    actorDirectory=data.people;
    target.innerHTML='<div class="actions">'+(store.user.role==='user'?action('requestProfessional',tr('Request professional verification','व्यावसायिक प्रमाणीकरण अनुरोध'),'',true):'')+'</div>'+
      data.people.map(person=>'<div class="row"><span>'+escape(person.email)+'</span><div class="actions">'+(person.pending?action('verifyCare',tr('Verify professional','विशेषज्ञ प्रमाणित'),person.id):
      person.shared?action('manageCare',tr('Open consultation','परामर्श खोल्नुहोस्'),person.id)+(store.user.role==='user'?action('revokeCare',tr('Revoke access','पहुँच हटाउनुहोस्'),person.id,true):''):
      action('shareCare',tr('Share weight and water records','तौल र पानी रेकर्ड साझा'),person.id,true))+'</div></div>').join('');
  }catch(error){if(target.isConnected)target.textContent=error.message;}
}
async function careDialog(id){
  const person=actorDirectory.find(item=>item.id===id);
  if(!person)return;
  const data=await api('care-detail?id='+encodeURIComponent(id));
  const history=data.entries.map(entry=>'<p><strong>'+escape(entry.kind)+'</strong> · '+escape(entry.body)+'</p>').join('');
  const records=data.progress.map(record=>'<p>'+escape(record.body.date)+' · '+escape(record.kind==='weight'?record.body.kg+' kg':record.body.ml+' ml')+'</p>').join('');
  modal(person.email,history+records+form(select('kind',tr('Entry type','प्रविष्टि प्रकार'),translateOptions([
    ['message','Message','सन्देश'],['consultation','Consultation request','परामर्श अनुरोध'],...(store.user.role==='professional'?[['recommendation','Recommendation','सिफारिस'],['plan','Custom plan','व्यक्तिगत योजना']]:[])
  ]))+field('body',tr('Details and requested time','विवरण र अनुरोध समय'),'','text','required maxlength="1500"'),tr('Send','पठाउनुहोस्')),data=>api('care-detail',{method:'POST',body:{...data,id}}));
}
function inspectPoint(event){
  const point=event.target.closest('[data-chart-point]');
  if(!point)return;
  if(event.type==='keydown'&&!['Enter',' '].includes(event.key))return;
  if(event.type==='keydown')event.preventDefault();
  const figure=point.closest('figure');
  figure.querySelector('figcaption').textContent=point.dataset.chartPoint;
  figure.querySelector('.selected-point')?.classList.remove('selected-point');
  point.classList.add('selected-point');
}
for(const type of ['click','focusin','keydown'])document.addEventListener(type,inspectPoint);
document.addEventListener('click',event=>{
  const anchor=event.target.closest('dialog a[href^="#"]');
  if(anchor)$('#dialog').close();
});
document.addEventListener('error',event=>{
  const image=event.target;
  if(image instanceof HTMLImageElement&&image.closest('.diet-feature')&&image.getAttribute('src')!=='/images/thali.jpg'){
    image.src='/images/thali.jpg';
  }
},true);
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action]');
  if(!button||!Object.hasOwn(handlers,button.dataset.action))return;
  button.disabled=true;
  try{await handlers[button.dataset.action](button.dataset.id);if(!$('#dialog').open)render();}
  catch(error){toast(error.message);}
  finally{button.disabled=false;}
});
function saveAppearance(){
  return localStore.put('appearance',{theme:document.documentElement.dataset.theme,language},'appearance');
}
$('#language').addEventListener('click',()=>{
  language=language==='en'?'ne':'en';localStorage.setItem('nn-language',language);query='';render();
  void saveAppearance().catch(error=>toast(error.message));
  if(profile())void store.put('profile',{...profile(),language},'profile').catch(error=>toast(error.message));
});
$('#theme').addEventListener('click',()=>{
  const value=document.documentElement.dataset.theme==='dark'?'light':'dark';
  document.documentElement.dataset.theme=value;localStorage.setItem('nn-theme',value);
  void saveAppearance().catch(error=>toast(error.message));
});
document.documentElement.dataset.theme=localStorage.getItem('nn-theme')??(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
window.addEventListener('hashchange',()=>{query='';render();window.scrollTo(0,0);});
window.addEventListener('online',()=>void store.sync());
window.addEventListener('focus',()=>void store.sync());
window.addEventListener('offline',()=>void store.sync());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void store.sync();});
setInterval(()=>{
  if(document.hidden&&!Object.values(store.pending).some(row=>!row.conflict))return;
  if(!document.hidden&&ready&&renderedDay!==today()&&!$('#dialog').open)render();
  void store.sync();
},15000);
document.addEventListener('focusout',()=>setTimeout(()=>{
  if(deferredRender&&!$('#dialog').open&&!$('#main').contains(document.activeElement)&&!$('#scan-form input')?.files.length)render();
},0));
navigator.serviceWorker?.register('/sw.js').then(registration=>{
  registration.addEventListener('updatefound',()=>{registration.installing?.addEventListener('statechange',event=>{
    if(event.target.state==='installed'&&navigator.serviceWorker.controller)toast(tr('Update downloaded. Reopen NutriNepal to apply it.','अपडेट डाउनलोड भयो। NutriNepal फेरि खोल्नुहोस्।'));
  });});
}).catch(()=>{});
render();
const read=async(path,fallback)=>{
  try{
    const response=await fetch('/data/'+path+'.json');
    if(!response.ok)throw new Error('Catalogue resource unavailable');
    return await response.json();
  }catch{
    toast(tr('Some catalogue data could not be loaded.','सूचीका केही डेटा खोल्न सकिएन।'));
    return fallback;
  }
};
try{
  const [recipeData,foodData,derived]=await Promise.all([read('recipes',[]),read('foods',[]),read('recipe-nutrition',{}),initWorkspace()]);
  recipes=recipeData;
  const byId=new Map(foodData.map(food=>[food.id,food]));
  for(const recipe of recipes){
    const current=byId.get(recipe.id),source=derived[recipe.id];
    if(current){current.recipe=recipe;continue;}
    if(source)byId.set(recipe.id,{id:recipe.id,en:recipe.en.name,ne:recipe.ne.name,category:'mains',recipe,portions:{serving:source.portion},per100:scale(source.perServing,10000/source.portion)});
  }
  foods=Array.from(byId.values()).sort((a,b)=>a.en.localeCompare(b.en));
  const appearance=localStore.get('appearance')?.body;
  if(appearance){
    language=appearance.language;
    document.documentElement.dataset.theme=appearance.theme;
  }else if(!localStorage.getItem('nn-language')&&profile()?.language)language=profile().language;
}catch{toast(tr('Some data could not be loaded.','केही डेटा खोल्न सकिएन।'));}
ready=true;
render();
