// Verbindung zwischen Bildschirm und Handy – direkt über WebRTC (PeerJS), sonst über den Umweg (umweg.js).
// Der öffentliche PeerJS-Dienst hilft nur beim Verbinden. Gleiche Methoden, die Game und PhoneInput erwarten.
class PeerConnection {
  static ONLINE = 'https://mohamadalhadeportfolio.netlify.app/snake/';   // für den QR-Code, wenn das Spiel lokal geöffnet wurde
  static ERLAUBT = ['join', 'dir', 'turn', 'action'];
  static STILLE_MS = 10000;      // so lange kein Lebenszeichen → Handy ist weg
  static nr = 0;                 // jedes Handy bekommt eine eigene Nummer ("from")

  #seat;
  #peer = null;
  #umweg = null;
  #id = '';                      // zufällige Adresse, steht im QR-Code
  #peerDa = false;
  #umwegDa = false;
  #handys = new Map();           // Nummer → { conn, last, bereit }
  #zu = true;
  #pause = 1000;                 // Wartezeit bis zum nächsten Versuch, wächst bis 15 s
  #waechter = 0;
  #joinUrl = '';
  #handlers = [];
  #onUrl = null;
  #onPairing = null;
  #onStatus = null;

  /** @param {{seat?: number}} [opt]  seat 2 = eigene Leitung (und eigener QR-Code) für Spieler 2 */
  constructor({ seat = 1 } = {}) { this.#seat = seat; }

  onMessage(fn) { this.#handlers.push(fn); }
  onStatus(fn) { this.#onStatus = fn; }
  onJoinUrl(fn) { this.#onUrl = fn; }
  onPairing(fn) { this.#onPairing = fn; }
  async joinUrl() { return this.#joinUrl; }

  open() {
    this.#zu = false;
    if (this.#umweg) return;
    this.#id = PeerConnection.#neueId();
    const umweg = this.#umweg = Umweg.warte(this.#id, {
      onBereit: () => { if (this.#umweg === umweg) { this.#umwegDa = true; this.#zeigeUrl(); } },
      onLeitung: l => this.#umweg === umweg ? this.#neuesHandy(l) : l.close(),
    });
    this.#start();
    clearInterval(this.#waechter);
    this.#waechter = setInterval(() => {
      for (const h of [...this.#handys.values()]) if (Date.now() - h.last > PeerConnection.STILLE_MS) h.weg();
    }, 2000);
  }

  /** Ganz schließen (Spieler 2 wird nicht mehr gebraucht). Kurz warten, damit das "bye" noch ankommt. */
  close() {
    this.#zu = true;
    clearInterval(this.#waechter);
    const alt = this.#peer;
    const umweg = this.#umweg;
    this.#peer = this.#umweg = null;
    this.#peerDa = this.#umwegDa = false;
    this.#handys.clear();
    this.#setUrl('');
    this.#onPairing?.(false);
    setTimeout(() => { alt?.destroy(); umweg?.ende(); }, 400);
  }

  /** Nachricht ans Handy mit der Nummer "to". */
  send(type, data, to) {
    const h = this.#handys.get(to);
    if (!h) return;
    if (type === 'bye') { h.bereit = false; this.#meldePairing(); }
    if (h.conn.open) h.conn.send({ type, data: data ?? null });
  }

  #start() {
    const peer = this.#peer = new Peer(this.#id, PEER_OPTIONEN);
    const aktuell = () => this.#peer === peer;
    peer.on('open', () => {
      if (!aktuell()) return;
      this.#pause = 1000;
      this.#onStatus?.(true);
      this.#peerDa = true;
      this.#zeigeUrl();
    });
    peer.on('connection', conn => aktuell() ? this.#neuesHandy(conn) : conn.close());
    peer.on('error', err => console.warn('[Handy-Verbindung]', err.type));
    // Vermittlung weg: neue Handys können nicht kommen, verbundene spielen weiter
    peer.on('disconnected', () => {
      if (!aktuell()) return;
      this.#peerDa = false;
      this.#zeigeUrl();
      this.#onStatus?.(false);
      this.#spaeter(() => { if (aktuell() && !peer.destroyed && peer.disconnected) peer.reconnect(); });
    });
    peer.on('close', () => {
      if (!aktuell()) return;
      this.#peerDa = false;
      this.#zeigeUrl();
      this.#spaeter(() => { if (aktuell() && !this.#zu) this.#start(); });
    });
  }

  /** QR-Code zeigen, sobald mindestens ein Weg offen ist. */
  #zeigeUrl() {
    const url = this.#peerDa || this.#umwegDa ? PeerConnection.#adresse(this.#id, this.#seat) : '';
    if (url !== this.#joinUrl) this.#setUrl(url);
  }

  #spaeter(fn) {
    setTimeout(fn, this.#pause);
    this.#pause = Math.min(this.#pause * 2, 15000);
  }

  #neuesHandy(conn) {
    const from = ++PeerConnection.nr;
    const h = { conn, last: Date.now(), bereit: false };
    h.weg = () => {
      if (!this.#handys.delete(from)) return;
      conn.close();
      this.#meldePairing();
      this.#emit({ type: 'left', from });
    };
    this.#handys.set(from, h);
    conn.on('close', h.weg);
    conn.on('error', h.weg);
    conn.on('data', msg => {
      if (!this.#handys.has(from) || !msg || typeof msg !== 'object') return;
      h.last = Date.now();
      if (msg.type === 'hello') { h.bereit = true; this.#meldePairing(); }
      else if (PeerConnection.ERLAUBT.includes(msg.type)) this.#emit({ type: msg.type, data: msg.data, from });
    });
  }

  #meldePairing() { this.#onPairing?.([...this.#handys.values()].some(h => h.bereit)); }
  #emit(msg) { this.#handlers.forEach(fn => fn(msg)); }
  #setUrl(url) { this.#joinUrl = url; this.#onUrl?.(url); }

  static #neueId() {
    const zeichen = 'abcdefghijkmnpqrstuvwxyz23456789';
    return 'snake-' + Array.from(crypto.getRandomValues(new Uint8Array(14)), n => zeichen[n % 32]).join('');
  }

  static #adresse(id, seat) {
    const lokal = location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(location.hostname);
    return new URL('handy.html', lokal ? PeerConnection.ONLINE : location.href).href + '#' + id + (seat === 2 ? '.2' : '');
  }
}
