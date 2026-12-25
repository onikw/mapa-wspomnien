import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError, DriveStore } from '../js/store-drive.js';

// Mały udawany Dysk: tyle API, ile używa aplikacja.
function fakeDrive() {
  const files = [];
  let n = 0;
  const reply = (body, headers) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { headers });
  const fetch = async (url, { method = 'GET', body } = {}) => {
    const u = new URL(url), id = u.pathname.split('/files/')[1];
    if (u.pathname.endsWith('/about')) return reply({ user: { displayName: 'Test' } });
    if (method === 'GET' && !id) {
      const q = u.searchParams.get('q');
      const parent = q.match(/'([^']+)' in parents/)?.[1], name = q.match(/^.*name='([^']+)'/)?.[1];
      return reply({ files: files.filter(f => !f.trashed
        && (parent ? f.parents?.includes(parent) : true)
        && (name ? f.name === name : true)
        && (q.includes("mimeType='application/vnd.google-apps.folder'") ? f.mimeType.endsWith('folder') : true)
        && (q.includes("contains 'image/'") ? /^(image|video)/.test(f.mimeType) : true)) });
    }
    if (method === 'GET') return reply(files.find(f => f.id === id).content);
    if (method === 'POST') {
      const f = { id: 'f' + ++n, ...JSON.parse(body) };
      files.push(f);
      return reply(f, { Location: `https://www.googleapis.com/upload/drive/v3/files/${f.id}` });
    }
    const f = files.find(x => x.id === id);
    if (method === 'PUT' || u.pathname.startsWith('/upload')) f.content = body;
    else Object.assign(f, JSON.parse(body));
    return reply(f);
  };
  return { files, fetch };
}
const utah = { id: 'US-UT', name: 'Utah', en: 'Utah' };
async function setup() {
  const drive = fakeDrive();
  const open = async () => { const s = new DriveStore(() => 't', [utah], drive.fetch); s.found = await s.init(); return s; };
  const a = await open();
  assert.equal(a.found, false);
  await a.createRoot();
  await a.visited();
  return { drive, open, a };
}

test('dwa szybkie kliknięcia tworzą jeden folder', async () => {
  const { drive, a } = await setup();
  await Promise.all([a.setVisited(utah, true), a.setVisited(utah, true)]);
  assert.equal(drive.files.filter(f => f.name === 'USA – Utah').length, 1);
});
test('odznaczenie zachowuje wspomnienia', async () => {
  const { a } = await setup();
  await a.setVisited(utah, true);
  await a.saveMemory(utah, { id: '1', title: 'Zion' });
  await a.setVisited(utah, false);
  assert.equal((await a.visited()).size, 0);
  await a.setVisited(utah, true);
  assert.equal((await a.details(utah)).memories[0].title, 'Zion');
});
test('wpisy dwóch osób nie nadpisują się', async () => {
  const { open, a } = await setup();
  await a.setVisited(utah, true);
  const b = await open();
  assert.deepEqual([...await b.visited()], ['US-UT']);
  await a.saveMemory(utah, { id: '1', title: 'A' });
  await b.saveMemory(utah, { id: '2', title: 'B' });
  assert.deepEqual((await a.details(utah)).memories.map(m => m.title), ['A', 'B']);
});
test('ręcznie utworzony folder działa', async () => {
  const { drive, a } = await setup();
  drive.files.push({ id: 'x', name: 'USA – Utah', mimeType: 'application/vnd.google-apps.folder', parents: [a.root.id] });
  assert.deepEqual([...await a.visited()], ['US-UT']);
});
test('zdjęcie trafia do folderu miejsca', async () => {
  const { a } = await setup();
  await a.setVisited(utah, true);
  await a.addPhoto(utah, new File(['x'], 'zion.jpg', { type: 'image/jpeg' }));
  const { photos } = await a.details(utah);
  assert.equal(photos[0].name, 'zion.jpg');
  await a.deletePhoto(photos[0]);
  assert.equal((await a.details(utah)).photos.length, 0);
});
test('uszkodzony plik nie zostaje nadpisany', async () => {
  const { drive, a } = await setup();
  await a.setVisited(utah, true);
  await a.saveMemory(utah, { id: '1', title: 'A' });
  const file = drive.files.find(f => f.name === 'wspomnienia.json');
  file.content = '{zepsute';
  await assert.rejects(a.saveMemory(utah, { id: '2', title: 'B' }), /uszkodzony/);
  assert.equal(file.content, '{zepsute');
});
test('brak tokenu i 401 proszą o logowanie', async () => {
  await assert.rejects(new DriveStore(() => null, []).init(), AuthError);
  await assert.rejects(new DriveStore(() => 't', [], async () => new Response('{}', { status: 401 })).init(), AuthError);
});
