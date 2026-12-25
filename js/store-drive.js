// Zapis na Dysku Google:
//   Mapa wspomnień/            folder główny, udostępniany drugiej osobie
//     USA – Utah/              jeden folder na miejsce
//       wspomnienia.json       opisy
//       *.jpg                  zdjęcia (można je też wrzucać ręcznie na Dysku)
import { folderName, upsertMemory } from './places.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
const ROOT_NAME = 'Mapa wspomnień';
const MEMORIES = 'wspomnienia.json';

export class AuthError extends Error {}

export class DriveStore {
  kind = 'drive';
  accept = 'image/*,video/*';
  folders = new Map(); // id miejsca -> { id, visited, webViewLink }
  blobs = new Map();
  queue = Promise.resolve();

  constructor(getToken, places, fetchFn = (...a) => fetch(...a)) {
    this.getToken = getToken;
    this.places = places;
    this.fetch = fetchFn;
  }

  async request(url, { json, headers, ...opts } = {}) {
    const token = this.getToken();
    if (!token) throw new AuthError('Sesja Google wygasła.');
    const res = await this.fetch(url, {
      ...opts,
      headers: { ...headers, Authorization: `Bearer ${token}`, ...(json && { 'Content-Type': 'application/json; charset=UTF-8' }) },
      ...(json && { body: JSON.stringify(json) }),
    });
    if (res.status === 401) throw new AuthError('Sesja Google wygasła.');
    if (!res.ok) {
      const detail = await res.json().then(j => j.error?.message, () => '');
      throw new Error(`Dysk Google odrzucił operację (${res.status}). ${detail || ''}`.trim());
    }
    return res;
  }

  async list(q, fields, orderBy = 'createdTime') {
    const files = [];
    let pageToken;
    do {
      const params = new URLSearchParams({ q, orderBy, pageSize: '1000', fields: `nextPageToken,files(${fields})`, ...(pageToken && { pageToken }) });
      const page = await (await this.request(`${API}/files?${params}`)).json();
      files.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  }

  // Zapisy idą po kolei, żeby szybkie kliknięcia nie zakładały dwóch folderów.
  serial(fn) {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {});
    return run;
  }

  // Zwraca false, gdy na Dysku nie ma jeszcze żadnej mapy.
  async init() {
    const about = await (await this.request(`${API}/about?fields=user(displayName)`)).json();
    this.author = about.user.displayName;
    const roots = await this.list(
      `mimeType='${FOLDER}' and trashed=false and (appProperties has { key='mapaWspomnien' and value='root' } or name='${ROOT_NAME}')`,
      'id,webViewLink,createdTime');
    this.root = roots[0];
    return Boolean(this.root);
  }

  async createRoot() {
    this.root = await this.createFolder(ROOT_NAME, { mapaWspomnien: 'root' });
  }

  async createFolder(name, appProperties, parent) {
    const res = await this.request(`${API}/files?fields=id,webViewLink`, {
      method: 'POST', json: { name, mimeType: FOLDER, appProperties, ...(parent && { parents: [parent] }) },
    });
    return res.json();
  }

  async visited() {
    const files = await this.list(`'${this.root.id}' in parents and mimeType='${FOLDER}' and trashed=false`, 'id,name,webViewLink,appProperties');
    const byName = new Map(this.places.map(p => [folderName(p).normalize(), p.id]));
    const folders = new Map();
    for (const f of files) {
      const id = f.appProperties?.miejsce || byName.get(f.name.normalize());
      if (id && !folders.has(id)) folders.set(id, { id: f.id, webViewLink: f.webViewLink, visited: f.appProperties?.odwiedzone !== 'nie' });
    }
    this.folders = folders;
    return new Set([...folders].filter(([, f]) => f.visited).map(([id]) => id));
  }

  // Odznaczenie zmienia tylko etykietę folderu: zdjęcia i opisy zostają.
  setVisited(place, visited) {
    return this.serial(async () => {
      const appProperties = { miejsce: place.id, odwiedzone: visited ? 'tak' : 'nie' };
      const known = this.folders.get(place.id);
      if (known) {
        await this.request(`${API}/files/${known.id}?fields=id`, { method: 'PATCH', json: { appProperties } });
        known.visited = visited;
      } else if (visited) {
        const f = await this.createFolder(folderName(place), appProperties, this.root.id);
        this.folders.set(place.id, { ...f, visited });
      }
    });
  }

  folder(place) {
    const f = this.folders.get(place.id);
    if (!f) throw new Error('To miejsce nie ma jeszcze folderu na Dysku. Zaznacz je najpierw jako odwiedzone.');
    return f;
  }

  folderLink(place) { return this.folders.get(place.id)?.webViewLink; }

  async readMemories(folderId) {
    const [file] = await this.list(`'${folderId}' in parents and name='${MEMORIES}' and trashed=false`, 'id');
    if (!file) return { memories: [] };
    const text = await (await this.request(`${API}/files/${file.id}?alt=media`)).text();
    try {
      const { memories } = JSON.parse(text);
      if (!Array.isArray(memories)) throw 0;
      return { fileId: file.id, memories };
    } catch {
      throw new Error(`Plik ${MEMORIES} na Dysku jest uszkodzony. Przywróć jego wcześniejszą wersję na Dysku.`);
    }
  }

  // Przed zapisem czyta świeżą wersję, więc wpisy drugiej osoby nie giną.
  changeMemories(place, fn) {
    return this.serial(async () => {
      const folderId = this.folder(place).id;
      let { fileId, memories } = await this.readMemories(folderId);
      if (!fileId) {
        const res = await this.request(`${API}/files?fields=id`, { method: 'POST', json: { name: MEMORIES, mimeType: 'application/json', parents: [folderId] } });
        fileId = (await res.json()).id;
      }
      await this.request(`${UPLOAD}/files/${fileId}?uploadType=media&fields=id`, { method: 'PATCH', json: { memories: fn(memories) } });
    });
  }

  saveMemory(place, memory) {
    return this.changeMemories(place, list => upsertMemory(list, list.some(m => m.id === memory.id) ? memory : { ...memory, author: this.author }));
  }

  deleteMemory(place, id) { return this.changeMemories(place, list => list.filter(m => m.id !== id)); }

  async details(place) {
    const { id } = this.folder(place);
    const [{ memories }, files] = await Promise.all([
      this.readMemories(id),
      this.list(`'${id}' in parents and trashed=false and (mimeType contains 'image/' or mimeType contains 'video/')`,
        'id,name,mimeType,thumbnailLink,webViewLink,capabilities(canTrash)'),
    ]);
    return {
      memories,
      photos: files.map(f => ({
        id: f.id, name: f.name, thumb: f.thumbnailLink, link: f.webViewLink,
        video: f.mimeType.startsWith('video/'), canDelete: f.capabilities?.canTrash,
      })),
    };
  }

  async addPhoto(place, file) {
    const type = file.type || 'application/octet-stream';
    const start = await this.request(`${UPLOAD}/files?uploadType=resumable&fields=id`, {
      method: 'POST', headers: { 'X-Upload-Content-Type': type },
      json: { name: file.name, mimeType: type, parents: [this.folder(place).id] },
    });
    await this.request(start.headers.get('Location'), { method: 'PUT', headers: { 'Content-Type': type }, body: file });
  }

  deletePhoto(photo) {
    return this.request(`${API}/files/${photo.id}?fields=id`, { method: 'PATCH', json: { trashed: true } });
  }

  // Miniatury Google obsługują też HEIC; świeżo wgrane pliki jeszcze ich nie mają.
  async photoUrl(photo, size) {
    return photo.thumb ? photo.thumb.replace(/=s\d+$/, `=s${size}`) : this.originalUrl(photo);
  }

  async originalUrl(photo) {
    if (photo.video) throw new Error('Film bez miniatury');
    if (!this.blobs.has(photo.id)) {
      const blob = await (await this.request(`${API}/files/${photo.id}?alt=media`)).blob();
      this.blobs.set(photo.id, URL.createObjectURL(blob));
    }
    return this.blobs.get(photo.id);
  }

  async share(email) {
    await this.request(`${API}/files/${this.root.id}/permissions?sendNotificationEmail=true`, {
      method: 'POST', json: { type: 'user', role: 'writer', emailAddress: email },
    });
  }
}
