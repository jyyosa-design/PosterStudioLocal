import {presetFromRecipe, type PresetKind, type DesignPreset} from './index';
import {studioTypography,studioComponents} from './studio';
import scienceTypography from '../visual/science-typography.json';
import deconstructTypography from '../visual/deconstruct-typography.json';
import scienceComponents from '../visual/science-components.json';
import deconstructComponents from '../visual/deconstruct-components.json';
import {typographyRecipes} from './typography-recipes';
import {componentRecipes} from './components';
import type {PresetRecipe} from './recipe-types';
export const typography=[...typographyRecipes,...scienceTypography as PresetRecipe[],...deconstructTypography as PresetRecipe[],...studioTypography];
export const components=[...componentRecipes,...scienceComponents as PresetRecipe[],...deconstructComponents as PresetRecipe[],...studioComponents];
export function getBuiltInPresets(kind?:PresetKind):DesignPreset[]{return [...(kind==='component'?[]:typography.map(r=>presetFromRecipe(r,'typography'))),...(kind==='typography'?[]:components.map(r=>presetFromRecipe(r,'component')))];}
