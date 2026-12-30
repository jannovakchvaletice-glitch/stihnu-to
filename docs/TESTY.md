# Automatické testy – návod ke spuštění

Požadavky: Node.js 22 nebo novější, `npm install`. Pro e2e testy prohlížeč Chromium pro Playwright (`npx playwright install chromium`).

## Jednotkové testy a testy workeru

```bash
npm test
```

Spustí `test/core.test.mts` (žebříček) a `test/worker.test.mts` (75 kontrol všech koncových bodů workeru; KV, mezipaměť, rate limit a `fetch` jsou nahrazeny v paměti – žádná cizí služba se nevolá).

## Testy aplikace v prohlížeči (Playwright)

```bash
npm run test:e2e
```

- Playwright si sám spustí `wrangler dev` na portu 8799 s **testovacími** hesly správy (`test-admin`, `test-read`) a s místním úložištěm v `.wrangler/e2e-state`. Produkční hesla ani klíč Golemio se nikde nepoužívají.
- Všechny cizí služby (Transitous, OSRM, Nominatim, dlaždice, `/api/gps`, `/api/geo`) jsou podvrženy v `e2e/helpers/mock.mjs`; testy tedy nezatěžují žádnou živou službu.
- Čas je pevný (15. 6. 2026 10:00) přes `page.clock`, poloha Kutná Hora, rozlišení 390×800.
- Testy PWA (`e2e/10-pwa.spec.mjs`) běží přes místní HTTPS proxy (`e2e/helpers/https-proxy.mjs`) se samopodepsaným certifikátem; vyžadují příkaz `openssl`.
- Jeden soubor: `npx playwright test e2e/06-run.spec.mjs`; jeden test: přidejte `-g "část názvu"`.

Testy s označením v názvu popisují **dosud neopravené nálezy** a selhávají záměrně, dokud nález trvá: `[CHYBA B1]`, `[OPTIMALIZACE O1]`, `[PŘÍSTUPNOST A1–A3]`, `[DOPORUČENÍ S1]`. Podrobnosti viz `docs/test-report.md`.

## Průchod proti živým službám (jen ručně)

```bash
LIVE=1 npx playwright test e2e/live.spec.mjs
```

Jeden průchod pošle přibližně 12 dotazů na Transitous a 1 na Nominatim. **Nespouštějte opakovaně ani v průběžné integraci** (podmínky Transitous: šetrné nekomerční použití; Nominatim: nejvýše 1 dotaz za sekundu).

## Přehled souborů

| Soubor | Oblast |
|---|---|
| `e2e/01-start.spec.mjs` | spuštění, poloha, „Teď kolem mě“ |
| `e2e/02-departures.spec.mjs` | odjezdy ze zastávky, filtry, urychlení MHD |
| `e2e/03-vehicles.spec.mjs` | poloha spoje, GPS, plynulost, dotazy na pozadí |
| `e2e/04-fast.spec.mjs` | „Nejrychleji kam?“, rychlá místa, `?go=`, hlas |
| `e2e/05-planner.spec.mjs` | plánovač Spojení |
| `e2e/06-run.spec.mjs` | navádění |
| `e2e/07-results.spec.mjs` | výsledky, žebříček |
| `e2e/09-settings.spec.mjs` | nastavení, verze, ukázkový režim |
| `e2e/10-pwa.spec.mjs` | service worker, aktualizace, offline |
| `e2e/11-buglog.spec.mjs` | bug log, správa |
| `e2e/12-pages.spec.mjs` | úvodní stránka, `/vyvoj`, `/mapa`, přesměrování, manifest |
| `e2e/14-quality.spec.mjs` | výkon, přístupnost, šířky 320–430 px, tmavý režim, XSS, hlavičky |
