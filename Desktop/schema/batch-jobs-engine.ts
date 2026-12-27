import {walkElements,type BatchItemInput,type BatchSpec,type Template} from './index';
/** Reuse the existing renderer with frozen image matches, not today's mutable asset-name list. */
export function materializeJobRow(template:Template,spec:BatchSpec,input:BatchItemInput){
 const copy=structuredClone(template),images=new Map(input.images.map(i=>[i.elementId,i]));
 for(const e of walkElements(copy.design.elements)){const image=images.get(e.id);if(e.type==='image'&&image){e.src=image.src;if(image.assetId)e.assetId=image.assetId;else delete e.assetId;}}
 const renderSpec:BatchSpec={...structuredClone(spec),rows:spec.rows.map(row=>row.id===input.row.id?structuredClone(input.row):structuredClone(row)),bindings:spec.bindings.filter(b=>!images.has(b.elementId)),imageOverrides:[]};
 return {template:copy,spec:renderSpec};
}
