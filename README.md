# ania-praca

Instancja automatu mailer-cold dla Anny Temczuk: maile w sprawie pracy (Senior UX Designer), współpracy projektowej i consultingu. Działa w całości w chmurze (Netlify), bez włączonego komputera.

- **Kolejka** to pliki JSON w `queue/`. Każdy commit z nową falą wdraża się sam.
- **Wysyłka** idzie bezpośrednio przez SMTP właściwego konta, ze stopką z `signatures/`, a kopia trafia do folderu „Wysłane" przez IMAP.
- **Skrzynki** są czytane co godzinę: odpowiedź, prośba o wypisanie albo odbicie zatrzymuje dalsze maile.
- **Panel** pod adresem strony (hasło) pokazuje kolejkę, stan kont i pozwala wstrzymać, pominąć albo zaakceptować leada.

## Jak to działa

| Element | Plik | Co robi |
|---|---|---|
| Zegar | `netlify/functions/tick.mts` | Co 15 min w dni robocze budzi wysyłkę (w oknie godzin) i raz na godzinę odczyt skrzynek |
| Wysyłka | `netlify/functions/send-background.mts` → `src/run.mjs` | Wysyła porcję maili z losowymi odstępami 20–45 s |
| Skrzynki | `netlify/functions/inbox-background.mts` → `src/run.mjs` | Szuka odpowiedzi, wypisań i odbić |
| Panel | `public/index.html` + `netlify/functions/api.mts` | Podgląd i sterowanie |
| Plan | `src/plan.mjs` | Kto dostaje co i kiedy: limity, follow-upy, deduplikacja |

Zasady wysyłki:

- Dni robocze (bez polskich świąt), okno 9:00–16:00 czasu warszawskiego, zmieniane w panelu.
- Limit na konto: 20 nowych maili dziennie i 30 łącznie z follow-upami (zmieniane w panelu albo w `config/accounts.json`).
- Dzienna pula jest rozkładana równo na cały dzień, a konta są przeplatane.
- Lista z dnia X wychodzi tego samego dnia, w oknie wysyłki (fala wygenerowana rano idzie od 9:00). Pole `sendFrom` w fali pozwala ustawić późniejszą datę.
- Jeden follow-up po 5 dniach roboczych od pierwszego maila, jako „Re:" w tym samym wątku, z cytatem.
- Linijka o wypisaniu jest wyłączona, poza ścieżką `PSY` (oferta usług).
- Ten sam adres w kolejnej fali tego samego konta jest pomijany.
- Odpowiedź kogokolwiek z firmy zatrzymuje maile do całej firmy z danego konta. Wypisanie i odbicie zatrzymują wszystkie konta.
- Autoresponder („poza biurem") niczego nie zatrzymuje.
- Lead z `"verified": false` (adres zgadnięty ze wzorca) czeka w panelu na akceptację.
- Jeśli funkcja padnie w trakcie wysyłania, mail dostaje status „nieznany" i **nie** idzie drugi raz. W panelu wybierasz: „Jest w Wysłanych" albo „Nie wyszedł – ponów".
- Automat startuje **wyłączony**. Włącza się go przyciskiem w panelu.

## Uruchomienie (jednorazowo)

### 1. Projekt w Netlify

Add new project → Import an existing project → GitHub → to repo. Ustawienia builda są w `netlify.toml`.

### 2. Zmienne środowiskowe

Project configuration → Environment variables, zakres **Functions**. Po zmianie wdróż ponownie.

| Zmienna | Wartość |
|---|---|
| `PANEL_PASSWORD` | Hasło do panelu, długie i losowe |
| `PANEL_VIEW_PASSWORD` | Drugie hasło, dla Anny: podgląd kolejki, treści i odpowiedzi; może zatrzymać automat, wstrzymać konto i pominąć leada, nic więcej |
| `MAIL_ANNA_PASS` | **Hasło aplikacji** Gmaila (16 znaków), nie hasło do konta |

Gmail nie przyjmuje zwykłego hasła przez SMTP/IMAP. Hasło aplikacji tworzy się na https://myaccount.google.com/apppasswords po włączeniu weryfikacji dwuetapowej. Serwery Gmaila są już w `config/accounts.json`.

### 3. CV

Dwie wersje w `attachments/`: `Anna_Temczuk_CV_Product_XR.pdf` (ścieżka `UX`) i `Anna_Temczuk_CV_Games.pdf` (ścieżka `GM`).

### 4. Test

W panelu: **Sprawdź logowanie**, potem **Mail testowy do siebie**, dopiero potem **Włącz automat**.

## Format fali

Plik `queue/<numer>_<marka>_<data>.json`. Przykład w `examples/fala.przyklad.json`.

```json
{
  "date": "2026-11-26",
  "lang": "pl",
  "leads": [
    {
      "id": "UX1",
      "email": "jan.kowalski@firma.pl",
      "name": "Jan Kowalski",
      "company": "Firma Sp. z o.o.",
      "verified": true,
      "subject": "Temat",
      "body": "Dzień dobry,\n\n…\n\nPozdrawiam,",
      "fu1": "…\n\nPozdrawiam,",
      "fu2": "…\n\nPozdrawiam,"
    }
  ]
}
```

- `id` musi być unikalne w całej kolejce. Prefiks wybiera ścieżkę: `UX` (etat produktowy), `GM` (gaming), `PR` (projekty), `PSY` (consulting) – wszystkie idą z konta `anna`. Pole `account` w fali albo leadzie ma pierwszeństwo.
- Treść to czysty tekst zakończony „Pozdrawiam,". Stopkę i linijkę o wypisaniu dokleja automat.
- `source` (adres strony z opublikowanym e-mailem) jest opcjonalne dla automatu, ale generator zawsze je wpisuje.
- `segment` i `variant` (`A`/`B`) opisują segment leada i wariant prośby; panel liczy z nich skuteczność w sekcji „Skuteczność".
- `basis` (jedno zdanie: konkret o firmie, na którym oparto treść) nie jest wysyłane; panel pokazuje je w podglądzie leada.
- `fu1` i `fu2` są opcjonalne. `lang` (`pl`/`en`/`de`) wybiera wersję linijki o wypisaniu i stopkę `signatures/<konto>.<lang>.html`, jeśli istnieje.
- `sendFrom` (data) w fali opóźnia wysyłkę; bez niego fala wychodzi w dniu z pola `date`.
- `coverLetter` (tekst listu motywacyjnego) i `letter` (ścieżka PDF) – indywidualny list dołączany do pierwszego maila obok CV. PDF tworzy `npm run letters` (wymaga Playwright/Chromium) w `attachments/letters/<ID>/`; `config/accounts.json` → `coverLetter` mówi, w których ścieżkach i od jakiej daty fali list jest wymagany. Walidacja sprawdza, czy PDF istnieje i odpowiada treści.
- `config/accounts.json` → `presentation` (`prefixes`, `from`, `files` wg języka) dokłada do pierwszego maila prezentację „Anna w Fobos" (`attachments/Anna_Temczuk_Fobos_*.pdf`). Treść i wygląd: `scripts/presentation.mjs`, po zmianie `npm run presentation`.
- `attachment` w leadzie albo `attachments` w konfiguracji konta (tu: `UX` → CV Product/XR, `GM` → CV Games) dołącza plik do pierwszego maila. Bez pliku w repo lead nie wyjdzie i pojawi się w panelu jako błąd.
- Błąd w pliku (zły adres, brak tematu, nieznany prefiks) zatrzymuje wdrożenie – `npm run validate` wypisuje, co poprawić. Poprzednia wersja działa dalej.

**Nie zmieniaj nazwy pliku fali ani `id` leadów po wdrożeniu** – stan wysyłki jest po nich zapisany i zmiana oznacza ponowną wysyłkę.

## Zamawianie leadów

Sekcja „Zamów nowe leady" w panelu uruchamia zadanie Claude'a (research → nowa fala w `queue/` → commit). To samo zadanie może działać też według harmonogramu.

1. Na https://claude.ai/code/routines otwórz zadanie „Mailer Anna – nowe leady", dodaj wyzwalacz **API** i kliknij **Generate token**. Token widać tylko raz.
2. W Netlify dodaj zmienne `ROUTINE_FIRE_URL` (pełny adres pokazany obok tokenu, kończy się na `/fire`) i `ROUTINE_FIRE_TOKEN`, potem wdróż ponownie.

Token pozwala wyłącznie uruchomić to jedno zadanie. Panel przyjmuje jedno zamówienie na 10 minut; limit po stronie Claude'a to 30 uruchomień zadania na godzinę.

Generator pracuje tylko dla marek, które mają komplet plików w `brands/` i `exclusions/` – patrz `brands/README.md`.

## Stopki

`signatures/<konto>.html`. `{{name}}` i `{{email}}` podstawiają się z konfiguracji konta. Wersja tekstowa powstaje automatycznie.

## Praca lokalna

```
npm install
npm test          # logika: limity, follow-upy, odbicia, brak dubli
npm run validate  # sprawdzenie plików w queue/
```

## Czego tu nie ma

- Haseł. Są wyłącznie w zmiennych Netlify.
- Śledzenia otwarć i kliknięć. Pogarsza dostarczalność i nie jest potrzebne.
- Logowania OAuth do Microsoft 365. Jeśli organizacja ma wyłączone logowanie hasłem do SMTP/IMAP, to konto wymaga dopisania wysyłki przez Graph API.
