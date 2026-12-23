// Umweg = Ersatzweg, wenn Handy und Bildschirm sich nicht direkt erreichen (mobile Daten, Gast-WLAN, Firewall).
// Die Nachrichten laufen dann über öffentliche MQTT-Vermittler. Sie sind mit AES-GCM verschlüsselt:
// Schlüssel und Kanal werden aus der zufälligen Adresse im QR-Code berechnet, der Vermittler kennt sie nicht.
// Datei wird von Bildschirm (index.html) und Handy (handy.html) benutzt.

/** Nur STUN: Die TURN-Server, die PeerJS voreingestellt hat, gibt es nicht mehr. */
const PEER_OPTIONEN = { config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };

/** Kleinster nötiger Teil von MQTT 3.1.1 über WebSocket: verbinden, einen Kanal abonnieren, senden (QoS 0). */
class Mqtt {
  #ws;
  #rest = new Uint8Array(0);
  #puls = 0;
  #zu = false;
  bereit = false;

  constructor(url, kanal, { onBereit, onNachricht, onZu }) {
    const ws = this.#ws = new WebSocket(url, 'mqtt');
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => this.#paket(0x10, [...Mqtt.#text('MQTT'), 4, 2, 0, 60, ...Mqtt.#text('snake' + Math.random().toString(36).slice(2, 14))]);
    ws.onmessage = e => {
      const neu = new Uint8Array(e.data), alles = new Uint8Array(this.#rest.length + neu.length);
      alles.set(this.#rest); alles.set(neu, this.#rest.length);
      this.#rest = alles;
      this.#lesen((art, inhalt) => {
        if (art === 2) {
          if (inhalt[1] !== 0) return this.close();                                   // abgelehnt
          this.#paket(0x82, [0, 1, ...Mqtt.#text(kanal), 0]);
          this.#puls = setInterval(() => this.#paket(0xc0, []), 30000);
        } else if (art === 9) { this.bereit = true; onBereit(); }
        else if (art === 3) onNachricht(inhalt.slice(2 + inhalt[0] * 256 + inhalt[1]));
      });
    };
    ws.onclose = () => { this.bereit = false; clearInterval(this.#puls); if (!this.#zu) onZu(); };
  }

  send(kanal, bytes) { if (this.bereit) this.#paket(0x30, [...Mqtt.#text(kanal), ...bytes]); }
  close() { this.#ws.close(); }
  /** Absichtlich beenden: kein onZu mehr. */
  ende() { this.#zu = true; this.#ws.close(); }

  #paket(kopf, inhalt) {
    if (this.#ws.readyState !== WebSocket.OPEN) return;
    const laenge = [];
    let n = inhalt.length;
    do { const b = n % 128; n = Math.floor(n / 128); laenge.push(n ? b | 128 : b); } while (n);
    this.#ws.send(new Uint8Array([kopf, ...laenge, ...inhalt]));
  }

  #lesen(fertig) {
    for (;;) {
      const d = this.#rest;
      let i = 1, n = 0, mal = 1, b;
      do {
        if (i >= d.length) return;                                                    // Paket noch nicht ganz da
        b = d[i++]; n += (b & 127) * mal; mal *= 128;
      } while (b & 128);
      if (d.length < i + n) return;
      this.#rest = d.slice(i + n);
      fertig(d[0] >> 4, d.slice(i, i + n));
    }
  }

  static #text(s) { const b = new TextEncoder().encode(s); return [b.length >> 8, b.length & 255, ...b]; }
}

/** Eine Leitung über den Umweg – benimmt sich wie eine PeerJS-Verbindung (open, send, close, on). */
class UmwegLeitung {
  open = false;
  letztes = Date.now();
  #fns = {};
  #raus;
  constructor(raus) { this.#raus = raus; }
  on(name, fn) { (this.#fns[name] ??= []).push(fn); }
  melde(name, wert) { (this.#fns[name] ?? []).forEach(fn => fn(wert)); }
  send(msg) { if (this.open) this.#raus(msg); }
  close() {
    if (!this.open) return;
    this.#raus({ type: 'zu' });
    this.weg();
  }
  weg() { if (this.open) { this.open = false; this.melde('close'); } }
}

class Umweg {
  static VERMITTLER = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

  /** Bildschirm: wartet bei allen Vermittlern auf Handys. onBereit = erreichbar, onLeitung(leitung) = ein Handy ist da. */
  static warte(adresse, { onBereit, onLeitung }) {
    const verbindungen = new Map();
    let aus = false;
    const start = async (url, pause = 2000) => {
      const k = await Umweg.#kanal(adresse);
      if (aus) return;
      const leitungen = new Map();
      let rein = Promise.resolve();
      const mqtt = new Mqtt(url, k.name + '/b', {
        onBereit: () => { pause = 2000; onBereit(); },
        onNachricht: bytes => { rein = rein.then(async () => {
          const m = await k.auf(bytes);
          if (!m || typeof m.von !== 'string' || !/^[a-z0-9]{8,24}$/.test(m.von)) return;
          let l = leitungen.get(m.von);
          if (m.type === 'hallo') {
            if (!l?.open) {
              const ziel = `${k.name}/h/${m.von}`;
              let raus = Promise.resolve();
              l = new UmwegLeitung(msg => { raus = raus.then(async () => mqtt.send(ziel, await k.zu(msg))); });
              l.open = true;
              leitungen.set(m.von, l);
              l.on('close', () => leitungen.delete(m.von));
              onLeitung(l);
            }
            l.send({ type: 'da' });
          } else if (!l?.open) return;
          else if (m.type === 'zu') l.weg();
          else {
            if (m.type === 'ping') l.send({ type: 'pong' });
            l.melde('data', { type: m.type, data: m.data });
          }
        }); },
        onZu: () => {
          for (const l of [...leitungen.values()]) l.weg();
          if (!aus) setTimeout(() => start(url, Math.min(pause * 2, 30000)), pause);
        },
      });
      verbindungen.set(url, mqtt);
    };
    Umweg.VERMITTLER.forEach(url => start(url).catch(err => console.warn('[Umweg]', err)));
    return { ende() { aus = true; verbindungen.forEach(m => m.ende()); } };
  }

  /** Handy: fragt bei allen Vermittlern nach dem Bildschirm. Der erste, der antwortet, wird benutzt. */
  static suche(adresse, onLeitung) {
    const alle = [];
    let gewaehlt = null, aus = false;
    const start = async url => {
      const k = await Umweg.#kanal(adresse);
      if (aus) return;
      const von = Array.from(crypto.getRandomValues(new Uint8Array(12)), n => (n % 36).toString(36)).join('');
      let raus = Promise.resolve(), rein = Promise.resolve(), frage = 0;
      const sende = msg => { raus = raus.then(async () => mqtt.send(k.name + '/b', await k.zu({ ...msg, von }))); };
      const l = new UmwegLeitung(sende);
      const mqtt = new Mqtt(url, `${k.name}/h/${von}`, {
        onBereit: () => { sende({ type: 'hallo' }); frage = setInterval(() => sende({ type: 'hallo' }), 1500); },
        onNachricht: bytes => { rein = rein.then(async () => {
          const m = await k.auf(bytes);
          if (!m) return;
          l.letztes = Date.now();
          if (m.type === 'da') {
            clearInterval(frage);
            if (l.open || aus) return;
            if (gewaehlt) { sende({ type: 'zu' }); return; }
            gewaehlt = l;
            l.open = true;
            const wache = setInterval(() => { if (Date.now() - l.letztes > 10000) l.weg(); }, 2000);
            l.on('close', () => { clearInterval(wache); setTimeout(() => mqtt.ende(), 300); });
            onLeitung(l);
          } else if (m.type === 'zu') l.weg();
          else if (m.type !== 'pong') l.melde('data', m);
        }); },
        onZu: () => { clearInterval(frage); l.weg(); },
      });
      alle.push({ ende() { clearInterval(frage); if (l.open) l.close(); else mqtt.ende(); } });
    };
    Umweg.VERMITTLER.forEach(url => start(url).catch(err => console.warn('[Umweg]', err)));
    return { ende() { aus = true; alle.forEach(a => a.ende()); } };
  }

  static async #kanal(adresse) {
    const hash = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s + adresse)));
    const name = 'snake/' + Array.from((await hash('kanal:')).slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
    const key = await crypto.subtle.importKey('raw', await hash('schluessel:'), 'AES-GCM', false, ['encrypt', 'decrypt']);
    return {
      name,
      async zu(obj) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
        return [...iv, ...c];
      },
      async auf(bytes) {
        try {
          return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12))));
        } catch { return null; }                                                      // fremde Nachricht
      },
    };
  }
}
