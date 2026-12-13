import {barcodeKey,barcodeNumber,normalizeProduct} from '../public/app/barcode-data.js';

const fields='code,product_name,product_name_en,brands,image_front_small_url,image_front_url,image_url,nutrition_data_per,nutriments,serving_size,serving_quantity,serving_quantity_unit,product_quantity_unit,ingredients_text,ingredients_text_en,allergens_tags,countries_tags';
const inFlight=new Map<string,Promise<Response>>();
let minute=0;
let requests=0;

function reply(body:unknown,status:number,ttl=0){
  return Response.json(body,{status,headers:{
    'Cache-Control':ttl?'public, max-age='+ttl:'no-store',
    'X-Content-Type-Options':'nosniff',
    ...(status===429?{'Retry-After':'60'}:{})
  }});
}

async function lookup(code:string){
  const now=Math.floor(Date.now()/60000);
  if(minute!==now){minute=now;requests=0;}
  // Leave headroom under Open Food Facts' documented product lookup rate limit.
  if(requests>=30)return reply({error:'lookup_limited'},429);
  requests++;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),7500);
  try{
    const endpoint=new URL('https://world.openfoodfacts.org/api/v2/product/'+code+'.json');
    endpoint.searchParams.set('fields',fields);
    const upstream=await fetch(endpoint,{headers:{
      'User-Agent':'NutriNepal/2.0 (https://github.com/nnishansu-cloud/Nutri-Nepal)',
      Accept:'application/json'
    },signal:controller.signal});
    if(upstream.status===429)return reply({error:'lookup_limited'},429);
    if(upstream.status===404)return reply({error:'not_found'},404,1800);
    if(!upstream.ok)return reply({error:'lookup_unavailable',providerStatus:upstream.status},503);
    const data=await upstream.json<{status:number;product?:Record<string,unknown>}>();
    if(data.status===0)return reply({error:'not_found'},404,1800);
    if(data.status!==1||!data.product)return reply({error:'lookup_unavailable',providerStatus:'invalid_response'},503);
    return reply({product:normalizeProduct(code,data.product)},200,86400);
  }catch(error){return reply({error:'lookup_unavailable',providerStatus:controller.signal.aborted?'timeout':error instanceof Error?error.name:'network'},503);}
  finally{clearTimeout(timeout);}
}

export async function productLookup(request:Request,url:URL,ctx?:ExecutionContext){
  if(request.method!=='GET')return reply({error:'method_not_allowed'},405);
  const code=barcodeNumber(url.pathname.slice('/api/product/'.length));
  if(!code)return reply({error:'invalid_barcode'},400);
  const cache=typeof caches!=='undefined'?(caches as CacheStorage & {default?:Cache}).default:undefined;
  const key=new Request(new URL('/api/product-cache-v2/'+barcodeKey(code),url));
  const cached=await cache?.match(key).catch(()=>undefined);
  if(cached)return cached;
  const dedupe=key.url;
  const existing=inFlight.get(dedupe);
  if(existing)return (await existing).clone();
  const pending=lookup(code);
  inFlight.set(dedupe,pending);
  try{
    const response=await pending;
    if(cache&&ctx&&(response.ok||response.status===404))ctx.waitUntil(cache.put(key,response.clone()).catch(()=>{}));
    return response.clone();
  }finally{inFlight.delete(dedupe);}
}
