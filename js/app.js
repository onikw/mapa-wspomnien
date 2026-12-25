import { GOOGLE_CLIENT_ID } from './config.js';
import { GoogleAuth } from './google-auth.js';
import { createMap } from './map.js';
import { plural, search, sortMemories, stats } from './places.js';
import { AuthError, DriveStore } from './store-drive.js';
import { LocalStore } from './store-local.js';

const $ = id => document.getElementById(id);
const MODE = 'mapa-tryb';
const auth = new GoogleAuth(GOOGLE_CLIENT_ID);
let map, store, byId, visited = new Set(), current = null, busy = false;

// Treści od użytkowników trafiają na stronę tylko jako tekst, nigdy jako HTML.
function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.flat().filter(c => c != null && c !== false));
  return el;
}
const button = (text, onclick, className = '') => h('button', { type: 'button', textContent: text, onclick, className });

let toastTimer;
function toast(text, sticky = false) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  if (!sticky) toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 5000);
}

function openDialog(title, ...body) {
  const d = $('dialog');
  d.replaceChildren(h('h2', { textContent: title }), ...body);
  d.oncancel = e => { if (!store) e.preventDefault(); };
  if (!d.open) d.showModal();
}
const closeDialog = () => $('dialog').close();

function fail(err) {
  console.error(err);
  if (err instanceof AuthError) {
    auth.logout();
    openDialog('Zaloguj się ponownie',
      h('p', { textContent: 'Google kończy sesję po około godzinie. Po zalogowaniu wrócisz do tego samego miejsca. Jeśli coś się właśnie zapisywało, sprawdź to i w razie potrzeby powtórz.' }),
      h('div', { className: 'actions' }, button('Zaloguj przez Google', async () => {
        try { await auth.login(); closeDialog(); $('toast').textContent = ''; await refresh(); } catch (e) { fail(e); }
      }, 'primary')));
  } else toast(err instanceof TypeError ? 'Brak połączenia. Sprawdź internet i spróbuj ponownie.' : err.message);
}

// Jedna operacja naraz; formularz zostaje na ekranie, jeśli zapis się nie uda.
async function act(message, fn) {
  if (busy) return false;
  busy = true;
  document.body.setAttribute('aria-busy', 'true');
  toast(message, true);
  try { await fn(); toast(''); return true; } catch (e) { toast(''); fail(e); return false; }
  finally { busy = false; document.body.removeAttribute('aria-busy'); }
}

function showStats() {
  const s = stats(visited);
  $('stats').textContent = s.countries
    ? `${s.countries} ${plural(s.countries, 'kraj', 'kraje', 'krajów')}, ${s.states} z 50 stanów USA`
    : 'Kliknij miejsce, żeby je odsłonić';
}

async function refresh(animate = false) {
  visited = await store.visited();
  map.setVisited(visited, animate);
  showStats();
}

/* ---------- panel miejsca ---------- */

function pick(id, focus = false) {
  if (!store) return welcome();
  current = byId.get(id);
  document.body.classList.add('panel-open');
  map.select(id);
  if (focus) map.focus(id);
  renderPanel().catch(fail);
}

function closePanel() {
  current = null;
  $('panel').hidden = true;
  document.body.classList.remove('panel-open');
  map.select(null);
}

async function toggle(place, on) {
  await act(on ? 'Zaznaczam…' : 'Odznaczam…', async () => {
    await store.setVisited(place, on);
    if (on) visited.add(place.id); else visited.delete(place.id);
    map.setVisited(visited, true);
    showStats();
  });
  if (current === place) await renderPanel().catch(fail);
}

async function renderPanel() {
  const place = current, panel = $('panel'), on = visited.has(place.id);
  panel.hidden = false;
  panel.scrollTop = 0;
  panel.style.setProperty('--place', on ? map.ink(place.id) : 'var(--foil)');
  const head = h('div', { className: 'panel-head' },
    h('div', {}, h('h2', { textContent: place.name }), place.id.startsWith('US-') && h('p', { className: 'muted', textContent: 'USA' })),
    button('Zamknij', closePanel));

  if (!on) {
    panel.replaceChildren(head,
      h('div', { className: 'actions' }, button('Zaznacz jako odwiedzone', () => toggle(place, true), 'primary')),
      h('p', { className: 'muted', style: 'margin-top:14px', textContent: 'Potem dodasz tu zdjęcia i wspomnienia.' }));
    return;
  }

  const body = h('div', {}, h('p', { className: 'muted', style: 'margin-top:20px', textContent: 'Wczytuję wspomnienia…' }));
  panel.replaceChildren(head, body);
  let details;
  try { details = await store.details(place); } catch (e) {
    if (current === place) body.replaceChildren(h('div', { className: 'actions' }, button('Wczytaj ponownie', () => renderPanel().catch(fail))));
    throw e;
  }
  if (current !== place) return;
  const link = store.folderLink?.(place);
  body.replaceChildren(
    photosSection(place, details.photos),
    memoriesSection(place, details.memories),
    h('section', { className: 'actions' },
      link && h('a', { className: 'button', href: link, target: '_blank', rel: 'noopener', textContent: 'Otwórz folder na Dysku' }),
      button('Odznacz miejsce', () => confirmDialog('Odznaczyć to miejsce?', 'Zdjęcia i wspomnienia zostaną zapisane. Wrócą, gdy zaznaczysz je ponownie.', 'Odznacz', () => toggle(place, false)), 'plain')));
}

function confirmDialog(title, text, label, action) {
  openDialog(title, h('p', { textContent: text }), h('div', { className: 'actions' },
    button(label, () => { closeDialog(); action(); }, 'primary'), button('Anuluj', closeDialog)));
}

/* ---------- zdjęcia ---------- */

function picture(photo, size, holder) {
  const img = h('img', { alt: photo.name, loading: 'lazy', referrerPolicy: 'no-referrer' });
  let retried = !store.originalUrl;
  const giveUp = () => holder.replaceChildren(photo.name);
  img.onerror = () => {
    if (retried) return giveUp();
    retried = true;
    store.originalUrl(photo).then(u => { img.src = u; }, giveUp);
  };
  holder.replaceChildren(img);
  store.photoUrl(photo, size).then(u => { img.src = u; }, giveUp);
}

function photosSection(place, photos) {
  const input = h('input', { type: 'file', accept: store.accept, multiple: true, hidden: true });
  input.onchange = () => upload(place, [...input.files]);
  const grid = h('div', { className: 'photos' }, photos.map((photo, i) => {
    const holder = h('span');
    holder.style.display = 'contents';
    const tile = h('button', { type: 'button', ariaLabel: (photo.video ? 'Film ' : 'Zdjęcie ') + photo.name,
      onclick: () => (photo.video ? window.open(photo.link, '_blank', 'noopener') : view(place, photos.filter(p => !p.video), photo)) },
      holder, photo.video && h('span', { className: 'film', textContent: 'Film' }));
    picture(photo, i ? 320 : 640, holder);
    return tile;
  }));
  return h('section', {},
    h('div', { className: 'section-head' }, h('h3', { textContent: 'Zdjęcia' }), button('Dodaj zdjęcia', () => input.click()), input),
    photos.length ? grid : h('p', { className: 'muted', textContent: 'Nie ma tu jeszcze zdjęć.' }));
}

async function upload(place, files) {
  if (!files.length) return;
  let done = 0;
  const ok = await act('Wysyłam zdjęcia…', async () => {
    for (const file of files) {
      toast(`Wysyłam ${done + 1} z ${files.length}…`, true);
      await store.addPhoto(place, file);
      done++;
    }
  });
  if (!ok && done) toast(`Wysłano ${done} z ${files.length}. Dodaj pozostałe jeszcze raz.`);
  if (current === place) renderPanel().catch(fail);
}

function view(place, photos, photo) {
  const v = $('viewer');
  let i = photos.indexOf(photo);
  const move = d => { i = (i + d + photos.length) % photos.length; draw(); };
  const draw = () => {
    const p = photos[i], stage = h('div', { className: 'stage' });
    picture(p, 1920, stage);
    v.replaceChildren(stage, h('div', { className: 'bar' },
      photos.length > 1 && button('Poprzednie', () => move(-1)),
      photos.length > 1 && button('Następne', () => move(1)),
      p.link && h('a', { className: 'button', href: p.link, target: '_blank', rel: 'noopener', textContent: 'Otwórz na Dysku' }),
      p.canDelete && button('Usuń', () => confirmDialog('Usunąć zdjęcie?',
        store.kind === 'drive' ? 'Trafi do kosza na Dysku Google, skąd przez 30 dni można je przywrócić.' : 'Zniknie z tej przeglądarki na stałe.', 'Usuń zdjęcie',
        async () => { if (await act('Usuwam…', () => store.deletePhoto(p))) { v.close(); renderPanel().catch(fail); } }), 'danger'),
      button('Zamknij', () => v.close())));
  };
  v.onkeydown = e => { if (e.key === 'ArrowLeft') move(-1); if (e.key === 'ArrowRight') move(1); };
  draw();
  v.showModal();
}

/* ---------- wspomnienia ---------- */

function memoriesSection(place, memories) {
  const section = h('section');
  const show = () => section.replaceChildren(
    h('div', { className: 'section-head' }, h('h3', { textContent: 'Wspomnienia' }), button('Dodaj wspomnienie', () => edit())),
    ...(memories.length ? sortMemories(memories).map(card) : [h('p', { className: 'muted', textContent: 'Co warto zapamiętać z tego miejsca?' })]));
  const card = m => h('article', { className: 'memory' },
    h('h3', { textContent: m.title }),
    (m.date || m.author) && h('div', { className: 'muted', textContent: [m.date && new Date(m.date + 'T12:00').toLocaleDateString('pl-PL', { dateStyle: 'long' }), m.author].filter(Boolean).join(', ') }),
    m.text && h('p', { textContent: m.text }),
    h('div', { className: 'actions' },
      button('Edytuj', () => edit(m), 'plain'),
      button('Usuń', () => confirmDialog('Usunąć wspomnienie?', `„${m.title}” zniknie na stałe.`, 'Usuń wspomnienie', async () => {
        if (await act('Usuwam…', () => store.deleteMemory(place, m.id)) && current === place) renderPanel().catch(fail);
      }), 'plain danger')));
  const edit = (m = {}) => {
    const title = h('input', { value: m.title || '', required: true, maxLength: 120 });
    const date = h('input', { type: 'date', value: m.date || '' });
    const text = h('textarea', { value: m.text || '' });
    const form = h('form', {},
      h('label', {}, 'Tytuł', title), h('label', {}, 'Data', date), h('label', {}, 'Opis', text),
      h('div', { className: 'actions' }, h('button', { className: 'primary', textContent: 'Zapisz wspomnienie' }), button('Anuluj', show)));
    const id = m.id || crypto.randomUUID();
    form.onsubmit = async e => {
      e.preventDefault();
      const memory = { id, title: title.value.trim(), date: date.value, text: text.value.trim() };
      if (!memory.title) return title.focus();
      if (await act('Zapisuję…', () => store.saveMemory(place, memory)) && current === place) renderPanel().catch(fail);
    };
    section.replaceChildren(form);
    title.focus();
  };
  show();
  return section;
}

/* ---------- start i konto ---------- */

function welcome() {
  const ready = Boolean(GOOGLE_CLIENT_ID);
  if (ready) auth.load().catch(() => {}); // wcześniej, żeby okno logowania nie zostało zablokowane
  const login = button('Zaloguj przez Google', () => startDrive(true), 'primary');
  login.disabled = !ready;
  openDialog('Mapa wspomnień',
    h('p', { textContent: 'Odsłaniaj kraje i stany, w których już byliście, i dodawaj do nich zdjęcia oraz wspomnienia. Wszystko zapisuje się w prywatnym folderze na Dysku Google.' }),
    !ready && h('p', { className: 'muted', textContent: 'Logowanie ruszy po wpisaniu identyfikatora Google w pliku js/config.js. Instrukcja jest w README.' }),
    h('div', { className: 'stack' }, login, button('Wypróbuj bez logowania', startLocal)));
}

async function begin(next) {
  store = next;
  await refresh();
  accountBar();
  closeDialog();
}

async function startLocal() {
  try {
    const s = new LocalStore();
    await s.init();
    await begin(s);
    localStorage.setItem(MODE, 'local');
  } catch (e) { store = null; fail(e); }
}

async function startDrive(interactive) {
  try {
    if (interactive) await auth.login();
    toast('Wczytuję mapę z Dysku…', true);
    const s = new DriveStore(auth.token, map.places);
    const found = await s.init();
    toast('');
    if (!found) return chooseRoot(s);
    await begin(s);
    localStorage.removeItem(MODE);
  } catch (e) {
    store = null;
    toast('');
    if (e instanceof AuthError) auth.logout();
    welcome();
    toast(e instanceof TypeError ? 'Brak połączenia z Google. Spróbuj ponownie.' : e.message);
  }
}

function chooseRoot(s) {
  openDialog('Nie ma jeszcze mapy na tym koncie',
    h('p', { textContent: 'Jeśli druga osoba ma już mapę, poproś ją o udostępnienie i sprawdź ponownie. W przeciwnym razie utwórz nową.' }),
    h('div', { className: 'stack' },
      button('Utwórz nową mapę', async () => { if (await act('Tworzę folder na Dysku…', () => s.createRoot())) startDrive(false); }, 'primary'),
      button('Sprawdź ponownie', () => startDrive(false))));
}

function accountBar() {
  $('account').replaceChildren(button(store.kind === 'local' ? 'Tryb próbny' : 'Konto', store.kind === 'local' ? localInfo : driveInfo));
}

function leave() {
  auth.logout();
  localStorage.removeItem(MODE);
  location.reload();
}

function localInfo() {
  openDialog('Tryb próbny',
    h('p', { textContent: 'Zaznaczenia i zdjęcia są zapisane tylko w tej przeglądarce. Nie przeniosą się na Dysk Google po zalogowaniu.' }),
    h('div', { className: 'actions' }, button('Przejdź do logowania', leave, 'primary'), button('Zostań tutaj', closeDialog)));
}

function driveInfo() {
  const email = h('input', { type: 'email', required: true, autocomplete: 'off' });
  const form = h('form', {}, h('label', {}, 'Adres Gmail drugiej osoby', email), h('div', { className: 'actions' }, h('button', { className: 'primary', textContent: 'Udostępnij mapę' })));
  form.onsubmit = async e => {
    e.preventDefault();
    if (await act('Udostępniam…', () => store.share(email.value.trim()))) { closeDialog(); toast('Mapa udostępniona. Google wyśle wiadomość z linkiem do folderu.'); }
  };
  openDialog('Wspólna mapa',
    h('p', { textContent: `Zalogowane konto: ${store.author}. Osoba, której udostępnisz mapę, może dodawać i zmieniać miejsca, zdjęcia oraz wspomnienia.` }),
    form,
    h('div', { className: 'actions' }, h('a', { className: 'button', href: store.root.webViewLink, target: '_blank', rel: 'noopener', textContent: 'Folder na Dysku' }),
      button('Wyloguj', leave), button('Zamknij', closeDialog)));
}

/* ---------- wyszukiwarka ---------- */

function setupSearch() {
  const input = $('search'), list = $('results');
  const choose = p => { input.value = ''; list.hidden = true; input.blur(); pick(p.id, true); };
  input.oninput = () => {
    const found = search(map.places, input.value);
    list.hidden = !input.value.trim();
    list.replaceChildren(...(found.length ? found.map(p => {
      const b = button('', () => choose(p));
      b.append(p.name, h('span', { textContent: p.id.startsWith('US-') ? 'USA' : '' }));
      return h('li', {}, b);
    }) : [h('li', { className: 'muted', style: 'padding:9px 12px', textContent: 'Nie ma takiego kraju ani stanu.' })]));
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') { const [p] = search(map.places, input.value); if (p) choose(p); }
    if (e.key === 'Escape') { input.value = ''; list.hidden = true; e.stopPropagation(); }
  };
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.search')) list.hidden = true; });
}

async function main() {
  map = await createMap($('map'), id => pick(id));
  byId = new Map(map.places.map(p => [p.id, p]));
  setupSearch();
  showStats();
  $('world').onclick = map.showWorld;
  $('usa').onclick = map.showUsa;
  $('plus').onclick = () => map.zoomBy(1.8);
  $('minus').onclick = () => map.zoomBy(1 / 1.8);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && current && !document.querySelector('dialog[open]') && !$('panel').querySelector('form')) closePanel();
  });
  // Zmiany drugiej osoby pojawiają się po powrocie do karty.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && store?.kind === 'drive' && !busy && auth.token()) refresh().catch(fail);
  });
  if (GOOGLE_CLIENT_ID && auth.token()) await startDrive(false);
  else if (localStorage.getItem(MODE) === 'local') await startLocal();
  else welcome();
}
main().catch(e => toast(e.message, true));
