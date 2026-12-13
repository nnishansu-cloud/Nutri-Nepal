let decoder;

export function loadBarcodeDecoder(){
  if(!decoder)decoder=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='/vendor/zxing.min.js';
    script.onload=()=>{
      const library=globalThis.ZXing;
      if(!library){reject(new Error('Barcode reader unavailable'));return;}
      const formats=['EAN_13','EAN_8','UPC_A','UPC_E','ITF'].map(name=>library.BarcodeFormat[name]);
      const hints=new Map([[library.DecodeHintType.POSSIBLE_FORMATS,formats]]);
      const reader=new library.MultiFormatReader();
      reader.setHints(hints);
      resolve((canvas)=>{
        const {width,height}=canvas;
        const rgba=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,height).data;
        const pixels=new Uint8ClampedArray(width*height);
        for(let i=0,j=0;i<rgba.length;i+=4,j++)pixels[j]=(rgba[i]+rgba[i+1]*2+rgba[i+2])>>2;
        const source=new library.RGBLuminanceSource(pixels,width,height);
        const frame=new library.BinaryBitmap(new library.HybridBinarizer(source));
        try{
          const result=reader.decodeWithState(frame);
          return {code:result.getText(),format:library.BarcodeFormat[result.getBarcodeFormat()]};
        }catch{return null;}
      });
    };
    script.onerror=()=>{script.remove();reject(new Error('Barcode reader unavailable'));};
    document.head.append(script);
  }).catch(error=>{decoder=undefined;throw error;});
  return decoder;
}

export function frameFrom(source,canvas,crop=false){
  const width=source.videoWidth||source.naturalWidth;
  const height=source.videoHeight||source.naturalHeight;
  if(!width||!height)return false;
  const w=crop?Math.floor(width*.9):width;
  const h=crop?Math.floor(height*.49):height;
  const ratio=Math.min(1,1440/Math.max(w,h));
  canvas.width=Math.round(w*ratio);
  canvas.height=Math.round(h*ratio);
  canvas.getContext('2d',{willReadFrequently:true}).drawImage(source,(width-w)/2,(height-h)/2,w,h,0,0,canvas.width,canvas.height);
  return true;
}
