import {copyFile,mkdir} from 'node:fs/promises';
const out=new URL('../public/vendor/',import.meta.url);
await mkdir(out,{recursive:true});
const assets={
  'webauthn.js':'@simplewebauthn/browser/dist/bundle/index.umd.min.js',
  'tesseract.js':'tesseract.js/dist/tesseract.min.js',
  'ocr-worker.js':'tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js':'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'eng.traineddata.gz':'@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'tesseract-license.txt':'tesseract.js/dist/tesseract.min.js.LICENSE.txt',
  'tesseract-core-license.txt':'tesseract.js-core/LICENSE'
};
for(const [name,source] of Object.entries(assets))await copyFile(new URL('../node_modules/'+source,import.meta.url),new URL(name,out));
