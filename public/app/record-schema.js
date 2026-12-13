import {barcodeNumber,mealTypes,metricKeys} from './barcode-data.js';
export const kinds = [
    'profile',
    'water',
    'weight',
    'activity',
    'meal',
    'plan',
    'workout',
    'habit',
    'grocery',
    'favourite',
    'food'
];
export const idPattern = /^[a-zA-Z0-9._:-]{1,80}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const safeString = (value, max)=>typeof value === 'string' && value.length <= max;
const number = (value, min, max)=>typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const list = (value, max)=>Array.isArray(value) && value.length <= max && value.every((item)=>safeString(item, 100));
const record = (value)=>Boolean(value && typeof value === 'object' && !Array.isArray(value));
const day = (value)=>typeof value === 'string' && datePattern.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const nutrition = (data)=>[
        'calories',
        'protein',
        'carbs',
        'fat',
        'fibre'
    ].every((k)=>number(data[k], 0, k === 'calories' ? 15000 : 1200));
export function validateRecord(kind, data) {
    if (!record(data)) return false;
    if (kind === 'profile') {
        if (!safeString(data.name, 80) || !data.name.trim() || !number(data.age, 13, 120) || !number(data.height, 80, 250) || !number(data.weight, 25, 350) || data.target !== null && !number(data.target, 25, 350) || !list(data.allergies, 30) || !list(data.mealTimes, 7) || !number(data.meals, 3, 7) || !number(data.waterGoal, 500, 4000) || !number(data.stepGoal, 500, 40000) || ![
            'lose',
            'gain',
            'muscle',
            'maintain',
            'fitness',
            'habits'
        ].includes(String(data.goal)) || ![
            'any',
            'vegetarian',
            'vegan',
            'high-protein'
        ].includes(String(data.diet)) || ![
            'low',
            'light',
            'moderate',
            'high'
        ].includes(String(data.activity)) || ![
            'beginner',
            'intermediate',
            'advanced'
        ].includes(String(data.experience)) || ![
            'home',
            'gym'
        ].includes(String(data.equipment)) || ![
            'en',
            'ne'
        ].includes(String(data.language)) || !safeString(data.timezone, 80) || !safeString(data.country, 80) || !safeString(data.cuisine, 80) || ![
            'female',
            'male',
            'estimate'
        ].includes(String(data.bmrBasis)) || !number(data.budget, 0, 100000) || typeof data.safety !== 'boolean') return false;
        try {
            new Intl.DateTimeFormat('en', {
                timeZone: data.timezone
            });
            return true;
        } catch  {
            return false;
        }
    }
    if (kind === 'food') return safeString(data.name, 100) && Boolean(data.name) && nutrition(data);
    if (!day(data.date)) return false;
    switch(kind){
        case 'water':
            return number(data.ml, 1, 3000);
        case 'weight':
            return number(data.kg, 25, 350) && (data.waist == null || number(data.waist, 30, 300));
        case 'activity':
            return number(data.steps, 0, 100000) && number(data.minutes, 0, 1440) && safeString(data.name, 80);
        case 'meal':
            if(data.source==='barcode'){
                return typeof data.barcode==='string'&&barcodeNumber(data.barcode)===data.barcode&&
                    safeString(data.name,100)&&Boolean(data.name.trim())&&mealTypes.includes(data.meal)&&
                    ['g','ml'].includes(data.unit)&&number(data.amount,0.1,3000)&&
                    (data.unit==='g'?data.grams===data.amount:data.grams===null)&&
                    metricKeys.every(key=>data[key]===null||number(data[key],0,key==='calories'?15000:1200))&&
                    (data.photo==null||safeString(data.photo,85000)&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(data.photo));
            }
            return safeString(data.name, 100) && Boolean(data.name) && nutrition(data) && number(data.grams, 1, 3000) && (data.photo == null || safeString(data.photo, 85000) && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(data.photo));
        case 'plan':
            return Array.isArray(data.meals) && data.meals.length <= 7 && data.meals.every((meal)=>record(meal) && typeof meal.food === 'string' && idPattern.test(meal.food) && safeString(meal.slot, 24) && /^\d{2}:\d{2}$/.test(String(meal.time)) && number(meal.grams, 1, 800));
        case 'workout':
            return safeString(data.name, 100) && number(data.minutes, 1, 240);
        case 'habit':
            return safeString(data.name, 80) && typeof data.done === 'boolean';
        case 'grocery':
            return safeString(data.name, 150) && Boolean(data.name) && typeof data.done === 'boolean' && safeString(data.category, 40);
        case 'favourite':
            return typeof data.food === 'string' && idPattern.test(data.food);
        default:
            return false;
    }
}
