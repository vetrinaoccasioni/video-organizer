// Video Organizer Bisesi Gianluca — taglio video interamente nel browser.
// Il motore è FFmpeg compilato in WebAssembly (@ffmpeg/ffmpeg + @ffmpeg/core,
// da CDN jsDelivr): viene scaricato solo il codice del motore, una sola volta,
// al primo uso. I file video dell'utente NON lasciano mai il dispositivo:
// caricamento, anteprima, taglio e download avvengono tutti in locale.
(function () {
  "use strict";

  var CDN_FFMPEG = "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/umd/";
  var CDN_UTIL = "https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/umd/index.js";
  var CDN_CORE = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm/";

  // ---------- Riferimenti alla pagina ----------
  var zonaDrop = document.getElementById("zona-drop");
  var btnScegli = document.getElementById("btn-scegli");
  var inputFile = document.getElementById("input-file");
  var infoFile = document.getElementById("info-file");
  var nomeFileEl = document.getElementById("nome-file");
  var dettagliFileEl = document.getElementById("dettagli-file");
  var pannello = document.getElementById("pannello-video");
  var lettore = document.getElementById("lettore");
  var avvisoProxy = document.getElementById("avviso-proxy");
  var tempoCorrenteEl = document.getElementById("tempo-corrente");
  var tempoDurataEl = document.getElementById("tempo-durata");
  var rangeInizio = document.getElementById("range-inizio");
  var rangeFine = document.getElementById("range-fine");
  var evidenzia = document.getElementById("sel-evidenzia");
  var inputInizio = document.getElementById("input-inizio");
  var inputFine = document.getElementById("input-fine");
  var btnSegnaInizio = document.getElementById("btn-segna-inizio");
  var btnSegnaFine = document.getElementById("btn-segna-fine");
  var btnVaiInizio = document.getElementById("btn-vai-inizio");
  var durataSpezzoneEl = document.getElementById("durata-spezzone");
  var checkLoop = document.getElementById("check-loop");
  var btnTaglia = document.getElementById("btn-taglia");
  var btnFoto = document.getElementById("btn-foto");
  var btnAudio = document.getElementById("btn-audio");
  var motoreStato = document.getElementById("motore-stato");
  var motoreTesto = document.getElementById("motore-testo");
  var barraMotore = document.getElementById("barra-motore");
  var messaggi = document.getElementById("messaggi");
  var sezioneRisultato = document.getElementById("sezione-risultato");
  var anteprimaVideo = document.getElementById("anteprima-video");
  var btnScarica = document.getElementById("btn-scarica");
  var infoRisultato = document.getElementById("info-risultato");
  // Audio del video: scelta, finestra di selezione e video intero
  var boxSostituisci = document.getElementById("box-sostituisci");
  var btnScegliAudio = document.getElementById("btn-scegli-audio");
  var audioSceltoNome = document.getElementById("audio-scelto-nome");
  var volumeAudio = document.getElementById("volume-audio");
  var volumeAudioValore = document.getElementById("volume-audio-valore");
  var checkDissolvenza = document.getElementById("check-dissolvenza");
  var btnVideoIntero = document.getElementById("btn-video-intero");
  var modaleAudio = document.getElementById("modale-audio");
  var btnChiudiModale = document.getElementById("btn-chiudi-modale");
  var schedaPronti = document.getElementById("scheda-pronti");
  var schedaCarica = document.getElementById("scheda-carica");
  var pannelloPronti = document.getElementById("pannello-pronti");
  var pannelloCarica = document.getElementById("pannello-carica");
  var elencoAudioPronti = document.getElementById("elenco-audio-pronti");
  var btnScegliFileAudio = document.getElementById("btn-scegli-file-audio");
  var inputFileAudio = document.getElementById("input-file-audio");
  var nomeFileAudio = document.getElementById("nome-file-audio");

  // ---------- Stato ----------
  var fileCorrente = null;       // File scelto dall'utente
  var nomeBase = "video";        // nome senza estensione
  var estensione = "mp4";        // estensione del file caricato (minuscola)
  var urlOriginale = null;       // object URL del file caricato
  var urlAnteprimaLeggera = null;// object URL della copia 480p, se generata
  var usaProxy = false;          // true se il lettore mostra la copia leggera
  var durata = 0;                // durata totale in secondi
  var inizio = 0;                // inizio spezzone (secondi)
  var fine = 0;                  // fine spezzone (secondi)
  var urlRisultato = null;       // object URL dello spezzone creato
  var ffmpeg = null;             // istanza FFmpeg
  var motorePronto = false;
  var motoreInCaricamento = false;
  var lavoroInCorso = false;

  // ---------- Audio del video: catalogo e stato ----------
  // Sottofondi musicali ORIGINALI creati da noi (sintesi da codice,
  // vedi genera-audio.py): liberi da usare, 30 secondi, pensati per il loop.
  var AUDIO_PRONTI = [
    { file: "allegro",    nome: "Allegro",    descrizione: "Arpeggi leggeri in maggiore, ritmo vivace: per video allegri e presentazioni.", durata: "0:30" },
    { file: "rilassante", nome: "Rilassante", descrizione: "Tappeto lento e morbido: per paesaggi, spiegazioni e momenti tranquilli.", durata: "0:30" },
    { file: "energia",    nome: "Energia",    descrizione: "Pulsazione ritmica e basso: per sport, lavori in corso e video dinamici.", durata: "0:30" },
    { file: "elegante",   nome: "Elegante",   descrizione: "Note tipo pianoforte, spaziate: per matrimoni, immobili e video raffinati.", durata: "0:30" },
    { file: "festa",      nome: "Festa",      descrizione: "Brillante e festoso, con battiti di mani: per compleanni ed eventi.", durata: "0:30" },
    { file: "cinema",     nome: "Cinema",     descrizione: "Tappeto ampio dal tono epico contenuto: per storie e ricordi importanti.", durata: "0:30" }
  ];
  var audioTipoScelto = null;    // "pronto" | "file" | null
  var audioProntoScelto = null;  // voce di AUDIO_PRONTI scelta
  var audioFileScelto = null;    // File audio caricato dall'utente
  var audioDurataSec = null;     // durata nota dell'audio scelto (secondi)
  var anteprimaSonora = null;    // elemento Audio per le anteprime in finestra
  var anteprimaInRiproduzione = null; // chiave del brano in anteprima

  // ---------- Utilità ----------
  function formattaTempo(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.round(sec * 10) / 10;
    var m = Math.floor(sec / 60);
    var s = sec - m * 60;
    var ss = s < 10 ? "0" + s.toFixed(1) : s.toFixed(1);
    return m + ":" + ss;
  }

  function formattaDurata(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var t = Math.round(sec);
    var h = Math.floor(t / 3600);
    var m = Math.floor((t % 3600) / 60);
    var s = t % 60;
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return (h > 0 ? h + ":" + p(m) : m) + ":" + p(s);
  }

  // Accetta "mm:ss", "mm:ss.d", "hh:mm:ss" oppure secondi semplici "83.5".
  // Ritorna i secondi oppure null se il testo non è valido.
  function analizzaTempo(testo) {
    if (testo == null) return null;
    testo = String(testo).trim().replace(",", ".");
    if (!testo) return null;
    if (/^\d+(\.\d+)?$/.test(testo)) return parseFloat(testo);
    var parti = testo.split(":");
    if (parti.length < 2 || parti.length > 3) return null;
    var tot = 0;
    for (var i = 0; i < parti.length; i++) {
      if (!/^\d+(\.\d+)?$/.test(parti[i])) return null;
      tot = tot * 60 + parseFloat(parti[i]);
    }
    return tot;
  }

  // Argomenti -ss e -t per FFmpeg, con i tempi in secondi (3 decimali).
  function argomentiTaglio(start, dur) {
    return ["-ss", start.toFixed(3), "-t", dur.toFixed(3)];
  }

  function formattaPeso(byte) {
    if (byte == null || isNaN(byte)) return "";
    if (byte < 1024) return byte + " B";
    if (byte < 1024 * 1024) return (byte / 1024).toFixed(1) + " KB";
    if (byte < 1024 * 1024 * 1024) return (byte / (1024 * 1024)).toFixed(1) + " MB";
    return (byte / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  }

  function messaggio(testo, tipo) {
    var d = document.createElement("div");
    d.className = "msg " + (tipo || "info");
    d.textContent = testo;
    messaggi.appendChild(d);
    d.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return d;
  }

  function pulisciMessaggi() { messaggi.innerHTML = ""; }

  function impostaMotore(testo, percentuale) {
    motoreStato.style.display = "block";
    motoreTesto.textContent = testo;
    if (typeof percentuale === "number") {
      barraMotore.style.display = "block";
      barraMotore.value = Math.max(0, Math.min(1, percentuale));
    } else {
      barraMotore.style.display = "none";
    }
  }

  function nascondiMotore() { motoreStato.style.display = "none"; }

  // ---------- Caricamento pigro del motore FFmpeg ----------
  function caricaScript(url) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = url;
      s.onload = resolve;
      s.onerror = function () { reject(new Error("script non caricato: " + url)); };
      document.head.appendChild(s);
    });
  }

  async function assicuraMotore() {
    if (motorePronto) return true;
    if (motoreInCaricamento) {
      messaggio("Il motore si sta già preparando: attendi qualche secondo…", "info");
      return false;
    }
    motoreInCaricamento = true;
    try {
      impostaMotore("Preparazione del motore di taglio: succede solo la prima volta, il motore (~30 MB) viene scaricato e resta in cache per le prossime volte…");
      if (!window.FFmpegWASM) await caricaScript(CDN_FFMPEG + "ffmpeg.js");
      if (!window.FFmpegUtil) await caricaScript(CDN_UTIL);
      var FFmpeg = window.FFmpegWASM.FFmpeg;
      var toBlobURL = window.FFmpegUtil.toBlobURL;
      ffmpeg = new FFmpeg();
      ffmpeg.on("progress", function (e) {
        if (lavoroInCorso && e && typeof e.progress === "number") {
          impostaMotore("Sto lavorando sul video… " + Math.round(e.progress * 100) + "%", e.progress);
        }
      });
      var opzioni = {
        coreURL: await toBlobURL(CDN_CORE + "ffmpeg-core.js", "text/javascript"),
        wasmURL: await toBlobURL(CDN_CORE + "ffmpeg-core.wasm", "application/wasm")
      };
      // Worker principale del motore: se il file dedicato è presente nella
      // distribuzione CDN lo usiamo come blob (serve su GitHub Pages, dove
      // i worker cross-origin non sono permessi); se manca, FFmpeg usa il suo.
      try {
        opzioni.classWorkerURL = await toBlobURL(CDN_FFMPEG + "814.ffmpeg.js", "text/javascript");
      } catch (e) { /* il worker dedicato non è indispensabile ovunque */ }
      await ffmpeg.load(opzioni);
      motorePronto = true;
      nascondiMotore();
      return true;
    } catch (e) {
      nascondiMotore();
      messaggio("Non sono riuscito a preparare il motore di taglio. Controlla la connessione internet e riprova: il motore viene scaricato da internet solo la prima volta.", "errore");
      return false;
    } finally {
      motoreInCaricamento = false;
    }
  }

  // ---------- Scelta del file ----------
  function scegliFile(file) {
    if (!file) return;
    pulisciMessaggi();
    fileCorrente = file;
    var nome = file.name || "video";
    var punto = nome.lastIndexOf(".");
    nomeBase = punto > 0 ? nome.substring(0, punto) : nome;
    estensione = punto > 0 ? nome.substring(punto + 1).toLowerCase() : "mp4";
    if (urlOriginale) URL.revokeObjectURL(urlOriginale);
    if (urlAnteprimaLeggera) { URL.revokeObjectURL(urlAnteprimaLeggera); urlAnteprimaLeggera = null; }
    if (urlRisultato) { URL.revokeObjectURL(urlRisultato); urlRisultato = null; }
    usaProxy = false;
    sezioneRisultato.style.display = "none";
    avvisoProxy.style.display = "none";
    urlOriginale = URL.createObjectURL(file);
    nomeFileEl.textContent = nome;
    dettagliFileEl.textContent = "Peso: " + formattaPeso(file.size) +
      (file.size > 500 * 1024 * 1024 ? " — file molto grande: sul telefono potrebbe essere lento o non riuscire, per i file oltre ~500 MB consigliamo il computer." : "");
    infoFile.style.display = "block";
    pannello.style.display = "block";
    lettore.removeAttribute("src");
    lettore.src = urlOriginale;
    lettore.load();
    // Se il browser non riesce a mostrare questo formato, prepariamo
    // una copia leggera di anteprima con il motore (vedi sotto).
    clearTimeout(scegliFile._t);
    scegliFile._t = setTimeout(function () {
      if (lettore.readyState === 0 && !usaProxy) preparaAnteprimaLeggera("formato non leggibile dal browser");
    }, 6000);
  }

  btnScegli.addEventListener("click", function () { inputFile.click(); });
  inputFile.addEventListener("change", function () {
    if (inputFile.files && inputFile.files[0]) scegliFile(inputFile.files[0]);
    inputFile.value = "";
  });
  zonaDrop.addEventListener("click", function (e) {
    if (e.target === zonaDrop || e.target.classList.contains("grande")) inputFile.click();
  });
  ["dragenter", "dragover"].forEach(function (ev) {
    zonaDrop.addEventListener(ev, function (e) { e.preventDefault(); zonaDrop.classList.add("sopra"); });
  });
  ["dragleave", "drop"].forEach(function (ev) {
    zonaDrop.addEventListener(ev, function (e) { e.preventDefault(); zonaDrop.classList.remove("sopra"); });
  });
  zonaDrop.addEventListener("drop", function (e) {
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) scegliFile(f);
  });

  // ---------- Lettore e selezione ----------
  lettore.addEventListener("loadedmetadata", function () {
    clearTimeout(scegliFile._t);
    if (isFinite(lettore.duration) && lettore.duration > 0) {
      durata = lettore.duration;
      inizio = 0;
      fine = durata;
      aggiornaSelettori();
      tempoDurataEl.textContent = "Durata: " + formattaTempo(durata);
    }
  });
  lettore.addEventListener("error", function () {
    if (fileCorrente && !usaProxy) preparaAnteprimaLeggera("formato non leggibile dal browser");
  }, true);
  lettore.addEventListener("timeupdate", function () {
    tempoCorrenteEl.textContent = "Posizione: " + formattaTempo(lettore.currentTime);
    if (checkLoop.checked && fine > inizio && lettore.currentTime >= fine) {
      lettore.currentTime = inizio;
      var p = lettore.play();
      if (p && p.catch) p.catch(function () {});
    }
  });

  function aggiornaSelettori() {
    rangeInizio.max = durata; rangeInizio.step = 0.01; rangeInizio.value = inizio;
    rangeFine.max = durata; rangeFine.step = 0.01; rangeFine.value = fine;
    inputInizio.value = formattaTempo(inizio);
    inputFine.value = formattaTempo(fine);
    if (durata > 0) {
      evidenzia.style.left = (inizio / durata * 100) + "%";
      evidenzia.style.width = (Math.max(0, fine - inizio) / durata * 100) + "%";
    }
    durataSpezzoneEl.textContent = "Durata dello spezzone: " + formattaTempo(Math.max(0, fine - inizio)) +
      " (da " + formattaTempo(inizio) + " a " + formattaTempo(fine) + ")";
  }

  rangeInizio.addEventListener("input", function () {
    inizio = Math.min(parseFloat(rangeInizio.value) || 0, fine);
    aggiornaSelettori();
    lettore.currentTime = inizio;
  });
  rangeFine.addEventListener("input", function () {
    fine = Math.max(parseFloat(rangeFine.value) || 0, inizio);
    aggiornaSelettori();
  });
  inputInizio.addEventListener("change", function () {
    var v = analizzaTempo(inputInizio.value);
    if (v === null) { messaggio("Tempo di inizio non valido: scrivilo come minuti:secondi, per esempio 1:23.5", "errore"); aggiornaSelettori(); return; }
    inizio = Math.max(0, Math.min(v, fine, durata));
    aggiornaSelettori();
    lettore.currentTime = inizio;
  });
  inputFine.addEventListener("change", function () {
    var v = analizzaTempo(inputFine.value);
    if (v === null) { messaggio("Tempo di fine non valido: scrivilo come minuti:secondi, per esempio 2:05", "errore"); aggiornaSelettori(); return; }
    fine = Math.min(durata, Math.max(v, inizio));
    aggiornaSelettori();
  });
  btnSegnaInizio.addEventListener("click", function () {
    inizio = Math.min(lettore.currentTime || 0, fine);
    aggiornaSelettori();
  });
  btnSegnaFine.addEventListener("click", function () {
    fine = Math.max(lettore.currentTime || 0, inizio);
    aggiornaSelettori();
  });
  btnVaiInizio.addEventListener("click", function () {
    lettore.currentTime = inizio;
    var p = lettore.play();
    if (p && p.catch) p.catch(function () {});
  });

  // ---------- Copia leggera di anteprima (formati non leggibili) ----------
  async function preparaAnteprimaLeggera(motivo) {
    if (usaProxy || !fileCorrente || lavoroInCorso) return;
    usaProxy = true; // evita tentativi doppi mentre generiamo
    messaggio("Il browser non riesce a mostrare questo formato (" + motivo + "): preparo una copia leggera di anteprima a 480p per farti scegliere i punti di taglio. Il taglio finale verrà fatto sul file originale, a qualità piena.", "info");
    if (!(await assicuraMotore())) { usaProxy = false; return; }
    lavoroInCorso = true;
    try {
      impostaMotore("Creo la copia leggera di anteprima…", 0);
      var fetchFile = window.FFmpegUtil.fetchFile;
      var nomeIn = "input." + estensione;
      await ffmpeg.writeFile(nomeIn, await fetchFile(fileCorrente));
      var esito = await ffmpeg.exec([
        "-i", nomeIn,
        "-vf", "scale=-2:480",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "28",
        "-c:a", "aac", "-b:a", "96k",
        "-movflags", "+faststart",
        "anteprima.mp4"
      ]);
      if (esito !== 0) throw new Error("conversione anteprima non riuscita");
      var dati = await ffmpeg.readFile("anteprima.mp4");
      var blob = new Blob([dati.buffer], { type: "video/mp4" });
      urlAnteprimaLeggera = URL.createObjectURL(blob);
      lettore.src = urlAnteprimaLeggera;
      lettore.load();
      avvisoProxy.style.display = "block";
      nascondiMotore();
      messaggio("Copia leggera pronta: scegli inizio e fine guardando l'anteprima. Il taglio finale userà il file originale.", "ok");
    } catch (e) {
      nascondiMotore();
      messaggio("Non sono riuscito a creare la copia di anteprima per questo formato. Puoi comunque provare a indicare inizio e fine a tempo (in minuti:secondi) e premere «Taglia»: il motore lavora sul file originale.", "errore");
    } finally {
      lavoroInCorso = false;
    }
  }

  // ---------- Audio del video: scelta e finestra ----------
  function sceltaAudio() {
    var sel = document.querySelector('input[name="scelta-audio"]:checked');
    return sel ? sel.value : "originale";
  }

  function comportamentoAudio() {
    var sel = document.querySelector('input[name="comportamento-audio"]:checked');
    return sel ? sel.value : "loop";
  }

  function audioSceltoDisponibile() {
    return (audioTipoScelto === "pronto" && !!audioProntoScelto) ||
           (audioTipoScelto === "file" && !!audioFileScelto);
  }

  function nomeAudioScelto() {
    if (audioTipoScelto === "pronto" && audioProntoScelto) {
      return "sottofondo «" + audioProntoScelto.nome + "»";
    }
    if (audioTipoScelto === "file" && audioFileScelto) {
      return "file «" + (audioFileScelto.name || "audio") + "»";
    }
    return null;
  }

  function aggiornaRigaAudioScelto() {
    var nome = nomeAudioScelto();
    if (nome) {
      audioSceltoNome.textContent = "Audio scelto: " + nome + ". Verrà usato al posto dell'audio originale, con il volume e le opzioni qui sotto.";
    } else {
      audioSceltoNome.textContent = "Nessun audio scelto: premi «Scegli l'audio» per selezionarlo.";
    }
    var righe = elencoAudioPronti.querySelectorAll(".riga-audio");
    for (var i = 0; i < righe.length; i++) {
      var chiave = righe[i].getAttribute("data-file");
      if (audioTipoScelto === "pronto" && audioProntoScelto && chiave === audioProntoScelto.file) {
        righe[i].classList.add("scelto");
      } else {
        righe[i].classList.remove("scelto");
      }
    }
  }

  function sondaDurataAudio(url) {
    audioDurataSec = null;
    try {
      var a = new Audio();
      a.preload = "metadata";
      a.addEventListener("loadedmetadata", function () {
        if (isFinite(a.duration) && a.duration > 0) audioDurataSec = a.duration;
      });
      a.src = url;
    } catch (e) { /* la durata serve solo per la dissolvenza: si può farne a meno */ }
  }

  function impostaAudioScelto(tipo, valore) {
    audioTipoScelto = tipo;
    if (tipo === "pronto") {
      audioProntoScelto = valore;
      audioFileScelto = null;
      sondaDurataAudio("audio/" + valore.file + ".mp3");
    } else {
      audioFileScelto = valore;
      audioProntoScelto = null;
      sondaDurataAudio(URL.createObjectURL(valore));
    }
    var radio = document.querySelector('input[name="scelta-audio"][value="sostituisci"]');
    if (radio) { radio.checked = true; aggiornaBoxAudio(); }
    aggiornaRigaAudioScelto();
  }

  function aggiornaBoxAudio() {
    boxSostituisci.style.display = sceltaAudio() === "sostituisci" ? "block" : "none";
  }

  var radioSceltaAudio = document.querySelectorAll('input[name="scelta-audio"]');
  for (var ra = 0; ra < radioSceltaAudio.length; ra++) {
    radioSceltaAudio[ra].addEventListener("change", aggiornaBoxAudio);
  }
  volumeAudio.addEventListener("input", function () {
    volumeAudioValore.textContent = volumeAudio.value + "%";
  });

  // Finestra di scelta: apertura, chiusura, schede
  function fermaAnteprimaSonora() {
    if (anteprimaSonora) { try { anteprimaSonora.pause(); } catch (e) {} }
    anteprimaInRiproduzione = null;
    var pulsanti = elencoAudioPronti.querySelectorAll(".btn-ascolta");
    for (var i = 0; i < pulsanti.length; i++) pulsanti[i].textContent = "▶ Ascolta";
  }

  function apriModaleAudio() {
    modaleAudio.style.display = "flex";
    document.body.style.overflow = "hidden";
  }

  function chiudiModaleAudio() {
    fermaAnteprimaSonora();
    modaleAudio.style.display = "none";
    document.body.style.overflow = "";
  }

  btnScegliAudio.addEventListener("click", apriModaleAudio);
  btnChiudiModale.addEventListener("click", chiudiModaleAudio);
  modaleAudio.addEventListener("click", function (e) {
    if (e.target === modaleAudio) chiudiModaleAudio();
  });

  function mostraScheda(pronti) {
    schedaPronti.classList.toggle("attiva", pronti);
    schedaCarica.classList.toggle("attiva", !pronti);
    pannelloPronti.style.display = pronti ? "block" : "none";
    pannelloCarica.style.display = pronti ? "none" : "block";
    if (!pronti) fermaAnteprimaSonora();
  }
  schedaPronti.addEventListener("click", function () { mostraScheda(true); });
  schedaCarica.addEventListener("click", function () { mostraScheda(false); });

  // Elenco degli audio pronti, con anteprima e scelta
  AUDIO_PRONTI.forEach(function (brano) {
    var riga = document.createElement("div");
    riga.className = "riga-audio";
    riga.setAttribute("data-file", brano.file);
    var testi = document.createElement("div");
    testi.className = "riga-testi";
    var nome = document.createElement("div");
    nome.className = "riga-nome";
    nome.textContent = brano.nome;
    var desc = document.createElement("div");
    desc.className = "riga-desc";
    desc.textContent = brano.descrizione;
    testi.appendChild(nome);
    testi.appendChild(desc);
    var durataEl = document.createElement("span");
    durataEl.className = "riga-durata";
    durataEl.textContent = "⏱ " + brano.durata;
    var btnAscolta = document.createElement("button");
    btnAscolta.type = "button";
    btnAscolta.className = "pulsante pulsante-blu btn-ascolta";
    btnAscolta.textContent = "▶ Ascolta";
    btnAscolta.addEventListener("click", function () {
      if (anteprimaInRiproduzione === brano.file && anteprimaSonora && !anteprimaSonora.paused) {
        fermaAnteprimaSonora();
        return;
      }
      fermaAnteprimaSonora();
      if (!anteprimaSonora) {
        anteprimaSonora = new Audio();
        anteprimaSonora.addEventListener("ended", fermaAnteprimaSonora);
      }
      anteprimaSonora.src = "audio/" + brano.file + ".mp3";
      anteprimaInRiproduzione = brano.file;
      btnAscolta.textContent = "⏸ Ferma";
      var p = anteprimaSonora.play();
      if (p && p.catch) p.catch(function () { fermaAnteprimaSonora(); });
    });
    var btnScegliBrano = document.createElement("button");
    btnScegliBrano.type = "button";
    btnScegliBrano.className = "pulsante";
    btnScegliBrano.textContent = "Scegli";
    btnScegliBrano.addEventListener("click", function () {
      impostaAudioScelto("pronto", brano);
      chiudiModaleAudio();
      messaggio("Audio impostato: userò il sottofondo «" + brano.nome + "» al posto dell'audio originale.", "ok");
    });
    riga.appendChild(testi);
    riga.appendChild(durataEl);
    riga.appendChild(btnAscolta);
    riga.appendChild(btnScegliBrano);
    elencoAudioPronti.appendChild(riga);
  });

  // Caricamento di un file audio proprio
  btnScegliFileAudio.addEventListener("click", function () { inputFileAudio.click(); });
  inputFileAudio.addEventListener("change", function () {
    var f = inputFileAudio.files && inputFileAudio.files[0];
    inputFileAudio.value = "";
    if (!f) return;
    var nome = (f.name || "").toLowerCase();
    var estOk = /\.(mp3|wav|m4a|ogg)$/.test(nome) || (f.type && f.type.indexOf("audio/") === 0);
    if (!estOk) {
      nomeFileAudio.textContent = "Formato non accettato: scegli un file MP3, WAV, M4A oppure OGG.";
      return;
    }
    nomeFileAudio.textContent = "File scelto: " + f.name;
    impostaAudioScelto("file", f);
    chiudiModaleAudio();
    messaggio("Audio impostato: userò il tuo file «" + f.name + "» al posto dell'audio originale.", "ok");
  });

  // Scrive l'audio scelto nella memoria del motore e ritorna il nome interno.
  async function scriviAudioNelMotore() {
    try {
      if (audioTipoScelto === "pronto" && audioProntoScelto) {
        var risposta = await fetch("audio/" + audioProntoScelto.file + ".mp3");
        if (!risposta.ok) return null;
        var datiAudio = new Uint8Array(await risposta.arrayBuffer());
        await ffmpeg.writeFile("audio-scelto.mp3", datiAudio);
        return "audio-scelto.mp3";
      }
      if (audioTipoScelto === "file" && audioFileScelto) {
        var nomeF = (audioFileScelto.name || "audio.mp3").toLowerCase();
        var m = nomeF.match(/\.(mp3|wav|m4a|ogg)$/);
        var nomeInAudio = "audio-scelto." + (m ? m[1] : "mp3");
        var fetchFile = window.FFmpegUtil.fetchFile;
        await ffmpeg.writeFile(nomeInAudio, await fetchFile(audioFileScelto));
        return nomeInAudio;
      }
    } catch (e) { /* gestito dal chiamante */ }
    return null;
  }

  // Catena di filtri per il nuovo audio: volume, dissolvenza finale,
  // eventuale riempimento di silenzio (apad) se deve fermarsi alla sua fine.
  // durataUscita: durata del video prodotto (secondi), null se non nota.
  // consentiPad: vero solo se l'uscita verrà comunque limitata con -t.
  function filtroAudioCatena(durataUscita, consentiPad) {
    var parti = [];
    var vol = parseInt(volumeAudio.value, 10);
    if (!isNaN(vol) && vol !== 100) parti.push("volume=" + (vol / 100).toFixed(2));
    if (checkDissolvenza.checked && durataUscita && durataUscita > 0) {
      var fineAudio = durataUscita;
      if (comportamentoAudio() === "ferma" && audioDurataSec && audioDurataSec > 0) {
        fineAudio = Math.min(audioDurataSec, durataUscita);
      }
      if (fineAudio > 2.2) {
        parti.push("afade=t=out:st=" + (fineAudio - 2).toFixed(2) + ":d=2");
      } else if (fineAudio > 0.6) {
        parti.push("afade=t=out:st=0:d=" + fineAudio.toFixed(2));
      }
    }
    if (comportamentoAudio() === "ferma" && consentiPad) parti.push("apad");
    return parti.length ? parti.join(",") : null;
  }

  // Mostra il risultato (spezzone o video intero) con anteprima e download.
  function mostraRisultato(blob, nomeScaricato, testoInfo, titolo) {
    if (urlRisultato) URL.revokeObjectURL(urlRisultato);
    urlRisultato = URL.createObjectURL(blob);
    var titoloEl = sezioneRisultato.querySelector("h2");
    if (titoloEl && titolo) titoloEl.textContent = titolo;
    anteprimaVideo.src = urlRisultato;
    btnScarica.href = urlRisultato;
    btnScarica.setAttribute("download", nomeScaricato);
    infoRisultato.textContent = testoInfo;
    sezioneRisultato.style.display = "block";
    sezioneRisultato.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function tipoMimeDaNome(nome) {
    if (nome.endsWith(".webm")) return "video/webm";
    if (nome.endsWith(".mkv")) return "video/x-matroska";
    if (nome.endsWith(".mov")) return "video/quicktime";
    return "video/mp4";
  }

  // ---------- Taglio ----------
  function modoTaglio() {
    var sel = document.querySelector('input[name="modo-taglio"]:checked');
    return sel ? sel.value : "preciso";
  }

  btnTaglia.addEventListener("click", async function () {
    if (!fileCorrente) { messaggio("Prima carica un file video.", "errore"); return; }
    if (lavoroInCorso) return;
    var dur = Math.round((fine - inizio) * 1000) / 1000;
    if (!(dur > 0)) { messaggio("Lo spezzone è vuoto: sposta la fine più avanti dell'inizio (bastano anche pochi secondi).", "errore"); return; }
    var sceltaA = sceltaAudio();
    if (sceltaA === "sostituisci" && !audioSceltoDisponibile()) {
      messaggio("Hai scelto di sostituire l'audio, ma non hai ancora selezionato nessun audio: premi «Scegli l'audio» nella sezione «Audio del video».", "errore");
      return;
    }
    if (!(await assicuraMotore())) return;
    lavoroInCorso = true;
    btnTaglia.disabled = true;
    sezioneRisultato.style.display = "none";
    try {
      var fetchFile = window.FFmpegUtil.fetchFile;
      var nomeIn = "input." + estensione;
      impostaMotore("Carico il video nel motore…", 0);
      await ffmpeg.writeFile(nomeIn, await fetchFile(fileCorrente));
      var nomeAudioIn = null;
      if (sceltaA === "sostituisci") {
        impostaMotore("Preparo l'audio scelto…", 0);
        nomeAudioIn = await scriviAudioNelMotore();
        if (!nomeAudioIn) {
          nascondiMotore();
          messaggio("Non sono riuscito a leggere l'audio scelto: riprova a sceglierlo dalla sezione «Audio del video».", "errore");
          return;
        }
      }
      var modo = modoTaglio();
      if (sceltaA === "sostituisci" && modo === "veloce") {
        // La sostituzione richiede la ricodifica: si passa al taglio preciso.
        modo = "preciso";
        messaggio("Per sostituire l'audio uso il taglio preciso (ricodifica in MP4): la copia veloce non può cambiare la traccia audio.", "info");
      }
      var nomeOut, args;
      if (modo === "veloce") {
        // Copia senza ricodifica: istantanea ma il taglio cade sul
        // fotogramma chiave più vicino; possibile solo se il contenitore
        // di uscita sa ospitare i codec originali.
        var estOut = ["mp4", "m4v", "mov", "webm", "mkv"].indexOf(estensione) >= 0 ? estensione : "mp4";
        nomeOut = "spezzone." + estOut;
        args = argomentiTaglio(inizio, dur)
          .concat(["-i", nomeIn, "-c", "copy"]);
        if (sceltaA === "muto") args.push("-an");
        args.push("-avoid_negative_ts", "make_zero", nomeOut);
      } else if (sceltaA === "sostituisci") {
        // Taglio preciso con audio sostituito: video dal file (0),
        // audio dal file scelto (1), ricodifica in MP4.
        nomeOut = "spezzone.mp4";
        var loopAudio = comportamentoAudio() === "loop";
        args = argomentiTaglio(inizio, dur).concat(["-i", nomeIn]);
        if (loopAudio) args.push("-stream_loop", "-1");
        args.push("-i", nomeAudioIn,
          "-map", "0:v:0", "-map", "1:a:0",
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
          "-c:a", "aac", "-b:a", "160k");
        var filtro = filtroAudioCatena(dur, true);
        if (filtro) args.push("-af", filtro);
        args.push("-t", dur.toFixed(3), "-movflags", "+faststart", nomeOut);
      } else {
        // Taglio preciso: ricodifica in MP4 (H.264/AAC), taglio al fotogramma.
        // Con la scelta «muto» la traccia audio viene eliminata (-an).
        nomeOut = "spezzone.mp4";
        args = argomentiTaglio(inizio, dur)
          .concat(["-i", nomeIn,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20"]);
        if (sceltaA === "muto") {
          args.push("-an");
        } else {
          args.push("-c:a", "aac", "-b:a", "160k");
        }
        args.push("-movflags", "+faststart", nomeOut);
      }
      impostaMotore(modo === "veloce" ? "Taglio veloce in corso…" : "Taglio preciso in corso: ricodifico lo spezzone in MP4…", 0);
      var esito = await ffmpeg.exec(args);
      if (esito !== 0) {
        if (modo === "veloce") {
          messaggio("La copia veloce non è riuscita per questo file (il formato non lo consente): riprova con il «Taglio preciso», che funziona con qualsiasi formato.", "errore");
        } else {
          messaggio("Il taglio non è riuscito: il file potrebbe essere danneggiato o in un formato non gestibile. Prova con un altro file.", "errore");
        }
        nascondiMotore();
        return;
      }
      var dati = await ffmpeg.readFile(nomeOut);
      var blob = new Blob([dati.buffer], { type: tipoMimeDaNome(nomeOut) });
      var nomeScaricato = nomeBase + "-spezzone-" + Math.round(inizio) + "s-" + Math.round(fine) + "s." + nomeOut.split(".").pop();
      var descrAudio = sceltaA === "muto" ? " Senza audio (muto), come scelto." :
        (sceltaA === "sostituisci" ? " Audio sostituito con " + nomeAudioScelto() + "." : "");
      mostraRisultato(blob, nomeScaricato,
        "Spezzone pronto: da " + formattaTempo(inizio) + " a " + formattaTempo(fine) +
        " (durata " + formattaTempo(dur) + "), peso " + formattaPeso(blob.size) + "." + descrAudio +
        " Guardalo in anteprima e poi scaricalo.",
        "Il tuo spezzone è pronto");
      nascondiMotore();
      messaggio("Spezzone creato! Trovi l'anteprima e il pulsante di download qui sotto.", "ok");
    } catch (e) {
      nascondiMotore();
      messaggio("Qualcosa è andato storto durante il taglio. Se il file è molto grande, riprova dal computer: i file oltre ~500 MB sono pesanti per il browser del telefono.", "errore");
    } finally {
      lavoroInCorso = false;
      btnTaglia.disabled = false;
    }
  });

  // ---------- Video intero con audio modificato ----------
  btnVideoIntero.addEventListener("click", async function () {
    if (!fileCorrente) { messaggio("Prima carica un file video.", "errore"); return; }
    if (lavoroInCorso) return;
    var sceltaA = sceltaAudio();
    if (sceltaA === "originale") {
      messaggio("Hai scelto «Mantieni l'audio originale»: il video intero è già il file che hai caricato, non serve crearne un altro. Scegli «Senza audio» oppure «Sostituisci l'audio» per usare questo pulsante.", "info");
      return;
    }
    if (sceltaA === "sostituisci" && !audioSceltoDisponibile()) {
      messaggio("Hai scelto di sostituire l'audio, ma non hai ancora selezionato nessun audio: premi «Scegli l'audio» nella sezione «Audio del video».", "errore");
      return;
    }
    if (!(await assicuraMotore())) return;
    lavoroInCorso = true;
    btnVideoIntero.disabled = true;
    sezioneRisultato.style.display = "none";
    try {
      var fetchFile = window.FFmpegUtil.fetchFile;
      var nomeIn = "input." + estensione;
      impostaMotore("Carico il video nel motore…", 0);
      await ffmpeg.writeFile(nomeIn, await fetchFile(fileCorrente));
      var nomeOut, args;
      if (sceltaA === "muto") {
        var contenitoreOk = ["mp4", "m4v", "mov", "webm", "mkv"].indexOf(estensione) >= 0;
        if (contenitoreOk) {
          // Copia senza ricodifica, solo via la traccia audio: veloce.
          nomeOut = "intero." + estensione;
          args = ["-i", nomeIn, "-map", "0:v:0", "-c", "copy", "-an", nomeOut];
        } else {
          nomeOut = "intero.mp4";
          args = ["-i", nomeIn,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
            "-an", "-movflags", "+faststart", nomeOut];
        }
        impostaMotore("Creo il video intero senza audio…", 0);
      } else {
        impostaMotore("Preparo l'audio scelto…", 0);
        var nomeAudioIn = await scriviAudioNelMotore();
        if (!nomeAudioIn) {
          nascondiMotore();
          messaggio("Non sono riuscito a leggere l'audio scelto: riprova a sceglierlo dalla sezione «Audio del video».", "errore");
          return;
        }
        nomeOut = "intero.mp4";
        var durataNota = (durata > 0 && isFinite(durata)) ? Math.round(durata * 1000) / 1000 : null;
        var loopAudio = comportamentoAudio() === "loop";
        args = ["-i", nomeIn];
        if (loopAudio) args.push("-stream_loop", "-1");
        args.push("-i", nomeAudioIn,
          "-map", "0:v:0", "-map", "1:a:0",
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
          "-c:a", "aac", "-b:a", "160k");
        var filtro = filtroAudioCatena(durataNota, !!durataNota);
        if (filtro) args.push("-af", filtro);
        if (durataNota) {
          args.push("-t", durataNota.toFixed(3));
        } else {
          // Durata non nota: ci si ferma allo stream più corto (il video).
          args.push("-shortest");
        }
        args.push("-movflags", "+faststart", nomeOut);
        impostaMotore("Creo il video intero con il nuovo audio: ricodifico in MP4…", 0);
      }
      var esito = await ffmpeg.exec(args);
      if (esito !== 0) {
        nascondiMotore();
        messaggio("Non sono riuscito a creare il video intero: il file potrebbe essere danneggiato o in un formato non gestibile. Prova con un altro file.", "errore");
        return;
      }
      var dati = await ffmpeg.readFile(nomeOut);
      var blob = new Blob([dati.buffer], { type: tipoMimeDaNome(nomeOut) });
      var nomeScaricato = nomeBase + "-video-intero." + nomeOut.split(".").pop();
      var descrAudio = sceltaA === "muto"
        ? "Audio originale eliminato: il video è muto."
        : "Audio sostituito con " + nomeAudioScelto() + ".";
      mostraRisultato(blob, nomeScaricato,
        "Video intero pronto (" + formattaPeso(blob.size) + "). " + descrAudio +
        " Guardalo in anteprima e poi scaricalo.",
        "Il tuo video intero è pronto");
      nascondiMotore();
      messaggio("Video intero creato! Trovi l'anteprima e il pulsante di download qui sotto.", "ok");
    } catch (e) {
      nascondiMotore();
      messaggio("Qualcosa è andato storto durante la creazione del video intero. Se il file è molto grande, riprova dal computer: i file oltre ~500 MB sono pesanti per il browser del telefono.", "errore");
    } finally {
      lavoroInCorso = false;
      btnVideoIntero.disabled = false;
    }
  });

  // ---------- Foto dal video ----------
  btnFoto.addEventListener("click", function () {
    if (!fileCorrente) { messaggio("Prima carica un file video.", "errore"); return; }
    try {
      var canvas = document.createElement("canvas");
      canvas.width = lettore.videoWidth || 640;
      canvas.height = lettore.videoHeight || 360;
      var ctx = canvas.getContext("2d");
      ctx.drawImage(lettore, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(function (blob) {
        if (!blob) { messaggio("Non sono riuscito a catturare il fotogramma da questo formato.", "errore"); return; }
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = nomeBase + "-foto-" + Math.round(lettore.currentTime) + "s.png";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        messaggio("Foto salvata: fotogramma a " + formattaTempo(lettore.currentTime) + " scaricato in formato PNG.", "ok");
      }, "image/png");
    } catch (e) {
      messaggio("Non sono riuscito a catturare il fotogramma da questo formato.", "errore");
    }
  });

  // ---------- Estrai audio (MP3) ----------
  btnAudio.addEventListener("click", async function () {
    if (!fileCorrente) { messaggio("Prima carica un file video.", "errore"); return; }
    if (lavoroInCorso) return;
    var ambitoSel = document.querySelector('input[name="ambito-audio"]:checked');
    var tutto = ambitoSel && ambitoSel.value === "tutto";
    var durAudio = tutto ? 0 : Math.round((fine - inizio) * 1000) / 1000;
    if (!tutto && !(durAudio > 0)) { messaggio("Lo spezzone è vuoto: sposta la fine più avanti dell'inizio, oppure scegli «tutto il video».", "errore"); return; }
    if (!(await assicuraMotore())) return;
    lavoroInCorso = true;
    btnAudio.disabled = true;
    try {
      var fetchFile = window.FFmpegUtil.fetchFile;
      var nomeIn = "input." + estensione;
      impostaMotore("Carico il video nel motore…", 0);
      await ffmpeg.writeFile(nomeIn, await fetchFile(fileCorrente));
      var args;
      if (tutto) {
        args = ["-i", nomeIn, "-vn", "-c:a", "libmp3lame", "-q:a", "3", "audio.mp3"];
      } else {
        args = argomentiTaglio(inizio, durAudio)
          .concat(["-i", nomeIn, "-vn", "-c:a", "libmp3lame", "-q:a", "3", "audio.mp3"]);
      }
      impostaMotore("Estraggo l'audio in MP3…", 0);
      var esito = await ffmpeg.exec(args);
      if (esito !== 0) { messaggio("Estrazione non riuscita: forse questo video non ha una traccia audio.", "errore"); nascondiMotore(); return; }
      var dati = await ffmpeg.readFile("audio.mp3");
      var blob = new Blob([dati.buffer], { type: "audio/mpeg" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = nomeBase + (tutto ? "-audio.mp3" : "-audio-" + Math.round(inizio) + "s-" + Math.round(fine) + "s.mp3");
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      nascondiMotore();
      messaggio("Audio MP3 scaricato (" + formattaPeso(blob.size) + ").", "ok");
    } catch (e) {
      nascondiMotore();
      messaggio("Qualcosa è andato storto durante l'estrazione dell'audio: riprova, oppure prova dal computer se il file è molto grande.", "errore");
    } finally {
      lavoroInCorso = false;
      btnAudio.disabled = false;
    }
  });
})();
