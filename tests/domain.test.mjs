import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {estimate,generatePlan,plannerMode,goalProgress,localDay,scale,shift,sum} from '../public/app/nutrition.js';
import {validateRecord} from '../src/domain.ts';

const profile={age:35,weight:72,height:172,bmrBasis:'female',activity:'moderate',goal:'maintain',diet:'any',allergies:[],meals:3,mealTimes:[],cuisine:'any',safety:false,target:null};
test('all 101 recipes remain available in both languages',()=>{
  const recipes=JSON.parse(readFileSync('public/data/recipes.json'));
  assert.equal(recipes.length,101);
  assert.equal(new Set(recipes.map(x=>x.id)).size,101);
  for(const {en,ne} of recipes) {
    assert.ok(en.recipeIngredient.length&&ne.recipeInstructions.length&&en.nutrition.calories);
  }
});
test('energy estimates decline and increase within bounded ranges',()=>{
  const maintain=estimate(profile);
  const lose=estimate({...profile,goal:'lose'});
  const gain=estimate({...profile,goal:'gain'});
  assert.ok(lose.calories<maintain.calories&&gain.calories>maintain.calories);
  assert.ok(maintain.calories-lose.calories<=300);
  for(const p of [{age:17},{safety:true},{target:40}])assert.equal(estimate({...profile,...p}),null);
});
test('plans span timezone dates in every mode',()=>{
  const foods=JSON.parse(readFileSync('public/data/foods.json'));
  for(const length of [7,14,30]){
    const plan=generatePlan(profile,estimate(profile),foods,'2026-12-28',length);
    assert.equal(plan.length,length);
    assert.equal(plan.at(-1).date,shift('2026-12-28',length-1));
    assert.ok(plan.every(day=>validateRecord('plan',day)));
  }
  for(const [p,mode] of [[null,'general'],[{diet:'any'},'general'],[{...profile,safety:true},'supported'],[{...profile,age:17},'supported'],[{...profile,allergies:['peanut']},'supported']]){
    const targets=estimate(p);
    assert.equal(plannerMode(p,targets),mode);
    const plan=generatePlan(p,targets,foods,'2026-12-28',7);
    assert.ok(plan.every(day=>day.mode===mode&&day.meals.length===5&&validateRecord('plan',day)));
    assert.notEqual(plan[0].meals[1].food,plan[1].meals[1].food);
  }
  assert.equal(localDay('Australia/Sydney',new Date('2026-12-13T13:05:00Z')),'2026-12-14');
  assert.equal(localDay('Asia/Kathmandu',new Date('2026-12-13T13:05:00Z')),'2026-12-13');
});
test('progress supports weight loss and gain, and nutrition scales by portion',()=>{
  assert.equal(goalProgress(80,75,70),50);
  assert.equal(goalProgress(60,65,70),50);
  assert.equal(goalProgress(70,70,70),null);
  const half=scale({calories:100,protein:10,carbs:20,fat:5,fibre:1},50);
  assert.equal(half.protein,5);
  assert.equal(sum([half,half]).protein,10);
});
test('record validation rejects invalid dates, bounds, and forged photo markup',()=>{
  assert.equal(validateRecord('water',{date:'2026-02-30',ml:100}),false);
  assert.equal(validateRecord('water',{date:'2026-12-13',ml:-100}),false);
  assert.equal(validateRecord('water',{date:'2026-12-13',ml:100}),true);
  const meal={date:'2026-12-13',name:'Test',grams:40,calories:90,protein:2,carbs:12,fat:2,fibre:1};
  assert.equal(validateRecord('meal',{...meal,photo:'data:image/svg+xml,<script>'}),false);
});
test('additive migrations preserve legacy rows and cascade account data',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec("CREATE TABLE published_recipes (id TEXT PRIMARY KEY); INSERT INTO published_recipes VALUES ('momo');");
  for(const migration of ['0001_wellness.sql','0002_passkeys.sql'])db.exec(readFileSync('migrations/'+migration,'utf8'));
  assert.equal(db.prepare('SELECT id FROM published_recipes').get().id,'momo');
  db.exec("INSERT INTO wellness_users(id,email,salt,password_hash) VALUES('a','qa@example.test','unused','unused'); INSERT INTO wellness_records VALUES('a','x','water','{}',1,1,'m'); INSERT INTO wellness_passkeys VALUES('key','a','abc',0,'[]'); DELETE FROM wellness_users WHERE id='a';");
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM wellness_records').get().count,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM wellness_passkeys').get().count,0);
  db.close();
});

test('nutrition label parser selects per-100-gram values and converts kilojoules',async()=>{
  const {parseLabel}=await import('../public/app/ocr.js');
  const parsed=parseLabel('Per serving Per 100 g\nEnergy 400 kJ 800 kJ\nProtein 3 g 6 g\nFat, total 2.5 g 5 g\nSaturated fat 1 g 2 g\nCarbohydrate 10 g 20 g\nFibre 2 g 4 g');
  assert.equal(parsed.per100,true);
  assert.deepEqual(parsed.values,{calories:191.2,protein:6,fat:5,carbs:20,fibre:4});
});

test('weight dashboard reports gain, loss and maintenance independently',async()=>{
  const {weightGoal}=await import('../public/app/nutrition.js');
  assert.deepEqual(weightGoal({goal:'lose',weight:80,target:70},75),{mode:'lose',percent:50});
  assert.deepEqual(weightGoal({goal:'gain',weight:60,target:70},65),{mode:'gain',percent:50});
  assert.deepEqual(weightGoal({goal:'gain',weight:60,target:50},65),{mode:null,percent:null});
  assert.deepEqual(weightGoal({goal:'maintain',weight:70},70.3),{mode:'maintain',percent:null,onTrack:true});
  assert.deepEqual(weightGoal({goal:'maintain',weight:70},71),{mode:'maintain',percent:null,onTrack:false});
});


test('the published food catalogue retains all 134 entries',()=>{
  const foods=JSON.parse(readFileSync('public/data/foods.json','utf8'));
  assert.equal(foods.length,134);
  assert.equal(new Set(foods.map(food=>food.id)).size,134);
});

test('device backup rejects account exports and validates local records before replacement',async()=>{
  const {decodeBackup}=await import('../public/app/local-store.js');
  const water={id:'water-test',kind:'water',body:{date:'2026-12-13',ml:250}};
  assert.equal(decodeBackup({format:'nutrinepal-local-v1',records:[water]})['water-test']?.body.ml,250);
  assert.throws(()=>decodeBackup({account:{id:'private'},records:[water]}),/valid NutriNepal/);
  assert.throws(()=>decodeBackup({format:'nutrinepal-local-v1',records:[water,water]}),/duplicate/);
  assert.throws(()=>decodeBackup({format:'nutrinepal-local-v1',records:[{...water,id:'__proto__'}]}),/invalid/);
  assert.throws(()=>decodeBackup({format:'nutrinepal-local-v1',records:[{...water,body:{...water.body,ml:-1}}]}),/invalid/);
});

test('nutrition calculator estimates adult BMI and targets with safety gating',async()=>{
  const {calculateNutrition}=await import('../public/app/tools.js');
  const input={age:35,height:175,weight:70,bmrBasis:'female',activity:'moderate'};
  const result=calculateNutrition(input);
  assert.equal(result.bmi,22.9);
  assert.ok(result.targets.bmr<result.targets.tdee);
  assert.ok(result.targets.protein&&result.targets.carbs&&result.targets.fat);
  assert.deepEqual(calculateNutrition({...input,age:17}),{bmi:null,targets:null});
  assert.equal(calculateNutrition({...input,safety:true}).targets,null);
});
test('earlier compatible history maps water, exercise and weight without altering source',async()=>{
  const {compatibleHistory}=await import('../public/app/older-data.js');
  const source={'nutrinepal-weight-v2':'[{"date":"2026-12-13","kg":70}]',
    'nutrinepal-activity-v1':'[{"id":"a","date":"2026-12-13","kind":"water","millilitres":500},{"id":"b","date":"2026-12-13","kind":"walking","minutes":20}]'};
  const records=await compatibleHistory(source);
  assert.deepEqual(records.map(row=>row.kind),['weight','water','activity']);
  assert.deepEqual(await compatibleHistory(source),records);
  assert.equal(records[1].body.ml,500);
});
