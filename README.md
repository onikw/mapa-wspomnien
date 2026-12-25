# Mapa wspomnień

Mapa świata w stylu zdrapki. Zaznaczasz odwiedzone kraje i stany USA, a pod każdym miejscem trzymasz zdjęcia i wspomnienia. W tym repo jest tylko kod. Zdjęcia i opisy leżą w prywatnym folderze na Dysku Google.

## Uruchomienie lokalnie

```sh
npm start
```

Otwórz http://localhost:8080. Bez konfiguracji Google działa tryb próbny, który zapisuje dane tylko w przeglądarce.

## Podłączenie Dysku Google (raz)

1. Wejdź na https://console.cloud.google.com i utwórz nowy projekt, np. `mapa-wspomnien`.
2. Włącz **Google Drive API**: https://console.cloud.google.com/apis/library/drive.googleapis.com
3. Otwórz **Google Auth Platform** (https://console.cloud.google.com/auth/overview), kliknij **Get started**, podaj nazwę aplikacji i swój e-mail, a jako odbiorców wybierz **External**.
4. W **Audience** zostaw status **Testing** i dodaj w **Test users** adresy Gmail obu osób.
5. W **Data Access** dodaj zakres `https://www.googleapis.com/auth/drive`.
6. W **Clients** utwórz klienta typu **Web application**. W **Authorized JavaScript origins** wpisz:
   - `http://localhost:8080`
   - `https://onikw.github.io`
7. Skopiuj **Client ID** (kończy się na `.apps.googleusercontent.com`) do `js/config.js`. Client ID nie jest hasłem i może być publiczny. **Client secret nie jest potrzebny, nie wklejaj go do repo.**

Przy logowaniu Google ostrzeże, że aplikacja jest niezweryfikowana. To normalne dla własnej aplikacji w trybie testowym: wybierz **Kontynuuj**.

## Wspólna mapa

1. Pierwsza osoba loguje się, wybiera **Utwórz nową mapę**, a potem w **Konto** podaje Gmail drugiej osoby.
2. Druga osoba loguje się na tej samej stronie i od razu widzi wspólną mapę. Nie powinna tworzyć nowej.

## Warto wiedzieć

- Każde miejsce ma folder, np. `Mapa wspomnień/USA – Utah`. Zdjęcia można wrzucać do niego także bezpośrednio na Dysku.
- Odznaczenie miejsca nie usuwa zdjęć ani opisów.
- Aplikacja prosi o dostęp do całego Dysku, bo węższe uprawnienie nie pozwala czytać ręcznie wrzuconych zdjęć. Używa tylko folderu mapy. Token zostaje w karcie przeglądarki i wygasa po około godzinie.
- W trybie testowym Google co 7 dni ponownie pyta o zgodę.
- Terytoria zależne, np. Grenlandia, liczą się jako osobne kraje.

Testy: `npm test`.
