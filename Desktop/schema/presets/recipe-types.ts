import type {DesignElement} from '../index';
/** Declarative local coordinates. IDs and runtime state are assigned by the loader. */
export type PresetNode = Omit<Partial<DesignElement>, 'id'|'children'> & {
  type:DesignElement['type']; name:string; x:number; y:number; width:number; height:number;
  children?:PresetNode[];
};
export interface PresetRecipe {
  id:string; name:string; category:string; tags?:string[];
  width:number; height:number; background?:string; elements:PresetNode[];
}
