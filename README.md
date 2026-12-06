# Stihnu to?

Webová aplikace (PWA) pro telefon: průběžně ukazuje, zda stihnete vlak, autobus či jiný spoj a jak rychle musíte jít. Dobíhání se zapisují do osobní historie a – pokud se připojíte – do veřejného žebříčku.

## Funkce
- **Mapa** – klepnutím na zastávku se zobrazí odjezdy se štítkem, zda spoj stihnete (chůzí / během / nestihnu); klepnutím na spoj začne sledování.
- **Spojení** – spojení po celé ČR včetně přestupů.
- **Výsledky** – historie dobíhání, body, rekordy a veřejný žebříček (hráči, doběhy, králové stanic).
- Vlaky na mapě se směrem jízdy a zpožděním, hlasová hlášení, upozornění, kalibrace tempa.

## Data a služby
- Jízdní řády, spojení a polohy vozidel: [Transitous](https://transitous.org/) ([zdroje dat](https://transitous.org/sources/)).
- Mapa: © přispěvatelé [OpenStreetMap](https://www.openstreetmap.org/copyright); pěší trasy: OSRM (FOSSGIS); vyhledávání: Nominatim.

## Veřejný žebříček – soukromí
Do žebříčku se posílá jen přezdívka a čísla o doběhu (zastávka, linka, vzdálenost, čas, rychlost, rezerva, body, datum). Poloha ani trasa se nesdílí. Účet je vázaný na telefon (bez hesla) a lze ho kdykoli smazat i se všemi daty (`DELETE /api/me`). Body i rychlost přepočítává server a nereálné hodnoty odmítá.

## Struktura
- `public/` – aplikace (statické soubory)
- `netlify/functions/` – API žebříčku (`/api/register`, `/api/runs`, `/api/board`, `/api/me`)
- `lib/` – jádro žebříčku (úložiště Netlify Blobs)
- `test/` – testy jádra: `npm test`

Nasazení: Netlify s napojením na tento repozitář (publikuje se `public/`, funkce z `netlify/functions/`).

## Licence
MIT
