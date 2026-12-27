import type { User } from '@poster/design-schema';

// Local identity, shared only by this installation.
let account: User | null = null;
export function setAccount(user: User | null) {
  account = user;
}
export function currentAccount() {
  return account;
}
// Machine preferences only. Never serialize a prompt, pairing code, permission, or connection.
const limits = { popup: [0, 1], nas: [0, 1], brush: [0.2, 20], feather: [0, 60], blur: [0, 14] };
type Setting = keyof typeof limits;
function key(name: Setting) {
  return 'poster:ai:v1:' + account!.id + ':' + name;
}
export function aiSetting(name: Setting, fallback: number) {
  try {
    if (account) {
      const text = localStorage.getItem(key(name));
      const value = Number(text);
      if (text && value >= limits[name][0] && value <= limits[name][1]) return value;
    }
  } catch {}
  return fallback;
}
export function rememberAI(name: Setting, value: number) {
  try {
    if (account && value >= limits[name][0] && value <= limits[name][1])
      localStorage.setItem(key(name), String(value));
  } catch {}
}
