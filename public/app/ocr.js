const terms={calories:/\b(?:energy|calories|kcal)\b/i,protein:/\bprotein\b/i,carbs:/\bcarbohydrates?\b/i,fat:/\b(?:total fat|fat)\b/i,fibre:/\b(?:fiber|fibre)\b/i};
export function parseLabel(text){
  const values={};
  let per100=false;
  let columns=1,position=0;
  for(const line of text.split(/\r?\n/)){
    const perServing=line.search(/per\s+serv/i),perHundred=line.search(/(?:per\s+)?100\s*g\b/i);
    if(perHundred>=0){
      per100=true;
      if(perServing>=0){columns=2;position=perServing<perHundred?1:0;}
    }
    for(const [key,term] of Object.entries(terms)){
      const match=term.exec(line);
      if(!match||key in values)continue;
      const suffix=line.slice(match.index+match[0].length);
      if(key==='fat'&&/saturat|trans/i.test(line)&&!/total fat/i.test(line))continue;
      let matches=[...suffix.matchAll(/(\d+(?:[.,]\d+)?)\s*(kcal|kj|g|mg)?\b/gi)];
      if(key==='calories'){
        const kilocalories=matches.filter(m=>m[2]?.toLowerCase()==='kcal');
        const kilojoules=matches.filter(m=>m[2]?.toLowerCase()==='kj');
        if(kilocalories.length>=columns)matches=kilocalories;
        else if(kilojoules.length>=columns)matches=kilojoules;
      }
      if(matches.length<columns)continue;
      const entry=matches[position];
      const unit=entry[2]?.toLowerCase();
      const units=unit==='kj'&&key==='calories'?4.184:unit==='mg'&&key!=='calories'?1000:1;
      values[key]=Math.round(Number(entry[1].replace(',','.'))/units*10)/10;
    }
  }
  return {values,per100};
}
