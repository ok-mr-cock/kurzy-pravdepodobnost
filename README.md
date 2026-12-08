# Sázky na kurzy v2 (odhady -> kurzy -> sázení)

Bez závislostí, stačí Node.js 18+. Lokálně: `node server.js` -> http://localhost:3000

- Žáci: `/` (jméno + 4místný PIN, začínají s 1000 body)
- Učitel: `/ucitel` (heslo z proměnné `TEACHER_PASSWORD`, výchozí `ucitel`)

Průběh kola: Vytvořit odhady -> žáci zadají pravděpodobnosti -> Ukončit sběr (grafy)
-> marže (výchozí 3,5) -> Vytvořit kurzy a otevřít sázení -> Uzavřít sázení -> Vyhodnotit.
Kurz = 1 / (průměr odhadů + marže).

## Render.com
Nahraj OBSAH složky (server.js, package.json, public/ musí být v kořeni repozitáře).
Build Command: `echo ok`, Start Command: `node server.js`, Environment: `TEACHER_PASSWORD`.
Na bezplatném tarifu se služba po 15 min nečinnosti uspí a data se mohou ztratit.
