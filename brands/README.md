# Profil – materiał dla generatora leadów

Zadanie Claude'a, które tworzy nowe fale, czyta ten folder.

| Plik | Zawartość |
|---|---|
| `brands/anna.md` | Fakty z CV, ścieżki (UX / GM / PR / PSY / IS), kryteria doboru, zasady tonu, czego nie pisać |
| `exclusions/anna.txt` | Firmy i domeny, do których już pisano albo których nie wolno ruszać – jedna pozycja w wierszu, małymi literami |
| `brands/_ids.json` | Ostatnie użyte numery ID dla każdego prefiksu; generator aktualizuje plik w commicie z falą |

Zasady:

- Generator pracuje tylko wtedy, gdy sekcja „Fakty z CV" w `brands/anna.md` jest wypełniona.
- Tylko adresy imienne konkretnych osób, opublikowane publicznie. Żadnych adresów zgadywanych ze wzorca.
- Każdy lead ma `source` (strona z opublikowanym adresem), `segment` i `basis` (konkret o firmie, na którym oparto maila).
- Każda wiadomość jest pisana od zera dla konkretnej osoby. O Annie wolno pisać tylko fakty z pliku profilu; o adresacie tylko to, co widać na jego stronie.
- Po dodaniu fali generator dopisuje firmy i domeny do `exclusions/anna.txt`.
- Treść kończy się na „Best regards," / „Pozdrawiam,". Stopkę dokleja automat; CV do ścieżki `UX` również.
