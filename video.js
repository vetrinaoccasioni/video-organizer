// Video Organizer Bisesi Gianluca — taglio video interamente nel browser.
// Il motore è FFmpeg compilato in WebAssembly (@ffmpeg/ffmpeg + @ffmpeg/core,
// da CDN jsDelivr): viene scaricato solo il codice del motore, una sola volta,
// al primo uso. I file video dell'utente NON lasciano mai il dispositivo:
// caricamento, anteprima, taglio e download avvengono tutti in locale.
(function () {
  "use strict";

  var CDN_FFMPEG = "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/umd/";
  var CDN_UTIL = "https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/umd/util.js";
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
    if (!(await assicuraMotore())) return;
    lavoroInCorso = true;
    btnTaglia.disabled = true;
    sezioneRisultato.style.display = "none";
    try {
      var fetchFile = window.FFmpegUtil.fetchFile;
      var nomeIn = "input." + estensione;
      impostaMotore("Carico il video nel motore…", 0);
      await ffmpeg.writeFile(nomeIn, await fetchFile(fileCorrente));
      var modo = modoTaglio();
      var nomeOut, args;
      if (modo === "veloce") {
        // Copia senza ricodifica: istantanea ma il taglio cade sul
        // fotogramma chiave più vicino; possibile solo se il contenitore
        // di uscita sa ospitare i codec originali.
        var estOut = ["mp4", "m4v", "mov", "webm", "mkv"].indexOf(estensione) >= 0 ? estensione : "mp4";
        nomeOut = "spezzone." + estOut;
        args = argomentiTaglio(inizio, dur)
          .concat(["-i", nomeIn, "-c", "copy", "-avoid_negative_ts", "make_zero", nomeOut]);
      } else {
        // Taglio preciso: ricodifica in MP4 (H.264/AAC), taglio al fotogramma.
        nomeOut = "spezzone.mp4";
        args = argomentiTaglio(inizio, dur)
          .concat(["-i", nomeIn,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
            "-c:a", "aac", "-b:a", "160k",
            "-movflags", "+faststart", nomeOut]);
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
      var tipoMime = nomeOut.endsWith(".webm") ? "video/webm" : (nomeOut.endsWith(".mkv") ? "video/x-matroska" : "video/mp4");
      var blob = new Blob([dati.buffer], { type: tipoMime });
      if (urlRisultato) URL.revokeObjectURL(urlRisultato);
      urlRisultato = URL.createObjectURL(blob);
      var nomeScaricato = nomeBase + "-spezzone-" + Math.round(inizio) + "s-" + Math.round(fine) + "s." + nomeOut.split(".").pop();
      anteprimaVideo.src = urlRisultato;
      btnScarica.href = urlRisultato;
      btnScarica.setAttribute("download", nomeScaricato);
      infoRisultato.textContent = "Spezzone pronto: da " + formattaTempo(inizio) + " a " + formattaTempo(fine) +
        " (durata " + formattaTempo(dur) + "), peso " + formattaPeso(blob.size) + ". Guardalo in anteprima e poi scaricalo.";
      sezioneRisultato.style.display = "block";
      nascondiMotore();
      messaggio("Spezzone creato! Trovi l'anteprima e il pulsante di download qui sotto.", "ok");
      sezioneRisultato.scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch (e) {
      nascondiMotore();
      messaggio("Qualcosa è andato storto durante il taglio. Se il file è molto grande, riprova dal computer: i file oltre ~500 MB sono pesanti per il browser del telefono.", "errore");
    } finally {
      lavoroInCorso = false;
      btnTaglia.disabled = false;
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
