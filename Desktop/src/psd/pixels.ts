import type {Layer,PixelData} from 'ag-psd';
function canvasFor(data:PixelData){
 if(!(data.data instanceof Uint8ClampedArray||data.data instanceof Uint8Array))throw Error('暂不支持高位深图层');
 const canvas=document.createElement('canvas');canvas.width=data.width;canvas.height=data.height;
 canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data.data),data.width,data.height),0,0);return canvas;
}
export async function layerPng(layer:Layer,clippingBase?:Layer):Promise<Blob|undefined>{
 if(!layer.imageData)return;
 const canvas=canvasFor(layer.imageData),ctx=canvas.getContext('2d')!;
 try{
  const mask=layer.mask;
  if(mask?.imageData&&!mask.disabled){
   const data=mask.imageData;if(data.data.length>128_000_000)throw Error('图层遮罩过大');
   const source=new Uint8ClampedArray(data.width*data.height*4);
   for(let i=0;i<data.width*data.height;i++){source[i*4]=source[i*4+1]=source[i*4+2]=255;source[i*4+3]=data.data[i*4];}
   const mc=document.createElement('canvas');mc.width=canvas.width;mc.height=canvas.height;const mctx=mc.getContext('2d')!;
   mctx.fillStyle=`rgba(255,255,255,${(mask.defaultColor??255)/255})`;mctx.fillRect(0,0,mc.width,mc.height);
   const raw=canvasFor({width:data.width,height:data.height,data:source});
   mctx.clearRect((mask.left??0)-(layer.left??0),(mask.top??0)-(layer.top??0),data.width,data.height);
   mctx.drawImage(raw,(mask.left??0)-(layer.left??0),(mask.top??0)-(layer.top??0));ctx.globalCompositeOperation='destination-in';ctx.drawImage(mc,0,0);raw.width=raw.height=mc.width=mc.height=1;
  }
  const vector=layer.vectorMask;
  if(vector&&!vector.disable){
   const mc=document.createElement('canvas');mc.width=canvas.width;mc.height=canvas.height;const mctx=mc.getContext('2d')!;mctx.fillStyle='#ffffff';
   if(vector.fillStartsWithAllPixels)mctx.fillRect(0,0,mc.width,mc.height);
   mctx.translate(-(layer.left??0),-(layer.top??0));
   for(const path of vector.paths){
    if(!path.knots.length)continue;const knots=path.knots,first=knots[0].points;mctx.beginPath();mctx.moveTo(first[2],first[3]);
    for(let i=1;i<knots.length+(path.open?0:1);i++){const prev=knots[(i-1)%knots.length].points,next=knots[i%knots.length].points;mctx.bezierCurveTo(prev[4],prev[5],next[0],next[1],next[2],next[3]);}
    if(!path.open)mctx.closePath();mctx.globalCompositeOperation=path.operation==='subtract'?'destination-out':path.operation==='intersect'?'destination-in':path.operation==='exclude'?'xor':'source-over';mctx.fill(path.fillRule==='even-odd'?'evenodd':'nonzero');
   }
   if(vector.invert){const inv=document.createElement('canvas');inv.width=mc.width;inv.height=mc.height;const ictx=inv.getContext('2d')!;ictx.fillStyle='#fff';ictx.fillRect(0,0,inv.width,inv.height);ictx.globalCompositeOperation='destination-out';ictx.drawImage(mc,0,0);ctx.globalCompositeOperation='destination-in';ctx.drawImage(inv,0,0);inv.width=inv.height=1;}
   else{ctx.globalCompositeOperation='destination-in';ctx.drawImage(mc,0,0);}mc.width=mc.height=1;
  }
  if(clippingBase?.imageData){const blob=await layerPng(clippingBase);if(blob){const bitmap=await createImageBitmap(blob),matte=document.createElement('canvas');matte.width=canvas.width;matte.height=canvas.height;const mctx=matte.getContext('2d')!;if(!clippingBase.hidden)mctx.drawImage(bitmap,(clippingBase.left??0)-(layer.left??0),(clippingBase.top??0)-(layer.top??0));bitmap.close();ctx.globalCompositeOperation='destination-in';ctx.drawImage(matte,0,0);matte.width=matte.height=1;}}
  return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PSD 图层无法转换为图片')),'image/png'));
 }finally{canvas.width=canvas.height=1;}
}
