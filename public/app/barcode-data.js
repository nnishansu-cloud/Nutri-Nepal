export const metricKeys = ['calories','protein','carbs','sugar','fat','saturatedFat','fibre','sodium','salt'];
export const mealTypes = ['breakfast','lunch','snack','dinner'];
const metricFields = {
  protein:'proteins',carbs:'carbohydrates',sugar:'sugars',fat:'fat',saturatedFat:'saturated-fat',fibre:'fiber',
  sodium:'sodium',salt:'salt'
};
const nonnegative = value => typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
const round = value => Math.round(value*10000)/10000;
const text = (value,limit) => typeof value==='string'?value.trim().slice(0,limit):'';

function checksum(code) {
  const digits=code.split('').map(Number);
  const digit=digits.pop();
  const sum=digits.reverse().reduce((total,value,index)=>total+value*(index%2===0?3:1),0);
  return (10-sum%10)%10===digit;
}

function expandUPCE(code) {
  const [system,a,b,c,d,e,f,check]=code;
  if(!['0','1'].includes(system))return null;
  const layouts={0:a+b+'00000'+c+d+e,1:a+b+'10000'+c+d+e,2:a+b+'20000'+c+d+e,3:a+b+c+'00000'+d+e,4:a+b+c+d+'00000'+e};
  const expanded=system+(layouts[f]??a+b+c+d+e+'0000'+f)+check;
  return checksum(expanded)?expanded:null;
}

export function barcodeNumber(value,format='') {
  const code=String(value??'').replace(/[\s-]/g,'');
  if(!/^(?:\d{8}|\d{12,14})$/.test(code))return null;
  if(code.length===8&&format==='UPC_E')return expandUPCE(code);
  if(checksum(code))return code;
  return code.length===8?expandUPCE(code):null;
}

export const barcodeKey = barcode => barcode.padStart(14,'0');

function safeImage(value) {
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&url.hostname==='images.openfoodfacts.org'&&!url.username&&!url.password&&!url.port
      ?url.href.slice(0,500):'';
  }catch{return '';}
}

function servingFrom(product) {
  const label=text(product.serving_size,100);
  const quantity=Number(product.serving_quantity);
  const officialUnit=text(product.serving_quantity_unit,8).toLowerCase();
  const match=label.match(/(?:^|\(|\s)(\d+(?:[.,]\d+)?)\s*(ml|g|cl|kg|l)(?=\s|\)|$)/i);
  const units={ml:['ml',1],cl:['ml',10],l:['ml',1000],g:['g',1],kg:['g',1000]};
  const fromMatch=match&&units[match[2].toLowerCase()];
  if(fromMatch)return {label,amount:Number(match[1].replace(',','.'))*fromMatch[1],unit:fromMatch[0]};
  const declared=units[officialUnit];
  return declared&&Number.isFinite(quantity)&&quantity>0
    ?{label,amount:quantity*declared[1],unit:declared[0]}:{label,amount:null,unit:null};
}

function valuesFor(raw,suffix) {
  const values=Object.fromEntries(Object.entries(metricFields).map(([key,field])=>[key,nonnegative(raw[field+suffix])]));
  const kj=nonnegative(raw['energy-kj'+suffix])??nonnegative(raw['energy'+suffix]);
  values.calories=nonnegative(raw['energy-kcal'+suffix])??(kj===null?null:round(kj/4.184));
  return values;
}

export function normalizeProduct(code,raw) {
  const serving=servingFrom(raw);
  const declared=text(raw.nutrition_data_per,10).toLowerCase();
  const packageUnit=text(raw.product_quantity_unit,8).toLowerCase();
  const unit=declared==='100ml'||serving.unit==='ml'||
    (['ml','cl','l'].includes(packageUnit)&&serving.unit!=='g')?'ml':'g';
  const nutriments=raw.nutriments??{};
  const per100=valuesFor(nutriments,'_100g');
  const perServing=valuesFor(nutriments,'_serving');
  if(serving.amount>0&&serving.unit===unit){
    for(const key of metricKeys){
      if(per100[key]===null&&perServing[key]!==null)per100[key]=round(perServing[key]*100/serving.amount);
    }
  }
  const countries=Array.isArray(raw.countries_tags)?raw.countries_tags:[];
  return {
    barcode:code,source:'openfoodfacts', name:text(raw.product_name_en||raw.product_name,100),
    brand:text(raw.brands,120),image:safeImage(raw.image_front_small_url||raw.image_front_url||raw.image_url),
    unit,serving,per100,perServing,ingredients:text(raw.ingredients_text_en||raw.ingredients_text,4000),
    allergens:(Array.isArray(raw.allergens_tags)?raw.allergens_tags.slice(0,40).map(item=>text(item,80)).filter(Boolean):[]),
    markets:[...(countries.includes('en:australia')?['AU']:[]),...(countries.includes('en:nepal')?['NP']:[])]
  };
}

export function calculatePortion(per100,serving,quantity) {
  if(!Number.isFinite(serving)||!Number.isFinite(quantity)||serving<=0||quantity<=0)return null;
  return Object.fromEntries(metricKeys.map(key=>{
    const value=nonnegative(per100[key]);
    return [key,value===null?null:round(value*serving*quantity/100)];
  }));
}

export function validProduct(product) {
  return !!product&&barcodeNumber(product.barcode)===product.barcode&&
    typeof product.name==='string'&&product.name.trim().length>0&&product.name.length<=100&&
    ['g','ml'].includes(product.unit)&&['custom','openfoodfacts'].includes(product.source)&&
    (product.image==null||product.image===''||safeImage(product.image)===product.image)&&
    (product.brand==null||typeof product.brand==='string'&&product.brand.length<=120)&&
    (product.ingredients==null||typeof product.ingredients==='string'&&product.ingredients.length<=4000)&&
    (product.allergens==null||Array.isArray(product.allergens)&&product.allergens.length<=40&&product.allergens.every(item=>typeof item==='string'&&item.length<=80))&&
    (product.markets==null||Array.isArray(product.markets)&&product.markets.every(item=>item==='AU'||item==='NP'))&&
    product.per100&&metricKeys.every(key=>product.per100[key]===null||
      (nonnegative(product.per100[key])!==null&&product.per100[key]<=100000));
}
