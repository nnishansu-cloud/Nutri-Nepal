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
async function register(device,name){
  await device.page.getByRole('button',{name:'Create account',exact:true}).click();
  await device.page.getByLabel('Account email').fill('qa-'+randomUUID()+'@example.test');
  await device.page.getByRole('button',{name:'Continue with passkey'}).click();
  await expect(device.page.getByRole('button',{name:'Set up your profile'})).toBeVisible();
  await device.page.getByRole('button',{name:'Set up your profile'}).click();
  await device.page.getByLabel('Name',{exact:true}).fill(name);
  await device.page.getByLabel('Age',{exact:true}).fill('34');
  await device.page.getByLabel('Height (cm)').fill('171');
  await device.page.getByLabel('Starting weight (kg)').fill('71');
  await device.page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(device.page.getByRole('heading',{name:new RegExp(name)})).toBeVisible();
  await expect.poll(async()=> (await device.rpc('changes')).data.records?.some(x=>x.id==='profile')).toBeTruthy();
}
async function signin(device){
  await device.page.getByRole('button',{name:'Sign in',exact:true}).click();
  await device.page.getByRole('button',{name:'Continue with passkey'}).click();
  await expect(device.page.getByRole('heading',{name:/QA Wellness/})).toBeVisible();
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
    for(const session of [first,third])await cleanup(session);
    for(const session of [first,second,third])await session?.context.close();
  }
});

test('published calculator, planner and Nepali recipe remain available',async({page})=>{
  await page.goto('/calculators');
  await expect(page.getByRole('heading',{name:'Calculators',exact:true})).toBeVisible();
  const bmi=page.locator('form.body-form').first();
  await bmi.locator('input[name=weight]').fill('70');
  await bmi.locator('input[name=height]').fill('175');
  await bmi.getByRole('button',{name:'Calculate'}).click();
  await expect(page.getByText(/22\.9/).first()).toBeVisible();
  await page.goto('/planner');
  await expect(page.getByRole('heading',{name:'Meal planner',exact:true})).toBeVisible();
  const planner=page.locator('form.planner-form');
  await expect(planner).not.toHaveAttribute('inert');
  await planner.locator('input[name=planName]').fill('QA original plan');
  await planner.locator('input[name=date]').fill('2026-12-13');
  await planner.getByRole('button',{name:'Generate meal plan'}).click();
  await expect(page.getByText('QA original plan',{exact:true}).first()).toBeVisible();
  await page.goto('/ne/recipes/aloo-bhanta');
  await expect(page.getByRole('heading',{name:'आलु भण्टा',exact:true})).toBeVisible();
});

test('local OCR saves reviewed values and V2 plans generate meal logs and groceries',async({browser,baseURL})=>{
  const session=await device(browser,baseURL);
  try{
    await register(session,'QA Scanner');
    await session.page.goto('/#scanner');
    const image=await session.page.evaluate(()=>{
      const canvas=document.createElement('canvas');canvas.width=900;canvas.height=500;
      const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,900,500);
      context.fillStyle='#111';context.font='bold 40px sans-serif';
      ['NUTRITION INFORMATION','Average quantity per 100 g','Energy 210 kcal','Protein 12 g','Total Fat 6 g','Carbohydrate 26 g','Fibre 4 g'].forEach((line,index)=>context.fillText(line,30,(index+1)*64));
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await session.page.locator('input[type=file]').setInputFiles({name:'nutrition-label.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
    await session.page.getByRole('button',{name:'Read label'}).click();
    const dialog=session.page.getByRole('dialog');
    await expect(dialog.getByLabel('Protein',{exact:true})).toHaveValue('12',{timeout:35000});
    await expect(dialog.getByLabel('kcal',{exact:true})).toHaveValue('210');
    await dialog.getByLabel('Food name').fill('QA Food');
    await dialog.getByRole('button',{name:'Save'}).click();
    await expect.poll(async()=> (await session.rpc('changes')).data.records?.some(record=>record.body?.name==='QA Food')).toBeTruthy();
    await session.page.goto('/#diet');
    await session.page.getByRole('button',{name:'7 days',exact:true}).click();
    await session.page.getByRole('dialog').getByRole('button',{name:'Generate plan'}).click();
    await expect(session.page.getByRole('button',{name:'Mark as eaten'})).toHaveCount(3);
    await session.page.getByRole('button',{name:'Mark as eaten'}).first().click();
    await session.page.goto('/#diary');
    await expect(session.page.getByRole('button',{name:'Copy',exact:true})).toHaveCount(1);
    await session.page.goto('/#grocery');
    await session.page.getByRole('button',{name:'7 days',exact:true}).click();
    await expect(session.page.getByRole('button',{name:'Mark purchased'}).first()).toBeVisible();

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
    await shortcuts.getByRole('link',{name:'Scan label'}).click();
    await expect(page.getByRole('heading',{name:'Food scanner',exact:true})).toBeVisible();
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
