# Dziennik zmian — DerClinic CRM

Format: najnowsze na górze, zmiany pogrupowane według daty wdrożenia. Szczegóły techniczne: historia commitów
i migracje w `prisma/migrations`.

## 2026-12-02
### Dodano
- Koszt eksploatacji zabiegu: stała kwota przy usłudze (np. zużycie aparatu, 50 zł lub 150 zł), edytowana w karcie usługi z wyborem „Obowiązuje od” (od teraz, od 1. dnia miesiąca, od daty, cała historia). Doliczana do kosztów każdego zabiegu tej usługi: pomniejsza bazę wynagrodzenia specjalisty ((przychód − materiały − koszt eksploatacji) × procent) i liczy się do kosztów w analityce. W szczegółach specjalisty osobna kolumna „Eksploatacja”. Kwota jest zapisywana na wizycie, więc zmiana nie rusza wcześniejszych okresów. Migracja `20261209120000_service_operating_cost`. Migracja `20261209130000_operating_cost_defaults` ustawia domyślnie 50 zł dla chirurgicznego i laserowego usuwania zmian skórnych oraz 150 zł dla lasera tułowego (tylko usługi bez ustawionego kosztu), obowiązujące od 1 listopada 2026 — wcześniejsze wizyty zachowują koszt 0.

### Zmieniono
- Szczegóły specjalisty: przy każdej wizycie widać zastosowany procent i jego źródło („55% · wyjątek od 05.12”, „70% · ogólny”), żeby było jasne, skąd wzięła się kwota wynagrodzenia.
- Wyjątki procentowe od zabiegów: „Obowiązuje od” wybiera się przy konkretnym wyjątku (dodawanie, zmiana i usuwanie), zamiast jednego wyboru nad całą listą.
- Karta usługi: preparaty można dodawać i odłączać także jako manager i recepcja (wcześniej formularz widział tylko administrator, choć z karty produktu dało się to zrobić).
- Procent specjalisty (ogólny i wyjątki od zabiegów): pole „Obowiązuje od” — od teraz (domyślnie), od 1. dnia miesiąca, od wybranej daty albo dla całej historii. Zmiana wstecz przelicza wizyty od tego momentu; wcześniejsze zostają bez zmian. Wybór trafia do dziennika zdarzeń.
- Kalendarz: imię i nazwisko pacjenta w pierwszej linii kafelka wizyty (widoczne także przy krótkich wizytach), a wizyta opłacona w całości ma zielony znaczek ✓ (widok tygodnia, dnia, telefonu i lista dnia w miesiącu).
- Szczegóły specjalisty: gdy wizyty z okresu liczone są różnymi procentami (zmiana w historii), kafelek wynagrodzenia to opisuje zamiast pokazywać sam bieżący procent.
- Recepcja zarządza wynagrodzeniami i rozlicza pracowników: widzi zakładkę „Specjaliści” i „Rozliczenia Specjalistów” z liczbą zabiegów i wynagrodzeniami, może zmieniać procent ogólny i wyjątki od zabiegów oraz wpisywać rozliczenie niestandardowe (liczba zabiegów, wynagrodzenie). Nie widzi przychodu, kosztów materiałów ani zysku kliniki (także w odpowiedziach API). Edycja profili, kont, magazynów, lokalizacji i uprawnień pozostaje u administratora i managera.

## 2026-11-17
### Zmieniono
- Historia cen i procentów: zmiana ceny produktu albo procentu specjalisty działa od momentu zmiany i nie zmienia danych historycznych. Przy każdym zużyciu zapisywane są ceny zakupu i sprzedaży produktu z tej chwili (rozliczenia specjalistów, analityka kliniki i panel specjalisty liczą z nich, a nie z ceny bieżącej). Procent specjalisty (ogólny i wyjątki od zabiegów) ma historię zmian — wizyta jest rozliczana procentem obowiązującym w dniu wizyty. Cena zabiegu była już zapisywana przy wizycie. Dotychczasowe zużycia i procenty dostają wartości z dnia wdrożenia (wcześniejszych cen nie zapisywano). Migracja `20261117120000_price_and_percent_history`.
- Rozliczenia specjalistów: koszt materiałów liczony od ceny sprzedaży produktu (klinika kupuje za X, a specjaliście rozlicza za X+Y), nie od ceny zakupu. Dotyczy rozliczeń, podsumowania finansowego, szczegółów pracownika i rozliczenia niestandardowego (wartości standardowe). Produkt bez ceny sprzedaży rozliczany jest po cenie zakupu. Analityka kliniki (rzeczywiste koszty) nadal liczy od ceny zakupu.

### Dodano
- Szerokie tabele (magazyn, produkty, wizyty, rozliczenia i pozostałe listy): poziomy suwak przyklejony do dołu okna, widoczny także wtedy, gdy koniec tabeli jest poniżej ekranu. Działa razem z przeciąganiem tabeli myszką.
- Produkty i magazyn: kolumna „Starczy na wizyty” — czy zapas wystarczy na zaplanowane wizyty (zamiast samej średniej WOS z poprzednich tygodni). Zapotrzebowanie liczone z zaplanowanych wizyt w wybranym okresie (14 / 30 / 60 / 90 dni, domyślnie 30) według produktów przypisanych do usług; pokazuje „zostanie X” albo „brakuje X od daty (usługa)”, wizyty układane chronologicznie. Bilans liczony względem łącznego stanu produktu we wszystkich magazynach. Dostępne w zakładce Produkty oraz w każdym magazynie, także w widoku telefonu.

## 2026-11-02
### Dodano
- Kalendarz: podziałki co 15 minut (linie przerywane i etykiety 15 / 30 / 45 na osi godzin) w widoku tygodnia, dnia ze specjalistami i na telefonie. Kliknięcie w kwadrans otwiera dodawanie wizyty od tej godziny (np. 10:15).
- Płatności: przy płatności dzielonej na dwie metody (karta wizyty i POS) wpisanie kwoty w jednym wierszu od razu wylicza kwotę drugiego (np. 200 zł gotówką → reszta należności na kartę).
- Płatność gotówką: kalkulator reszty — „Klient daje” (kwota wpisana albo szybki wybór: dokładnie / 50 / 100 / 200 zł) i wyliczone „Do wydania”. Działa na karcie wizyty, w płatności dzielonej, we wspólnym rozliczeniu wizyt z dnia i w POS; kwota od klienta nie jest zapisywana.
- Magazyn: szybka zmiana stanu produktu — „Dodaj” / „Odejmij” z wyborem magazynu i ilości (przyciski +/−). Dostępna po zeskanowaniu produktu (od razu na pierwszym ekranie, termin ważności i partia z kodu GS1 uzupełniają się same), na karcie produktu (ogólnie i przy każdym magazynie) oraz na liście produktów w magazynie, także w widoku telefonu. Odejmowanie nie pozwala zdjąć więcej niż jest na stanie; zmiana trafia do dziennika zdarzeń.

## 2026-10-25
### Zmieniono
- Sprzedaż pakietu: kupujący wybierany z bazy albo dodawany w miejscu (imię, nazwisko, telefon, e-mail — bez dublowania po numerze telefonu); pakiet imienny (dla kupującego lub innego pacjenta) albo anonimowy (na okaziciela, rozliczany kodem przy wizycie dowolnego pacjenta). Pakiet może obejmować kilka usług, każdą z własną liczbą zabiegów (wiersze dodawane „+” i usuwane „−”, usługa z wyszukiwaniem); obok ceny za całość widać wartość tych zabiegów w cenach standardowych i rabat. Pozostałe zabiegi liczą się osobno dla każdej usługi.
- Sprzedaż vouchera: kupujący z bazy lub dodany w miejscu; voucher anonimowy albo imienny z dowolnym imieniem i nazwiskiem obdarowanego (zaszyfrowanym w bazie). Voucher realizuje każdy, kto poda kod.
- Karta wizyty: przy płatności voucherem lub pakietem można wpisać kod (V-… / P-…), żeby rozliczyć voucher lub pakiet anonimowy kupiony przez kogoś innego. Migracja `20261106120000_package_items_buyers`.

## 2026-10-15
### Dodano
- Rozliczenie niestandardowe specjalisty (administrator, na stronie specjalisty): ręczne wpisanie za wybrany miesiąc liczby zabiegów, przychodu, kosztu i wynagrodzenia. Wartości zastępują policzone z wizyt w rozliczeniach, podsumowaniu finansowym, szczegółach pracownika i rankingu w analityce (pole puste = wartość standardowa; wizyty i płatności bez zmian). Zmiany w dzienniku zdarzeń. Migracja `20261107120000_specialist_month_settlement`.
- Vouchery (karty podarunkowe): zakładka Vouchery — sprzedaż na kwotę dla pacjenta (tytuł, kwota, termin ważności, sposób zapłaty), kod vouchera, saldo i historia wykorzystania; widoczne też na karcie pacjenta. Voucherem rozlicza się wizytę (całość lub część) przy płatności.
- Pakiety zabiegów: zakładka Pakiety — katalog pakietów (np. 10 zabiegów Icoone 2 obszary) i sprzedaż ich pacjentom; rozliczanie wizyt pakietem zużywa zabiegi, widać ile zostało.
- Metody płatności za wizytę: gotówka, karta, przelew, voucher, pakiet i płatność dzielona (kilka metod naraz). Migracja `20261105120000_vouchers_packages`.
- Karta wizyty: zmiana specjalisty przy istniejącej wizycie (np. zastępstwo) bez usuwania wizyty — przycisk „Zmień” przy specjaliście; lista pokazuje, kto jest zajęty w tym terminie i kto nie ma przypisanej usługi. Termin, cena i płatności zostają, pacjent dostaje e-mail o zmianie.
- Wspólne rozliczenie wizyt pacjenta z jednego dnia: na karcie wizyty, gdy pacjent ma tego dnia kilka wizyt, pojawia się panel „Rozlicz razem” — lista wizyt z możliwością korekty cen, suma do zapłaty i jedna płatność wybraną metodą (gotówka/karta/bon), rozdzielana na poszczególne wizyty. Zapis trafia do dziennika zdarzeń.
- Czat wewnętrzny personelu (menu → Czat): każdy pracownik może napisać do każdego — administrator, manager, recepcja i specjaliści. Rozmowy 1:1, nieprzeczytane wiadomości ze znaczkiem w menu, status „przeczytano”. Treść wiadomości jest szyfrowana w bazie; pacjenci jej nie widzą. Migracja `20261102120000_staff_chat`. W wiadomościach można dołączać zdjęcia (przycisk 📎 albo wklejenie ze schowka); zdjęcia są zmniejszane w przeglądarce, szyfrowane w bazie i dostępne tylko dla nadawcy i adresata. Migracja `20261103120000_staff_chat_images`.

### Zmieniono
- Ustawienia → Segmentacja pacjentów: administrator ustawia reguły przydziału do segmentów (VIP, Lojalni, Nowi, Do odzyskania, Zagrożeni, Uśpieni, Pozostali) — zakresy ocen R, F i M dla każdej reguły, kolejność (pierwsza pasująca wygrywa), dodawanie i usuwanie reguł, przywracanie domyślnych. Migracja `20261101120000_rfm_segment_rules`.
- Segmentacja RFM: skala ocen wyliczona z historii kliniki (świeżość do 150/360/600/900 dni, częstotliwość od 2/3/5/8 wizyt, wartość od 600/1500/5000/12000 zł) i liczona z CAŁEJ historii pacjenta (okno 0 = cała historia). Wcześniej okno 365 dni sprawiało, że segmenty „Do odzyskania” i „Zagrożeni” były puste. W Ustawieniach → Segmentacja pacjentów widać tabelę skali i definicje segmentów.

### Dodano
- Lista pacjentów: paginacja (przechodzenie między stronami, skok do wybranej strony, 10/25/50/100 na stronę) i wszyscy pacjenci na liście (wcześniej tylko 200 najnowszych). Sortowanie „najwięcej wizyt / najwięcej wydali / ostatnia wizyta” oraz karty „Najwięcej wizyt/wydał” liczone są z całej historii każdego pacjenta, nie z wycinka listy.
- Archiwum (Ustawienia → Archiwum): usługi i konta pracowników zachowane tylko w historii wizyt (np. z importu z Booksy) nie pojawiają się na zwykłych listach — usług, specjalistów, kalendarza, rozliczeń ani rezerwacji; są widoczne i można je przywrócić (usługi) w osobnym miejscu. Migracje `20261030120000_service_archived` i `20261031120000_user_archived`.
- Segmenty RFM w całej aplikacji: powiadomienia push można wysłać do wybranego segmentu pacjentów (VIP, Do odzyskania…; tylko osoby z włączonymi powiadomieniami i zgodą marketingową, bez ograniczenia przetwarzania), lista pacjentów ma odznakę segmentu i filtr segmentu (administrator i manager). Oceny RFM liczone są zawsze dla całej kliniki, więc pacjent ma ten sam segment w Analityce, na karcie, na liście, w newsletterze i w push; manager widzi tylko pacjentów swojej lokalizacji.
- Newsletter: automatyczne listy odbiorców według segmentów RFM (RFM · VIP, Lojalni, Nowi, Do odzyskania, Zagrożeni, Uśpieni). Skład przelicza się codziennie (04:00), tuż przed wysyłką i na żądanie; pacjent, który zmieni segment, znika z poprzedniej listy i trafia na nową. Listy są tylko do odczytu; zgoda marketingowa nadal obowiązuje. Migracja `20261029120000_newsletter_rfm_lists`.
- Analityka → Segmentacja pacjentów (RFM): oceny 1–5 za świeżość, częstotliwość i wartość, segmenty VIP / Lojalni / Nowi / Do odzyskania / Zagrożeni / Uśpieni oraz lista pacjentów w segmencie. Na karcie pacjenta odznaka segmentu. Widoczne tylko dla administratora i managera.
- Ustawienia → Segmentacja pacjentów (RFM): administrator ustawia okno obliczeń (30–1095 dni) oraz wybiera ocenianie automatyczne (kwintyle) albo własne progi ocen świeżości, częstotliwości i wartości. Zmiany zapisują się w dzienniku zdarzeń. Migracja `20261028120000_rfm_settings`.

## 2026-10-14
### Zmieniono
- Kotwica dziennika zdarzeń (L-07): kontrola nadal codziennie (skróty i weryfikacja podpisów z ostatniej doby), ale e-mail do administratorów wychodzi raz w miesiącu jako zbiorcze zestawienie wszystkich dni; natychmiastowe ostrzeżenie tylko przy anomalii.

## 2026-10-13
### Dodano
- Ustawienia → Dane kliniki (administrator): nazwa, adres, NIP, REGON, KRS i numer w rejestrze podmiotów leczniczych; dane trafiają do dokumentu zgody na zabieg. Migracja `20261027120000_clinic_profile`.

### Naprawiono
- „Magazyn Warszawa” był przypisany do lokalizacji Grodzisk Mazowiecki, więc widziała go recepcja z Grodziska. Migracja `20261026120000_warsaw_warehouse_location` przenosi go do lokalizacji Warszawa (tylko jeśli jest pusty).

### Dodano
- Szczegóły specjalisty: lista przypisanych zabiegów z procentem i wyjątki procentowe od ogólnego procentu (nadpisują go dla danego zabiegu). Wyjątki uwzględniają rozliczenia miesięczne, podsumowanie finansowe, szczegóły specjalisty i pulpit specjalisty. Migracja `20261025120000_specialist_service_percent`.
- Kalendarz wizyt (widok dnia): filtr „Pracujący tego dnia”.

## 2026-10-12
### Dodano
- Nocna kopia zapasowa poza platformą (L-05): workflow `backup.yml` — `pg_dump` całej bazy, szyfrowanie age, zapis do S3 `derclinic-backups-eu-north` (eu-north-1) z Object Lock COMPLIANCE (dzienne 35 dni, miesięczne 400 dni).
- Kotwica dziennika zdarzeń w magazynie WORM (L-07): codzienny zapis liczby wpisów i skrótów do `anchors/` w S3 (400 dni), obok e-maila z `/api/cron/audit-anchor`.
- Vercel Firewall (L-17): limit 30 żądań POST/min na IP dla logowania, rejestracji, resetu hasła, MFA i rezerwacji; Bot Protection (tryb Log), AI Bots: Deny; wyjątek dla `/api/cron/` i `/api/health`.

### Zmieniono
- Produkcja: ustawione jawnie klucze `DATA_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY`, `AUDIT_SIGNING_KEY`, `STAFF_AUTH_SECRET`, `PATIENT_AUTH_SECRET` oraz `CRON_SECRET` (L-06, L-07). Sekrety 2FA przeniesione na nowy klucz skryptem jednorazowym; kody odzyskiwania do ponownego wygenerowania. Wpisy dziennika sprzed 12.10.2026 były podpisane kluczem wyprowadzonym z `AUTH_SECRET` i nie przechodzą weryfikacji nowym kluczem.
- Gałąź `production` w Neon chroniona przed usunięciem i resetem (L-05).
- Workflow zgód (`consent-cron.yml`) i monitoring dostępności (`uptime.yml`) aktywne po ustawieniu `APP_URL` i `CRON_SECRET` w GitHub Actions.

## 2026-10-09
### Dodano
- Kategorie produktów i jednostki miary wybierane z list; zarządzanie nimi w Ustawienia → Produkty (admin, manager, recepcja). Migracja `20261023120000_product_category_unit_options`.
- Okno „Dodaj produkty do magazynu”: wszystkie pola widoczne od razu, pola nowego produktu wyszarzone do wyboru „Nowy produkt”.
- Kotwica dziennika zdarzeń (L-07): codzienny e-mail do administratorów ze skrótem dziennika, `/api/cron/audit-anchor`.
- Ochrona formularzy publicznych przed botami (L-17): pole-pułapka, minimalny czas wypełnienia, limity na endpointach dostępności terminów.
- Lista kart do brakowania po 20 latach (L-12): Pacjenci → „Do brakowania” (tylko administrator).
- Szyfrowanie aplikacyjne imienia, telefonu i e-maila pacjenta (pkt 5.2 dokumentacji) z indeksami ślepymi do wyszukiwania po dokładnej wartości; wyszukiwanie „zawiera” w pamięci. Migracja `20261024120000_patient_blind_index`.
- Szyfrowanie danych do faktury (NIP, nazwa firmy, adres nabywcy) w wizytach i sprzedaży.
- Monitoring dostępności (L-15): workflow GitHub Actions sprawdzający /api/health co 5 minut (wymaga zmiennej APP_URL).
- Ten dziennik zmian (L-26).

## Wcześniej
- v1.1 dokumentacji technicznej: zamknięcie luk L-09, L-10, L-13, L-14, L-20, L-22 oraz części L-08, L-12, L-15, L-21 (migracja `20261022120000_compliance_gaps`).
