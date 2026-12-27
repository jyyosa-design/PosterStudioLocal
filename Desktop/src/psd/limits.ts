export const PSD_LIMITS={importBytes:200_000_000,exportBytes:100_000_000,decodedBytes:384_000_000,layers:500,depth:8};
export function checkPsdImportSize(bytes:number){
 if(bytes<26)throw Error('PSD 文件为空或损坏');
 if(bytes>PSD_LIMITS.importBytes)throw Error(`PSD 文件超过 ${PSD_LIMITS.importBytes/1_000_000} MB 导入上限`);
}
export function inspectPsdHeader(buffer:ArrayBuffer){
 checkPsdImportSize(buffer.byteLength);
 const v=new DataView(buffer),signature=String.fromCharCode(...new Uint8Array(buffer,0,4));
 if(signature!=='8BPS'||v.getUint16(4)!==1)throw Error('请选择标准 PSD 文件，暂不支持 PSB');
 const height=v.getUint32(14),width=v.getUint32(18),depth=v.getUint16(22),mode=v.getUint16(24);
 if(width<64||height<64||width>8000||height>8000||width*height>24_000_000)throw Error('PSD 画布须为 64–8000 像素，总计不超过 2400 万像素');
 if(depth!==8||![1,3].includes(mode))throw Error('请先将 PSD 转为 8 位 RGB 或灰度模式');
 return{width,height};
}

/** ag-psd returns a view into a larger writer allocation; do not expose trailing capacity. */
export function exactPsdBuffer(bytes:Uint8Array):ArrayBuffer{return Uint8Array.from(bytes).buffer;}
