# Stihnu to? – soupis nálezů z testování (k vložení do ladicího chatu)

Kontext: úplné automatické testování verze 48 (`main`, commit `199b3d2`). Aplikace = `public/app/index.html` (jeden soubor), worker = `src/worker.mts`. Čísla řádků jsou přibližná. Opravy označené ✅ jsou hotové ve větvi `claude/busy-bohr-dbg56f` (verze 49), **nejsou na `main` ani nasazené**. Položky ⬜ jsou otevřené.

Pravidla projektu: při každé změně aplikace zvýšit `APP_VER` v `public/app/index.html` i název mezipaměti v `public/app/sw.js` a doplnit záznam do `public/vyvoj/index.html`; na `public/game/` nikde neodkazovat; žádné tajné údaje do repozitáře.

## A. Opraveno ve větvi (ke kontrole a převzetí)

| | Nález | Kde | Jak opraveno |
|---|---|---|---|
| ✅ B11 | **XSS**: název zastávky z API se v popisku na mapě vykreslil jako HTML | `bindTooltip(c.name…)`, `bindTooltip(st.name…)` v `loadDeps()` / `chooseStop()` | `esc()` kolem názvu |
| ✅ B5 | Bez připojení se aplikace nespustila (`Cannot read properties of undefined (reading 'map')`) | `<script src="https://cdnjs…/leaflet.min.js">`; `sw.js` ukládá jen vlastní doménu | Leaflet 1.9.4 jako `public/app/leaflet.js`, přidán do `SHELL`; SW neukládá odpovědi 4xx/5xx |
| ✅ B4 | Nesoulad verze v `sw.js` a `APP_VER` → znovunačítání každých ~9 s | `checkUpd()` + `applyUpd()` | po pokusu o aktualizaci 10 min bez dalšího samočinného pokusu (`sessionStorage stihnu.updAt`) |
| ✅ B2 | Nabídka „Která zastávka?“ / hláška „Tady není zastávka“ do 5 s přepsána přehledem „Teď kolem mě“ | interval 5 s → `renderNear()`; `nearNow()` | příznak `tapHold` (nastaven v `loadDeps`, zrušen v `clearStops`) |
| ✅ O2 | Na pozadí dál běžely dotazy `v5/map/trips` (26/min) a `/api/gps` (14/min) | intervaly 5 s, 1 s a interval sledovaného spoje `FOC` | návrat při `document.hidden` |
| ✅ B8 | Při výpadku Golemio zastaralé polohy jako aktuální | `gpsAll()` ve workeru; klient `GPS.at=Date.now()` | worker: stará data nejdéle 90 s, pak 502, pole `age`; klient: `GPS.at=Date.now()-age` |
| ✅ B7 | N souběžných dotazů na `/api/gps` = N volání Golemio | `gpsAll()` | sdílený rozpracovaný `Promise` |
| ✅ B3 | Ukázka: „V okolí 600 m není zastávka“ hned po startu | `nearNow()` → `apiStopsNear(…,600)` | v ukázce dosah 900 m |
| ✅ B6 | `/api/board` bez `days` vracel celé období | `Number(null)===0` | chybějící parametr = 7 |
| ✅ B9 | `/api/geo?lat=abc` posílalo dál `NaN` | `geo()` | neplatná poloha se ignoruje |
| ✅ B10 | `/api/geo?dbg` veřejně, obchází mezipaměť | `geo()` | jen s `GEO_DEBUG=1` |
| ✅ | Nestabilní `test/core.test.mts` | `id: … \| 0` přetékalo | `Math.floor` |

## B. Otevřené chyby

### ⬜ B1 – sloučení různých odjezdů téže linky (střední)
- **Reprodukce:** tři spoje linky 801 stejným směrem v 10:01, 10:03, 10:05 → zobrazí se dva.
- **Kde:** `dedupe()` (ř. ~1498): shoda linky + prvních 4 znaků směru + čas ±120 s. Totéž pravidlo ř. ~1914 a ~2159 (`Math.abs(y.sched-x.sched)<=120000`).
- **Návrh:** slučovat jen při shodě řádného času na minutu, nebo při shodě `tripId` po odstranění předpony zdroje (`cz-PID_…` × celostátní data). Pozor na návrat zdvojených řádků.
- **Test:** `e2e/02-departures.spec.mjs` › `[CHYBA B1]`.

### ⬜ B12 – plánovač Spojení nemá volbu času ani „příjezd do“ (střední, chybějící funkce)
- V rozhraní nejsou žádné ovládací prvky; `#dep` je trvale skrytý; `v5/plan` se volá vždy s aktuálním časem.
- **Návrh:** pole čas + přepínač odjezd/příjezd → parametry `time` a `arriveBy` dotazu MOTIS `v5/plan` (**názvy parametrů ověřit v dokumentaci Transitous – neověřeno**).

### ⬜ B13 – dva různé „příjezdy“ v jednom řádku spojení (nízká)
- Pod odjezdem `▸ 11:32` (`x.end` = konec cesty včetně chůze, ř. ~2108), v textu „příjezd 11:30“ (`x.arr` = příjezd spoje).
- **Návrh:** sjednotit popisky, např. „v cíli 11:32“.

### ⬜ Mrtvý kód (nízká, jen četba kódu)
- `renderLog()` (ř. ~2516) zapisuje do neexistujícího `#tlog`.
- Zbytky Netlify: `lib/http.mts`, `netlify.toml`, závislost `@netlify/blobs`.

## C. Optimalizace

### ⬜ O1 – urychlení MHD: 20 dotazů na `v5/plan` za minutu (vysoký přínos)
- **Kde:** `boardBoosts()` (ř. ~1838) a `connBoosts()` (ř. ~1942) se volají z pětisekundového intervalu; limit 3 hledání platí jen na jedno zavolání.
- **Návrh:** výsledek pro (spoj, zastávka) uchovat 60–90 s; nové hledání nejvýše 1× za 30 s; nehledat pro spoje, které se od minula nezměnily.
- **Test:** `e2e/02-departures.spec.mjs` › `[OPTIMALIZACE O1]`.

### ⬜ O3 – `/api/board` čte data všech hráčů při každém dotazu
- 60 hráčů = 60 čtení KV (`lib/core.mts` `board()`). **Návrh:** předpočítaný souhrn v jednom klíči, přepočet při zápisu běhu; mezipaměť odpovědi 30–60 s.

### ⬜ O4 – `/api/geo`: až 5× Photon + 2× Nominatim na jedno hledání (≈ 1,1 s)
- Tři souběžná hledání = tři dotazy na Nominatim během 1 ms (podmínka Nominatim: 1/s). Prázdné výsledky se neukládají do mezipaměti.
- **Návrh:** méně variant dotazu, ukládat i prázdné výsledky, fronta na Nominatim.

### ⬜ D1 – rozdělení `index.html` do modulů se sestavovacím krokem
- Postupně: nejdřív vyjmout čistou logiku (`VT` mezi `/*VT-START*/` a `/*VT-END*/`, výpočet verdiktu, `dedupe`) do modulů s jednotkovými testy; výstupem zůstane jeden soubor. Číslo verze doplňovat při sestavení na obě místa (odstraní příčinu B4).

## D. Bezpečnost

- ⬜ **S1** – chybí hlavičky: `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY` pro `/admin/*`, výhledově `Content-Security-Policy` (pozor: úvodní stránka vkládá `/app/` do rámce; vložené skripty a styly). Soubor `public/_headers`.
- ⬜ **S2** – `ADMIN_HASH` a `READ_HASH` jsou nesolené SHA-256 ve veřejném `wrangler.jsonc` → slabé heslo lze hádat offline. Přesunout do tajných proměnných nebo použít dlouhé náhodné heslo.
- ✅ Ostatní místa vkládání textu z API a od uživatele používají `esc()` (ověřeno testem s nepřátelskými texty); tajné údaje se ve veřejných souborech ani v odpovědích API nenašly.

## E. Přístupnost a mobil

- ⬜ **A1** – malé cíle: zaškrtávací pole v Nastavení 22×22 px; odkazy „Zkontrolovat aktualizaci“, „Co je nového“, „zdroje dat“ vysoké 16 px; tlačítka filtrů („Jen přímé“, „Jen PID“, „Obnovit“) 32 px; přepínače Mapa/Spojení/Výsledky 36 px. Cíl ≥ 24 px (WCAG 2.5.8), lépe 44 px.
- ⬜ **A2** – kontrast (axe): v navádění `#sub` 3,49:1, `.tix > span` 2,94:1, odkaz IDOS 2,74:1; v tmavém režimu odkazy v Nastavení 3,41:1. Cíl ≥ 4,5:1.
- ⬜ **A3** – řádky odjezdů (`#deps li.d`) a spojení jsou klikací `li` bez `role="button"` a `tabindex="0"`; pás `#favs` je posuvný, ale nedosažitelný klávesnicí; `#stopTop` má jiný viditelný text než `aria-label`; stránka nemá `<h1>`.
- ✅ Šířky 320–430 px: nic vodorovně nepřetéká. Tmavý režim je funkční.

## F. Co ověřeno není

Skutečný telefon (instalace, zamčený displej, baterie, hlas, vibrace, čtečka obrazovky), upozornění na liště, OSRM a Photon (z testovacího prostředí nedostupné), produkční rate limity a mezipaměť Cloudflare, `/mapa` proti živým datům. Tvar podvržených odpovědí Transitous je odvozen z kódu klienta a proti živému API potvrzen jen jedním průchodem.

## G. Testy

`npm test` (core + 75 kontrol workeru), `npm run test:e2e` (Playwright, podvržené služby). Návod: `docs/TESTY.md`. Úplná zpráva s měřeními: `docs/test-report.md`.
