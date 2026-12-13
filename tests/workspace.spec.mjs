import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';

async function device(browser,baseURL,credentials=[]){
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,ignoreHTTPSErrors:baseURL.startsWith('https:')&&!!process.env.HTTPS_PROXY});
  const page=await context.newPage();
  const cdp=await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  for(const credential of credentials)await cdp.send('WebAuthn.addCredential',{authenticatorId,credential});
  const getCredentials=()=>cdp.send('WebAuthn.getCredentials',{authenticatorId}).then(result=>result.credentials);
  const rpc=(path,method='GET',body)=>page.evaluate(async({path,method,body})=>{
    const response=await fetch('/api/'+path,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
    return {status:response.status,data:await response.json()};
  },{path,method,body});
  await page.goto('/');
  return {context,page,rpc,getCredentials};
}
async function fillProfile(page,name){
  await page.getByRole('button',{name:'Set up your profile'}).click();
  await page.getByRole('dialog').getByLabel('Name',{exact:true}).fill(name);
  await page.getByRole('dialog').getByLabel('Age',{exact:true}).fill('34');
  await page.getByRole('dialog').getByLabel('Height (cm)').fill('171');
  await page.getByRole('dialog').getByLabel('Starting weight (kg)').fill('71');
  await page.getByRole('dialog').getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByRole('heading',{name:new RegExp(name)})).toBeVisible();
}
async function register(device,name){
  const email='qa-'+randomUUID()+'@example.test';
  const registered=await device.page.evaluate(async email=>{
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='/vendor/webauthn.js';
      script.onload=resolve;script.onerror=reject;document.head.append(script);
    });
    const post=(path,body)=>fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const {id,options}=await (await post('passkey-register-begin',{email})).json();
    const response=await window.SimpleWebAuthnBrowser.startRegistration({optionsJSON:options});
    return (await post('passkey-register-finish',{id,response})).ok;
  },email);
  expect(registered).toBe(true);
  await signin(device);
  await fillProfile(device.page,name);
  await expect.poll(async()=> (await device.rpc('changes')).data.records?.some(x=>x.id==='profile')).toBeTruthy();
}
async function signin(device){
  await device.page.goto('/#settings');
  await device.page.getByRole('button',{name:'Open existing private account'}).click();
  await device.page.getByRole('button',{name:'Unlock existing account'}).click();
  await expect(device.page).toHaveURL(/#home$/);
}
async function cleanup(device){
  if(!device||device.page.isClosed())return;
  await device.context.setOffline(false);
  await device.page.bringToFront();
  await device.page.evaluate(async()=>{
    const session=await fetch('/api/session');
    if(!session.ok)return;
    if(!window.SimpleWebAuthnBrowser)await new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='/vendor/webauthn.js';
      script.onload=resolve;script.onerror=reject;document.head.append(script);
    });
    const lib=window.SimpleWebAuthnBrowser;
    const post=async(path,body,method='POST')=>fetch('/api/'+path,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const {id,options}=await (await post('passkey-login-begin',{})).json();
    const response=await lib.startAuthentication({optionsJSON:options});
    const {proof}=await (await post('passkey-login-finish',{id,response})).json();
    await post('account',{proof},'DELETE');
  }).catch(()=>{});
}
test('three sessions: passkeys, sync updates, tombstones, offline replay and account isolation',async({browser,baseURL})=>{
  let first,second,third;
  try {
    first=await device(browser,baseURL);
    await register(first,'QA Wellness');
    second=await device(browser,baseURL,await first.getCredentials());
    await signin(second);
    third=await device(browser,baseURL);
    await register(third,'QA Separate');
    const nav=second.page.getByRole('navigation');
    await expect(nav.getByRole('link')).toHaveCount(5);
    await expect(second.page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).resolves.toBe(true);
    await first.page.goto('/#water');
    await second.page.goto('/#water');
    await first.page.getByRole('button',{name:'+250 ml'}).click();
    const target=second.page.getByRole('heading',{name:'Intake history'}).locator('..');
    await expect(target).toContainText('250 ml');
    const checks=[['meal',{name:'QA lunch',grams:100,calories:123,protein:10,carbs:10,fat:4,fibre:2}],['weight',{kg:70.3}],['workout',{name:'QA run',minutes:10}]];
    const remoteRecords={};
    for(const [kind,data] of checks){
      const id='qa-'+kind;
      const result=await first.rpc('record','POST',{id,kind,body:{...data,date:'2026-12-13'},revision:0,mutation:randomUUID()});
      expect(result.status).toBe(200);
      remoteRecords[kind]=result.data;
    }
    await second.page.goto('/#diary');
    await expect(second.page.getByText('QA lunch')).toBeVisible();
    await second.page.goto('/#progress');
    await expect(second.page.getByText(/70.3 kg ·/)).toBeVisible();
    await second.page.goto('/#fitness');
    await expect(second.page.getByText(/QA run ·/)).toBeVisible();

    const existing=remoteRecords.workout;
    const update={...existing,body:{...existing.body,minutes:22},mutation:randomUUID()};
    expect((await first.rpc('record','POST',update)).status).toBe(200);
    const idempotent=await first.rpc('record','POST',update);
    expect(idempotent.data.revision).toBe(2);
    expect((await first.rpc('record','POST',{...update,mutation:randomUUID()})).status).toBe(409);
    await expect(second.page.getByText(/QA run · 22/)).toBeVisible();
    expect((await first.rpc('record','POST',{...update,revision:2,body:null,mutation:randomUUID()})).status).toBe(200);
    await expect(second.page.getByText(/QA run ·/)).toHaveCount(0);
    expect((await third.rpc('changes')).data.records.some(x=>x.id===existing.id)).toBe(false);
    expect((await third.rpc('record','POST',{...update,revision:2,body:null,mutation:randomUUID()})).status).toBe(409);
    const csrf=await third.context.request.post('/api/record',{headers:{origin:'https://unrelated.example'},data:update});
    expect(csrf.status()).toBe(403);
    const unauthorized=await browser.newContext({baseURL,ignoreHTTPSErrors:baseURL.startsWith('https:')&&!!process.env.HTTPS_PROXY});
    expect((await unauthorized.request.get('/api/changes')).status()).toBe(401);
    await unauthorized.close();

    await first.page.goto('/#settings');
    await first.page.getByRole('button',{name:'Enable offline storage'}).click();
    await expect(first.page.getByRole('button',{name:'Disable offline storage'})).toBeVisible();
    await first.page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    await expect.poll(()=>first.page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
    await first.page.goto('/#water');
    await first.context.setOffline(true);
    await first.page.getByRole('button',{name:'+500 ml'}).click();
    await expect(first.page.getByText('Offline',{exact:true})).toBeVisible();
    await first.page.goto('/?offline-check=1#water');
    await expect(first.page.getByRole('heading',{name:'Intake history'}).locator('..')).toContainText('500 ml');
    await first.context.setOffline(false);
    await expect.poll(async()=>{
      try{
        const response=await first.rpc('changes');
        return response.data.records?.some(row=>row.kind==='water'&&row.body?.ml===500);
      }catch{return false;}
    },{timeout:35000}).toBe(true);
    await second.page.bringToFront();
    await second.page.goto('/#water');
    await expect(target).toContainText('500 ml',{timeout:35000});
    await first.page.bringToFront();
    await first.page.getByRole('link',{name:'More',exact:true}).click();
    await first.page.getByRole('link',{name:'Recipes',exact:true}).click();
    await expect(first.page.getByRole('heading',{name:'Recipes',exact:true})).toBeVisible();
    await expect(first.page.getByRole('button',{name:'Recipe details'})).toHaveCount(101);
  } finally {
    for(const session of [second??first,third])await cleanup(session);
    for(const session of [first,second,third])await session?.context.close();
  }
});

test('old URLs redirect to modern calculators, planner and English/Nepali recipes',async({page})=>{
  await page.goto('/calculators');
  await expect(page).toHaveURL(/#calculators$/);
  await expect(page.getByRole('heading',{name:'Nutrition calculators',exact:true})).toBeVisible();
  await page.getByLabel('Age',{exact:true}).fill('35');
  await page.getByLabel('Weight (kg)').fill('70');
  await page.getByLabel('Height (cm)').fill('175');
  await page.getByRole('button',{name:'Calculate',exact:true}).click();
  const result=page.locator('#calculator-result');
  await expect(result).toContainText('22.9');
  for(const metric of ['BMR','TDEE','Calories','Protein','Carbs','Fat'])await expect(result).toContainText(metric);
  await page.goto('/planner');
  await expect(page).toHaveURL(/#diet$/);
  await expect(page.getByRole('heading',{name:'General wellness'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Mark as eaten'})).toHaveCount(5);
  await page.goto('/ne/recipes/aloo-bhanta');
  await expect(page).toHaveURL(/lang=ne#recipes\/aloo-bhanta$/);
  await expect(page.getByRole('heading',{name:'आलु भण्टा',exact:true})).toBeVisible();
  expect((await page.request.get('/legacy/planner/page.html')).status()).toBe(404);
  await page.goto('/#more');
  await expect(page.getByRole('link',{name:/Original|Legacy|Previous Version|Old Website/i})).toHaveCount(0);
  await page.getByRole('link',{name:'Privacy policy',exact:true}).click();
  await expect(page).toHaveURL(/#privacy$/);
});

test('planner immediately shows suggestions and keeps them available for incomplete and safety profiles',async({page,context})=>{
  await page.setViewportSize({width:375,height:812});
  await page.goto('/#diet');
  await expect(page.getByRole('heading',{name:'General wellness'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Mark as eaten'})).toHaveCount(5);
  await page.getByRole('button',{name:'Set up your profile'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Name',{exact:true}).fill('Planner QA');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:'Close'}).click();
  await expect(page.getByRole('button',{name:'Mark as eaten'})).toHaveCount(5);
  await page.getByRole('button',{name:'Set up your profile'}).click();
  await dialog.getByLabel('Name',{exact:true}).fill('Planner QA');
  await dialog.getByLabel('Age',{exact:true}).fill('17');
  await dialog.getByLabel('Height (cm)').fill('171');
  await dialog.getByLabel('Starting weight (kg)').fill('71');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Supported wellness'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Mark as eaten'})).toHaveCount(5);
  await page.getByRole('button',{name:'14 days',exact:true}).click();
  await dialog.getByRole('button',{name:'Generate plan'}).click();
  await expect(page.locator('.days button')).toHaveCount(14);
  await page.getByRole('button',{name:'Replace meal'}).first().click();
  await dialog.getByLabel('Portion (g)').fill('120');
  await dialog.getByRole('button',{name:'Save'}).click();
  await expect(page.locator('.meal-list .card').first()).toContainText('120 g');
  await page.getByRole('button',{name:'Generate grocery list'}).click();
  await expect(page.getByRole('heading',{name:'Grocery list',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Mark purchased'}).first()).toBeVisible();
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto('/?offline-unified=1#diet');
  await expect(page.getByRole('heading',{name:'Supported wellness'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Mark as eaten'})).toHaveCount(5);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('manual barcode, unknown product, diary totals and V2 grocery workflow',async({browser,baseURL})=>{
  const session=await device(browser,baseURL);
  try{
    await fillProfile(session.page,'QA Scanner');
    await session.page.route('**/api/product/**',route=>route.fulfill({status:404,json:{error:'not_found'}}));
    await session.page.goto('/#scanner');
    await session.page.getByLabel('Barcode number').fill('7777159482737');
    await session.page.getByRole('button',{name:'Look up product'}).click();
    await expect(session.page.getByRole('status').filter({hasText:'Product not found'})).toBeVisible();
    await session.page.getByRole('button',{name:'Enter product details'}).click();
    await session.page.getByLabel('Product name').fill('QA drink');
    await session.page.getByLabel('Measurement basis').selectOption('ml');
    await session.page.getByLabel('Calories (kcal)',{exact:true}).fill('50');
    await session.page.getByLabel('Protein (g)',{exact:true}).fill('2');
    await session.page.getByLabel('Serving size',{exact:true}).fill('250');
    await session.page.getByLabel('Servings consumed').fill('2');
    await session.page.getByLabel('Meal',{exact:true}).selectOption('lunch');
    await expect(session.page.locator('.barcode-table').getByRole('row').filter({hasText:'Calories (kcal)'})).toContainText('250');
    await session.page.getByRole('button',{name:'Add to Food Diary'}).click();
    await expect(session.page.getByRole('link',{name:'View Food Diary'})).toBeVisible();
    await session.page.getByRole('link',{name:'View Food Diary'}).click();
    await expect(session.page.getByText(/500 ml · Lunch · 250 kcal/)).toBeVisible();
    await expect(session.page.getByText(/missing nutrition values/)).toBeVisible();
    await session.page.getByRole('button',{name:'Edit',exact:true}).click();
    await session.page.getByRole('dialog').getByLabel('Food name').fill('QA drink edited');
    await session.page.getByRole('dialog').getByRole('button',{name:'Save'}).click();
    await expect(session.page.getByText('QA drink edited')).toBeVisible();
    await session.page.goto('/#scanner');
    await session.page.getByLabel('Barcode number').fill('7777159482737');
    await session.page.getByRole('button',{name:'Look up product'}).click();
    await expect(session.page.getByLabel('Product name')).toHaveValue('QA drink');
    await session.page.getByRole('button',{name:'Save to Favourites'}).click();
    await expect(session.page.getByText('Saved to favourites on this device.')).toBeVisible();
    await session.page.goto('/#diet');
    await session.page.getByRole('button',{name:'7 days',exact:true}).click();
    await session.page.getByRole('dialog').getByRole('button',{name:'Generate plan'}).click();
    await expect(session.page.getByRole('button',{name:'Mark as eaten'})).toHaveCount(3);
    await session.page.getByRole('button',{name:'Mark as eaten'}).first().click();
    await session.page.goto('/#diary');
    await expect(session.page.getByRole('button',{name:'Copy',exact:true})).toHaveCount(2);
    await session.page.goto('/#grocery');
    await session.page.getByRole('button',{name:'7 days',exact:true}).click();
    await expect(session.page.getByText('Grocery list updated.',{exact:true})).toBeVisible();
    await expect(session.page.getByRole('button',{name:'Mark purchased'}).first()).toBeVisible();
    await session.page.goto('/#diary');
    const scanned=session.page.locator('article').filter({hasText:'QA drink edited'});
    await scanned.getByRole('button',{name:'Delete'}).click();
    await session.page.getByRole('dialog').getByRole('button',{name:'Delete'}).click();
    await expect(scanned).toHaveCount(0);

  } finally {
    await cleanup(session);
    await session.context.close();
  }
});

test('personalised dashboard hierarchy, every quick action, and viewport captures',async({browser,baseURL})=>{
  const session=await device(browser,baseURL);
  const {page,rpc}=session;
  const screenshots=process.env.NN_SCREENSHOTS;
  const section=name=>page.getByRole('region',{name,exact:true});
  const dialog=page.getByRole('dialog');
  const close=()=>dialog.getByRole('button',{name:'Close',exact:true}).click();
  try{
    await register(session,'Asha Sharma');
    await expect(section('Today’s diet plan')).toContainText('No meals scheduled yet');
    await expect(section('Weight journey')).toContainText('Log at least two records');
    const profile=(await rpc('changes')).data.records.find(record=>record.id==='profile');
    const date=await page.evaluate(timeZone=>new Intl.DateTimeFormat('en-CA',{
      timeZone,year:'numeric',month:'2-digit',day:'2-digit'
    }).format(new Date()),profile.body.timezone);
    const daysAgo=days=>new Date(Date.parse(date+'T12:00:00Z')-86400000*days).toISOString().slice(0,10);
    const write=async(kind,id,body,revision=0)=>{
      expect((await rpc('record','POST',{id,kind,body,revision,mutation:randomUUID()})).status).toBe(200);
    };
    await write('profile','profile',{...profile.body,goal:'lose',target:65,waterGoal:2000,stepGoal:8000},profile.revision);
    for(const [index,kg] of [70.8,71.1,70.2,70.5,69.1,68.4].entries()){
      await write('weight','review-weight-'+index,{date:daysAgo(5-index),kg});
    }
    await write('water','review-water',{date,ml:1250});
    await write('activity','review-steps',{date,name:'Walk',steps:4680,minutes:38});
    await write('meal','review-meal',{date,name:'Dal bhat and vegetables',grams:450,calories:945,protein:54,carbs:120,fat:27,fibre:19});
    await write('plan','plan-'+date,{date,meals:[
      {slot:'breakfast',time:'08:00',food:'aloo-paratha',grams:170},
      {slot:'lunch',time:'12:30',food:'aloo-bhanta',grams:230},
      {slot:'dinner',time:'18:30',food:'dal-bhat-tarkari',grams:320}
    ]});
    await page.reload();
    await expect(section('Weight journey')).toContainText('68.4 kg');
    await expect(section('Water')).toContainText('1,250 ml');
    await expect(section('Steps')).toContainText('4,680');
    await expect(section('Daily nutrition')).toContainText('945');
    await expect(section('Today’s diet plan')).toContainText('3 meals scheduled');
    await expect(section('Today’s workout')).toContainText('Beginner');
    await expect(page.locator('.wellness-dashboard h2')).toHaveText([
      'Weight journey','Water','Steps','Daily nutrition','Today’s diet plan','Today’s workout','Quick actions'
    ]);
    for(const [width,height] of [[375,667],[390,844],[402,874],[440,956],[1440,1000]]){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>scrollTo(0,0));
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      const water=await section('Water').boundingBox();
      const steps=await section('Steps').boundingBox();
      expect(Math.abs(water.width-steps.width)).toBeLessThan(1);
      expect(Math.abs(water.y-steps.y)).toBeLessThan(1);
      const nav=await page.getByRole('navigation').boundingBox();
      expect(Math.abs(nav.y+nav.height-height)).toBeLessThan(2);
      if(screenshots){
        await page.locator('.feature-card img').evaluateAll(images=>Promise.all(images.map(image=>image.decode())));
        await page.screenshot({path:`${screenshots}/home-${width}x${height}.png`,animations:'disabled'});
        if(width===390){
          const overviewHeight=await page.evaluate(()=>document.documentElement.scrollHeight);
          await page.setViewportSize({width,height:overviewHeight});
          await page.screenshot({path:`${screenshots}/home-overview.png`,animations:'disabled'});
          await page.setViewportSize({width,height});
          await page.goto('/#diet');
          await expect(page.getByRole('heading',{name:'Diet Plan',exact:true})).toBeVisible();
          await page.screenshot({path:`${screenshots}/diet-390x844.png`,animations:'disabled'});
          await page.goto('/#home');
        }
      }
    }
    await page.setViewportSize({width:390,height:844});
    const firstPoint=page.locator('[data-chart-point]').first();
    await firstPoint.focus();
    await expect(page.locator('.weight-history figcaption')).toHaveText(await firstPoint.getAttribute('aria-label'));
    await page.getByRole('button',{name:'Notifications',exact:true}).click();
    await expect(dialog).toContainText('You’re all caught up');
    await close();
    await page.getByRole('button',{name:'Profile',exact:true}).click();
    await expect(dialog.getByLabel('Name',{exact:true})).toHaveValue('Asha Sharma');
    await close();
    await section('Weight journey').getByRole('button',{name:'Log weight'}).click();
    await dialog.getByLabel('Weight (kg)',{exact:true}).fill('68');
    await dialog.getByRole('button',{name:'Save'}).click();
    await expect(section('Weight journey')).toContainText('68 kg');
    await section('Water').getByRole('button',{name:'+ 250 ml'}).click();
    await expect(section('Water')).toContainText('1,500 ml');
    await section('Steps').getByRole('button',{name:'+ Add steps'}).click();
    await dialog.getByLabel('Steps',{exact:true}).fill('320');
    await dialog.getByRole('button',{name:'Save'}).click();
    await expect(section('Steps')).toContainText('5,000');
    for(const name of ['Daily nutrition','Quick actions']){
      await section(name).getByRole('button',{name:'Log food',exact:true}).click();
      await expect(dialog).toBeVisible();
      await close();
    }
    await section('Today’s diet plan').getByRole('link',{name:'View diet plan'}).click();
    await expect(page.getByRole('heading',{name:'Diet Plan',exact:true})).toBeVisible();
    await page.goto('/#home');
    await section('Today’s workout').getByRole('button',{name:'Start workout'}).click();
    await dialog.getByRole('button',{name:'Complete workout'}).click();
    await expect(section('Today’s workout')).toContainText('Completed');
    await section('Today’s workout').getByRole('button',{name:'View workout'}).click();
    await expect(dialog).toContainText('Workout completed today');
    await close();
    const shortcuts=section('Quick actions');
    await shortcuts.getByRole('button',{name:'Add water',exact:true}).click();
    await dialog.getByLabel('Volume (ml)').fill('100');
    await dialog.getByRole('button',{name:'Save'}).click();
    await expect(section('Water')).toContainText('1,600 ml');
    await shortcuts.getByRole('button',{name:'Log weight',exact:true}).click();
    await expect(dialog.getByLabel('Weight (kg)',{exact:true})).toBeVisible();
    await close();
    await shortcuts.locator('summary').click();
    await shortcuts.getByRole('button',{name:'I took a movement break'}).click();
    await expect.poll(async()=> (await rpc('changes')).data.records.some(record=>record.kind==='habit'&&record.body?.done)).toBe(true);
    await expect.poll(async()=> (await rpc('changes')).data.records.some(record=>record.kind==='activity'&&record.body?.steps===320)).toBe(true);
    await shortcuts.getByRole('link',{name:'Barcode Scanner'}).click();
    await expect(page.getByRole('heading',{name:'Barcode Scanner',exact:true})).toBeVisible();
    await page.goto('/#home');
    await shortcuts.getByRole('link',{name:'Grocery list'}).click();
    await expect(page.getByRole('heading',{name:'Grocery list',exact:true})).toBeVisible();
    for(const tab of ['Diet Plan','Fitness','Progress','More','Home']){
      await page.getByRole('navigation').getByRole('link',{name:tab,exact:true}).click();
      await expect(page.getByRole('navigation').getByRole('link',{name:tab,exact:true})).toHaveAttribute('aria-current','page');
    }
    await page.getByRole('button',{name:'Change colour theme'}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await page.getByRole('button',{name:'नेपाली',exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('lang','ne');
  }finally{
    await cleanup(session);
    await session.context.close();
  }
});

test('anonymous dashboard, local records, offline replay and validated backup restore',async({browser,baseURL})=>{
  const options={baseURL,ignoreHTTPSErrors:baseURL.startsWith('https:')&&!!process.env.HTTPS_PROXY,viewport:{width:390,height:844},isMobile:true,hasTouch:true};
  const context=await browser.newContext(options);
  const page=await context.newPage();
  const apiRequests=[];
  const errors=[];
  page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/'))apiRequests.push(request.url());});
  page.on('pageerror',error=>errors.push(error.message));
  const modal=page.getByRole('dialog');
  try{
    await page.goto('/');
    const setup=page.getByRole('button',{name:'Set up your profile'});
    await expect(setup).toBeVisible();
    await expect(page.getByRole('heading',{name:'Daily nutrition',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:/Sign in|Create account/})).toHaveCount(0);
    await fillProfile(page,'Local Wellness');
    await page.getByRole('region',{name:'Water',exact:true}).getByRole('button',{name:'+ 250 ml'}).click();
    await expect(page.getByRole('region',{name:'Water',exact:true})).toContainText('250 ml');
    await page.getByRole('region',{name:'Steps',exact:true}).getByRole('button',{name:'+ Add steps'}).click();
    await modal.getByLabel('Steps',{exact:true}).fill('1500');
    await modal.getByRole('button',{name:'Save'}).click();
    await expect(page.getByRole('region',{name:'Steps',exact:true})).toContainText('1,500');
    await page.getByRole('region',{name:'Weight journey',exact:true}).getByRole('button',{name:'Log weight'}).click();
    await modal.getByLabel('Weight (kg)',{exact:true}).fill('69');
    await modal.getByRole('button',{name:'Save'}).click();
    await expect(page.getByRole('region',{name:'Weight journey',exact:true})).toContainText('69 kg');
    await page.getByRole('button',{name:'Start workout'}).click();
    await modal.getByRole('button',{name:'Complete workout'}).click();
    await expect(page.getByRole('region',{name:'Today’s workout'})).toContainText('Completed');
    await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
    await context.setOffline(true);
    await page.goto('/?local-offline-check=1#water');
    await page.getByRole('button',{name:'+500 ml',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Intake history'}).locator('..')).toContainText('500 ml');
    await page.goto('/?local-offline-check=2#home');
    await expect(page.getByRole('heading',{name:/Local Wellness/})).toBeVisible();
    await expect(page.getByRole('region',{name:'Water',exact:true})).toContainText('750 ml');
    await context.setOffline(false);
    await page.goto('/#settings');
    await page.getByRole('button',{name:'Edit profile'}).click();
    await modal.getByLabel('Name',{exact:true}).fill('Local Wellness Updated');
    await modal.getByRole('button',{name:'Save'}).click();
    await expect(modal).not.toBeVisible();
    const downloadEvent=page.waitForEvent('download');
    await page.getByRole('button',{name:'Export local backup'}).click();
    const backup=await (await downloadEvent).path();
    const restored=await browser.newContext(options);
    try{
      const restorePage=await restored.newPage();
      await restorePage.goto('/#settings');
      await restorePage.getByRole('button',{name:'Import local backup'}).click();
      await restorePage.locator('input[type=file]').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')});
      await restorePage.getByRole('button',{name:'Replace local records'}).click();
      await expect(restorePage.getByRole('alert')).toContainText('valid NutriNepal local backup');
      await restorePage.locator('input[type=file]').setInputFiles(backup);
      await restorePage.getByRole('button',{name:'Replace local records'}).click();
      await expect(restorePage.getByRole('dialog')).not.toBeVisible();
      await restorePage.goto('/#home');
      await expect(restorePage.getByRole('heading',{name:/Local Wellness Updated/})).toBeVisible();
      await expect(restorePage.getByRole('region',{name:'Water',exact:true})).toContainText('750 ml');
    }finally{await restored.close();}
    await page.goto('/#care');
    await expect(page.getByText('Consultations are unavailable in device-only mode.')).toBeVisible();
    expect(apiRequests).toEqual([]);
    expect(errors).toEqual([]);
  }finally{await context.close();}
});

const knownBarcode='3017620422003';
const knownProduct={
  barcode:knownBarcode,source:'openfoodfacts',name:'Nutella fixture',brand:'Ferrero',unit:'g',
  serving:{amount:15,unit:'g',label:'15 g'},per100:{calories:539,protein:6.3,carbs:57.5,sugar:56.3,fat:30.9,saturatedFat:10.6,fibre:null,sodium:null,salt:0.107},
  allergens:['en:milk'],ingredients:'Sugar, hazelnuts, milk',markets:[]
};

function barcodeBits(code){
  const odd=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const even=['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
  const parity=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'][Number(code[0])];
  const left=Array.from(code.slice(1,7),(digit,i)=>(parity[i]==='L'?odd:even)[digit]).join('');
  const right=Array.from(code.slice(7),digit=>odd[digit].replace(/[01]/g,bit=>bit==='1'?'0':'1')).join('');
  return '00000000000000000000'+'101'+left+'01010'+right+'101'+'00000000000000000000';
}

function barcodeFixture({bits,mode}){
  const canvas=document.createElement('canvas');
  canvas.width=bits.length*5;
  canvas.height=260;
  const context=canvas.getContext('2d');
  context.fillStyle='white';
  context.fillRect(0,0,canvas.width,canvas.height);
  context.fillStyle='black';
  [...bits].forEach((bit,index)=>{if(bit==='1')context.fillRect(index*5,50,5,160);});
  if(mode==='png')return canvas.toDataURL().split(',')[1];
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
    const stream=canvas.captureStream(15);
    window.testTrack=stream.getVideoTracks()[0];
    if(mode==='blank'){
      window.testTrack.getCapabilities=()=>({torch:true});
      window.testTrack.applyConstraints=async options=>{window.testTorch=options.advanced[0].torch;};
    }
    window.testRedraw=setInterval(()=>context.fillRect(0,0,1,1),70);
    return stream;
  }});
}

test('ZXing decodes real retail barcode artwork from a photo and live video, then stops the stream',async({page})=>{
  let lookups=0;
  await page.route('**/api/product/**',route=>{
    expect(route.request().url()).toContain(knownBarcode);
    lookups++;
    return route.fulfill({json:{product:knownProduct}});
  });
  await page.goto('/#scanner');
  await expect(page.getByRole('heading',{name:'Barcode Scanner',exact:true})).toBeVisible();
  const png=await page.evaluate(barcodeFixture,{bits:barcodeBits(knownBarcode),mode:'png'});
  await page.getByLabel('Barcode photo').setInputFiles({name:'ean13.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.getByRole('button',{name:'Decode photo'}).click();
  await expect(page.getByLabel('Product name')).toHaveValue('Nutella fixture');
  expect(lookups).toBe(1);

  await page.evaluate(barcodeFixture,{bits:barcodeBits(knownBarcode),mode:'camera'});
  await page.getByRole('button',{name:'Start rear camera'}).click();
  await expect.poll(()=>page.evaluate(()=>window.testTrack?.readyState),{timeout:12000}).toBe('ended');
  await expect(page.getByLabel('Product name')).toHaveValue('Nutella fixture');
  expect(lookups).toBe(1);
  await page.evaluate(()=>{clearInterval(window.testRedraw);});
  await page.evaluate(barcodeFixture,{bits:'0'.repeat(135),mode:'blank'});
  await page.getByRole('button',{name:'Start rear camera'}).click();
  await expect(page.getByRole('button',{name:'Flashlight'})).toBeVisible();
  await page.getByRole('button',{name:'Flashlight'}).click();
  await expect.poll(()=>page.evaluate(()=>window.testTorch)).toBe(true);
  await page.getByRole('navigation').getByRole('link',{name:'Home',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.testTrack?.readyState)).toBe('ended');
  await page.evaluate(()=>{clearInterval(window.testRedraw);});
});

test('scanner handles permissions, duplicate lookup, network failure and offline cache',async({page,context})=>{
  let lookups=0;
  await page.route('**/api/product/**',route=>{
    lookups++;
    return route.request().url().endsWith(knownBarcode)?route.fulfill({json:{product:knownProduct}}):route.abort();
  });
  await page.goto('/#scanner');
  await expect(page.getByRole('heading',{name:'Barcode Scanner',exact:true})).toBeVisible();
  await page.evaluate(()=>{
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{throw new DOMException('Denied','NotAllowedError');}});
  });
  await page.getByRole('button',{name:'Start rear camera'}).click();
  await expect(page.locator('#barcode-status')).toContainText('permission was denied');
  const input=page.getByLabel('Barcode number'),button=page.getByRole('button',{name:'Look up product'});
  await input.fill(knownBarcode);
  await button.click();
  await expect(page.getByLabel('Product name')).toHaveValue('Nutella fixture');
  await button.click();
  expect(lookups).toBe(1);
  await input.fill('7777159482737');
  await button.click();
  await expect(page.getByRole('button',{name:'Retry lookup'})).toBeVisible();
  await expect(page.locator('#barcode-status')).toContainText('Could not reach');
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto('/?offline-barcode=1#scanner');
  await input.fill(knownBarcode);
  await button.click();
  await expect(page.getByLabel('Product name')).toHaveValue('Nutella fixture');
  await expect(page.locator('#barcode-status')).toContainText('Cached product');
  expect(lookups).toBe(2);
  await input.fill('7777159482737');
  await button.click();
  await expect(page.locator('#barcode-status')).toContainText('not cached');
  await expect(page.getByRole('button',{name:'Enter product details'})).toBeVisible();
});
