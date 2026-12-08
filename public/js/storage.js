
// LocalStorage: encomendas, apelidos, preferências.
// IndexedDB: histórico completo, notificações, geocodificação.
const K = { parcels: 'pv.parcels', prefs: 'pv.prefs' };

export const ls = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v === null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },

  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
};

// Remove documentos pessoais que tenham sido salvos em versões anteriores.
// Preserva todos os outros dados das encomendas.
const savedParcels = ls.get(K.parcels, []);

if (Array.isArray(savedParcels)) {
  let changed = false;

  const cleanedParcels = savedParcels.map(parcel => {
    if (!parcel || typeof parcel !== 'object') return parcel;

    if (!Object.prototype.hasOwnProperty.call(parcel, 'document')) {
      return parcel;
    }

    changed = true;

    const { document, ...safeParcel } = parcel;
    return safeParcel;
  });

  if (changed) {
    ls.set(K.parcels, cleanedParcels);
  }
}

const DEFAULT_PREFS = {
  demo: false,
  notify: false,
  filter: 'all',
  autoRefresh: true
};

export const prefs = {
  get() {
    return { ...DEFAULT_PREFS, ...ls.get(K.prefs, {}) };
  },

  set(patch) {
    const p = { ...prefs.get(), ...patch };
    ls.set(K.prefs, p);
    return p;
  },
};

export const normCode = (c) =>
  String(c || '').trim().toUpperCase().replace(/\s+/g, '');

export const parcels = {
  all() {
    const v = ls.get(K.parcels, []);
    return Array.isArray(v) ? v : [];
  },

  save(list) {
    return ls.set(K.parcels, list);
  },

  find(code) {
    return parcels.all().find(p => p.code === code);
  },

  add(p) {
    const list = parcels.all();

    if (list.some(x => x.code === p.code)) {
      throw new Error('duplicate');
    }

    list.unshift({
      addedAt: Date.now(),
      ...p
    });

    if (!parcels.save(list)) {
      throw new Error('quota');
    }
  },

  update(code, patch) {
    const list = parcels.all();
    const i = list.findIndex(x => x.code === code);

    if (i < 0) return;

    list[i] = { ...list[i], ...patch };
    parcels.save(list);
  },

  async remove(code) {
    // Remove nos dois armazenamentos para evitar inconsistência.
    parcels.save(parcels.all().filter(x => x.code !== code));

    await db.del('tracking', code);
    await db.deleteWhere('queries', 'code', code);
  },
};

// ---- IndexedDB ----
let dbp;

function open() {
  if (dbp) return dbp;

  dbp = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      return reject(new Error('no-idb'));
    }

    const r = indexedDB.open('pv-db', 1);

    r.onupgradeneeded = () => {
      const d = r.result;

      d.createObjectStore('tracking', { keyPath: 'code' });
      d.createObjectStore('notifications', {
        keyPath: 'id',
        autoIncrement: true
      });
      d.createObjectStore('geo', { keyPath: 'key' });
      d.createObjectStore('queries', {
        keyPath: 'id',
        autoIncrement: true
      }).createIndex('code', 'code');
    };

    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

  return dbp;
}

const wrap = (req) => new Promise((res, rej) => {
  req.onsuccess = () => res(req.result);
  req.onerror = () => rej(req.error);
});

async function store(name, mode = 'readonly') {
  return (await open()).transaction(name, mode).objectStore(name);
}

export const db = {
  async get(s, k) {
    try {
      return await wrap((await store(s)).get(k));
    } catch {
      return undefined;
    }
  },

  async put(s, v) {
    try {
      return await wrap((await store(s, 'readwrite')).put(v));
    } catch {
      return undefined;
    }
  },

  async del(s, k) {
    try {
      return await wrap((await store(s, 'readwrite')).delete(k));
    } catch {
      return undefined;
    }
  },

  async all(s) {
    try {
      return await wrap((await store(s)).getAll());
    } catch {
      return [];
    }
  },

  async clear(s) {
    try {
      return await wrap((await store(s, 'readwrite')).clear());
    } catch {
      return undefined;
    }
  },

  async deleteWhere(s, index, val) {
    try {
      const st = await store(s, 'readwrite');
      const keys = await wrap(st.index(index).getAllKeys(val));

      await Promise.all(
        keys.map(k => wrap(st.delete(k)))
      );
    } catch {
      // Ignora erros de exclusão.
    }
  },
};

// Reconciliação: remove do IndexedDB registros de encomendas
// que não existem mais no LocalStorage.
export async function reconcile() {
  const codes = new Set(parcels.all().map(p => p.code));

  for (const r of await db.all('tracking')) {
    if (!codes.has(r.code)) {
      await db.del('tracking', r.code);
    }
  }

  for (const q of await db.all('queries')) {
    if (!codes.has(q.code)) {
      await db.del('queries', q.id);
    }
  }
}
