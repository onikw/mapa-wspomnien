// Pełny zakres Dysku jest potrzebny, żeby aplikacja widziała zdjęcia wrzucone ręcznie
// do folderu i pliki dodane przez drugą osobę. Token żyje około godziny, tylko w tej karcie.
const SCOPE = 'https://www.googleapis.com/auth/drive';
const KEY = 'mapa-token';

export class GoogleAuth {
  constructor(clientId) { this.clientId = clientId; }

  load() {
    return this.ready ??= new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok;
      s.onerror = () => { this.ready = null; fail(new Error('Nie udało się wczytać logowania Google. Sprawdź internet lub blokadę reklam.')); };
      document.head.append(s);
    });
  }

  token = () => {
    const t = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return t && t.expires > Date.now() ? t.value : null;
  };

  async login() {
    await this.load();
    return new Promise((ok, fail) => {
      google.accounts.oauth2.initTokenClient({
        client_id: this.clientId, scope: SCOPE,
        callback: r => {
          if (r.error) return fail(new Error('Google nie zalogował: ' + (r.error_description || r.error)));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return fail(new Error('Zaznacz zgodę na dostęp do Dysku. Bez niej mapa nie ma gdzie zapisywać.'));
          sessionStorage.setItem(KEY, JSON.stringify({ value: r.access_token, expires: Date.now() + (r.expires_in - 60) * 1000 }));
          ok();
        },
        error_callback: e => fail(new Error(e.type === 'popup_failed_to_open' ? 'Przeglądarka zablokowała okno logowania. Zezwól na wyskakujące okna.' : 'Okno logowania zostało zamknięte.')),
      }).requestAccessToken({ prompt: '' });
    });
  }

  logout() { sessionStorage.removeItem(KEY); }
}
