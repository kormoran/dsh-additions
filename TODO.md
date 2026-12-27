# TODO

Backlog operativo per `dsh-additions`.


## P0 — bloccanti (dati e compatibilità)

- [x] **Metà browser sull'API client corrente**
  - [ ] `/quit` ancora non provato a video (interrompe il server, va fatto
        quando non serve la sessione).

  - [x] **DSH 0.3.0 (0.11.0)**: migrazione a `ctx.sessionData`
        (`open`/`create` con seed e cut, `readEvents`, `flush`/`close`),
        `ctx.sessions` dal nuovo store, `engines.dsh ^0.3.0-rc.1` e
        `engines.node ^24.22.3 || >=26.13.1`; reinstallato nel profilo.
  - [ ] Verifica a runtime dopo il riavvio: spostamento a freddo e a caldo,
        pannello statistiche, card Suoni, `/quit` e `/rename`.
  - [ ] Le tre skin `@smalltailqwq` del profilo sono plugin **client di terzi**
        compilati contro React 18: sotto React 19 non renderizzano. Non sono
        nostro codice; vanno rimosse, oppure aggiornate dagli autori.
  - [x] **DSH 0.4.0-rc.1 (0.12.0)**: Workspace senza `path`
        (`environments.mainDirectory(defaultEnvironmentId)`), appartenenza per
        `sessionIds`, riancoraggio di `environment/change` alla destinazione,
        statistiche via environment, `engines.dsh ^0.4.0-rc.1`; controllate le
        guide alpha.2/alpha.3; marcatore `session/end-seed {}` incluso nella
        validazione del clone.
  - [x] Verifica end-to-end su server DSH 0.4.0-rc.1 isolato (porta 3199):
        `info` 200 v0.12.0, `preflight` movable, `move` 200 validated+archived;
        clone con environment della destinazione e checkpoint del titolo.
  - [ ] Pubblicare la 0.12.0 su npm (`prepublishOnly` → test), tag GitHub e
        reinstallare il profilo reale con il tarball definitivo (da fare ora che
        0.4.0 è fuori dall'alpha).
  - [ ] Dopo il riavvio del DSH reale con la 0.12.0: provare in GUI spostamento
        con titolo, environment multi-cartella, pannello Workspace, card Suoni,
        `/rename`, `/quit` (rimandato).
  - [ ] Facoltativo: le statistiche misurano la sola directory principale di un
        environment; valutare la somma di tutte le directory.

- [ ] **Segnali sonori (0.6.0 → 0.7.0)**
  - [x] Verifica a video (26/11): `ding` a fine turno e «uh oh» sulla richiesta di
        permesso; il primo segnale dopo il caricamento può restare muto
        (autoplay) e dal secondo in poi suona.
  - [x] Sostituzione dei file: percorsi configurabili (`sounds.ding`,
        `sounds.approval`), lettura a ogni riproduzione, fallback all'asset con
        header `x-additions-sound-source`. Verificato via RPC autenticata il
        27/11 (scrittura `settings/mutate` → rotta con il nuovo file → unset).
  - [x] **Pagina di configurazione (0.7.0)**: namespace `additions` con casella
        «attiva i suoni» e due caselle di testo, registrata in
        `plugins.row.config`. Schema verificato via `settings/describe`; resta la
        prova a video (apertura dalla pagina Plugins, Salva, cambio file a pagina
        aperta) — il profilo installato va aggiornato oltre la 0.6.0.
  - [x] **Solo fine turno delle chat principali (0.10.1)**: il `ding` non suona
        più quando finisce un subagente o un agente in background; il filtro usa
        `useSessions` (`ids` + `byId.origin/parentId`) e le richieste di permesso
        suonano comunque. Resta l'idea di un breve debounce tra due ding
        ravvicinati, se in uso si rivelerà fastidioso.

- [ ] **`/quit` — comportamento con lavoro in corso**
  - [x] Scelta: **interrompe** (deciso 27/11). Il comando deve funzionare sempre;
        il log resta rileggibile al resume e il README lo documenta.
  - [ ] Verifica a video del comando dopo il riavvio di `dsh web`.


- [ ] **Path, id e formati multipiattaforma** (0.9.0, parziale)
  - [ ] Test su Windows, Linux e macOS (serve CI).


- [ ] **Bug UX noti**
  - [ ] Archiviando la chat aperta, il client deve deselezionarla/chiudere la vista come fa Archive nativo: non esiste un'API pubblica per la selezione corrente, documentato nei limiti.
  - [ ] Titolo garantito anche per le copie fork-derived senza `session/title`: documentato con la workaround `/rename` (il servizio titoli esclude le sessioni seed e la copia non è viva).
  - [x] Chat non spostabili: motivo localizzato nel dialog tramite preflight (la riga di menu non può essere disabilitata senza una chiamata al host al render).

## P1 — qualità e test

- [x] **Localizzazione completa (0.10.0)**: metadati del plugin in
      `locale/<id>.json` per zh, en, ja, es, fr, de, ru, pt e it (titolo e
      descrizione), ogni codice d'errore delle rotte mappato su una frase
      localizzata, correzioni pt, test di contratto su metadati e copertura.
- [x] **Ambiente: store pnpm del profilo disallineato** (27/11, risolto).
      Causa: due pnpm in PATH — il profilo era installato con la 10.34.9
      (store `v10`), ma `%LOCALAPPDATA%\pnpm\bin` (12.23, store `v11`) veniva
      prima della copia npm-global 10.34.9. Ogni add/remove falliva con
      `ERR_PNPM_UNEXPECTED_STORE`. Rimedio applicato: `pnpm install` nel
      profilo (lockfile v9 e versioni invariati), verifica con
      `--frozen-lockfile` e con una `remove` reale su una copia.
  - [x] **Pulizia macchina**: `npm rm -g pnpm` eseguito dall'utente il 27/11;
        resta un solo pnpm (12.23.0, store v11).
  - [x] **Profilo allineato**: alias `dsh-chatshifter` rimosso e bundle
        reinstallato come `dsh-additions@0.7.0` prima e `0.10.0` dopo, dal
        tarball `file:…/dist/dsh-additions-0.10.0.tgz`; riga `additions` active,
        namespace `additions` servito, bundle client servito dalla copia
        installata.
  - [ ] Nota per il futuro: a ogni major di pnpm (store `vN` → `vN+1`) serve un
        `pnpm install` nel profilo, altrimenti `plugin_manager add/remove` si
        blocca di nuovo.

- [x] **CI** su `windows-latest`, `ubuntu-latest`, `macos-latest` (workflow `.github/workflows/test.yml`, Node 22 e 24; il test script usa `--test-isolation`, disponibile da 22.8, mentre il pacchetto gira da Node 20).
- [ ] Test ermetici (fixture, non sessioni reali dell'utente) + integrazione JSONL con root temporanea.
- [ ] Test aggiuntivi: allegati/immagini, chat molto lunga (≥10k eventi), doppio spostamento, route non autorizzata (401/403), cambio lingua.
- [ ] Installazione da tarball in un **profilo DSH pulito** e verifica della voce in GUI; test di upgrade e uninstall.
- [ ] Controllo del contenuto di `npm pack` in CI (niente test/script/file interni).
- [x] README in inglese (o bilingue) con limiti, snapshot, file condivisi, allegati, subagenti, compatibilità.
- [ ] Revisione madrelingua delle 9 traduzioni e gestione dei plurali per le stringhe con conteggi.

## P1 — release

- [x] Canale scelto: `npm publish` e repo GitHub pubblico (27/11).
- [x] Pubblicare `0.10.0` su npm (`npm publish --access public`) e creare la release `v0.10.0`.
- [x] Installare l'artefatto pubblicato in un profilo pulito e rifare lo smoke test completo.
- [ ] Smoke test finale: spostamento chat ferma, rifiuto chat in esecuzione, copia fork-derived, errore localizzato, cambio lingua.
- [ ] Push di `main` e del tag; allegare il tarball alla release GitHub.
- [ ] Listing su `awesome-dsh-plugin` (`data/plugins/kormoran__dsh-additions.yml`) e topic GitHub `dsh-plugin`.

## Criteri di qualità

- [x] Nessun caso noto di perdita/incoerenza dati (validazione della copia, cleanup).
- [x] Copia validata prima dell'archiviazione e cleanup sui fallimenti.
- [x] Chat in esecuzione rifiutate con un comportamento documentato.
- [x] Audit identità verde.
- [ ] Test verdi su tre OS e Node 22/24.
- [x] Installazione da artefatto pubblicato in un profilo pulito.
- [ ] README, CHANGELOG, compatibilità e tag allineati.

## Fuori scope

- Merge o fork di conversazioni (il plugin sposta, non fonde).
- Isolamento dei file del workspace (worktree/git): resta una scelta dell'utente.
- Nuove lingue oltre le nove attuali.
- Migrazione automatica di log di formati non supportati.
