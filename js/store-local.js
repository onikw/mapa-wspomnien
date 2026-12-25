// Zapis w tej przeglądarce (IndexedDB). Ten sam interfejs co store-drive.js.
import { upsertMemory } from './places.js';

const wrap = req => new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });

export class LocalStore {
  kind = 'local';
  accept = 'image/*';
  urls = new Map();

  async init() {
    const req = indexedDB.open('mapa-wspomnien', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('places', { keyPath: 'id' });
      req.result.createObjectStore('photos', { keyPath: 'id' }).createIndex('place', 'placeId');
    };
    this.db = await wrap(req);
  }

  os(name, mode = 'readonly') { return this.db.transaction(name, mode).objectStore(name); }

  async visited() {
    return new Set((await wrap(this.os('places').getAll())).filter(p => p.visited).map(p => p.id));
  }

  async change(id, fn) {
    const os = this.os('places', 'readwrite');
    const place = (await wrap(os.get(id))) || { id, visited: false, memories: [] };
    await wrap(os.put({ ...place, ...fn(place) }));
  }

  setVisited(place, visited) { return this.change(place.id, () => ({ visited })); }
  saveMemory(place, memory) { return this.change(place.id, p => ({ memories: upsertMemory(p.memories, memory) })); }
  deleteMemory(place, id) { return this.change(place.id, p => ({ memories: p.memories.filter(m => m.id !== id) })); }

  async details(place) {
    const p = await wrap(this.os('places').get(place.id));
    const photos = await wrap(this.os('photos').index('place').getAll(place.id));
    return {
      memories: p?.memories || [],
      photos: photos.sort((a, b) => a.added - b.added).map(f => ({ id: f.id, name: f.name, blob: f.blob, canDelete: true })),
    };
  }

  addPhoto(place, file) {
    return wrap(this.os('photos', 'readwrite').put({ id: crypto.randomUUID(), placeId: place.id, name: file.name, blob: file, added: Date.now() }));
  }

  deletePhoto(photo) { return wrap(this.os('photos', 'readwrite').delete(photo.id)); }

  async photoUrl(photo) {
    if (!this.urls.has(photo.id)) this.urls.set(photo.id, URL.createObjectURL(photo.blob));
    return this.urls.get(photo.id);
  }
}
