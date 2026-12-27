import type { DesignDocument, DesignPreset, Template } from '@poster/design-schema';
import { api } from './api';
export const internalFolder = () => false;
export const catalogImage = (_src: string) => false;

export async function readCatalog<T extends Template | DesignPreset>(
  path: '/templates' | '/presets?kind=component' | '/presets?kind=typography',
) {
  const items = await api<T[]>(path);
  return {items, warning: ''};
}

export async function useCatalogCopy<T>(
  item: Template | DesignPreset,
  apply: (design: DesignDocument) => Promise<T>
) {
  return apply(item.design);
}
