# Stihnu to? – zpráva z úplného testování

Testovaná verze: **48** (výchozí stav větve `main`, commit `199b3d2`). Opravy popsané níže jsou připraveny ve větvi `claude/busy-bohr-dbg56f` jako verze **49**; **na `main` nebylo nic odesláno a nic nebylo nasazeno.**

Doprovodné soubory: [`soupis-pro-ladeni.md`](soupis-pro-ladeni.md) (stručný soupis nálezů k vložení do ladicího chatu), [`TESTY.md`](TESTY.md) (návod ke spuštění testů), snímky obrazovky ve složce [`test-report/`](test-report/).

## 1. Shrnutí

- Aplikace je ve svém jádru funkční: spuštění, odjezdy, poloha spojů, „Nejrychleji kam?“, plánovač, navádění, výsledky, žebříček, bug log i správa prošly automatickými testy.
- Nalezeno **13 chyb** (z toho 1 bezpečnostní – XSS, 2 vážné funkční – nefunkční start bez připojení a smyčka znovunačítání) a řada možností optimalizace. **11 jednoznačných chyb je opraveno** ve větvi, každá samostatným commitem; 2 chyby a všechna doporučení čekají na Vaše rozhodnutí, protože mění chování nebo vzhled.
- Vytvořeno **75 kontrol workeru** a **71 testů Playwright** (z toho 1 pouze na vyžádání proti živým službám). Po opravách: worker 75/75, e2e 60 z 70 prochází; zbylých 10 záměrně popisuje dosud neopravené nálezy (označeny `[CHYBA B1]`, `[OPTIMALIZACE O1]`, `[PŘÍSTUPNOST A1–A3]`, `[DOPORUČENÍ S1]`).

### Jak bylo ověřováno a co ověřeno není

| Způsob | Co znamená |
|---|---|
| **podvržená data** | Aplikace běžela v prohlížeči Chromium (Playwright, 390×800, mobilní režim, čeština, pražský čas) proti místnímu `wrangler dev`; odpovědi Transitous, OSRM, Nominatim, `/api/gps` a `/api/geo` byly podvrženy. **Tvar podvržených odpovědí je odvozen z kódu klienta**; proti živému API byl namátkově potvrzen jen u `reverse-geocode`, `geocode`, `stoptimes`, `plan`, `trip` a `map/trips` jedním průchodem (viz „živě“). |
| **živě** | Jeden šetrný průchod (30 s, celkem 12 dotazů na Transitous, 1 na Nominatim) místní verze 49 proti živému Transitous a dlaždicím OSM; dále po jednom dotazu na `stihnuto.app/app/`, `/api/board`, `/api/gps`, `/api/geo`. |
| **ukázka** | Režim `/app/?demo=1`. |
| **worker v paměti** | `test/worker.test.mts` – worker s KV, mezipamětí, rate limitem a `fetch` nahrazenými v paměti. |
| **jen kód** | Zjištěno četbou kódu, testem nepotvrzeno. |

**Neověřeno** (výslovně):

- skutečný telefon: instalace PWA na plochu, zamčený displej, baterie, hlasový výstup a vstup, vibrace, čtečka obrazovky (TalkBack/VoiceOver) – ověřeno jen programově v prohlížeči bez obrazovky;
- upozornění na liště – prohlížeč bez obrazovky hlásí `Notification.permission = denied`; ověřena jen větev kódu, která upozornění neposílá;
- OSRM (`routing.openstreetmap.de`) a Photon – z testovacího prostředí nedostupné; trasy pěšky byly vždy podvržené, při živém průchodu aplikace správně přešla na vzdušnou čáru;
- Golemio – ověřeno pouze jedním dotazem na produkční `/api/gps` (vrátil polohy vozidel); přímé volání Golemio nebylo a nesmělo být prováděno;
- produkční rate limity a chování mezipaměti Cloudflare (ověřeno jen lokálně a v paměti);
- stránka `/mapa` proti živým datům (jen ukázková a podvržená data);
- kategorie „PWA“ v Lighthouse – současná verze Lighthouse (12) ji již neobsahuje; manifest a service worker byly ověřeny vlastními testy;
- zda Cloudflare Workers Builds sestavuje i jiné větve než `main` (náhledová sestavení) – nastavení v Cloudflare jsem neviděl.

## 2. Tabulka funkcí

Stav se vztahuje k **verzi 48**; „→ opraveno“ znamená opravu ve větvi (verze 49).

| # | Funkce | Stav | Jak ověřeno | Důkaz |
|---|---|---|---|---|
| 1 | Spuštění: Mapa, poloha, „Teď kolem mě“, karta „Nejbližší odjezd“, nepamatuje si poslední trasu | **funguje** | podvržená data, živě | `e2e/01-start.spec.mjs` (5 testů), `test-report/01-start.png`, `live-01-start.png`; živě: odjezdy linky 801 z Palackého náměstí, karta „Nejbližší odjezd“ zobrazena do 6,4 s |
| 2 | Odjezdy ze zastávky: řádný čas, červené zpoždění, skutečný čas, číslo/název vlaku, verdikt, „vyraz do“, urychlení MHD, filtry | **částečně** | podvržená data | `e2e/02-departures.spec.mjs`, `02-odjezdy.png`, `02-urychleni.png`. Chyby: **B1** (sloučení různých odjezdů téže linky), **B2** (nabídka zastávek mizí → opraveno), **O1** (20 dotazů na plánovač za minutu) |
| 3 | ⌖ poloha spoje, štítek GPS u PID, vozidla jen z GPS, plynulost | **funguje** | podvržená data, živě (odhad podle jízdního řádu) | `e2e/03-vehicles.spec.mjs`, `03-gps-spoj.png`, `live-02-spoj.png`. Plynulost: 360 vzorků, největší krok zpět 0,00 m, největší krok vpřed 2,11 m. Nálezy: **O2** dotazy na pozadí (→ opraveno), **B8** zastaralé polohy při výpadku (→ opraveno) |
| 4 | „Nejrychleji kam?“: hledání vč. „název + ulice“, řazení podle příjezdu, čas v cíli, šedá nestihnutelná, urychlení, PID, falešné přestupy, detail, jízdenky | **funguje** | podvržená data; hledání živě 1 dotazem na produkci | `e2e/04-fast.spec.mjs` (6 testů), `04-nejrychleji.png`, `04-detail.png`. Produkční `/api/geo` na „Městský soud v Praze Spálená“ vrátil 2 výsledky; popisky adres („Omladinářů, Vyšehrad“) vypadají nepřesně – **správnost adres neověřena** |
| 5 | Plánovač Spojení: Jen přímé, Jen PID, detail, mapa trasy | **funguje** | podvržená data, živě | `e2e/05-planner.spec.mjs`, `05-spojeni.png`, `live-04-spojeni.png` (živě: 801 → S20 → S2 → R10 do Prahy hl. n.) |
| 5 | Plánovač Spojení: **volba času odjezdu a „příjezd do“** | **nefunguje – v aplikaci chybí** | podvržená data + kód | Test „Spojení: zadání času odjezdu a ‚příjezd do‘“ nalezl 0 ovládacích prvků; viz **B12** |
| 6 | Navádění: cílová zastávka, nástupiště, verdikt, rychlost, hlas, vibrace, plán B, pozastavení měření (ruční i automatické), MediaSession, Worker časovač, příjezd, uložení, sdílení | **funguje** (v prohlížeči) | podvržená data | `e2e/06-run.spec.mjs` (7 testů), `06-navadeni.png`, `06-v-cili.png`. Hlas, vibrace a zamčený telefon ověřeny jen přes náhradní rozhraní prohlížeče, **na skutečném telefonu neověřeno** |
| 7 | Výsledky, statistiky, sdílení, žebříček (registrace, odeslání, 7/30/vše, smazání) | **funguje** | podvržená data + místní worker | `e2e/07-results.spec.mjs`, `07-vysledky.png`, `07-zebricek.png`. Chyba **B6** (`/api/board` bez `days` → opraveno) |
| 8 | Rychlá místa: Domů/Práce/Škola, vlastní, mazání, skrytí, řazení, `?go=`, hlas | **funguje** | podvržená data | `e2e/04-fast.spec.mjs` (testy „rychlá místa“, „?go=home“, „hlasové zadání“ – rozpoznávání řeči nahrazeno) |
| 9 | Nastavení: verze, „Zkontrolovat aktualizaci“, „Co je nového“, „O aplikaci“ → úvodní stránka | **funguje** | podvržená data | `e2e/09-settings.spec.mjs`, `09-nastaveni.png`; „O aplikaci“ = `https://stihnuto.app/`, nové okno |
| 9 | Ukázkový režim `?demo=1` | **částečně** → opraveno | ukázka | Po startu „V okolí 600 m není zastávka“ – **B3**; po opravě `09-ukazka.png` |
| 10 | Aktualizace PWA: registrace SW, mezipaměť, ruční kontrola, návrat z pozadí, odklad během navádění | **funguje** | podvržená data přes místní HTTPS proxy | `e2e/10-pwa.spec.mjs` (testy 1–4) |
| 10 | Nesoulad čísla verze v `sw.js` a v aplikaci | **nefunguje** → opraveno | dtto | **B4**: 5 znovunačtení za 40 s; po opravě 1 |
| 10 | Offline spuštění | **nefunguje** → opraveno | dtto | **B5**: výjimka `Cannot read properties of undefined (reading 'map')`; po opravě aplikace offline naběhne |
| 10 | Manifest (`id`/`scope` `/app/`) | **funguje** | kód + test | `e2e/12-pages.spec.mjs`; ikony mají `purpose: "any maskable"` (drobné doporučení D5) |
| 11 | Bug log: odeslání z 🐞, `/admin` (přihlášení, mazání), `?key=` jen GET | **funguje** | podvržená data + místní worker (testovací hesla) | `e2e/11-buglog.spec.mjs`, `11-admin.png`, `test/worker.test.mts` |
| 12 | Úvodní stránka, `/vyvoj`, `/mapa`, přesměrování, `_headers` | **funguje** | místní worker | `e2e/12-pages.spec.mjs` (7 testů), `12-uvod.png`, `12-mapa.png`; `/o-aplikaci`, `/vývoj`, `/novinky` → 301. Chybí bezpečnostní hlavičky – **S1** |
| 12 | Skrytý vzhled `/game/` | **nerozbil se** | místní worker | Načte se bez chyb konzole; nikde v `public/` na něj nevede odkaz |
| 13 | Worker: všechny koncové body, chybové stavy, rate limity, mezipaměti | **částečně** → opraveno | worker v paměti + místní worker | `test/worker.test.mts`: původně 70/75 (B6–B10), po opravách 75/75. Zbývají optimalizace **O3**, **O4** |

## 3. Chyby podle závažnosti

Čísla řádků odpovídají stavu větve po opravách (soubor `public/app/index.html`, není-li uvedeno jinak).

### Vysoká

**B11 – XSS: název zastávky se v popisku na mapě vykoná jako HTML** · *opraveno (commit `6ccd926`)*
- Reprodukce: zdroj jízdních řádů vrátí zastávku s názvem obsahujícím `<img src=x onerror=…>`; uživatel klepne do mapy u této zastávky. Skript se vykoná.
- Místo: `bindTooltip(c.name…)` a `bindTooltip(st.name…)` (ř. ~1809 a ~1817); Leaflet vykresluje řetězec jako HTML. Všude jinde aplikace `esc()` používá (ověřeno testem „XSS: nepřátelské texty…“).
- Dopad: útočník by musel ovládnout data Transitous/GTFS; v takovém případě by získal přístup k `localStorage` (identifikátor hráče pro žebříček).
- Důkaz: `e2e/14-quality.spec.mjs` › `[CHYBA B11]`.

**B5 – bez připojení se aplikace vůbec nespustí** · *opraveno (`1b2e625`)*
- Reprodukce: otevřít nainstalovanou aplikaci, vypnout síť, otevřít znovu → zobrazí se kostra bez mapy, skript skončí výjimkou.
- Místo: knihovna Leaflet se načítala z `cdnjs.cloudflare.com` (ř. ~1185), tedy mimo mezipaměť service workeru (`public/app/sw.js` obsluhuje jen vlastní doménu).
- Oprava: knihovna je součástí aplikace (`public/app/leaflet.js`, nezměněná kopie 1.9.4) a je v seznamu `SHELL`; service worker zároveň už neukládá chybové odpovědi. Odpadá tím i závislost na cizím CDN bez kontroly integrity.

**B4 – nekonečné znovunačítání při nesouladu verzí** · *opraveno (`fa9cb8b`)*
- Reprodukce: `sw.js` hlásí `stihnu-v53`, načtená aplikace má `APP_VER='48'` (zapomenuté zvýšení jedné z konstant nebo zastaralá kopie `index.html`). Aplikace se znovu načítá každých ~9 s (naměřeno 5× za 40 s).
- Místo: `checkUpd()` (ř. ~2758) – po každém načtení zjistí „novější verzi“ a po 4 s volá `location.reload()`.
- Oprava: po pokusu o aktualizaci se další samočinný pokus 10 minut neprovádí; ruční kontrola funguje dál.

### Střední

**B1 – různé odjezdy téže linky s odstupem do 2 minut se sloučí** · *neopraveno – žádám o rozhodnutí*
- Reprodukce: tři spoje linky 801 stejným směrem v 10:01, 10:03 a 10:05 → v seznamu jsou jen dva.
- Místo: `dedupe()` ř. 1498–1499 (shoda linky, prvních 4 znaků směru a času ±120 s); obdobně ř. 1914 a 2159.
- Pravidlo je zřejmě záměrné (stejný spoj bývá v datech PID i celostátních dvakrát), ale u metra a tramvají v krátkém intervalu skrývá skutečné spoje. Návrh: slučovat jen při shodě řádného času na minutu **nebo** shodě čísla spoje/`tripId` po odstranění předpony zdroje. Riziko: znovu se mohou objevit zdvojené řádky tam, kde se zdroje liší o 1–2 minuty.
- Důkaz: `e2e/02-departures.spec.mjs` › `[CHYBA B1]`.

**B2 – nabídka „Která zastávka?“ a hláška „Tady není zastávka“ do 5 s zmizí** · *opraveno (`ae61de2`)*
- Reprodukce: klepnout do mapy mezi dvě zastávky (nebo mimo zastávky) a vyčkat.
- Místo: pětisekundový interval (ř. ~2144) volal `renderNear()`, protože `depData` bylo prázdné.

**B8 – při výpadku Golemio se zastaralé polohy vydávají za aktuální** · *opraveno (`2839f19`)*
- Místo: `src/worker.mts` `gpsAll()` vracel `mem?.v` bez omezení stáří se stavem 200; klient si jako čas polohy bral okamžik stažení (`GPS.at=Date.now()`).
- Oprava: worker vrací stará data nejdéle 90 s (pak 502) a posílá jejich stáří (`age`); klient je odečte.

**B7 – souběžné dotazy na `/api/gps` volaly Golemio každý zvlášť** · *opraveno (`c4c120e`)*
- Naměřeno: 5 souběžných dotazů po vypršení mezipaměti = 5 volání Golemio; po opravě 1. Poznámka: mezi různými isolaty a datovými centry Cloudflare se stažení nadále nesdílí jinak než přes Cache API (neověřeno v produkci).

**B12 – plánovač Spojení nemá volbu času odjezdu ani „příjezd do“** · *neopraveno – jde o chybějící funkci*
- Zadání testu tyto funkce předpokládá; v aplikaci nejsou žádné ovládací prvky (prvek `#dep` je trvale skrytý) a dotaz na `v5/plan` se posílá vždy s aktuálním časem. Prosím o potvrzení, zda mají být doplněny.

**B3 – ukázkový režim po spuštění hlásí „V okolí 600 m není zastávka“** · *opraveno (`20509d6`)*
- Výchozí ukázková poloha `[49.95565, 15.28180]` je asi 650 m od nejbližší ukázkové zastávky (Sedlec).

### Nízká

**B6 – `/api/board` bez `days` vrací celé období místo týdne** · *opraveno (`b5daeba`)* – `Number(null) === 0`, `src/worker.mts` ř. ~224.

**B9 – `/api/geo?lat=abc` předává dál `NaN`** · *opraveno (`0d2b084`)* – do adresy dotazu na Photon/Nominatim, klíče mezipaměti i řazení.

**B10 – ladicí výpis `/api/geo?dbg` je veřejný** · *opraveno (`54d0cd8`)* – obcházel mezipaměť (každé volání = nové dotazy na cizí služby). Nově jen s proměnnou `GEO_DEBUG=1`.

**B13 – v jednom řádku spojení dva různé „příjezdy“** · *neopraveno* – pod odjezdem „▸ 11:32“ (konec cesty včetně chůze, ř. 2108), v textu „příjezd 11:30“ (příjezd spoje). Návrh: sjednotit popisky („v cíli 11:32“ × „příjezd spoje 11:30“).

**Nestabilní test `test/core.test.mts`** · *opraveno* – `now + Math.random()*1e6 | 0` přetékalo na záporné číslo.

### Zjištěno jen četbou kódu (neověřeno testem)

- `renderLog()` (ř. 2516) zapisuje do neexistujícího prvku `#tlog` – mrtvý kód; při zavolání by skončil výjimkou.
- Registrace přezdívky a přidání běhů nejsou v KV atomické (dva současné požadavky se mohou přepsat).
- Otisky `ADMIN_HASH` a `READ_HASH` jsou nesolené SHA-256 ve veřejném `wrangler.jsonc` – slabé heslo lze hádat offline (viz S2).
- `/mapa`: `setInterval(refresh, 30000)` (ř. 263) běží i na pozadí; animace přes `requestAnimationFrame` se na pozadí zastaví sama.
- Nepoužívané zbytky: `lib/http.mts`, `netlify.toml`, závislost `@netlify/blobs`, zdvojený soubor `mapa-kh.json` ve skrytém vzhledu.
- Živý průchod: v „Teď kolem mě“ byl tentýž směr linky 801 uveden ze zastávek Palackého náměstí (9:52) i Sokolská (9:54); zda šlo o tentýž spoj ze dvou zastávek (což má kód slučovat), jsem neověřil.

## 4. Měření

| Veličina | Hodnota | Poznámka |
|---|---|---|
| Velikost `/app/` | 236 kB; gzip 79 kB; brotli 67 kB | jediný soubor HTML+CSS+JS; po opravě B5 navíc `leaflet.js` 148 kB (gzip ≈ 42 kB) místo stažení z CDN |
| `mapa-kh.json` | 284 kB; gzip 152 kB | načítá se jen v ukázce |
| Načtení (místní server) | první vykreslení 52 ms, odjezdy za 163 ms | bez síťové latence – nevypovídá o mobilní síti |
| Lighthouse 12 (mobil, pomalá 4G, ukázka, místně) | výkon 83, přístupnost 96, osvědčené postupy 100 | FCP 2,9 s, LCP 3,7 s, TBT 0 ms, CLS 0,084 |
| Překreslování mapy 4×/s | 5 vozidel: 7 ms/s; 60 vozidel: 12 ms/s práce procesoru | stolní procesor; halda 2,5 MB bez růstu za 30 s, počet uzlů DOM a posluchačů stálý |
| Dotazy v klidu (popředí) | `map/trips` 2/min | úvodní obrazovka |
| Sledovaný spoj (popředí) | `/api/gps` 6,5/min, `map/trips` 2/min, `stoptimes` 1/min, `trip` 0,5/min | |
| Sledovaný spoj (pozadí), v48 | `map/trips` 26/min, `/api/gps` 14/min | **po opravě O2: 0** |
| Urychlení MHD na tabuli | `v5/plan` 20/min | **O1**, neopraveno |
| `/api/board` | 60 hráčů = 60 čtení KV na dotaz | **O3** |
| `/api/geo` „název + ulice“ | 5× Photon + 2× Nominatim, ≈ 1,1 s | **O4** |
| Živý průchod (30 s) | Transitous 12 dotazů, Nominatim 1, dlaždice 56 | bez chyb aplikace |

## 5. Návrhy oprav a optimalizací

| # | Návrh | Přínos | Riziko |
|---|---|---|---|
| O1 | Urychlení MHD: omezit `boardBoosts()` (ř. 1838) a `connBoosts()` (ř. 1942) časově, ne jen počtem na jedno zavolání – výsledek pro daný spoj uchovat 60–90 s a nové hledání spouštět nejvýše 1× za 30 s | Vysoký: až 20 → cca 3 dotazy na plánovač za minutu; šetrnost k Transitous, data, baterie | Nízké až střední: urychlení se může objevit o několik sekund později |
| O3 | Žebříček: ukládat předpočítaný souhrn do jednoho klíče KV (přepočet při zápisu běhu) a `/api/board` číst z něj; mezipaměť odpovědi 30–60 s | Vysoký při růstu počtu hráčů (nyní lineární počet čtení KV, hrozí limit podřízených požadavků) | Střední: zásah do `lib/core.mts`, nutná migrace a testy |
| O4 | Hledání míst: snížit počet variant dotazu (nyní až 5× Photon + 2× Nominatim), ukládat i prázdné výsledky, zavést frontu na Nominatim (1 dotaz/s napříč požadavky) | Střední: rychlejší hledání, soulad s podmínkou Nominatim (3 souběžná hledání dnes = 3 dotazy během 1 ms) | Střední: horší výsledky u složitých dotazů, pokud se varianty omezí příliš |
| S1 | Bezpečnostní hlavičky v `_headers`: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` pro `/admin/*`, postupně `Content-Security-Policy` | Střední: druhá linie obrany proti XSS a vložení správy do cizího rámce | `nosniff` a `Referrer-Policy` nízké; CSP střední (vložené skripty a styly vyžadují `'unsafe-inline'` nebo přestavbu; úvodní stránka vkládá `/app/` do rámce) |
| S2 | Hesla správy: přesunout otisky z `vars` do tajných proměnných (`wrangler secret`) nebo použít dlouhé náhodné heslo; zvážit solený otisk | Střední: znemožní offline hádání hesla z veřejného repozitáře | Nízké |
| A1 | Velikost ovládacích prvků: zaškrtávací pole 22×22 px, odkazy v Nastavení vysoké 16 px, tlačítka filtrů 32 px, přepínače režimů 36 px → nejméně 24 px (WCAG 2.5.8), ideálně 44 px | Střední: ovládání palcem za chůze | Nízké (jen CSS) |
| A2 | Kontrast: v navádění `#sub` 3,49:1, jízdenky 2,94:1, odkaz IDOS 2,74:1; v tmavém režimu odkazy v Nastavení 3,41:1 → nejméně 4,5:1 | Střední: čitelnost venku na slunci | Nízké |
| A3 | Klávesnice a čtečka: řádky odjezdů a spojení jsou `li` s obsluhou klepnutí bez `role="button"` a `tabindex`; pás oblíbených `#favs` není dosažitelný klávesnicí; tlačítko `#stopTop` má jiný viditelný text než přístupný název | Střední pro uživatele čtečky; **na skutečné čtečce neověřeno** | Nízké až střední |
| D1 | Rozdělit `index.html` (2 784 řádků) do modulů se sestavovacím krokem (např. esbuild/Vite: `data/` Transitous, OSRM, GPS; `logic/` verdikt, VT, plánování; `ui/`), výstupem zůstane jeden minifikovaný soubor | Vysoký pro údržbu: jednotkové testy logiky bez prohlížeče, menší soubor (odhad −30 až −40 % po minifikaci – **neměřeno**), typová kontrola | Střední až vysoké: velký jednorázový zásah; doporučuji po krocích (nejdřív vyjmout čistou logiku `VT` a výpočet verdiktu), opřený o stávající e2e testy |
| D2 | Číslo verze na jednom místě (sestavovací krok doplní `APP_VER` i název mezipaměti) + test shody (již je v `e2e/09`) | Střední: odstraní příčinu B4 | Nízké |
| D3 | Odstranit mrtvý kód a zbytky Netlify (`lib/http.mts`, `netlify.toml`, `@netlify/blobs`, `renderLog`) | Nízký: přehlednost | Nízké |
| D4 | Dlouhá mezipaměť pro neměnné soubory (ikony, `leaflet.js`) v `_headers` | Nízký: méně ověřovacích dotazů | Nízké |
| D5 | Manifest: oddělit ikony `any` a `maskable` | Nízký: správné oříznutí ikony na Androidu (**neověřeno na zařízení**) | Nízké |
| D6 | `/mapa`: nestahovat data na pozadí (`document.hidden`) | Nízký | Nízké |
| D7 | Zařadit `npm test` a `npm run test:e2e` do průběžné integrace (GitHub Actions) před nasazením | Vysoký: chyby typu B4/B5 se zachytí před nasazením | Nízké |

## 6. Připravené opravy (větev `claude/busy-bohr-dbg56f`)

| Commit | Obsah |
|---|---|
| `17f980b` | Testy (worker, e2e), oprava nestabilního testu core |
| `b5daeba` | B6 – výchozí období žebříčku |
| `0d2b084` | B9 – neplatná poloha v `/api/geo` |
| `54d0cd8` | B10 – veřejný ladicí výpis |
| `c4c120e` | B7 – sdílené stažení poloh z Golemio |
| `2839f19` | B8 – stáří poloh při výpadku |
| `6ccd926` | B11 – XSS v popisku zastávky |
| `ae61de2` | B2 – mizející nabídka zastávek |
| `fd9db1d` | O2 – dotazy na pozadí |
| `20509d6` | B3 – ukázkový režim |
| `fa9cb8b` | B4 – smyčka znovunačítání |
| `1b2e625` | B5 – offline spuštění (Leaflet součástí aplikace) |
| `058f567` | Verze 49 + záznam ve `/vyvoj` (datum 30. 12. 2026 – při nasazení v jiný den prosím upravit) |

Každý commit lze převzít samostatně; commit „Verze 49“ je třeba převzít vždy, pokud se přebírá kterákoli změna v `public/app/`.
