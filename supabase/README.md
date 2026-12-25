# Backend Haraka Studio

Projekt Supabase jest **współdzielony z innymi aplikacjami**. Wszystkie obiekty Haraki mają prefiks `haraka_`, a pliki leżą w prywatnym buckecie `haraka-audio`. Nie uruchamiaj tu `supabase db reset` ani `db push` bez sprawdzenia, co jeszcze jest w bazie.

## Migracje

| Plik | Zawartość |
| --- | --- |
| `20261221142310` | pokoje, multimedia, próbki głosu, RLS, bucket |
| `20261221160635` | pula kluczy AI |
| `20261221162208` | zmiana kodu pokoju |
| `20261221171328` | biblioteka odcinków i glosariusze |
| `20261221172744` | katalog seriali i stała obsada |
| `20261222141756`, `20261222142539` | formularz zgłoszeń i skrzynka |
| `20261223120000` | historia wersji odcinka, węższe uprawnienia formularza |

Pliki do `20261222142539` włącznie są kopią migracji zapisanych w bazie. Jedyna różnica: z `20261221162208` usunięto jawny kod głównego pokoju.

## Dostęp

- RLS jest włączone na każdej tabeli. Rola `anon` nie czyta żadnej tabeli bezpośrednio.
- Aplikacja używa funkcji `SECURITY DEFINER`, które sprawdzają token pokoju przez `haraka_verify_token`.
- Jedyny publiczny zapis to `INSERT` do `haraka_contact_messages` (formularz na stronie głównej).

## Funkcje

| Funkcja | Kod w repo | Sekrety |
| --- | --- | --- |
| `haraka-media` | tak | brak |
| `haraka-discord-bot` | tak | `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` |
| `haraka-ai` | **jeszcze nie** | `HARAKA_AI_ENCRYPTION_SECRET` |

`haraka-media` celowo nie importuje bibliotek: wersja z `supabase-js` pobieranym z adresu URL nie startowała po wdrożeniu (`BOOT_ERROR`), a przeglądarka pokazywała tylko „Failed to fetch”. Po każdym wdrożeniu funkcji wywołaj ją raz: odpowiedź 401 znaczy, że działa, 503 `BOOT_ERROR`, że nie wstała.

Kod `haraka-ai` trzeba pobrać z Supabase: `supabase functions download haraka-ai --project-ref <ref>`.

`DISCORD_GUILD_ID` to identyfikator serwera ekipy. Bez niego `/zgloszenia` odmawia dostępu każdemu.
