import { spawnSync } from 'node:child_process';
for (const args of [['--check','public/app/app.js'],['--check','public/app/nutrition.js'],['--check','public/app/store.js'],['--check','public/app/local-store.js'],['--check','public/app/record-schema.js'],['--check','public/app/tools.js'],['--check','public/app/older-data.js'],['--check','public/sw.js'],...['barcode-data','barcode-scanner','barcode-decode','product-cache'].map(name=>['--check','public/app/'+name+'.js'])]) {
  const check = spawnSync(process.execPath,args,{stdio:'inherit'});
  if (check.status !== 0) process.exit(check.status ?? 1);
}
