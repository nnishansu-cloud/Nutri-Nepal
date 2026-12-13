import {estimate} from './nutrition.js';

export function calculateNutrition({age,height,weight,bmrBasis,activity,safety,goal='maintain'}){
  if(!Number.isFinite(height)||height<80||height>250||!Number.isFinite(weight)||weight<25||weight>350)return null;
  const bmi=age>=18?Math.round(weight/(height/100)**2*10)/10:null;
  const targets=estimate({age,height,weight,bmrBasis,activity,safety,goal});
  return {bmi,targets};
}
