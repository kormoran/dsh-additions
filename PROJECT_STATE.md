# PROJECT_STATE — dsh-additions

Memoria permanente del progetto. Aggiornato: **2026-12-27**, versione **0.12.0**.
Pacchetto e repository GitHub si chiamano entrambi `dsh-additions` (il repository
è stato rinominato il 26/11; la cartella locale resta `I:\src\dsh-chatshifter`).
Il backlog per la 1.0.0 è in [TODO.md](TODO.md).

## Obiettivo

Comandi e pannelli per DeepSeek Harness, ospitati in un solo plugin: `/quit`
ferma il processo dal composer, `/rename` rinomina la chat corrente, lo
spostamento di una chat in un altro workspace resta la funzione storica nata
come `dsh-chatshifter`, le statistiche dei workspace (dimensione, directory,
file, righe di codice e di documentazione) alimentano il pannello destro
«Workspace», e i **segnali sonori** di fine turno e richiesta di autorizzazione
hanno una **pagina di configurazione** nel plugin.

## Stato: 0.12.0 — compatibile con DSH 0.4.0-rc.1 (pronta per il rilascio)

Il 27/12/2026 DSH è stato aggiornato dal sistema a **0.4.0-rc.1** (uscito
dall'alpha; `cordis_inspect` Runtime.getVersion e `dsh --version` confermano
0.4.0-rc.1, non la 0.4.0 liscia). La 0.12.0 preparata nel working tree è stata
finalizzata: `engines.dsh` = `^0.4.0-rc.1` (prima `^0.4.0-alpha.1`), versione
0.12.0, data 2026-12-27. All'avvio con rc.1 DSH saltava il vecchio pacchetto
del profilo: `skipping profile bundle "dsh-additions"` per
`dsh-additions@0.11.2` (`engines.dsh ^0.3.0-rc.1`). Il profilo `web` reale è
stato aggiornato con il tarball 0.12.0; il processo già in esecuzione ha
bisogno di un riavvio per caricarlo.

Cosa cambia in DSH 0.4 che tocca il plugin:

- **Workspace**: niente più `path` né `status()`; il Workspace possiede un
  environment con un elenco ordinato di directory. `move.js` prende la directory
  da `workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)`;
  `workspace-stats.js` fa lo stesso. L'appartenenza è per `sessionIds`:
  `same-workspace` scatta se il Workspace di destinazione ha già la Session, non
  più se il `cwd` coincide; più Workspace possono condividere la directory
  principale. `attachSession` accetta qualsiasi Session esistente non già
  posseduta da un altro Workspace. La UI del Workspace resta compatibile: il
  wire `WorkspaceView.path` esiste ancora e vale la directory principale.
- **`environment/change`** (nuovo evento di 0.4.0): l'ultimo record in vigore
  lega la Session a un environment (directory extra, permessi di scrittura,
  contesto del modello) e DSH non lo sostituisce da solo. La copia deve
  riancorare il proprio futuro al Workspace di destinazione: `rehomeEnvironment`
  riscrive l'`id` del solo ultimo `environment/change` con
  `target.defaultEnvironmentId` (senza mutare la sorgente; i record precedenti
  restano storia). Se il log non ha quel record, DSH lo scrive al primo turno
  dopo lo spostamento, perché il clone è già accontato dal Workspace di
  destinazione.
- **Marcatore di seed in rc.1**: `ctx.sessions.prepare(data, { mode: 'create' })`
  (via `Session.fromData`) aggiunge `session/end-seed {}` a un seed non vuoto
  non «seeded» (e il marcatore `{inherited:true}` per i fork). La 0.12.0 lo
  cattura dopo `prepare`+`flush` e la validazione usa il log effettivamente
  scritto, marcatore compreso. Senza la correzione lo spostamento falliva su
  0.4.0-rc.1 con `clone-invalid (count)`; ora c'è un test di regressione.
- **Guide non impattanti**: cordis-associate-colon (nessuna chiave associata con
  punto: usiamo `ctx.get('sessionPersistence'/'sessionProjectionCache')` e
  proprietà come `ctx.remote.directoryPicker`, che restano valide);
  cordis-event-options (non chiamiamo `ctx.on`/`ctx.once`);
  auxiliary-models (usiamo solo `sessionTitle.get/rename`, invariati);
  session-persistence-deletion-members (usiamo solo `stat`, non implementiamo il
  backend); session-history-events (non usiamo `session/page`);
  session-directory-readers (non importiamo `/client/directories`);
  session-fork-* (non chiamiamo `session.fork` né `SessionPersistence.create`);
  workspace-session-stop-session-ids (non ascoltiamo l'evento: l'archiviazione
  con `stopActivity: true` continua a funzionare); explicit-hostid-workspace-files,
  cordis-std-timer, client-commands, input-trigger, session-search-*,
  llm-type-map-declarations e le altre guide di alpha.2/alpha.3: superfici non
  usate dal plugin.

Verifica fatta il 27/12 su DSH 0.4.0-rc.1:

- Test locali: 106 passati, 1 skippato (107 totali), incluso il nuovo test che
  simula `prepare` con il marcatore `session/end-seed`.
- `scripts/probe-move.mjs` contro i pacchetti 0.4.0-rc.1 installati: store e
  backend JSONL reali su `~/.dsh/sessions` in sola lettura, clone in root
  temporaneo; 134 log con marker, evento sintetico `environment/change`
  accettato e riancorato a `env-target`, `performMove` a freddo e a caldo
  riusciti (registry finto conforme).
- Prova end-to-end su un server DSH 0.4.0-rc.1 **isolato** (DSH_HOME temporaneo
  in `.release-check`, tarball 0.12.0 installato nel profilo temporaneo, porta
  3199): sessione seminata con 3 eventi, `environment/change` (env vecchio) e
  `session/title` utente; `GET /api/additions.info` → 200 `version: 0.12.0`;
  `GET /api/additions.preflight` → 200 `movable:true`; `POST
  /api/additions.move` → 200 `validated:true`, `archived:true`; il clone ha 6
  eventi (5 di storia + `session/end-seed {}`), `cwd` = directory principale
  della destinazione, ultimo `environment/change` = `defaultEnvironmentId` del
  Workspace di destinazione (`a3a800b6…`), e il file
  `session_projcache/sessions/<clone>.json` contiene `title: "E2E release
  check"`. `preflight` sul clone → `movable:true`. L'archivio segna la sorgente
  archiviata; il Workspace di destinazione ha il clone in `sessionIds`.
- Client non modificato: verificati sui bundle e tipi 0.4.0-rc.1 gli slot
  (`shell.overlay`, `plugins.row.config`, `sidebar.workspaces.session.menu.item`,
  `sidebar.right.pane.tab[.title]`), le prop standard (`useSessionStatus`,
  `useSessions`, `useWorkspaces`), `WorkspaceSnapshot.items`/`WorkspaceView.path`,
  `SessionStatusSnapshot` (`ReadonlyMap`) e `ConfigForm`; namespace
  `ctx.remote.directoryPicker.pick` presente. Non verificati dal browser i giri
  della GUI 0.4 (dialog, card Suoni, pannello Workspace): il lato client è
  invariato rispetto alla 0.11.2 provata in GUI su 0.3 e i contratti rc.1 sono
  confermati staticamente.

Limite noto: le statistiche Workspace continuano a misurare la sola directory
principale, non tutte le directory di un environment multi-cartella.
## Stato storico: 0.11.2 — compatibile con DSH 0.3.0

La 0.11.2 recupera il **titolo** della chat spostata: la lista in 0.3.0 serve il
titolo dalla cache delle proiezioni, non dal log, e il clone (mai vivo) non aveva
righe. Dopo il flush il motore fa `ctx.sessions.prepare(data, { mode: 'create' })`
e `ctx.sessionProjectionCache.write(session)`, best-effort: se la cache manca lo
spostamento riesce e il log resta completo. Lettura della cache via `ctx.get`.

La 0.11.1 corregge un difetto trovato al primo uso reale dopo la migrazione: lo
spostamento rispondeva `internal` con `details.reason =
'cannot get property "sessionPersistence" without inject'`. La persistenza
opzionale veniva letta come proprietà, ma su un contesto Cordis un servizio non
iniettato lancia invece di essere `undefined`; ora si passa da
`ctx.get('sessionPersistence')`, con fallback alla proprietà solo per i contesti
semplici dei test. Riprodotto e coperto da un test Cordis-like; la diagnosi è
stata possibile con `scripts/probe-move.mjs` (143 log reali, cold + live) e
`scripts/probe-one.mjs` (lettura/preflight di una sessione specifica).

DSH è stato aggiornato a **0.3.0-rc.1** (Node 24.22.3+ / 26.13.1+), che ha
spezzato il layer sessione: `ctx.sessions` arriva da
`@deepseek-ai/dsh-session-store` e i log si creano/aprono attraverso il nuovo
`ctx.sessionData` (`@deepseek-ai/dsh-session-data`, provider
`dsh-session-data-persisted`). La 0.11.0 migra il motore di spostamento:

- lettura a freddo: `ctx.sessionData.open(id, { mode: 'read' })` + `readEvents()`;
- clone: `ctx.sessionData.create(id, meta, { seed, inheritedEventCount })`,
  `flush()`, `close()` — l'header canonico lo costruisce il servizio, quindi il
  clone è nella versione di formato corrente; taglio di fork e `agentPreset`
  viaggiano come prima;
- validazione: riapre la copia con lo stesso servizio in sola lettura;
- la persistenza (`ctx.sessionPersistence`) resta solo come ripiego opzionale
  per la posizione dell'artefatto e lo stato di formato nel cleanup best-effort,
  così un profilo senza backend non blocca il caricamento.

Requisiti dichiarati: `engines.dsh` = `^0.3.0-rc.1`, `engines.node` =
`^24.22.3 || >=26.13.1`. Il profilo `web` **non conteneva più** `dsh-additions`
(dipendenza e bundle erano spariti: il plugin era stato rimosso o rifiutato
prima dell'aggiornamento); il 12/12 è stato reinstallato da
`dist/dsh-additions-0.11.0.tgz` e la riga `additions` compone senza avvisi.

Il client non ha richiesto modifiche: React 19 arriva dal module table, le nuove
prop standard (`useTheme`, `usePresentation`) sono ignorate dai componenti che
non le usano, e lo slot `plugins.row.config` (pagina Suoni) esiste ancora in
0.3.0. Verificato sui tipi installati che `SessionListState` (`ids`/`byId`) e
`useSessionStatus` non sono cambiati, quindi il filtro del ding resta valido.

Non verificato a runtime: il processo in esecuzione è partito prima
dell'installazione, quindi serve un riavvio di `dsh web` per caricare la 0.11.0.

## Stato storico: 0.10.1 — P0 chiuso, localizzazione completa, ding filtrato

`dsh-additions` v0.10.1 aggiunge una correzione ai segnali sonori: il `ding`
suona **solo** a fine turno delle chat di primo livello; subagenti e agenti in
background restano muti (prima ogni sessione che passava a `running: false`
faceva un ding, quindi un turno con sottolavoro ne produceva due). Il filtro
incrocia `useSessionStatus` con `useSessions` (`ids` + `byId.origin/parentId`);
le richieste di permesso suonano comunque, perché bloccano il lavoro.

`dsh-additions` v0.10.0 è **pubblicato su npm** (`dsh-additions@0.10.0`,
`latest`), installabile con `dsh plugin --profile <name> add dsh-additions`; il
profilo `web` usa ancora il tarball locale (`file:…/dist/…`) per lo sviluppo. Il
pacchetto dichiara il namespace `additions`, la pagina in
`plugins.row.config`, `engines.dsh`, `dsh.manifestVersion: 1` e i metadati
localizzati in `locale/`; il repository GitHub è pubblico con i topic
`dsh-plugin`, `dsh`, `dsh-bundle`, `dsh-plugins`, `i18n`, `workspace`.

Verificato il 27/11 (DSH 0.2.2-rc.1, pnpm 12.23):

```text
test:      97/97 unitari verdi (client 33, host 25, /quit 9, /rename 9,
           statistiche 9, suoni 10, metadati locale 2)
lingue:    9 file locale/<id>.json (zh en ja es fr de ru pt it) con
           meta.title/description; UI 63 chiavi per lingua; ogni codice
           d'errore delle rotte è mappato su reason.* (test di contratto)
meta:      readPluginMeta('dsh-additions', profilo) risolve il titolo in 9 lingue
           (en Additions, it Aggiunte, zh 附加功能, …) con fallback inglese
preflight: sessione viva dentro il turno -> movable:false, code source-busy,
           details.activity = [{kind:'job', items:[…]}, {kind:'turn'}];
           sessione fredda -> movable:true, 1322 eventi, formatStatus current
rename:    commands/list elenca dsh-additions:rename; '/rename' senza argomento
           risponde con il titolo attuale + uso
schema:    volatileForm(Config) proietta { sounds: { enabled, ding, approval } }
describe:  settings/describe serve {"ns":"additions",…}; value/base coerenti
integration: log reale 1322 eventi, 170 marker ri-puntati; la copia viene
           riaperta e validata (freddo e caldo), poi riaperta per il confronto
host:      GET /api/additions.info -> 200, version 0.10.0
bundle:    /plugins/??dsh-additions/client.js&rev=… -> 200 (preflight e reason.*)
pacchetto: dist/dsh-additions-0.10.0.tgz — 23 file, 134,0 kB, sha1 0765e393…
npm:       dsh-additions@0.10.0 — 23 file, 132,1 kB, shasum a5134121…,
           fileCount 23, latest 0.10.0; in `versions` resta il placeholder
           0.0.0-stage creato dal primo publish (innocuo, non è `latest`)
smoke:     profilo pulito `pubtest` creato con `dsh plugin --profile pubtest add
           dsh-additions` (968 ms); il modulo host si carica (Config/apply) e
           readPluginMeta risolve titolo/descrizione dalla copia npm
profilo:   dsh-additions@0.10.0 da file:…/dist/dsh-additions-0.10.0.tgz
pnpm:      profilo migrato a pnpm 12.23/store v11; lockfile v9 invariato
ci:        .github/workflows/test.yml — ubuntu/windows/macos × Node 22/24,
           comando `test:ci` (node --test tests), controllo di npm pack;
           prima esecuzione da verificare dopo il push
```

Confermato a video dall'utente il 27/11: la pagina del plugin mostra il pulsante
di configurazione e le due caselle di testo funzionano. Restano da provare a
video il **rename effettivo** (`/rename Nuovo titolo`), `/quit` e il nuovo
rifiuto delle chat occupate (che la RPC ha già verificato).

## Meccanica P0 dello spostamento (0.9.0) — fatti

1. **Il motore vive in `lib/move.js`** (`createMoveEngine`, `performMove`,
   `preflightMove`, `validateClone`, `cleanupClone`), `lib/index.js` fa le rotte
   e ri-esporta per compatibilità.
2. **La copia si valida prima di archiviare**: `validateClone` riapre la copia
   in sola lettura e confronta id, `cwd`, `isSeeded`/cut, lunghezza, seq dense da
   zero, tipi, `time` dei primi eventi e marker di consegna intestati alla copia.
   Un fallimento produce `clone-invalid` (500) con `reason`, nessun attach,
   nessuna archiviazione, e cleanup best-effort.
3. **Cleanup solo su percorsi assoluti**: `cleanupClone` rimuove il file
   dell'artefatto e la directory della sessione se vuota; un `location` relativo
   o assente viene riportato `cleaned:false` invece di rischiare rimozioni.
4. **Le chat occupate si rifiutano**: `ctx.waterfall('workspace/session-activity',
   { sessionId }, () => [])` è la stessa admission dell'archivio del registry;
   un'attività non vuota produce `source-busy` (409) con `details.activity`.
   Senza listener o con un provider guasto si prosegue (log del guasto), perché
   l'archivio chiede comunque lo stop.
5. **Preflight di sola lettura** (`GET /api/additions.preflight`): risponde
   `movable:false` con codice per subagente, vuota, inesistente, formato e
   sorgente occupata. Il dialog la chiama all'apertura; un preflight fallito
   ricade sul picker (il move reale rifiuta comunque).
6. **Un motore per istanza del plugin**: lock per `sessionId`
   (`move-in-progress`) e memoria degli `requestId` risolti (max 50, replay dello
   stesso esito; un rifiuto libera l'id per il retry).
7. **Identità: si ri-puntano solo i marker di consegna** della copia.
   `job/*.owner` resta la sorgente (il contratto dice che la storia copiata non
   trasferisce l'esecuzione); `subagent/catalog.childId` nomina i figli; il testo
   che cita l'id resta testo. Audit su log reali: solo `delivery-accepted`
   (`sessionId`) e `job/*` (`owner`).
8. **Confronto directory per piattaforma** (`pathsEqual`: case-insensitive su
   win32/darwin, case-sensitive altrove), id senza separatori di percorso,
   header senza versione valida rifiutato (`unsupported-format`).
9. **Contratto di compatibilità**: `engines.dsh` = `>=0.2.2-rc.1 <0.3.0-0`;
   API host/client elencate nel README.
10. **Resta aperto (documentato)**: titolo delle copie fork-derived senza
    `session/title` (workaround `/rename`), deselezione della chat aperta dopo
    l'archiviazione (nessuna API pubblica), matrice multi-OS (serve CI).

## Localizzazione (0.10.0) — fatti

1. **La UI segue la lingua attiva** con `ctx.locale.register('additions',
   DICTIONARIES)` e `ctx.locale.bind('additions')`; i dizionari sono in
   `lib/client.js` (zona `BASE_DICTIONARIES`, `PANEL_DICTIONARIES`,
   `SETTINGS_DICTIONARIES`, `MOVE_STATUS_DICTIONARIES`,
   `MOVE_REASON_DICTIONARIES`, uniti in `DICTIONARIES`). `zh` è la baseline
   tipizzata, `en` è il fallback richiesto; i test verificano chiavi e segnaposto
   identici in tutte e nove le lingue.
2. **I metadati del plugin vanno in `locale/<lang>.json`**, non nel bundle:
   `dsh-app-boot` risolve `<specifier>/locale/en.json`, poi legge ogni `.json`
   nella stessa cartella e ne prende `meta.title`/`meta.description`
   (`readPluginMeta`). Senza `locale/en.json` nessuna lingua viene letta; senza
   export `./locale/*.json` la risoluzione fallisce. Titolo assente ⇒ nome del
   pacchetto, descrizione assente ⇒ description del package.json.
3. **I codici d'errore sono il contratto**: l'host risponde sempre
   `{ code, message, details }`; il client mappa ogni codice su `reason.*`
   (`REASON_KEYS`) e ricade sul messaggio inglese solo per un codice
   sconosciuto. `MOVE_ERROR_CODES` (move.js) e `STATS_ERROR_CODES`
   (workspace-stats.js) sono esportati e un test verifica che ogni codice abbia
   una chiave presente nelle nove lingue.
4. **Limite della piattaforma**: descrizioni e risultati dei comandi sono testo
   del host (`CommandDescriptor.description`, `CommandResult.text`); il client
   localizza lato client solo i comandi built-in (`builtinRowFace`). `/quit` e
   `/rename` restano quindi in inglese in ogni lingua, come gli altri plugin
   esterni. Non è aggirabile senza un cambio a monte.

## Meccanica di `/rename` (0.8.0) — fatti

1. **Il comando riceve l'agente, non la sessione**: `invocation.agent` è
   l'handle pubblico con solo `id` (`SessionId`); la sessione viva si prende da
   `ctx.sessions.get(invocation.agent.id)`.
2. **Il rename riusa il percorso nativo**: `ctx.sessionTitle.rename(session,
   title)` appende un evento `session/title` con sorgente `user`; il titolo è
   durevole, blocca la rigenerazione automatica e viaggia nella copia spostata.
   Non esiste un altro modo supportato di cambiare titolo.
3. **`sessionTitle` è iniettato in modo opzionale** (`ctx.inject`): senza il
   servizio il comando non compare e il resto del plugin resta carico.
4. **Il comando è globale**: `ctx.commands.register` sul contesto radice; il
   catalogo client (`commands/list`) lo mostra per ogni agente, con
   `input.hint` usato dal composer.
5. **Nessun comando `rename` preesistente**: il registro rifiuta i duplicati
   (`command "…" is already registered`), verificato che non ci fosse.

## Meccanica delle impostazioni (0.7.0) — fatti

1. **Il namespace è l'entry id del Loader** (`additions`), non un nome da
   registrare. Serve solo esportare `Config` dal modulo host: `settings.describe()`
   include le entry attive che hanno una `volatileForm` non vuota.
2. **Solo i campi `.volatile()` compaiono e sono scrivibili**:
   `volatileForm` percorre lo schema e tiene i nodi con `meta.volatile`; gli
   altri campi restano config del bundle. Nel nostro schema: `sounds.enabled`,
   `sounds.ding`, `sounds.approval`; `volume` è ordinario (solo patch).
3. **I campi volatili arrivano al plugin come riferimenti, non valori**:
   `createVolatile` (cosmokit) produce `{ get(), [Symbol.for('cosmokit.volatile.write')] }`.
   Leggere `config.sounds.ding` una volta sola congela il valore: serve
   `readLive()` e leggere a ogni uso (la rotta del suono lo fa per richiesta).
4. **La pagina vive in `plugins.row.config`**, keyed `<package name>#<row id>`.
   Il row id è `additions`; il package name è quello del *bundle nel profilo*:
   con l'alias attuale `dsh-chatshifter` → `dsh-chatshifter#additions`, con
   un'installazione pulita `dsh-additions#additions`. Registriamo entrambe le
   chiavi; solo quella giusta viene aperta. La riga del bundle guadagna il
   pulsante di configurazione solo se la chiave è registrata (`configLedger`).
5. **La pagina riceve `form` dal proprietario** (`{ state, mutate }`) ma noi
   usiamo `ctx.configForms.get('additions')` iniettato come hook: stessa istanza,
   valori accettati e coda di scrittura condivisa. `mutate` accetta path annidati
   (`['sounds','ding']`), `set`/`unset` solo campi di primo livello.
6. **La scrittura salva la configurazione completa della riga** nel patch del
   profilo: `strip(raw)` toglie i volatili, `mergeLayers` rimette i nuovi → i
   campi ordinari (`archiveSource`, `quit`, `stats`, `sounds.volume`) restano.
   Quando il layer utente torna vuoto (unset), il config editor **rimuove** la
   riga.
7. **`configForms` è opzionale**: iniettato con `ctx.inject`, così un host senza
   il servizio impostazioni mantiene menu/pannello/suoni e usa `/api/additions.info`
   come fallback.
8. **Schemastery è una dipendenza vera** (`@deepseek-ai/schemastery ~3.19.0`):
   è la libreria con cui DSH costruisce le form. L'import è protetto da
   try/catch in top-level await: senza pacchetto il plugin si carica, `Config`
   resta `undefined` e la pagina non compare (con un warning nel log host).
9. **La cache del player è per cue *e* percorso**: `configure()` invalida il
   buffer del cue quando il percorso cambia, e l'URL porta `&v=<percorso>`;
   senza questo, cambiare file nella pagina non si sarebbe sentito fino al reload.
10. **Gli errori di scrittura** (`settings/conflict`, rifiuto del host) lasciano
    il valore accettato visibile e mostrano il messaggio nella pagina; il server
    rifiuta una `expectedRevision` stantia, quindi la pagina non deve fissarla.
11. **Riavvio della voce**: dopo una modifica a `lib/index.js` serve disabilitare/
    riabilitare la riga `additions` (o riavviare DSH). Per il bundle client vale
    la scoperta 6 della 0.2.0 (revisione per metadati del file).

## Stato storico: 0.6.0 — segnali sonori, pannello «Workspace», /quit

`dsh-additions` v0.6.0 è nel profilo `web` come **tarball** (`file:` a
`dist/dsh-additions-0.6.0.tgz`), la riga `additions` del loader compone
(`archiveSource`, `quit`, `stats`, `sounds`).

Verificato il 26/11:

```text
test:     60/60 unitari verdi (15 host, 19 bundle browser, 9 /quit, 9 statistiche, 8 suoni)
pacchetto: dist/dsh-additions-0.6.0.tgz — 12 file (include i due WAV), 111,7 kB,
           sha256 8CDAD98E…F1504CBB
profilo:   dsh-additions@0.6.0, copia reale con assets/ding.wav e assets/uh-oh.wav
bundle:    tab workspace-info + voce guida + watcher dei segnali in shell.overlay
API client: ctx.slots (menù in sidebar.workspaces.session.menu.item, dialog in
           shell.overlay); tab via ctx.inject(['sidebarRightTabs'])
suoni:     letti da uiSession.sessionStatus — running true→false = ding,
           pendingInteraction.kind 'approval' = uh oh; rotta /api/additions.sound
GUI (a video, DSH 0.2.1-rc.2): voce «Sposta nel workspace…» funzionante, chat
           spostata davvero; `+` → guida → «Workspace» → lista → «Dettagli»
```

I segnali sonori **non sono ancora provati a video**: richiedono il riavvio (o il
toggle) che ricarica il bundle 0.6.0.

Verificato a video il 25/11: il dialog di spostamento funziona end-to-end (la chat
cambia workspace e la copia si riapre con la storia) e il pannello destro mostra
lista e statistiche del workspace scelto. Resta non provato a video solo `/quit`
(l'interruzione del server, per ovvie ragioni di comodo).

## Stato storico: 0.4.0 (API client corrente e motore statistiche)

La 0.4.0 ha portato la metà browser da `ctx.contextMenus` a `ctx.slots` (voce di
spostamento con dialog) e ha aggiunto il motore delle statistiche
(`lib/workspace-stats.js`) con la rotta `GET /api/additions.workspace-stats`.
Tarball `dist/dsh-additions-0.4.0.tgz`, `A37E7DF6…`; 44 test.

## Stato storico: 0.3.0 (rinomina e /quit)

La 0.3.0 è stata la rinomina `dsh-chatshifter` → `dsh-commander` (abbandonato
perché il nome npm era occupato) → `dsh-additions`, più il comando `/quit`
(SIGINT dopo `delayMs` con watchdog `process.exit(0)` dopo `graceMs`). Tarball
`dist/dsh-additions-0.3.0.tgz`, 8 file, `F65EA301…`; 37 test verdi.

## Stato storico: 0.2.0 (dsh-chatshifter)

`dsh-chatshifter` v0.2.0 è nel profilo `web` come **tarball** (`file:` a
`dist/dsh-chatshifter-0.2.0.tgz`, non più `link:` al checkout) e la sua riga host
è `active`. Il profilo è pulito: rimossi la junction orfana
`dsh-session-mover-probe` e il link rotto `@local/dsh-locale-it`, e la vecchia
cartella del probe nel workspace non esiste più. Il pacchetto è pronto per la
distribuzione: tarball verificato in `dist/`. Commit `8ea2573`, tag `v0.2.0`;
la release **non è ancora pubblicata** (npm/GitHub: vedi [TODO.md](TODO.md)).

Verificato:

```text
host  GET  /api/chatshifter.info → 200 {"ok":true,...,"archiveSource":true}   (cookie owner reale)
client bundle servito: /plugins/??dsh-chatshifter/client.js&rev=<rev> → 200 (contenuto del pacchetto)
test:  28/28 unitari verdi
integrazione con backend JSONL reale: spostamento a freddo + a caldo (fork-derived) riusciti,
         copia riaperta con la stessa storia e lo stesso cut
marker di consegna: la copia di una chat con marker `delivery-accepted` reali si riapre
         (prima falliva con `current-generation delivery marker names the wrong Session`)
i18n: 9 lingue complete contro la baseline `zh` (test di completezza e segnaposto)
profilo: pulito (nessun link orfano in `~/.dsh/profiles/web/node_modules`)
pacchetto: dist/dsh-chatshifter-0.2.0.tgz — 7 file, 22,6 kB, sha256 A77C5F97…
release: commit 8ea2573, tag v0.2.0 (non pubblicata)
```

Verificato anche a video il 12/11: la chat spostata e riparata si apre con la
cronologia, le chat si spostano davvero da un workspace all'altro e la UI del
plugin segue la lingua scelta nelle impostazioni dell'harness.

## Aggiornamento del 24/11 — test su Node 24 e bundle da tarball

Due correzioni emerse usando il plugin su Node 24 / DSH 0.2.1-rc.2:

1. **Comando di test** — `npm test` e il README usavano
   `node --test --test-isolation=none tests/`. Su Node 24 l'argomento posizionale
   non accetta più una directory (`ERR_UNSUPPORTED_DIR_IMPORT`). Ora
   `package.json` usa `node --test --test-isolation=none "tests/*.test.js"`: il
   pattern è espanso da Node (≥ 22.8, da cui esiste `--test-isolation`), quindi
   il comando è identico in PowerShell, cmd e POSIX. Verificato: `npm test` →
   28/28.
2. **Bundle nel profilo** — il profilo `web` aveva `link:I:/src/dsh-chatshifter`,
   cioè un symlink al checkout, non un pacchetto. Ora è installato dal tarball
   (`file:I:/src/dsh-chatshifter/dist/dsh-chatshifter-0.2.0.tgz`): in
   `node_modules/dsh-chatshifter` c'è una copia reale dei 7 file pubblicati.
   Verificato: il modulo host importato dalla copia espone `name`/`inject` e
   `--dump-config` compone la riga `chatshifter` (`archiveSource: true`).
   Prezzo: aggiornare il codice richiede `npm pack` + reinstallazione, e la spec
   `file:` punta al tarball su disco.
3. Una voce nuova (o reinstallata) entra nel grafo solo al **riavvio** di
   `dsh web`: il server legge i bundle del profilo al boot, non a ogni richiesta.

## Cosa è finalizzato

| Milestone | Esito |
|---|---|
| **0.1.0** | Spostamento tra workspace: clonazione del log, attach, archiviazione reversibile, menu contestuale, conferma e report. |
| **0.1.1** | Marker `delivery-accepted` ri-puntati alla copia; copia rotta riparata; tool di riproduzione e riparazione; integrazione con watermark reali. |
| **0.2.0** | UI in 9 lingue (`zh`, `en`, `ja`, `es`, `fr`, `de`, `ru`, `pt`, `it`), `zh` baseline, errori host con `code`/`details`, menu che segue il locale. |
| **0.6.0** | Segnali sonori (due cue da `uiSession.sessionStatus`), pannello «Workspace» con statistiche, `/quit`. |
| **0.7.0** | Namespace di impostazioni `additions` (schema `Config` con campi volatili) e pagina dei suoni in `plugins.row.config`. |
| **0.8.0** | `/rename <titolo>` dal composer, sullo stesso percorso del rename nativo; installazione del profilo dal tarball `dsh-additions`. |
| **0.9.0** | P0 dello spostamento: validazione della copia prima dell'archiviazione, rifiuto delle chat occupate con preflight, lock/`requestId`, audit delle identità, confronto path per piattaforma, `engines.dsh`. |
| **0.10.0** | Localizzazione completa: metadati del plugin in `locale/` per 9 lingue, ogni codice d'errore mappato su una frase localizzata, correzioni pt, test di contratto. |
| **Profilo** | Rimossi i due link orfani e la vecchia cartella del probe; profilo `web` pulito, plugin live ancora attivo. |
| **Pacchetto** | `package.json` completo, LICENSE MIT, CHANGELOG, tarball verificato, import del modulo host riuscito, `npm pack` senza file interni. |
| **Verifiche** | 96/96 test unitari, integrazione JSONL reale (che ora esercita anche la validazione della copia), smoke test GUI, cambio lingua a video, riparazione di `session-fb1907a8…` con 1321 eventi. |

## Architettura scelta: clonazione del log

Lo spostamento **non** riscrive il log originale (niente cambio di `cwd` a
mano, niente lock di scrittura): crea una **nuova sessione persistita** sotto il
workspace di destinazione con gli stessi eventi e un nuovo id.

1. **Leggi la sorgente** — viva: `ctx.sessions.get(id)` + `snapshotEvents()`
   (la memoria è più fresca del disco); fredda: `ctx.sessionPersistence.open(id,'read')`
   (funziona anche mentre un altro handle possiede la scrittura).
2. **Risolvi la destinazione** — `workspaceRegistry.get(workspaceId)` oppure
   `resolveByPath(path)`/`create(path)` per una cartella scelta.
3. **Scrivi la copia** — `sessionPersistence.create(header, { inheritedEventCount })`
   → `append(events)` → `flush()` (materializza) → `close()`.
   Header: stessa `version`, nuovo `session-<uuid>`, `cwd = workspace.path`,
   `isSeeded`/cut copiati dalla sorgente, `agentPreset` copiato se presente.
4. **Registra** — `Workspace.attachSession(newId)` (valida `realpath(cwd) === workspace.path`).
5. **Nascondi l'originale** — `workspaceRegistry.archiveSession(sourceId, { stopActivity: true })`,
   reversibile con «Ripristina». Config `archiveSource: false` (o `keepOriginal` per
   chiamata) lascia entrambe visibili.

Interfaccia: `POST /api/chatshifter.move` (rotta esatta dietro il fence di
autenticazione della connessione, solo Peer owner) e `GET /api/chatshifter.info`.
Client: contributo `ctx.contextMenus.register({ target: 'session' })` con
sottomento «Sposta nel workspace…», avviso esplicito via `window.confirm`,
`ctx.sessions.refresh()` dopo il successo.

## Scoperte verificate (non ipotesi)

1. **Il primitivo giusto è `ctx.sessionPersistence`, non `ctx.sessions.create`**
   `create(header, {inheritedEventCount})` + `append` + `flush` materializza un
   log sotto `<root>/--<cwd normalizzato>--/<id>/session.v<N>.jsonl.zstd`.
   `ctx.sessions.create` da solo non persiste nulla (confermava il POC).
2. **Regola di formato: un log con marcatore `session/end-seed` deve restare `isSeeded`**
   `dsh-session-format-v3-to-v4` rifiuta in lettura un header unseeded che
   contiene il marcatore (`format v4 unseeded Session contains an inherited end-seed marker`).
   Quindi la copia deve propagare `isSeeded` e `inheritedEventCount` della
   sorgente; un header unseeded con marcatore produce una chat "spostata" ma
   illeggibile. È il bug più insidioso incontrato (l'integrazione col backend
   reale lo ha preso; i test con mock no).
3. **`attachSession` rilegge l'header dalla persistenza** (cache per id, poi
   `listStoredHeaders`) e pretende `realpath(header.cwd) === workspace.path` e
   directory esistente. Usare `workspace.path` (canonico) come `cwd` della copia.
4. **Le rotte esatte si registrano con `ctx.connection.fetch.register({path,
   methods, requestBody:'buffered', fetch})`**, dentro `ctx.effect` per la
   durata del plugin; sono autenticate dal carrier e rispondono solo al Peer
   owner.
5. **Un bundle browser si scrive a mano senza build**
   `window.__ModuleLoader__.load({ id, factory })`; la factory è CJS
   (`require`, `module.exports`) e il modulo esporta `apply`/`inject` per Cordis.
   I moduli di piattaforma disponibili: `react`, `react/jsx-runtime`, `react-dom`,
   `react-dom/client`, `@deepseek-ai/cordis`, `zod`, `@tanstack/react-virtual`,
   `@deepseek-ai/dsh-client-store`, `dsh-client-ui-slots`, `-primitives`,
   `-dockkit`. Servono `package.json` `dsh.client = { platform: 'web' }` e
   l'export `"./client"`.
6. **Il bundle è servito revisionato**: `/plugins/??<id>/client.js&rev=<rev>`,
   con `rev` = sha1 a 12 hex di `plugin-artifact` su `String(mtimeMs)`,
   `String(ctimeMs)`, `String(size)` (float, non troncati). Una `rev` vecchia dà
   404. La revisione si rilegge solo al riavvio della voce Loader: dopo aver
   modificato `lib/client.js` serve disabilitare/riabilitare la voce (o
   riavviare DSH); il solo reload della pagina no.
7. **Servizi client utili e stabili**: `ctx.contextMenus` (contributi
   strutturati con `children` = sottomento), `ctx.workspaces.list.getSnapshot()`
   (`{ items: WorkspaceView[], phase }`), `ctx.sessions.refresh()`,
   `ctx.remote.directoryPicker.pick()`. Non serve importare pacchetti.
8. **Ordine del menu sessione** (ui-workspace): pin 100, rename 200, fork 300,
   id 450 (con separatore), archive 600. La nostra voce è a 400.
9. **`node --test` sotto sandbox DSH fallisce** (`spawn EPERM`: i child process
   non possono aprire pipe). Usare `npm test`, cioè
   `node --test --test-isolation=none "tests/*.test.js"`. Il pattern è espanso
   da Node (≥ 22.8, dove esiste `--test-isolation`), non dalla shell; passare la
   cartella (`tests/`) funzionava fino a Node 22 ma su Node 24 dà
   `ERR_UNSUPPORTED_DIR_IMPORT`, perché l'argomento posizionale non accetta più
   directory.
10. **`mtimeMs`/`ctimeMs` / `size` del file client**: la revisione cambia anche
    solo toccando il file; nessun hash del contenuto.
11. **I marker `session-log-deepseek/delivery-accepted` appartengono alla sessione**
    Il formato rifiuta in lettura un marker della generazione corrente il cui
    `data.sessionId` non è l'id dell'header: `current-generation delivery marker
    names the wrong Session`. La copia deve quindi ri-puntare alla nuova identità
    i marker con `seq >= inheritedEventCount`; quelli dentro il prefisso ereditato
    di un fork restano intestati all'antenato (eccezione prevista dal formato).
    Il primo spostamento reale creava una copia illeggibile: 170 marker su 1321
    eventi nominavano ancora la sorgente. Il watermark `throughSeq` non cambia.
12. **Il locale client: `zh` è la baseline, `en` è obbligatorio**
    `ctx.locale.register(ns, {zh, en, ja, es, fr, de, ru, pt})` (o la forma
    per-lingua `register(ns, 'it', dict)`) registra dizionari piatti chiave →
    testo con segnaposto `{name}`; il lookup segue catena di fallback, poi
    `common`, poi mostra la chiave. Le chiavi sono identificatori stabili (non
    testo cinese: verificato nei bundle installati), ma il key set di riferimento
    è il dizionario cinese: le lingue spedite sono tipizzate contro `zh` e
    devono essere complete. `en` è richiesto e funge da fallback.
    `it` non è built-in: il dizionario si può registrare sempre, ma la lingua
    diventa selezionabile solo se un language pack chiama `addLanguage({id:'it'})`
    (`dsh-locale-it` nel profilo `web`); il plugin non deve rivendicarla per non
    collidere con il pack. `t(key, params)` interpola i segnaposto.
13. **`MenuItemButton` parla `onSelect`, non `onClick`** (verificato il 25/11
    sulle righe di `dsh-client-ui-workspace`: `onSelect: () => {
    setMenuOpen(false); … }`). Una riga di menu agganciata a `onClick` viene
    renderizzata normalmente, con `t` e le props iniettate al loro posto, ma il
    gestore non viene **mai** invocato: nessun errore in console, il menu resta
    aperto, il click sembra morto. È il bug della 0.4.0/0.5.0, corretto in 0.5.1
    con due test di regressione che fissano il contratto del primitivo. Nota:
    `Button` usa invece `onClick`; `Modal` usa `open`/`onClose`/`children`.
14. **Una tab del pannello destro esiste solo se dichiara una voce `guide`**
    Il `+` del dock apre la tab *guida* (`GUIDE_KIND`), e la guida elenca i
    `definition.guide` di ogni tipo registrato: un tipo senza voci `guide` è
    registrato ma **irraggiungibile** dalla UI, e va aperto da `openTab(kind)`
    (come fa `ui-schedule` dal suo header). La definition è
    `{ id, kind, priority, title, guide: [{ id, order, title, description, icon? }] }`,
    con `icon` opzionale (la guida ripiega su `CubeGlyph`). Il corpo si registra
    nello slot `sidebar.right.pane.tab` con `key = definition.id` (non `kind`), e
    il chip in `sidebar.right.pane.tab.title` con la stessa `key`.

## Correzione del 12/11 — marker di consegna

Il primo test in GUI ha spostato davvero una chat (sorgente
`session-72962ad1…`, da `dsh-chatshifter` a `default-workspace`) e la GUI non è
riuscita a caricarne la cronologia:

```text
stored session "session-fb1907a8…" is corrupt: …
SessionFormatError: current-generation delivery marker names the wrong Session
```

Causa: il clone copiava gli eventi alla lettera, compresi i 170 watermark
`session-log-deepseek/delivery-accepted` che nominavano la sorgente. Il formato
v4 accetta un marker "straniero" solo dentro il prefisso ereditato di un fork
(`seq < inheritedEventCount`); in una sessione non-seeded ogni marker deve
nominare l'header.

Correzione (v0.1.1):

- `reidentifyDeliveryMarkers(events, sessionId, inheritedEventCount)` in
  `lib/index.js`: copia il marker solo quando cambia, azzera `data.sessionId`
  alla nuova identità e lascia intatti gli eventi normali e il prefisso ereditato;
- `writeClone` appende il risultato invece degli eventi grezzi;
- test: 2 nuovi casi (marker proprio ri-puntato senza mutare la sorgente; marker
  ereditato che resta all'antenato) e l'integrazione ora sceglie una sessione
  reale **con** watermark e verifica che la copia li possieda;
- `scripts/repair-delivery.mjs <sessionId> [--apply]`: ripara in place una copia
  già corrotta, riscrivendo il log con il backend JSONL ufficiale (dry-run di
  default). La copia rotta `session-fb1907a8…` è stata riparata con questo
  strumento: 1321 eventi, 170 marker ri-puntati, riaperti con un contesto
  fresco. Nel profilo live la voce host è stata disabilitata e riabilitata per
  ricaricare il codice 0.1.1.

Riproduzione: `scripts/repro-delivery.mjs` sposta una sessione reale con marker e
riapre la copia; prima della correzione fallisce con lo stesso `SessionFormatError`.

## Cosa viaggia e cosa no

| Viaggia | Non viaggia |
|---|---|
| storia completa, allegati (riferimenti per hash) | identità: nuovo id `session-<uuid>` |
| titolo (`session/title` è nel log) | `AGENTS.md`, `.dsh/skills`, file di progetto |
| preset agente registrato | sotto-sessioni, subagenti, job in background |
| marcatura fork (`isSeeded` + cut) | permessi/impostazioni locali della cartella |

## Internazionalizzazione (v0.2.0)

- namespace `chatshifter`, dizionari dentro `lib/client.js`, 9 lingue: `zh`,
  `en`, `ja`, `es`, `fr`, `de`, `ru`, `pt`, `it`.
- `zh` è la baseline e `en` il fallback, come nel locale di DSH; il test
  `every locale is complete against the Chinese baseline` verifica chiavi,
  segnaposto e assenza di ZWSP/BOM.
- I messaggi host non sono più in italiano: ogni rifiuto espone `code` stabile,
  `message` inglese e `details` con i valori dei segnaposto. Il client traduce
  il codice; un codice sconosciuto ricade sul `message`.
- La voce di menu e i testi seguono il locale attivo; il menu si ricostruisce
  grazie a `observe` su `ctx.locale`.
- `it` diventa selezionabile solo se un language pack registra la lingua
  (`dsh-locale-it` nel profilo `web`): il plugin registra solo il dizionario per
  non collidere con il pack.
- Verificato a video il 12/11: cambiando lingua dall'harness, menu, conferma ed
  esito del plugin seguono il locale attivo.

## Distribuzione (v0.2.0)

- `package.json` completo: autore, repository/homepage/bugs, `engines.node >=20`,
  `publishConfig.access: public`, `files` whitelist, export `./cordis.patch.yml`
  e `dsh.client.inject` del locale.
- `LICENSE` MIT e `CHANGELOG.md` (0.1.0 → 0.1.1 → 0.2.0).
- `dist/dsh-additions-0.3.0.tgz`: 8 file (lib/index.js, lib/client.js,
  lib/quit.js, cordis.patch.yml, README, LICENSE, CHANGELOG, package.json),
  26,6 kB, SHA-256
  `F65EA301AB5F97E1E48EA9D557729B3B3B87FFE3F71BA9B94D033B8398E3D337`.
- `dist/dsh-chatshifter-0.2.0.tgz`: il tarball storico del nome precedente
  (22,6 kB, `A77C5F97…`), non più installato nel profilo.
- Il nome npm `dsh-commander` è **occupato** da un plugin di un altro autore
  (`yusi5587`, versioni 0.1.0–0.1.4, pubblicate ad agosto): per questo il progetto
  è passato a `dsh-additions`, che risulta **libero** (404 sul registry,
  verificato il 24/11). Attenzione solo all'accostamento con `dsh-toy` (nome
  riservato su npm e plugin `c3ll256/dsh-toy` con ~80 stelle): non usare
  `dsh-toys`. `dsh-chatshifter` risultava pure libero. Il repo GitHub è privato,
  quindi l'installazione `github:` richiede credenziali o la pubblicazione del
  repo.
- Canali pronti ma **non pubblicati**: tarball (`dsh plugin add <file>.tgz`),
  npm (`npm publish`), GitHub (`dsh plugin add github:kormoran/dsh-additions`).
  Il repository è stato rinominato in `dsh-additions` il 26/11 (redirect attivo
  dal vecchio nome); il remote locale è già `github.com/kormoran/dsh-additions`.
  La scelta del canale e la pubblicazione sono in [TODO.md](TODO.md).

## File del progetto

| Percorso | Ruolo |
|---|---|
| `lib/index.js` | host: `Config` (schema del namespace `additions`), comandi, rotte `/api/additions.*` (move, preflight, info, workspace-stats, sound), config normalizzata; ri-esporta il motore di `move.js` |
| `lib/move.js` | host: motore dello spostamento — lettura sorgente, rifiuto chat occupate, clone, validazione con riapertura, cleanup, lock/`requestId`, audit delle identità |
| `lib/quit.js` | host: `/quit`, scheduler dello spegnimento (interrupt + watchdog), config `quit` |
| `lib/rename.js` | host: `/rename`, parsing del titolo (virgolette), rename via `sessionTitle.rename`, uso senza argomento |
| `lib/sounds.js` | host: risoluzione dei due cue (asset impacchettati o percorso configurato), `readLive()` per i campi volatili, tipi MIME e rotta `SOUND_PATH` |
| `lib/workspace-stats.js` | host: scansione di un workspace (byte, directory, file, righe codice/doc), limiti e rotta `STATS_PATH` |
| `assets/ding.wav`, `assets/uh-oh.wav` | i due suoni predefiniti, sintetizzati (16-bit mono 22 kHz) |
| `lib/client.js` | browser: bundle a mano su `ctx.slots` — voce «Sposta nel workspace…», dialog con preflight, tab «Workspace», watcher dei segnali sonori, pagina di configurazione dei suoni; dizionari di 63 chiavi × 9 lingue |
| `locale/<id>.json` | metadati del plugin localizzati (titolo/descrizione) per zh, en, ja, es, fr, de, ru, pt, it |
| `cordis.patch.yml` | riga `insert` del bundle nel profilo (config `archiveSource`, `quit`, `stats`, `sounds`) |
| `package.json` | bundle + `dsh.client` + export `./client` |
| `tests/host.test.js` | 25 test del motore/rotte con persistenza e registry finti: clone, validazione, busy, lock/requestId, cleanup, identità, path, versione |
| `tests/quit.test.js` | 9 test del comando: config, ordine interrupt/watchdog, idempotenza, annullamento, argomenti rifiutati |
| `tests/rename.test.js` | 9 test del comando: parsing del titolo, registrazione, rinomina, virgolette, uso, chat non viva, titolo invalido, errore generico, wiring con e senza il servizio |
| `tests/sounds.test.js` | 10 test dei segnali: config, riferimenti volatili, schema `Config`, validità dei WAV (header), file sostituito, fallback, rotta (anche live) e info |
| `tests/stats.test.js` | 9 test delle statistiche: fixture su disco, CRLF/binari, budget, risoluzione target, rotta e cache |
| `tests/client.test.js` | 33 test del bundle browser (vm, `window.__ModuleLoader__`): registrazioni slot, controller, preflight, transizioni dei segnali, player audio, pagina delle impostazioni, dizionari e copertura dei codici d'errore |
| `tests/locale-files.test.js` | 2 test dei metadati: 9 file localizzati, export e file nel tarball, fallback inglese e italiano |
| `scripts/make-sounds.mjs` | rigenera i due WAV (sintesi a partiali, nessun campione di terzi) |
| `scripts/integration.mjs` | integrazione con `SessionStore` + backend JSONL reali: legge una sessione vera in sola lettura (preferendo una con watermark), sposta a freddo e a caldo, riapre la copia |
| `scripts/repro-delivery.mjs` | riproduce il guasto dei marker di consegna su una sessione reale (diagnostica) |
| `scripts/repair-delivery.mjs` | ripara una copia già corrotta ri-puntando i marker, con dry-run e `--apply` |
| `LICENSE` | licenza MIT |
| `CHANGELOG.md` | cronologia 0.1.0 → … → 0.8.0 → 0.9.0 |
| `dist/dsh-additions-<version>.tgz` | tarball generato da `npm pack`, non versionato |
| `probe-report.json` | reperto storico del POC (non più usato) |
| `TODO.md` | backlog operativo per la 1.0.0 |
| `PROJECT_STATE.md` | questo file |

## Come riprendere

```powershell
# dipendenze (una volta: @deepseek-ai/schemastery, la libreria di schema di DSH)
npm install

# test (sempre con isolation none sotto sandbox DSH)
npm test

# integrazione con il backend reale (percorso pacchetti opzionale)
node scripts/integration.mjs

# packaging per la distribuzione
npm test
npm pack --pack-destination dist

# stato del profilo
dsh plugin --profile web why dsh-additions
# oppure, dall'agente: plugin_manager list_plugins / list_bundles
```

Per aggiornare il plugin nel profilo live **ora che è un tarball**: `npm pack`
nella repo, poi (dalla pagina Plugins o dall'agente) rimuovere e reinstallare il
bundle `dsh-additions` con il nuovo `dist/dsh-additions-<versione>.tgz`. La
rimozione ferma la riga `additions` e cancella la dipendenza `file:`; la
reinstallazione la riporta in coda alla selezione e la applica a caldo. Le
impostazioni salvate dalla pagina restano (il patch del profilo è per id
`additions`, non per nome della dipendenza). Dopo una modifica alla sola metà
browser serve comunque il toggle della voce, perché la revisione del bundle è
letta dai metadati del file installato; dopo una modifica alla metà host serve
riavviare la riga. Una voce **nuova** (o reinstallata con un altro nome) entra nel
grafo se il profilo è live e HMR la ricompone; in caso contrario serve riavviare
`dsh web`.

Attenzione all'ambiente (risolto il 27/11): il profilo era legato allo store
pnpm `v10` (installato con pnpm 10.34.9) mentre il `pnpm` in PATH era la
**12.23.0 standalone** (`%LOCALAPPDATA%\pnpm\bin`, store `v11`), e c'era ancora
la copia npm-global 10.34.9 (`%APPDATA%\npm\pnpm`) più indietro nel PATH. Ogni
operazione di pacchetto (add/remove) falliva con `ERR_PNPM_UNEXPECTED_STORE`.
Rimedio: `pnpm install` nel profilo (19,5 s), che ricrea `node_modules` contro
lo store v11 — lockfile v9 invariato, nessun aggiornamento di versione, solo il
link di `dsh-locale-it` allineato al `package.json`; poi `pnpm install
--frozen-lockfile` no-op e una `remove` di prova riuscita. Backup dei manifest
in `.tmp/profile-backup/`. La copia npm-global 10.34.9 è stata rimossa
dall'utente il 27/11: resta un solo pnpm (12.23, store v11).
**Lezione**: a ogni cambio di major di pnpm (store `vN` → `vN+1`) va eseguito
un `pnpm install` in ogni albero gestito da pnpm (profilo incluso), altrimenti
add/remove si bloccano finché non lo si fa.

Si riparte da [TODO.md](TODO.md): i P0 dello spostamento sono chiusi in 0.9.0 e
la localizzazione in 0.10.0; restano i video, la CI e la release.

## Prossimi passi

1. **Video delle superfici nuove** (27/11): `/rename Nuovo titolo` (cambio in
   sidebar + persistenza dopo riavvio), `/quit`, e il rifiuto di una chat
   occupata (aprire il dialog su una chat in esecuzione: deve mostrare il motivo
   localizzato invece delle destinazioni). La RPC ha già verificato preflight e
   `/rename` in lettura.
2. **Controllo delle lingue a video**: cambiare la lingua dell'interfaccia
   (es. `fr`, `ja`) e verificare la pagina Plugins (titolo/descrizione del
   plugin), il dialog di spostamento e la pagina dei suoni.
3. **Aggiornare il bundle installato**: il profilo usa il tarball
   `file:…/dist/dsh-additions-0.10.0.tgz`; dopo ogni modifica al codice servono
   `npm pack` + rimozione/reinstallazione (vedi «Come riprendere»).
4. **P1**: CI multi-OS/Node, test ermetici, README inglese, revisione
   madrelingua delle traduzioni.
5. **Chiudere la release**: tag `v0.10.0` + release GitHub (con il tarball allegato
   e, se si vuole, il campo `tarball:` nella entry), poi la PR di listing su
   `awesome-dsh-plugin` (`data/plugins/kormoran__dsh-additions.yml`). Il pacchetto
   è già su npm (`dsh-additions@0.10.0`) e lo smoke test nel profilo pulito
   `pubtest` è passato.
6. Restano aperti e documentati tre punti UX/ambiente: titolo delle copie
   fork-derived senza `session/title` (workaround `/rename`), deselezione della
   chat aperta dopo l'archiviazione (nessuna API pubblica), matrice multi-OS.
