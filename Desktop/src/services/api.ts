import { localRequest } from './localWorkspace';
export { ApiError } from './errors';
export const body = (data: unknown) => JSON.stringify(data);
export const message = (e: unknown) => e instanceof Error ? e.message : '操作失败，请重试';
export const isLocalWorkspace = () => true;
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  return await localRequest(path, options) as T;
}
export async function upload(file: File, category = '通用', scope = 'personal') {
  const data = new FormData();
  data.append('file', file);
  data.append('category', category);
  data.append('scope', scope);
  return api<import('@poster/design-schema').Asset>('/assets', { method: 'POST', body: data });
}
