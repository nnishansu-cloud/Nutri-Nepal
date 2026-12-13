import {copyFile,mkdir,rm} from 'node:fs/promises';
const out=new URL('../public/vendor/',import.meta.url);
await mkdir(out,{recursive:true});
const retired=['tesseract.js','ocr-worker.js','tesseract-core-lstm.wasm.js','eng.traineddata.gz','tesseract-license.txt','tesseract-core-license.txt'];
for(const name of retired)await rm(new URL(name,out),{force:true});
const assets={
  'webauthn.js':'@simplewebauthn/browser/dist/bundle/index.umd.min.js',
  'zxing.min.js':'@zxing/library/umd/index.min.js',
  'zxing-license.txt':'@zxing/library/LICENSE'
};
for(const [name,source] of Object.entries(assets))await copyFile(new URL('../node_modules/'+source,import.meta.url),new URL(name,out));
