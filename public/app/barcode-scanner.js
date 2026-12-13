import {barcodeKey, barcodeNumber, calculatePortion, mealTypes, metricKeys, validProduct} from './barcode-data.js';
import {cachedProduct,cacheProduct} from './product-cache.js';

const emptyNutrition=()=>Object.fromEntries(metricKeys.map(key=>[key,null]));
const displayNumber=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});

export function scannerMarkup(tr){
  return `<h1>${tr('Barcode Scanner','बारकोड स्क्यानर')}</h1>
  <section class="card scan-card" id="barcode-scanner">
    <div class="scan-preview">
      <video playsinline muted autoplay aria-label="${tr('Camera preview','क्यामेरा दृश्य')}"></video>
      <div class="scan-frame" aria-hidden="true"><span></span></div>
      <p>${tr('Align the barcode inside the frame','बारकोड फ्रेमभित्र राख्नुहोस्')}</p>
    </div>
    <div class="actions">
      <button type="button" data-scan="start">${tr('Start rear camera','पछाडिको क्यामेरा खोल्नुहोस्')}</button>
      <button type="button" class="quiet" data-scan="stop" hidden>${tr('Stop camera','क्यामेरा बन्द गर्नुहोस्')}</button>
      <button type="button" class="quiet" data-scan="torch" aria-pressed="false" hidden>${tr('Flashlight','बत्ती')}</button>
      <button type="button" class="quiet" data-scan="again" hidden>${tr('Scan again','फेरि स्क्यान')}</button>
    </div>
    <form id="barcode-photo-form">
      <label>${tr('Barcode photo','बारकोड फोटो')} <input type="file" name="image" accept="image/*"></label>
      <button type="submit" class="quiet">${tr('Decode photo','फोटो स्क्यान')}</button>
    </form>
    <form id="barcode-number-form">
      <label>${tr('Barcode number','बारकोड नम्बर')} <input name="barcode" inputmode="numeric" required maxlength="24" autocomplete="off"></label>
      <button type="submit">${tr('Look up product','उत्पादन खोज्नुहोस्')}</button>
    </form>
    <p id="barcode-status" role="status" aria-live="polite"></p>
    <div id="barcode-result"></div>
    <p class="muted">${tr('Product data','उत्पादन डेटा')} · <a href="https://world.openfoodfacts.org/" target="_blank" rel="noopener noreferrer">Open Food Facts</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">ODbL</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 3.0 ${tr('images','तस्बिर')}</a></p>
  </section>`;
}

export function mountScanner(root,{tr,escape,localStore,saveMeal,today,notify}){
  if(!root)return ()=>{};
  const video=root.querySelector('video');
  const preview=root.querySelector('.scan-preview');
  const status=root.querySelector('#barcode-status');
  const result=root.querySelector('#barcode-result');
  const numberInput=root.querySelector('[name=barcode]');
  const stopButton=root.querySelector('[data-scan=stop]');
  const torch=root.querySelector('[data-scan=torch]');
  const again=root.querySelector('[data-scan=again]');
  const start=root.querySelector('[data-scan=start]');
  let active=true,cameraVersion=0,processVersion=0,timer,stream,request,currentKey,product;
  const say=(en,ne)=>{status.textContent=tr(en,ne);};
  const labels={
    calories:tr('Calories (kcal)','क्यालोरी (kcal)'),protein:tr('Protein (g)','प्रोटिन (g)'),
    carbs:tr('Carbohydrates (g)','कार्बोहाइड्रेट (g)'),sugar:tr('Sugar (g)','चिनी (g)'),
    fat:tr('Fat (g)','बोसो (g)'),saturatedFat:tr('Saturated fat (g)','संतृप्त बोसो (g)'),
    fibre:tr('Fibre (g)','फाइबर (g)'),sodium:tr('Sodium (mg)','सोडियम (mg)'),salt:tr('Salt (g)','नुन (g)')
  };
  const meals={
    breakfast:tr('Breakfast','बिहानको खाजा'),lunch:tr('Lunch','दिउँसोको खाना'),
    snack:tr('Snack','खाजा'),dinner:tr('Dinner','बेलुकाको खाना')
  };
  const asDisplay=(key,value)=>value===null||value===undefined?'—':displayNumber.format(key==='sodium'?value*1000:value);

  function stop(){
    cameraVersion++;
    clearTimeout(timer);
    stream?.getTracks().forEach(track=>track.stop());
    stream=undefined;
    video.pause();
    video.srcObject=null;
    preview.classList.remove('is-live');
    torch.hidden=true;
    stopButton.hidden=true;
    torch.setAttribute('aria-pressed','false');
    start.disabled=false;
  }

  function reset(){
    stop();
    processVersion++;
    request?.abort();
    currentKey=undefined;
    product=undefined;
    result.innerHTML='';
    again.hidden=true;
    status.textContent='';
    numberInput.value='';
  }

  function showManual(code,reason){
    const text={
      missing:tr('Product not found. Enter the values printed on your package.','उत्पादन भेटिएन। प्याकेटमा भएका मान लेख्नुहोस्।'),
      offline:tr('This barcode is not cached. Enter it manually or retry when connected.','यो बारकोड सुरक्षित छैन। आफैँ लेख्नुहोस् वा इन्टरनेटमा फेरि खोज्नुहोस्।'),
      limited:tr('Product lookup is temporarily limited. Try later or enter the label values.','खोज अस्थायी रूपमा सीमित छ। पछि प्रयास गर्नुहोस् वा मान लेख्नुहोस्।'),
      network:tr('Could not reach Open Food Facts. Retry or enter the label values.','Open Food Facts उपलब्ध भएन। फेरि प्रयास गर्नुहोस् वा मान लेख्नुहोस्।')
    }[reason];
    status.textContent=text;
    result.innerHTML=`<div class="card"><p>${escape(code)}</p><div class="actions">
      <button data-scan="custom">${tr('Enter product details','उत्पादन विवरण लेख्नुहोस्')}</button>
      ${reason==='missing'?'<a href="https://world.openfoodfacts.org/product/'+encodeURIComponent(code)+'" target="_blank" rel="noopener noreferrer">'+tr('Contribute to Open Food Facts','Open Food Facts मा थप्नुहोस्')+'</a>':
        '<button class="quiet" data-scan="retry">'+tr('Retry lookup','फेरि खोज्नुहोस्')+'</button>'}
    </div></div>`;
  }

  function showProduct(found){
    product=found;
    const serving=found.serving?.unit===found.unit&&found.serving.amount>0?found.serving.amount:100;
    const options=mealTypes.map(key=>`<option value="${key}">${meals[key]}</option>`).join('');
    const image=typeof found.image==='string'&&found.image.startsWith('https://images.openfoodfacts.org/')
      ?`<img class="barcode-product-photo" src="${escape(found.image)}" alt="" referrerpolicy="no-referrer">`:'';
    const fields=metricKeys.map(key=>`<label>${labels[key]}<input name="metric-${key}" type="number" inputmode="decimal" min="0" max="100000" step="any" value="${escape(asInput(key,found.per100[key]))}"></label>`).join('');
    result.innerHTML=`<article class="card barcode-result">
      ${image}<h2>${escape(found.name||tr('Product details','उत्पादन विवरण'))}</h2>
      <p>${escape(found.brand)} ${found.brand?' · ':''}${escape(found.barcode)}${found.markets?.length?' · '+escape(found.markets.join(', ')):''}</p>
      ${found.serving?.label?`<p class="muted">${tr('Label serving','लेबलको मात्रा')}: ${escape(found.serving.label)}</p>`:''}
      ${found.serving?.amount>0?'':`<p class="muted">${tr('No declared serving amount. The editable portion starts at 100','सर्भिङको मात्रा दिइएको छैन। सुरुआती मात्रा १००')} ${escape(found.unit)}.</p>`}
      <form id="barcode-product-form">
        <div class="form-grid barcode-fields">
          <label>${tr('Product name','उत्पादन नाम')}<input name="name" required maxlength="100" value="${escape(found.name)}"></label>
          <label>${tr('Measurement basis','मापन आधार')}<select name="unit" aria-label="${tr('Measurement basis','मापन आधार')}"><option value="g" ${found.unit==='g'?'selected':''}>g</option><option value="ml" ${found.unit==='ml'?'selected':''}>ml</option></select></label>
          <label>${tr('Serving size','सर्भिङ मात्रा')}<input type="number" name="serving" min="0.1" max="3000" step="any" required value="${escape(serving)}"></label>
          <label>${tr('Servings consumed','खाएको सर्भिङ')}<input type="number" name="quantity" min="0.01" max="100" step="any" required value="1"></label>
          <label>${tr('Meal','खाना')}<select name="meal" aria-label="${tr('Meal','खाना')}">${options}</select></label>
          <label>${tr('Date','मिति')}<input name="date" type="date" required value="${today()}"></label>
        </div>
        <details class="card" open><summary>${tr('Review nutrition per 100','प्रति १०० पोषण जाँच')} <span data-basis></span></summary>
          <p class="muted">${tr('Check the measurement and serving size against the label. Leave missing values blank.','लेबलसँग मापन र मात्रा जाँच गर्नुहोस्। नभएका मान खाली राख्नुहोस्।')}</p>
          <div class="form-grid barcode-fields">${fields}</div>
        </details>
        <div id="barcode-totals" aria-live="polite"></div>
        ${found.ingredients?`<details><summary>${tr('Ingredients','सामग्री')}</summary><p>${escape(found.ingredients)}</p></details>`:''}
        <p class="muted">${tr('Allergen information','एलर्जी जानकारी')} · ${found.allergens?.length?escape(found.allergens.join(', ')):tr('Unavailable. Check the package.','उपलब्ध छैन। प्याकेट जाँच गर्नुहोस्।')}</p>
        ${found.source==='openfoodfacts'?`<a href="https://world.openfoodfacts.org/product/${encodeURIComponent(found.barcode)}" target="_blank" rel="noopener noreferrer">Open Food Facts · ${tr('View source product','स्रोत उत्पादन हेर्नुहोस्')}</a>`:''}
        <div class="actions">
          <button type="submit" value="diary">${tr('Add to Food Diary','खानाको डायरीमा थप्नुहोस्')}</button>
          <button type="submit" class="quiet" value="favorite">${tr('Save to Favourites','मनपर्नेमा राख्नुहोस्')}</button>
          ${found.source==='custom'?'<button type="submit" class="quiet" value="custom">'+tr('Save custom product','उत्पादन सुरक्षित गर्नुहोस्')+'</button>':''}
        </div>
      </form>
    </article>`;
    result.querySelector('img')?.addEventListener('error',event=>{event.target.hidden=true;},{once:true});
    refreshTotals();
    result.scrollIntoView({block:'start'});
  }

  function asInput(key,value){
    return value===null||value===undefined?'':String(key==='sodium'?Math.round(value*1e7)/1e4:value);
  }

  function readForm(form){
    const fields=new FormData(form);
    const per100=Object.fromEntries(metricKeys.map(key=>{
      const entry=fields.get('metric-'+key);
      return [key,entry===''?null:Number(entry)/(key==='sodium'?1000:1)];
    }));
    return {name:fields.get('name').trim(),unit:fields.get('unit'),serving:+fields.get('serving'),quantity:+fields.get('quantity'),
      date:fields.get('date'),meal:fields.get('meal'),per100};
  }

  function refreshTotals(){
    const form=root.querySelector('#barcode-product-form');
    if(!form)return;
    const data=readForm(form);
    const one=calculatePortion(data.per100,data.serving,1);
    const consumed=calculatePortion(data.per100,data.serving,data.quantity);
    form.querySelector('[data-basis]').textContent=data.unit;
    const rows=metricKeys.map(key=>`<tr><th scope="row">${labels[key]}</th><td>${asDisplay(key,data.per100[key])}</td><td>${asDisplay(key,one?.[key])}</td><td>${asDisplay(key,consumed?.[key])}</td></tr>`).join('');
    form.querySelector('#barcode-totals').innerHTML=`<table class="barcode-table"><thead><tr><th>${tr('Nutrition','पोषण')}</th><th>100 ${escape(data.unit)}</th><th>${tr('Serving','सर्भिङ')}</th><th>${tr('Consumed','खाएको')}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  async function lookup(value,format='',force=false){
    const code=barcodeNumber(value,format);
    if(!code){say('Enter a valid retail barcode number.','सही खुद्रा बारकोड नम्बर लेख्नुहोस्।');return;}
    const key=barcodeKey(code);
    if(!force&&key===currentKey)return;
    stop();
    request?.abort();
    request=new AbortController();
    const signal=request.signal;
    const version=++processVersion;
    const current=()=>active&&version===processVersion;
    currentKey=key;
    numberInput.value=code;
    again.hidden=false;
    result.innerHTML='';
    say('Looking up product…','उत्पादन खोजिँदैछ…');
    const local=localStore.get('barcode-'+key)?.body;
    if(local){showProduct(local);say('Saved on this device.','यो उपकरणमा सुरक्षित।');return;}
    const saved=await cachedProduct(code);
    if(!current())return;
    if(saved&&(!navigator.onLine||Date.now()-saved.at<30*86400000)){
      showProduct(saved.product);say('Cached product. Check the package for changes.','सुरक्षित उत्पादन। परिवर्तनका लागि प्याकेट जाँच गर्नुहोस्।');return;
    }
    if(!navigator.onLine){showManual(code,'offline');return;}
    const timeout=setTimeout(()=>request?.signal===signal&&request.abort(),10000);
    try{
      const response=await fetch('/api/product/'+code,{signal,credentials:'omit'});
      if(!current())return;
      if(response.status===404){showManual(code,'missing');return;}
      if(response.status===429){showManual(code,'limited');return;}
      if(!response.ok)throw Error('Lookup unavailable');
      const {product:found}=await response.json();
      if(!current())return;
      await cacheProduct(found);
      if(current()){showProduct(found);say('Check the label before saving.','सुरक्षित गर्नुअघि लेबल जाँच गर्नुहोस्।');}
    }catch{
      if(!current())return;
      if(saved){showProduct(saved.product);say('Using a saved copy while lookup is unavailable.','खोज उपलब्ध नभएकाले सुरक्षित प्रतिलिपि प्रयोग हुँदैछ।');}
      else showManual(code,navigator.onLine?'network':'offline');
    }finally{clearTimeout(timeout);}
  }

  async function startCamera(){
    reset();
    if(!navigator.mediaDevices?.getUserMedia){say('Camera access needs a supported browser and HTTPS. Use a photo or barcode number.','क्यामेराका लागि समर्थित ब्राउजर र HTTPS चाहिन्छ। फोटो वा नम्बर प्रयोग गर्नुहोस्।');return;}
    const version=++cameraVersion;
    start.disabled=true;
    stopButton.hidden=false;
    say('Requesting rear camera…','पछाडिको क्यामेरा खुल्दैछ…');
    try{
      const incoming=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
      if(!active||version!==cameraVersion){incoming.getTracks().forEach(track=>track.stop());return;}
      stream=incoming;
      video.srcObject=stream;
      await video.play();
      const library=await import('./barcode-decode.js');
      const decode=await library.loadBarcodeDecoder();
      if(!active||version!==cameraVersion)return;
      preview.classList.add('is-live');
      torch.hidden=!stream.getVideoTracks()[0]?.getCapabilities?.().torch;
      say('Hold the camera steady over one barcode.','एउटा बारकोडमाथि क्यामेरा स्थिर राख्नुहोस्।');
      const canvas=document.createElement('canvas');
      let attempts=0;
      const scan=()=>{
        if(!active||version!==cameraVersion)return;
        try{
          if(library.frameFrom(video,canvas,attempts++%4!==3)){
            const match=decode(canvas);
            if(match&&barcodeNumber(match.code,match.format)){void lookup(match.code,match.format);return;}
          }
        }catch{/* Wait for another camera frame. */}
        timer=setTimeout(scan,320);
      };
      scan();
    }catch(error){
      if(version!==cameraVersion)return;
      stop();
      if(error.name==='NotAllowedError'||error.name==='SecurityError')say('Camera permission was denied. Allow camera access in browser settings, upload a photo, or enter the number.','क्यामेरा अनुमति दिइएन। सेटिङ, फोटो वा नम्बर प्रयोग गर्नुहोस्।');
      else say('The camera or barcode reader could not start. Use a photo or barcode number.','क्यामेरा वा स्क्यानर खुलेन। फोटो वा नम्बर प्रयोग गर्नुहोस्।');
    }
  }

  async function readPhoto(file){
    if(!file?.size||file.size>15000000){say('Choose an image under 15 MB.','१५ MB भन्दा सानो फोटो छान्नुहोस्।');return;}
    stop();
    request?.abort();
    const version=++processVersion;
    currentKey=undefined;
    result.innerHTML='';
    say('Reading barcode photo…','बारकोड फोटो पढ्दै…');
    const url=URL.createObjectURL(file);
    try{
      const image=new Image();
      const loaded=new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;});
      image.src=url;
      const library=await import('./barcode-decode.js');
      const [decode]=await Promise.all([library.loadBarcodeDecoder(),loaded]);
      if(!active||version!==processVersion)return;
      const canvas=document.createElement('canvas');
      library.frameFrom(image,canvas);
      const match=decode(canvas);
      if(match&&barcodeNumber(match.code,match.format))await lookup(match.code,match.format);
      else say('No supported barcode found. Crop closer to the barcode or enter the number.','बारकोड भेटिएन। फोटो काट्नुहोस् वा नम्बर लेख्नुहोस्।');
    }catch{
      if(active&&version===processVersion)say('Could not read this image. Try a JPEG or enter the barcode number.','यो फोटो पढ्न सकिएन। JPEG वा बारकोड नम्बर प्रयोग गर्नुहोस्।');
    }finally{URL.revokeObjectURL(url);}
  }

  async function saveProduct(form,action){
    const data=readForm(form);
    const consumed=calculatePortion(data.per100,data.serving,data.quantity);
    const amount=Math.round(data.serving*data.quantity*100)/100;
    const reviewed={...product,name:data.name,unit:data.unit,per100:data.per100,
      serving:{amount:data.serving,unit:data.unit,label:product.serving?.label??''},
      perServing:calculatePortion(data.per100,data.serving,1)};
    if(!validProduct(reviewed)||!consumed||!mealTypes.includes(data.meal)||amount<0.1||amount>3000){
      say('Check the name, nutrition and portion. Use a consumed amount between 0.1 and 3000.','नाम, पोषण र मात्रा जाँच गर्नुहोस्। खाएको मात्रा ०.१ देखि ३००० भित्र राख्नुहोस्।');
      return;
    }
    const id='barcode-'+barcodeKey(product.barcode);
    if(action==='diary'){
      await saveMeal({source:'barcode',barcode:product.barcode,name:data.name,date:data.date,
        meal:data.meal,unit:data.unit,amount,grams:data.unit==='g'?amount:null,...consumed});
      if(reviewed.source==='custom'){
        try{await localStore.put('barcode-product',{...reviewed,favorite:!!product.favorite},id);}
        catch{say('Added to the food diary. Local product storage is unavailable.','खानाको डायरीमा थपियो। उत्पादन स्थानीय रूपमा सुरक्षित भएन।');return;}
      }
      say('Added to your food diary.','खानाको डायरीमा थपियो।');
      form.querySelector('[value="diary"]').dataset.logged='true';
      form.insertAdjacentHTML('beforeend','<p><a href="#diary">'+tr('View Food Diary','खानाको डायरी हेर्नुहोस्')+'</a></p>');
      return;
    }
    const favorite=action==='favorite'||!!product.favorite;
    await localStore.put('barcode-product',{...reviewed,favorite},id);
    product={...reviewed,favorite};
    say(favorite?'Saved to favourites on this device.':'Custom barcode saved on this device.','यो उपकरणमा सुरक्षित गरियो।');
  }

  root.addEventListener('input',event=>{
    if(event.target.closest('#barcode-product-form'))refreshTotals();
  });
  root.addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.target;
    const submit=event.submitter;
    if(submit)submit.disabled=true;
    try{
      if(form.id==='barcode-number-form')await lookup(new FormData(form).get('barcode'));
      if(form.id==='barcode-photo-form')await readPhoto(new FormData(form).get('image'));
      if(form.id==='barcode-product-form')await saveProduct(form,submit?.value??'diary');
    }catch(error){if(active)notify(error.message);}
    finally{if(submit&&!submit.dataset.logged)submit.disabled=false;}
  });
  root.addEventListener('click',async event=>{
    const button=event.target.closest('[data-scan]');
    if(!button)return;
    if(button.dataset.scan==='start')await startCamera();
    if(button.dataset.scan==='stop'){stop();say('Camera stopped.','क्यामेरा बन्द भयो।');}
    if(button.dataset.scan==='again'){reset();numberInput.focus();}
    if(button.dataset.scan==='retry')await lookup(numberInput.value,'',true);
    if(button.dataset.scan==='custom')showProduct({barcode:numberInput.value,source:'custom',name:'',brand:'',image:'',unit:'g',per100:emptyNutrition()});
    if(button.dataset.scan==='torch'){
      const track=stream?.getVideoTracks()[0];
      if(!track)return;
      const enabled=torch.getAttribute('aria-pressed')!=='true';
      try{await track.applyConstraints({advanced:[{torch:enabled}]});torch.setAttribute('aria-pressed',String(enabled));}
      catch{say('Flashlight control is unavailable on this camera.','यो क्यामेरामा बत्ती नियन्त्रण उपलब्ध छैन।');}
    }
  });
  const onHidden=()=>{if(document.hidden)stop();};
  document.addEventListener('visibilitychange',onHidden);
  window.addEventListener('pagehide',stop);
  const selected=new URLSearchParams(location.hash.split('?')[1]).get('barcode');
  if(selected)void lookup(selected);
  return ()=>{
    active=false;
    reset();
    document.removeEventListener('visibilitychange',onHidden);
    window.removeEventListener('pagehide',stop);
  };
}
