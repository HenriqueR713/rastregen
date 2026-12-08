import { db, prefs } from './storage.js';

export async function push(parcel, type, title, body) {
  const n = { code: parcel.code, type, title, body, at: Date.now(), read: false };
  n.id = await db.put('notifications', n);
  if (prefs.get().notify && 'Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body, tag: `${parcel.code}-${type}`, icon: 'icons/icon.svg' }); } catch { /* alguns navegadores móveis exigem SW */ }
  }
  return n;
}
export const list = async () => (await db.all('notifications')).sort((a, b) => b.at - a.at);
export const unread = async () => (await db.all('notifications')).filter(n => !n.read).length;
export async function markAllRead() { for (const n of await db.all('notifications')) if (!n.read) { n.read = true; await db.put('notifications', n); } }
export async function markRead(id) { const n = await db.get('notifications', id); if (n) { n.read = true; await db.put('notifications', n); } }
export const clear = () => db.clear('notifications');

// Só chame a partir de um clique do usuário.
export async function requestPermission() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.requestPermission();
}
