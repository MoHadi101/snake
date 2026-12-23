(() => {
  // js/core/GameState.js
  var GameState = Object.freeze({
    DEMO: "DEMO",
    // Warten auf einen Spieler (ab 4.3 mit Demo-Schlange)
    MENU: "MENU",
    // jemand hat am Display getippt und wählt Schlange + Spielart (StartMenu)
    LOBBY: "LOBBY",
    // ⚔️ Duo: Spieler 1 ist da, warten auf Spieler 2 (zweiter QR-Code)
    COUNTDOWN: "COUNTDOWN",
    // 3 – 2 – 1
    RUNNING: "RUNNING",
    // es wird gespielt
    GAME_OVER: "GAME_OVER"
    // Runde vorbei, Ergebnis zeigen
  });

  // js/core/Handy.js
  // Läuft das Spiel selbst auf einem Handy (Touch + kleiner Bildschirm)? Große Touch-Displays und Tablets zählen nicht dazu.
  var HANDY = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600;
  if (HANDY) document.documentElement.classList.add("handy");
  // Spiel-Uhr: steht in der Pause still → Zeit, Kräfte und Countdown laufen danach genau dort weiter.
  var Uhr = {
    versatz: 0,
    seit: null,
    get steht() {
      return this.seit !== null;
    },
    now() {
      return (this.seit ?? performance.now()) - this.versatz;
    },
    halt() {
      this.seit ??= performance.now();
    },
    weiter() {
      if (this.seit !== null) this.versatz += performance.now() - this.seit;
      this.seit = null;
    }
  };

  // js/core/Position.js
  var Position = class _Position {
    /** @param {number} x Spalte  @param {number} y Zeile */
    constructor(x, y) {
      this.x = x;
      this.y = y;
      Object.freeze(this);
    }
    /** Zwei Positionen zusammenzählen, z. B. Kopf + Richtung = neuer Kopf. */
    add(other) {
      return new _Position(this.x + other.x, this.y + other.y);
    }
    /** Liegen beide auf demselben Feld? */
    equals(other) {
      return this.x === other.x && this.y === other.y;
    }
  };

  // js/game/Board.js
  var Board = class _Board {
    static QUER = { cols: 38, rows: 19 };
    // Felder auf einem breiten Bildschirm
    static HOCHKANT = { cols: 21, rows: 34 };
    // Felder auf einem hohen Bildschirm
    #cols = _Board.QUER.cols;
    #rows = _Board.QUER.rows;
    #cellSize = 32;
    /**
     * Passt das Raster an den Bildschirm an.
     * @param {number} width  verfügbare Breite in Pixeln
     * @param {number} height verfügbare Höhe in Pixeln
     */
    fitTo(width, height) {
      const { cols, rows } = height > width ? _Board.HOCHKANT : _Board.QUER;
      this.#cols = cols;
      this.#rows = rows;
      this.#cellSize = Math.floor(Math.min(width / this.#cols, height / this.#rows));
    }
    /** Handy: weniger, dafür größere Felder – die lange Seite wird ausgefüllt. */
    fitHandy(width, height) {
      const kurz = height > width ? 15 : 13;
      const cell = Math.floor(Math.min(width, height) / kurz);
      const lang = Math.min(30, Math.floor(Math.max(width, height) / cell));
      this.#cols = height > width ? kurz : lang;
      this.#rows = height > width ? lang : kurz;
      this.#cellSize = cell;
    }
    /** Handy mitten im Spiel gedreht: Felder behalten, nur die Größe anpassen. */
    rescale(width, height) {
      this.#cellSize = Math.max(4, Math.floor(Math.min(width / this.#cols, height / this.#rows)));
    }
    /** Liegt die Position noch im Spielfeld? (Sonst: gegen die Wand!) */
    isInside(pos) {
      return pos.x >= 0 && pos.y >= 0 && pos.x < this.#cols && pos.y < this.#rows;
    }
    /** 🌀 Portal: Wer rechts rausfährt, kommt links wieder rein (und oben ↔ unten). */
    wrap(pos) {
      const x = (pos.x % this.#cols + this.#cols) % this.#cols;
      const y = (pos.y % this.#rows + this.#rows) % this.#rows;
      return x === pos.x && y === pos.y ? pos : new Position(x, y);
    }
    /** Ein zufälliges freies Feld (brauchen wir ab 4.2 für das Futter). */
    randomFreeCell(taken) {
      const frei = [];
      for (let y = 0; y < this.#rows; y++) {
        for (let x = 0; x < this.#cols; x++) {
          const p = new Position(x, y);
          if (!taken.some((t) => t.equals(p))) frei.push(p);
        }
      }
      return frei[Math.floor(Math.random() * frei.length)];
    }
    /** Mitte des Spielfelds – hier startet die Schlange. */
    center() {
      return new Position(Math.floor(this.#cols / 2), Math.floor(this.#rows / 2));
    }
    // Getter: von außen lesen ja, ändern nein.
    get cols() {
      return this.#cols;
    }
    get rows() {
      return this.#rows;
    }
    get cellSize() {
      return this.#cellSize;
    }
  };

  // js/core/Direction.js
  var Direction = class _Direction {
    static UP = new _Direction("UP", 0, -1);
    static DOWN = new _Direction("DOWN", 0, 1);
    static LEFT = new _Direction("LEFT", -1, 0);
    static RIGHT = new _Direction("RIGHT", 1, 0);
    #dx;
    #dy;
    // - privat: "#" bedeutet in JavaScript PRIVAT (in UML wäre das "-")
    constructor(name, dx, dy) {
      this.name = name;
      this.#dx = dx;
      this.#dy = dy;
      Object.freeze(this);
    }
    /** Ist das genau die Gegenrichtung? (UP ↔ DOWN, LEFT ↔ RIGHT) */
    isOpposite(other) {
      return this.#dx === -other.#dx && this.#dy === -other.#dy;
    }
    /** Aus Sicht der Schlange links abbiegen: RIGHT → UP, UP → LEFT, … (Bildschirm: y zeigt nach unten) */
    turnLeft() {
      return _Direction.#from(this.#dy, -this.#dx);
    }
    /** Aus Sicht der Schlange rechts abbiegen: RIGHT → DOWN, DOWN → LEFT, … */
    turnRight() {
      return _Direction.#from(-this.#dy, this.#dx);
    }
    static #from(dx, dy) {
      return [_Direction.UP, _Direction.DOWN, _Direction.LEFT, _Direction.RIGHT].find((d) => d.#dx === dx && d.#dy === dy);
    }
    /** Richtung als Schritt: RIGHT = (1, 0) → "ein Feld nach rechts". */
    toVector() {
      return new Position(this.#dx, this.#dy);
    }
  };

  // js/game/Snake.js
  var Snake = class {
    #segments = [];
    #previous = [];
    // wo die Segmente beim letzten Schritt waren (für flüssige Bewegung)
    #direction = Direction.RIGHT;
    #pendingGrowth = 0;
    // wie viele Segmente noch dazukommen sollen
    /**
     * @param {Position} start  Feld für den Kopf
     * @param {number} length   Startlänge (3)
     * @param {Direction} direction  Startrichtung (⚔️ Duo: Spieler 2 fährt nach links)
     */
    constructor(start2, length = 3, direction = Direction.RIGHT) {
      this.#direction = direction;
      const v = direction.toVector();
      for (let i = 0; i < length; i++) {
        this.#segments.push(new Position(start2.x - v.x * i, start2.y - v.y * i));
      }
      this.#previous = [...this.#segments];
    }
    head() {
      return this.#segments[0];
    }
    /** Neue Richtung – aber keine 180°-Wende, sonst beißt sie sich sofort selbst. */
    /** Bringt diese Richtung etwas? Nicht dieselbe und keine 180°-Wende. */
    canTurn(dir) {
      return dir !== this.#direction && !dir.isOpposite(this.#direction);
    }
    setDirection(dir) {
      if (!dir.isOpposite(this.#direction)) {
        this.#direction = dir;
      }
    }
    /**
     * Ein Feld weiter. portal = Board → der Kopf kommt auf der anderen Seite wieder raus.
     * Der Trick: vorne einen neuen Kopf dran, hinten den Schwanz weg.
     * So "rutscht" die Schlange, ohne dass wir jedes Segment einzeln verschieben.
     */
    move(portal = null) {
      this.#previous = [...this.#segments];
      let neuerKopf = this.head().add(this.#direction.toVector());
      if (portal) neuerKopf = portal.wrap(neuerKopf);
      this.#segments.unshift(neuerKopf);
      if (this.#pendingGrowth > 0) {
        this.#pendingGrowth--;
      } else {
        this.#segments.pop();
      }
    }
    /** 🛡️ Schild im klassischen Modus: Kopf steckt in der Wand → auf die andere Seite setzen. */
    wrapHead(board) {
      this.#segments[0] = board.wrap(this.#segments[0]);
    }
    /** Beim nächsten Schritt ein Segment länger werden (ab 4.2 beim Fressen). */
    grow(amount = 1) {
      this.#pendingGrowth += amount;
    }
    /** Hat der Kopf den eigenen Körper getroffen? */
    hitsSelf() {
      const kopf = this.head();
      return this.#segments.slice(1).some((seg) => seg.equals(kopf));
    }
    /** Liegt die Schlange auf diesem Feld? */
    occupies(pos) {
      return this.#segments.some((seg) => seg.equals(pos));
    }
    // Für den Renderer: Kopien zurückgeben, damit niemand die Schlange von außen verbiegt.
    getSegments() {
      return [...this.#segments];
    }
    getPreviousSegments() {
      return [...this.#previous];
    }
    getDirection() {
      return this.#direction;
    }
  };

  // js/core/FoodKind.js
  var FoodKind = class _FoodKind {
    static NORMAL = new _FoodKind("NORMAL", 10, Infinity);
    static GOLD = new _FoodKind("GOLD", 50, 6e3, "★", "#ffc800");
    static POWER = new _FoodKind("POWER", 0, 8e3);
    static TURBO = new _FoodKind("TURBO", 20, 8e3, "⚡", "#ffd23f");
    static ROCKS = new _FoodKind("ROCKS", 30, 8e3, "🪨", "#ff5f5f");
    /** Spezial-Kugeln mit ihrer Chance nach jedem Produkt (nie zwei gleichzeitig): normal – 🪨 Hindernisse seltener. */
    static SPECIALS = [
      [_FoodKind.GOLD, 0.15],
      [_FoodKind.POWER, 0.15],
      [_FoodKind.TURBO, 0.12],
      // normal
      [_FoodKind.ROCKS, 0.05]
      // selten
    ];
    /**
     * @param {string} name
     * @param {number} points      Punkte beim Fressen
     * @param {number} lifetimeMs  wie lange es liegt (Infinity = für immer)
     * @param {string} [icon]      Symbol in der Kugel
     * @param {string} [color]     Leucht-Farbe der Kugel
     */
    constructor(name, points, lifetimeMs, icon = "", color = "#ffffff") {
      this.name = name;
      this.points = points;
      this.lifetimeMs = lifetimeMs;
      this.icon = icon;
      this.color = color;
      Object.freeze(this);
    }
    /** Würfeln: Welche Spezial-Kugel taucht auf? (oder null) – rnd austauschbar → testbar */
    static rollSpecial(rnd = Math.random) {
      let wurf = rnd();
      for (const [kind, chance] of _FoodKind.SPECIALS) {
        if (wurf < chance) return kind;
        wurf -= chance;
      }
      return null;
    }
  };

  // js/game/Food.js
  var Food = class {
    #position = null;
    #kind;
    #spawnedAt = 0;
    // wann ist es aufgetaucht? (für Aufploppen und Ablaufzeit)
    constructor(kind = FoodKind.NORMAL) {
      this.#kind = kind;
    }
    /**
     * Auf ein zufälliges freies Feld springen – nie auf die Schlange
     * und nie auf ein anderes Futter (taken).
     */
    respawn(board, snake, taken = []) {
      this.#position = board.randomFreeCell([...snake.getSegments(), ...taken]);
      this.#spawnedAt = Uhr.now();
    }
    /** Liegt das Futter auf diesem Feld? */
    isAt(pos) {
      return this.#position !== null && this.#position.equals(pos);
    }
    /** 🧲 Magnet: ein Feld weiter rutschen (Game prüft vorher, ob das Feld frei ist). */
    moveTo(pos) {
      this.#position = pos;
    }
    /** Abgelaufen? (Gold und Superkraft bleiben nur kurz liegen) */
    isExpired(now = Uhr.now()) {
      return now - this.#spawnedAt >= this.#kind.lifetimeMs;
    }
    /** Wie viel Zeit bleibt noch? 1 = gerade aufgetaucht, 0 = gleich weg */
    remaining(now = Uhr.now()) {
      if (this.#kind.lifetimeMs === Infinity) return 1;
      return Math.max(0, 1 - (now - this.#spawnedAt) / this.#kind.lifetimeMs);
    }
    getPoints() {
      return this.#kind.points;
    }
    getPosition() {
      return this.#position;
    }
    getKind() {
      return this.#kind;
    }
    getSpawnedAt() {
      return this.#spawnedAt;
    }
  };

  // js/core/GameMode.js
  var GameMode = class _GameMode {
    static DEFAULT = new _GameMode("portal", false, false, false, false);
    constructor(walls, turbo, rocks, duo = false, bot = false) {
      this.walls = walls === "klassisch" ? "klassisch" : "portal";
      this.turbo = turbo === true;
      this.rocks = rocks === true;
      this.duo = duo === true;
      this.bot = this.duo && bot === true;
      Object.freeze(this);
    }
    /** Aus Handy-Daten {walls, duo, turbo, rocks} – alles Unbekannte → Standard. */
    static from(raw) {
      if (!raw || typeof raw !== "object") return _GameMode.DEFAULT;
      return new _GameMode(raw.walls, raw.turbo === true, raw.rocks === true, raw.duo === true, raw.bot === true);
    }
    /** Test am PC: ?walls=klassisch&turbo=1&rocks=1 – und ?bot=1 = mit der Tastatur gegen den 🤖 Roboter */
    static fromUrl(search = globalThis.location?.search ?? "") {
      const q = new URLSearchParams(search);
      const bot = q.get("bot") === "1";
      return new _GameMode(q.get("walls"), q.get("turbo") === "1", q.get("rocks") === "1", bot, bot);
    }
    isPortal() {
      return this.walls === "portal";
    }
    /** Gleiche Spielart, aber ohne Duo (z. B. wenn Spieler 2 nicht kommt). */
    solo() {
      return new _GameMode(this.walls, this.turbo, this.rocks, false, false);
    }
    /** Gleiche Spielart, aber gegen den 🤖 Roboter (z. B. wenn Spieler 2 nicht kommt). */
    vsBot() {
      return new _GameMode(this.walls, this.turbo, this.rocks, true, true);
    }
    /** Kurz für die Anzeige oben: "🌀 Portal · ⚔️ Duo" */
    label() {
      return [this.isPortal() ? "🌀 Portal" : "🧱 Klassisch", this.bot ? "🤖 vs. Roboter" : this.duo ? "⚔️ Duo" : "", this.turbo ? "⚡" : "", this.rocks ? "🪨" : ""].filter(Boolean).join(" · ");
    }
  };

  // js/game/Player.js
  var Player = class {
    #name;
    #skin;
    // Look der Schlange, z. B. 'kaffee' (vom Handy gewählt)
    #mode;
    // Spielart (GameMode): Wände, Turbo, Steine
    #score = 0;
    constructor(name, skin = "viper", mode = GameMode.DEFAULT) {
      this.#name = name;
      this.#skin = skin;
      this.#mode = mode;
    }
    /**
     * "static" = gehört der KLASSE, nicht einem Spieler.
     * Duo: Player.defaultName(1) → "Player 1" · sonst Player.defaultName() → "Player"
     */
    static defaultName(sitz) {
      return sitz ? `Player ${sitz}` : "Player";
    }
    /**
     * Spitzname "säubern": Leerzeichen am Rand weg, keine Steuerzeichen oder <>,
     * höchstens 12 Zeichen. Leer → "" (dann nimmt das Spiel defaultName()).
     * Wichtig: Was von außen kommt (Handy), prüfen wir IMMER, bevor wir es benutzen.
     */
    static cleanName(raw) {
      if (typeof raw !== "string") return "";
      return raw.replace(/<[^>]*>/g, "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 12).trim();
    }
    addPoints(p) {
      this.#score += p;
    }
    resetScore() {
      this.#score = 0;
    }
    // "Erneut spielen": neue Punkte
    getScore() {
      return this.#score;
    }
    getName() {
      return this.#name;
    }
    getSkin() {
      return this.#skin;
    }
    getMode() {
      return this.#mode;
    }
  };

  // js/core/Power.js
  var Power = class _Power {
    static SHIELD = new _Power("SHIELD", "🛡️", "Schild", "#4aa8ff", 1e4);
    static SLOW = new _Power("SLOW", "🐢", "Zeitlupe", "#5fe08a", 5e3);
    static MAGNET = new _Power("MAGNET", "🧲", "Magnet", "#ff5f8f", 6e3);
    static ALL = [_Power.SHIELD, _Power.SLOW, _Power.MAGNET];
    static SLOW_FACTOR = 1.6;
    // Zeitlupe: jeder Schritt dauert 1,6× so lang
    static MAGNET_RANGE = 7;
    // Magnet zieht Futter aus bis zu 7 Feldern Entfernung
    static GHOST_MS = 1e3;
    // nach dem Schild: 1 s "Geist" (durchsichtig, unverwundbar)
    constructor(id, icon, name, color, durationMs) {
      this.id = id;
      this.icon = icon;
      this.name = name;
      this.color = color;
      this.durationMs = durationMs;
      Object.freeze(this);
    }
    /** Überraschung! Eine zufällige Kraft. (rnd austauschbar → testbar) */
    static random(rnd = Math.random) {
      return _Power.ALL[Math.floor(rnd() * _Power.ALL.length) % _Power.ALL.length];
    }
    static byId(id) {
      return _Power.ALL.find((p) => p.id === id) ?? null;
    }
  };

  // js/core/Boost.js
  var Boost = class _Boost {
    static TURBO = new _Boost("TURBO", "⚡", "Turbo", "#ffd23f", 5e3);
    static ALL = [_Boost.TURBO];
    static TURBO_FACTOR = 0.6;
    // Turbo: Schritt-Zeit × 0,6 → schneller
    constructor(id, icon, name, color, durationMs) {
      this.id = id;
      this.icon = icon;
      this.name = name;
      this.color = color;
      this.durationMs = durationMs;
      Object.freeze(this);
    }
  };

  // js/game/Racer.js
  var Racer = class _Racer {
    /** Farben der Sitze im Duo (Kopf-Schild, Punkte oben, Handy-Abzeichen) */
    static SEAT_COLORS = { 1: "#00f0ff", 2: "#ff3d7f" };
    snake;
    // Snake
    input;
    // InputSource: Handy, Tastatur oder Autopilot
    player;
    // Player (null in der Demo)
    seat;
    // 1 oder 2
    look;
    // Look, den der Spieler gewählt hat – ändert sich während des Spiels NIE
    acc = 0;
    // gesammelte Zeit seit dem letzten Schritt
    alive = true;
    respawnAt = 0;
    // ⚔️ Duo: nach einem Crash kommt die Schlange zu dieser Zeit zurück
    crashes = 0;
    // ⚔️ Duo: wie oft gecrasht (für die Anzeige am Ende)
    power = null;
    // 🦸 Superkraft: { kind: Power, until }
    ghostUntil = 0;
    // nach dem 🛡️ Schild kurz "Geist"
    boosts = /* @__PURE__ */ new Map();
    // ⚡ Turbo: Boost → bis wann
    constructor({ snake, input, player = null, seat = 1, look }) {
      this.snake = snake;
      this.input = input;
      this.player = player;
      this.seat = seat;
      this.look = look;
    }
    get color() {
      return _Racer.SEAT_COLORS[this.seat] ?? "#ffffff";
    }
    /** Ist diese Superkraft gerade an? */
    powerIs(kind, now = Uhr.now()) {
      return this.power?.kind === kind && now < this.power.until;
    }
    /** Ist dieser Boost (⚡) gerade an? */
    hasBoost(boost, now = Uhr.now()) {
      return (this.boosts.get(boost) ?? 0) > now;
    }
    addBoost(boost, now = Uhr.now()) {
      this.boosts.set(boost, now + boost.durationMs);
    }
    isGhost(now = Uhr.now()) {
      return now < this.ghostUntil;
    }
    /** Abgelaufenes aufräumen. Gibt true zurück, wenn sich etwas geändert hat. */
    expire(now = Uhr.now()) {
      let geändert = false;
      if (this.power && now >= this.power.until) {
        this.power = null;
        geändert = true;
      }
      for (const [b, bis] of this.boosts) if (now >= bis) {
        this.boosts.delete(b);
        geändert = true;
      }
      return geändert;
    }
    /**
     * Alles, was gerade an ist – für die Pillen oben: [{ kind, rest }] (rest: 1 → 0).
     * kind hat icon, name, color (Power und Boost sehen gleich aus).
     */
    effects(now = Uhr.now()) {
      const liste = [];
      if (this.power && now < this.power.until) {
        liste.push({ kind: this.power.kind, rest: Math.max(0, (this.power.until - now) / this.power.kind.durationMs) });
      }
      for (const [b, bis] of this.boosts) {
        if (bis > now) liste.push({ kind: b, rest: Math.max(0, (bis - now) / b.durationMs) });
      }
      return liste;
    }
    /** Für das Handy: Kennung der wichtigsten aktiven Kraft (oder null). */
    effectId(now = Uhr.now()) {
      return this.effects(now)[0]?.kind.id ?? null;
    }
    /** Wie lange dauert EIN Schritt dieser Schlange? (🐢 langsamer, ⚡ schneller) */
    interval(baseMs, now = Uhr.now()) {
      let ms = baseMs;
      if (this.powerIs(Power.SLOW, now)) ms *= Power.SLOW_FACTOR;
      if (this.hasBoost(Boost.TURBO, now)) ms *= Boost.TURBO_FACTOR;
      return ms;
    }
    /** Punkte (Platz für spätere Boni) */
    points(base) {
      return base;
    }
  };

  // js/game/RoundTimer.js
  var RoundTimer = class _RoundTimer {
    #roundSeconds = 90;
    #idleSeconds = 10;
    #startTickMs = 150;
    #minTickMs = 70;
    // schneller als das wird's nie – sonst unspielbar
    #speedStep = 4;
    // pro Futter 4 ms schneller
    #tickMs = 150;
    #startedAt = 0;
    #lastInputAt = 0;
    #turbo = false;
    /**
     * @param {boolean} turbo  ⚡ Turbo: schneller Start und höheres Endtempo
     * @param {number} [idleSeconds]  so lange ohne Eingabe → Runde vorbei (⚔️ Duo: länger, man fährt oft geradeaus)
     */
    start(turbo = false, idleSeconds = 10) {
      this.#turbo = turbo;
      this.#idleSeconds = idleSeconds;
      this.#startedAt = Uhr.now();
      this.#lastInputAt = this.#startedAt;
      this.#tickMs = turbo ? _RoundTimer.TURBO_START_MS : this.#startTickMs;
    }
    static TURBO_START_MS = 105;
    static TURBO_MIN_MS = 55;
    /** Der Spieler hat etwas gedrückt → die 10-Sekunden-Uhr fängt von vorne an. */
    registerInput() {
      this.#lastInputAt = Uhr.now();
    }
    /** Nach jedem Futter ein bisschen schneller. */
    speedUp() {
      this.#tickMs = Math.max(this.#turbo ? _RoundTimer.TURBO_MIN_MS : this.#minTickMs, this.#tickMs - this.#speedStep);
    }
    /** Runde vorbei? (90 s um ODER 10 s nichts gedrückt) */
    isTimeUp() {
      return this.remainingSeconds() <= 0 || this.isIdle();
    }
    /** Zu lange nichts gedrückt? */
    isIdle() {
      return Uhr.now() - this.#lastInputAt >= this.#idleSeconds * 1e3;
    }
    remainingSeconds() {
      const vergangen = (Uhr.now() - this.#startedAt) / 1e3;
      return Math.max(0, this.#roundSeconds - vergangen);
    }
    get tickMs() {
      return this.#tickMs;
    }
  };

  // js/vendor/qr.js
  var GF_EXP = new Uint8Array(512);
  var GF_LOG = new Uint8Array(256);
  (function initGaloisField() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 256) x ^= 285;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();
  function gfMultiply(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }
  function rsGeneratorPolynomial(iDegree) {
    let poly = [1];
    for (let i = 0; i < iDegree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMultiply(poly[j], GF_EXP[i]);
      }
      poly = next;
    }
    return poly;
  }
  function rsEncode(arrData, iEcCount) {
    const poly = rsGeneratorPolynomial(iEcCount);
    const remainder = new Array(iEcCount).fill(0);
    for (const byte of arrData) {
      const factor = byte ^ remainder[0];
      remainder.shift();
      remainder.push(0);
      for (let i = 0; i < iEcCount; i++) {
        remainder[i] ^= gfMultiply(poly[i + 1], factor);
      }
    }
    return remainder;
  }
  var VERSIONS_M = {
    1: [10, 1, 16, 0, 0],
    2: [16, 1, 28, 0, 0],
    3: [26, 1, 44, 0, 0],
    4: [18, 2, 32, 0, 0],
    5: [24, 2, 43, 0, 0],
    6: [16, 4, 27, 0, 0],
    7: [18, 4, 31, 0, 0],
    8: [22, 2, 38, 2, 39],
    9: [22, 3, 36, 2, 37],
    10: [26, 4, 43, 1, 44]
  };
  var ALIGNMENT_POSITIONS = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50]
  };
  function dataCapacity(iVersion) {
    const [, iBlocks1, iData1, iBlocks2, iData2] = VERSIONS_M[iVersion];
    return iBlocks1 * iData1 + iBlocks2 * iData2;
  }
  function chooseVersion(iBytes) {
    for (let v = 1; v <= 10; v++) {
      const iLengthBits = v <= 9 ? 8 : 16;
      const iNeeded = Math.ceil((4 + iLengthBits + iBytes * 8) / 8);
      if (iNeeded <= dataCapacity(v)) return v;
    }
    throw new Error(`QR: ${iBytes} Bytes passen nicht in Version 10 (max ${dataCapacity(10)}).`);
  }
  var BitBuffer = class {
    constructor() {
      this.bytes = [];
      this.iLength = 0;
    }
    put(iValue, iBits) {
      for (let i = iBits - 1; i >= 0; i--) {
        this.putBit((iValue >>> i & 1) === 1);
      }
    }
    putBit(bValue) {
      const iByte = this.iLength >>> 3;
      if (this.bytes.length <= iByte) this.bytes.push(0);
      if (bValue) this.bytes[iByte] |= 128 >>> (this.iLength & 7);
      this.iLength++;
    }
  };
  function encodeData(strText, iVersion) {
    const arrBytes = new TextEncoder().encode(strText);
    const iCapacity = dataCapacity(iVersion);
    const buffer = new BitBuffer();
    buffer.put(4, 4);
    buffer.put(arrBytes.length, iVersion <= 9 ? 8 : 16);
    for (const byte of arrBytes) buffer.put(byte, 8);
    const iCapacityBits = iCapacity * 8;
    const iTerminator = Math.min(4, iCapacityBits - buffer.iLength);
    buffer.put(0, iTerminator);
    while (buffer.iLength % 8 !== 0) buffer.putBit(false);
    const arrData = buffer.bytes.slice();
    let bAlternate = true;
    while (arrData.length < iCapacity) {
      arrData.push(bAlternate ? 236 : 17);
      bAlternate = !bAlternate;
    }
    return arrData;
  }
  function buildCodewords(arrData, iVersion) {
    const [iEcCount, iBlocks1, iData1, iBlocks2, iData2] = VERSIONS_M[iVersion];
    const arrDataBlocks = [];
    const arrEcBlocks = [];
    let iOffset = 0;
    for (let i = 0; i < iBlocks1 + iBlocks2; i++) {
      const iSize = i < iBlocks1 ? iData1 : iData2;
      const block = arrData.slice(iOffset, iOffset + iSize);
      iOffset += iSize;
      arrDataBlocks.push(block);
      arrEcBlocks.push(rsEncode(block, iEcCount));
    }
    const arrResult = [];
    const iMaxData = Math.max(iData1, iData2);
    for (let i = 0; i < iMaxData; i++) {
      for (const block of arrDataBlocks) {
        if (i < block.length) arrResult.push(block[i]);
      }
    }
    for (let i = 0; i < iEcCount; i++) {
      for (const block of arrEcBlocks) arrResult.push(block[i]);
    }
    return arrResult;
  }
  function buildMatrix(arrCodewords, iVersion) {
    const iSize = iVersion * 4 + 17;
    const modules = new Uint8Array(iSize * iSize);
    const reserved = new Uint8Array(iSize * iSize);
    const at = (x, y) => y * iSize + x;
    const setFunction = (x, y, bDark) => {
      modules[at(x, y)] = bDark ? 1 : 0;
      reserved[at(x, y)] = 1;
    };
    for (const [iOx, iOy] of [[0, 0], [iSize - 7, 0], [0, iSize - 7]]) {
      for (let y = -1; y <= 7; y++) {
        for (let x = -1; x <= 7; x++) {
          const iX = iOx + x;
          const iY = iOy + y;
          if (iX < 0 || iY < 0 || iX >= iSize || iY >= iSize) continue;
          const bBorder = x === 0 || x === 6 || y === 0 || y === 6;
          const bCore = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          const bInside = x >= 0 && x <= 6 && y >= 0 && y <= 6;
          setFunction(iX, iY, bInside && (bBorder || bCore));
        }
      }
    }
    for (let i = 8; i < iSize - 8; i++) {
      setFunction(i, 6, i % 2 === 0);
      setFunction(6, i, i % 2 === 0);
    }
    const arrPositions = ALIGNMENT_POSITIONS[iVersion];
    for (const iCy of arrPositions) {
      for (const iCx of arrPositions) {
        const bOverlapsFinder = iCx <= 8 && iCy <= 8 || iCx >= iSize - 9 && iCy <= 8 || iCx <= 8 && iCy >= iSize - 9;
        if (bOverlapsFinder) continue;
        for (let y = -2; y <= 2; y++) {
          for (let x = -2; x <= 2; x++) {
            const bDark = Math.max(Math.abs(x), Math.abs(y)) !== 1;
            setFunction(iCx + x, iCy + y, bDark);
          }
        }
      }
    }
    setFunction(8, iSize - 8, true);
    for (let i = 0; i < 9; i++) {
      if (!reserved[at(i, 8)]) setFunction(i, 8, false);
      if (!reserved[at(8, i)]) setFunction(8, i, false);
    }
    for (let i = 0; i < 8; i++) {
      if (!reserved[at(iSize - 1 - i, 8)]) setFunction(iSize - 1 - i, 8, false);
      if (!reserved[at(8, iSize - 1 - i)]) setFunction(8, iSize - 1 - i, false);
    }
    if (iVersion >= 7) {
      const iBits = versionInformationBits(iVersion);
      for (let i = 0; i < 18; i++) {
        const bDark = (iBits >>> i & 1) === 1;
        const iX = Math.floor(i / 3);
        const iY = i % 3 + iSize - 11;
        setFunction(iX, iY, bDark);
        setFunction(iY, iX, bDark);
      }
    }
    placeData(modules, reserved, arrCodewords, iSize);
    const iMask = chooseMask(modules, reserved, iSize);
    applyMask(modules, reserved, iSize, iMask);
    placeFormatInformation(modules, iSize, iMask);
    return { size: iSize, modules };
  }
  function placeData(modules, reserved, arrCodewords, iSize) {
    let iBit = 0;
    let bUpward = true;
    for (let iRight = iSize - 1; iRight >= 1; iRight -= 2) {
      if (iRight === 6) iRight = 5;
      for (let i = 0; i < iSize; i++) {
        const iY = bUpward ? iSize - 1 - i : i;
        for (let iCol = 0; iCol < 2; iCol++) {
          const iX = iRight - iCol;
          const iIndex = iY * iSize + iX;
          if (reserved[iIndex]) continue;
          let bDark = false;
          if (iBit < arrCodewords.length * 8) {
            const iByte = arrCodewords[iBit >>> 3];
            bDark = (iByte >>> 7 - (iBit & 7) & 1) === 1;
          }
          modules[iIndex] = bDark ? 1 : 0;
          iBit++;
        }
      }
      bUpward = !bUpward;
    }
  }
  var MASK_FUNCTIONS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
    (x, y) => x * y % 2 + x * y % 3 === 0,
    (x, y) => (x * y % 2 + x * y % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0
  ];
  function applyMask(modules, reserved, iSize, iMask) {
    const fnMask = MASK_FUNCTIONS[iMask];
    for (let y = 0; y < iSize; y++) {
      for (let x = 0; x < iSize; x++) {
        const iIndex = y * iSize + x;
        if (reserved[iIndex]) continue;
        if (fnMask(x, y)) modules[iIndex] ^= 1;
      }
    }
  }
  function chooseMask(modules, reserved, iSize) {
    let iBest = 0;
    let iBestPenalty = Infinity;
    for (let iMask = 0; iMask < 8; iMask++) {
      applyMask(modules, reserved, iSize, iMask);
      const iPenalty = calculatePenalty(modules, iSize);
      applyMask(modules, reserved, iSize, iMask);
      if (iPenalty < iBestPenalty) {
        iBestPenalty = iPenalty;
        iBest = iMask;
      }
    }
    return iBest;
  }
  function calculatePenalty(modules, iSize) {
    const at = (x, y) => modules[y * iSize + x];
    let iPenalty = 0;
    for (let y = 0; y < iSize; y++) {
      for (const bRow of [true, false]) {
        let iRun = 1;
        for (let i = 1; i < iSize; i++) {
          const iCurrent = bRow ? at(i, y) : at(y, i);
          const iPrevious = bRow ? at(i - 1, y) : at(y, i - 1);
          if (iCurrent === iPrevious) {
            iRun++;
          } else {
            if (iRun >= 5) iPenalty += 3 + (iRun - 5);
            iRun = 1;
          }
        }
        if (iRun >= 5) iPenalty += 3 + (iRun - 5);
      }
    }
    for (let y = 0; y < iSize - 1; y++) {
      for (let x = 0; x < iSize - 1; x++) {
        const v = at(x, y);
        if (v === at(x + 1, y) && v === at(x, y + 1) && v === at(x + 1, y + 1)) iPenalty += 3;
      }
    }
    const PATTERN_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const PATTERN_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (let y = 0; y < iSize; y++) {
      for (let x = 0; x < iSize; x++) {
        for (const bRow of [true, false]) {
          const iLimit = bRow ? iSize - x : iSize - y;
          if (iLimit < 11) continue;
          const read = (i) => bRow ? at(x + i, y) : at(x, y + i);
          let bMatchA = true;
          let bMatchB = true;
          for (let i = 0; i < 11; i++) {
            const v = read(i);
            if (v !== PATTERN_A[i]) bMatchA = false;
            if (v !== PATTERN_B[i]) bMatchB = false;
          }
          if (bMatchA) iPenalty += 40;
          if (bMatchB) iPenalty += 40;
        }
      }
    }
    let iDark = 0;
    for (let i = 0; i < modules.length; i++) iDark += modules[i];
    const fRatio = iDark * 100 / (iSize * iSize);
    iPenalty += Math.floor(Math.abs(fRatio - 50) / 5) * 10;
    return iPenalty;
  }
  function formatInformationBits(iMask) {
    const iData = 0 << 3 | iMask;
    let iBits = iData << 10;
    for (let i = 14; i >= 10; i--) {
      if (iBits >>> i & 1) iBits ^= 1335 << i - 10;
    }
    return (iData << 10 | iBits) ^ 21522;
  }
  function placeFormatInformation(modules, iSize, iMask) {
    const iBits = formatInformationBits(iMask);
    const at = (x, y) => y * iSize + x;
    for (let i = 0; i < 15; i++) {
      const bDark = (iBits >>> i & 1) === 1;
      if (i < 6) modules[at(8, i)] = bDark ? 1 : 0;
      else if (i < 8) modules[at(8, i + 1)] = bDark ? 1 : 0;
      else if (i < 9) modules[at(7, 8)] = bDark ? 1 : 0;
      else modules[at(14 - i, 8)] = bDark ? 1 : 0;
      if (i < 8) modules[at(iSize - 1 - i, 8)] = bDark ? 1 : 0;
      else modules[at(8, iSize - 15 + i)] = bDark ? 1 : 0;
    }
  }
  function versionInformationBits(iVersion) {
    let iBits = iVersion << 12;
    for (let i = 17; i >= 12; i--) {
      if (iBits >>> i & 1) iBits ^= 7973 << i - 12;
    }
    return iVersion << 12 | iBits;
  }
  function encodeQr(strText) {
    if (!strText) throw new Error("QR: leerer Text");
    const iBytes = new TextEncoder().encode(strText).length;
    const iVersion = chooseVersion(iBytes);
    const arrData = encodeData(strText, iVersion);
    const arrCodewords = buildCodewords(arrData, iVersion);
    return { ...buildMatrix(arrCodewords, iVersion), version: iVersion };
  }
  function drawQr(canvas, strText, iSize, options = {}) {
    const { margin = 4, dark = "#000000", light = "#ffffff" } = options;
    const qr = encodeQr(strText);
    const iTotal = qr.size + margin * 2;
    const iModulePixels = Math.max(1, Math.floor(iSize / iTotal));
    const iCanvasSize = iModulePixels * iTotal;
    canvas.width = iCanvasSize;
    canvas.height = iCanvasSize;
    canvas.style.width = `${iSize}px`;
    canvas.style.height = `${iSize}px`;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, iCanvasSize, iCanvasSize);
    ctx.fillStyle = dark;
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        if (!qr.modules[y * qr.size + x]) continue;
        ctx.fillRect(
          (x + margin) * iModulePixels,
          (y + margin) * iModulePixels,
          iModulePixels,
          iModulePixels
        );
      }
    }
    return qr;
  }

  // js/render/skins/Skin.js
  var Skin = class _Skin {
    static id = "";
    static label = "";
    /** Pixel pro CSS-Pixel für feste Hintergründe – setzt der Renderer (UHD am Kiosk). null = Bildschirm-Wert. */
    static pixelScale = null;
    constructor() {
      if (new.target === _Skin) throw new Error("Skin ist abstrakt – bitte ein Kind davon benutzen.");
    }
    /** Spielfeld-Fläche (x, y, Breite, Höhe in Pixeln) samt Rahmen malen. */
    drawBoard(ctx, x, y, w, h, cell, time) {
      throw new Error(`${this.constructor.name}.drawBoard fehlt`);
    }
    /** Normales Futter in der Mitte (cx, cy). puls = kleines Wachsen/Schrumpfen. */
    drawFood(ctx, cx, cy, cell, puls, time) {
      throw new Error(`${this.constructor.name}.drawFood fehlt`);
    }
    /**
     * Schlange malen. pts = Punkte in Pixeln, pts[0] = Kopf. dir = Laufrichtung {x, y}.
     */
    drawSnake(ctx, pts, cell, dir, time) {
      throw new Error(`${this.constructor.name}.drawSnake fehlt`);
    }
    // ---------- Helfer für die Kinder (geschützt) ----------
    /**
     * Festen Hintergrund nur EINMAL malen und merken (Cache) – danach nur noch als Bild hinkopieren.
     * Neu gemalt wird erst, wenn sich Spielfeld-Größe oder Bildschirm ändern. Spart viel Zeit pro Bild.
     * paint(g) malt in normalen Bildschirm-Koordinaten.
     */
    _bg(ctx, x, y, w, h, cell, paint, name = "bg", alpha = 1) {
      const pad = Math.ceil(cell * 0.9) + 12, dpr = _Skin.pixelScale ?? Math.min(2, globalThis.devicePixelRatio || 1);
      const key = `${x}|${y}|${w}|${h}|${cell}|${dpr}`;
      this._cache ??= /* @__PURE__ */ new Map();
      let e = this._cache.get(name);
      if (!e || e.key !== key) {
        const W = Math.ceil((w + pad * 2) * dpr), H = Math.ceil((h + pad * 2) * dpr);
        const c = globalThis.OffscreenCanvas ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
        const g = c.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, -(x - pad) * dpr, -(y - pad) * dpr);
        paint(g);
        e = { c, key };
        this._cache.set(name, e);
      }
      if (alpha !== 1) {
        ctx.save();
        ctx.globalAlpha = alpha;
      }
      ctx.drawImage(e.c, x - pad, y - pad, w + pad * 2, h + pad * 2);
      if (alpha !== 1) ctx.restore();
    }
    /** Zwei Augen, die in Laufrichtung schauen. */
    _eyes(ctx, x, y, r, dir, pupil = "#05060d", white = "#ffffff") {
      const quer = { x: -dir.y, y: dir.x };
      for (const s of [-1, 1]) {
        const ax = x + dir.x * r * 0.32 + quer.x * s * r * 0.42;
        const ay = y + dir.y * r * 0.32 + quer.y * s * r * 0.42;
        ctx.fillStyle = white;
        ctx.beginPath();
        ctx.arc(ax, ay, r * 0.27, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pupil;
        ctx.beginPath();
        ctx.arc(ax + dir.x * r * 0.09, ay + dir.y * r * 0.09, r * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    _roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
    /** Winkel von Punkt a nach Punkt b (für Bohnen, Lok, Kopf …). */
    /**
     * 🪨 Stein (Hindernis). Normaler Stein für alle Looks – ein Look kann ihn überschreiben.
     * seed = Zahl, damit jeder Stein etwas anders aussieht, aber nicht flackert.
     */
    drawRock(ctx, cx, cy, cell, seed = 0) {
      const r = cell * 0.44;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
      ctx.beginPath();
      ctx.ellipse(r * 0.15, r * 0.3, r, r * 0.75, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2, rr = r * (0.82 + 0.18 * _Skin._rand(seed * 7 + i));
        ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * rr, Math.sin(a) * rr * 0.85);
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, 1, 0, 0, r * 1.1);
      g.addColorStop(0, "#c9ced8");
      g.addColorStop(0.5, "#6b7385");
      g.addColorStop(1, "#2a2f3c");
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = "rgba(0, 0, 0, 0.5)";
      ctx.lineWidth = Math.max(1, cell * 0.03);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, -r * 0.1);
      ctx.lineTo(r * 0.1, r * 0.2);
      ctx.stroke();
      ctx.restore();
    }
    /** Linie von Segment i nach i-1 – über die Ecke (Feld-Mitte), damit Kurven nicht schräg abkürzen. */
    static _seg(ctx, pts, i, dx = 0, dy = 0) {
      const e = pts.ecke?.[i - 1];
      ctx.beginPath();
      ctx.moveTo(pts[i].x + dx, pts[i].y + dy);
      if (e) ctx.lineTo(e.x + dx, e.y + dy);
      ctx.lineTo(pts[i - 1].x + dx, pts[i - 1].y + dy);
      ctx.stroke();
    }
    /** Blickrichtung des Kopfes entlang des Weges (dreht weich durch die Kurve). */
    static _headAngle(pts, cell, dir) {
      const w = pts.pfad ?? pts, k = w[0];
      let rest = cell * 0.45;
      for (let i = 1; i < w.length; i++) {
        const a = w[i - 1], b = w[i], l = Math.hypot(b.x - a.x, b.y - a.y);
        if (l >= rest) {
          const h = { x: a.x + (b.x - a.x) * rest / l, y: a.y + (b.y - a.y) * rest / l };
          return Math.atan2(k.y - h.y, k.x - h.x);
        }
        rest -= l;
      }
      return Math.atan2(dir.y, dir.x);
    }
    static _angle(a, b) {
      return Math.atan2(b.y - a.y, b.x - a.x);
    }
    /** Bereich um die Punkte (falls drawBoard noch nicht gerufen wurde). */
    static _around(pts, cell) {
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const x = Math.min(...xs) - cell, y = Math.min(...ys) - cell;
      return { x, y, w: Math.max(...xs) - x + cell, h: Math.max(...ys) - y + cell };
    }
    /** Gibt es diesen Look gerade? (Saison-Looks nur in ihrer Zeit, z. B. ['12-27', '01-06']) */
    static inSeason(K, now = /* @__PURE__ */ new Date()) {
      if (!K.season) return true;
      const md = (now.getMonth() + 1) * 100 + now.getDate();
      const [von, bis] = K.season.map((s) => {
        const [m, d] = s.split("-").map(Number);
        return m * 100 + d;
      });
      return von <= bis ? md >= von && md <= bis : md >= von || md <= bis;
    }
    /** Kleiner Zufall, aber immer gleich (für Holzmaserung, Gras …) – sonst würde es flackern. */
    static _rand(n) {
      const s = Math.sin(n * 12.9898) * 43758.5453;
      return s - Math.floor(s);
    }
  };

  // js/render/skins/Tube.js
  var Tube = class _Tube {
    static #pool = /* @__PURE__ */ new Map();
    // name → Canvas (wird wiederverwendet)
    static STEP = 3;
    // Abstand der Punkte in Pixeln
    /**
     * Qualität (wird vom Renderer automatisch angepasst, wenn es ruckelt):
     *   2 = alles (Weichzeichnen + Bloom) · 1 = ohne Bloom · 0 = ohne Weichzeichnen (am schnellsten)
     */
    static quality = 2;
    /** Pixel pro CSS-Pixel für die 3D-Schlangen – setzt der Renderer (UHD am Kiosk = gestochen scharf). */
    static pixelScale = 1;
    S = [];
    // Punkte entlang der Schlange {x, y, t, a}
    #x;
    #y;
    #w;
    #h;
    #scale;
    // Bereich (Spielfeld + Rand) und Auflösung
    /**
     * @param {object} rect  {x, y, w, h} – Bereich, in dem gemalt wird (CSS-Pixel)
     * @param {Array} pts    Punkte der Schlange in Pixeln, pts[0] = Kopf
     * @param {number} cell  Feldgröße
     */
    constructor(rect, pts, cell, scale = _Tube.pixelScale) {
      const rand = cell * 1.6, xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const x0 = Math.max(rect.x - rand, Math.min(...xs) - rand), y0 = Math.max(rect.y - rand, Math.min(...ys) - rand);
      const x1 = Math.min(rect.x + rect.w + rand, Math.max(...xs) + rand), y1 = Math.min(rect.y + rect.h + rand, Math.max(...ys) + rand);
      this.#x = Math.floor(x0);
      this.#y = Math.floor(y0);
      this.#w = Math.max(1, Math.ceil(x1 - x0));
      this.#h = Math.max(1, Math.ceil(y1 - y0));
      this.#scale = scale;
      this.cell = cell;
      this.S = _Tube.sample(pts.pfad ?? pts, cell);
    }
    // ------------------------------------------------------------------ Punkte
    /** Gitter-Punkte → glatte Linie mit runden Kurven → gleichmäßige Punkte (statisch = testbar). */
    static sample(pts, cell, step = _Tube.STEP) {
      const p0 = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.01);
      if (p0.length === 1) return [{ x: p0[0].x, y: p0[0].y, t: 0, a: 0 }];
      const r = cell * 0.5, line = [p0[0]];
      for (let i = 1; i < p0.length; i++) {
        const p = p0[i], a = p0[i - 1], n = p0[i + 1];
        if (n) {
          const di = { x: Math.sign(Math.round(p.x - a.x)), y: Math.sign(Math.round(p.y - a.y)) };
          const dout = { x: Math.sign(Math.round(n.x - p.x)), y: Math.sign(Math.round(n.y - p.y)) };
          const lin = Math.hypot(p.x - a.x, p.y - a.y), lout = Math.hypot(n.x - p.x, n.y - p.y);
          const rr = Math.min(r, lin, lout);
          if ((di.x !== dout.x || di.y !== dout.y) && rr > 0.5) {
            const s = { x: p.x - di.x * rr, y: p.y - di.y * rr }, e2 = { x: p.x + dout.x * rr, y: p.y + dout.y * rr };
            line.push(s);
            for (let k = 1; k <= 8; k++) {
              const t = k / 8, u = 1 - t;
              line.push({ x: u * u * s.x + 2 * u * t * p.x + t * t * e2.x, y: u * u * s.y + 2 * u * t * p.y + t * t * e2.y });
            }
            continue;
          }
        }
        line.push(p);
      }
      let total = 0;
      for (let i = 1; i < line.length; i++) total += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
      const out = [{ x: line[0].x, y: line[0].y, t: 0, a: Math.atan2(line[0].y - line[1].y, line[0].x - line[1].x) }];
      let acc = 0, next = step;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i], l = Math.hypot(b.x - a.x, b.y - a.y);
        if (!l) continue;
        while (next <= acc + l) {
          const d = next - acc;
          out.push({ x: a.x + (b.x - a.x) * d / l, y: a.y + (b.y - a.y) * d / l, t: Math.min(1, next / total), a: Math.atan2(a.y - b.y, a.x - b.x) });
          next += step;
        }
        acc += l;
      }
      const e = line[line.length - 1], z = out[out.length - 1];
      if (Math.hypot(e.x - z.x, e.y - z.y) > 0.5) out.push({ x: e.x, y: e.y, t: 1, a: z.a });
      return out;
    }
    // ------------------------------------------------------------------ Zeichenflächen
    /**
     * Leere, wiederverwendete Zeichenfläche – man malt darauf in normalen Bildschirm-Koordinaten.
     * res = Auflösung (1 = voll, 0.5 = halb, 0.25 = Viertel – für Weichgezeichnetes reicht weniger).
     */
    canvas(name, res = 1) {
      const sc = this.#scale * res;
      const W = Math.max(1, Math.ceil(this.#w * sc)), H = Math.max(1, Math.ceil(this.#h * sc));
      let c = _Tube.#pool.get(name);
      if (!c) {
        c = globalThis.OffscreenCanvas ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
        _Tube.#pool.set(name, c);
      }
      if (c.width !== W || c.height !== H) {
        c.width = W;
        c.height = H;
      }
      const x = c.getContext("2d");
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.globalCompositeOperation = "source-over";
      x.globalAlpha = 1;
      x.filter = "none";
      x.clearRect(0, 0, W, H);
      x.setTransform(sc, 0, 0, sc, -this.#x * sc, -this.#y * sc);
      return c;
    }
    /**
     * Eine Zeichenfläche auf den Bildschirm bringen. Mit blur: erst KLEIN (Viertel-Auflösung) weichzeichnen,
     * dann groß ziehen – sieht gleich aus, ist aber viel schneller.
     */
    draw(ctx, c, { blur = 0, alpha = 1, mode = "source-over", dx = 0, dy = 0 } = {}) {
      let src = c;
      if (blur && _Tube.quality > 0) {
        src = this.canvas("soft", 0.25);
        _Tube.paste(src, c, "source-over", blur * this.#scale * 0.25);
      }
      ctx.save();
      ctx.globalCompositeOperation = mode;
      ctx.globalAlpha = alpha;
      ctx.drawImage(src, this.#x + dx, this.#y + dy, this.#w, this.#h);
      ctx.restore();
    }
    /** Bloom: weich leuchtendes Nachglühen. */
    bloom(ctx, c, blur = 18, alpha = 0.8) {
      if (_Tube.quality >= 2) this.draw(ctx, c, { blur, alpha, mode: "lighter" });
    }
    /** Zeichenfläche A auf B legen – auch wenn sie verschieden groß sind (wird passend gezogen). */
    static paste(dst, src, mode = "source-over", blur = 0, alpha = 1) {
      const x = dst.getContext("2d");
      x.save();
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.globalCompositeOperation = mode;
      x.globalAlpha = alpha;
      if (blur) x.filter = `blur(${blur}px)`;
      x.drawImage(src, 0, 0, dst.width, dst.height);
      x.restore();
    }
    // ------------------------------------------------------------------ Formen
    /** Form der Schlange in einer Farbe (Schablone, Umriss, Schatten). */
    silhouette(width, { extra = 0, color = "#fff", name = "sil" } = {}) {
      const c = this.canvas(name), x = c.getContext("2d");
      x.fillStyle = color;
      const S = this.S;
      for (let i = 0; i < S.length; i += 2) {
        const p = S[i];
        x.beginPath();
        x.arc(p.x, p.y, Math.max(1, width(p.t) / 2 + extra), 0, Math.PI * 2);
        x.fill();
      }
      const e = S[S.length - 1];
      x.beginPath();
      x.arc(e.x, e.y, Math.max(1, width(e.t) / 2 + extra), 0, Math.PI * 2);
      x.fill();
      return c;
    }
    /** Ein Strich entlang der Schlange: schmaler (scale) und zum Licht hin verschoben (o). */
    strokeAlong(x, width, scale, color, o = 0) {
      x.lineCap = "round";
      x.lineJoin = "round";
      const S = this.S, fest = typeof color !== "function";
      if (fest) x.strokeStyle = color;
      if (S.length < 2) {
        const p = S[0], w = width(0);
        x.fillStyle = fest ? color : color(0);
        x.beginPath();
        x.arc(p.x, p.y, w * scale / 2, 0, Math.PI * 2);
        x.fill();
        return;
      }
      for (let i = S.length - 1; i >= 1; i -= 2) {
        const p = S[i], q = S[Math.max(0, i - 2)], wp = width(p.t), wq = width(q.t);
        if (!fest) x.strokeStyle = color(p.t);
        x.lineWidth = Math.max(1, wp * scale);
        x.beginPath();
        x.moveTo(p.x - 0.55 * o * wp, p.y - 0.8 * o * wp);
        x.lineTo(q.x - 0.55 * o * wq, q.y - 0.8 * o * wq);
        x.stroke();
      }
    }
    /**
     * 3D-Röhre aus Licht-Schichten. layers = [{ c: Farbe | (t) => Farbe, s: Breite 0..1, o: zum Licht, b: Weichzeichnen px, a: Deckkraft }]
     * Schicht 0 ist die Form, alle weiteren nur INNERHALB der Form.
     */
    body(width, layers, name = "body") {
      const out = this.canvas(name);
      layers.forEach((L, k) => {
        const b = _Tube.quality > 0 ? L.b || 0 : 0;
        const res = !b ? 1 : b >= 5 || _Tube.quality < 2 ? 0.25 : 0.5;
        const tmp = this.canvas(res < 1 ? "tmpLo" : "tmp", res), tx = tmp.getContext("2d");
        this.strokeAlong(tx, width, L.s, L.c, L.o || 0);
        _Tube.paste(out, tmp, k ? "source-atop" : "source-over", b * this.#scale * res, L.a ?? 1);
      });
      return out;
    }
    /** Muster nur innerhalb der Form: Muster malen, mit der Schablone ausschneiden. */
    inside(width, paint, name = "inside") {
      const c = this.canvas(name), x = c.getContext("2d");
      paint(x);
      _Tube.paste(c, this.silhouette(width, { name: "sil2" }), "destination-in");
      return c;
    }
    /** Graue Licht-Schichten – für Looks mit eigener Textur (per "overlay" darüberlegen). */
    greyShade(width) {
      return this.body(width, [{ c: "#3a3a3a", s: 1 }, { c: "#7a7a7a", s: 0.8, o: 0.05, b: 5 }, { c: "#d8d8d8", s: 0.45, o: 0.14, b: 7 }, { c: "#ffffff", s: 0.14, o: 0.22, b: 2 }], "grey");
    }
    /** Weicher dunkler Schatten unter der Schlange (direkt auf den Bildschirm). */
    shadow(ctx, width, { dx = 6, dy = 11, blur = 10, alpha = 0.5, color = "#000", mode = "source-over" } = {}) {
      const c = this.canvas("shadow", 0.25), x = c.getContext("2d");
      x.fillStyle = color;
      for (let i = 0; i < this.S.length; i += 3) {
        const p = this.S[i];
        x.beginPath();
        x.arc(p.x, p.y, Math.max(1, width(p.t) / 2), 0, Math.PI * 2);
        x.fill();
      }
      const soft = this.canvas("soft2", 0.25);
      _Tube.paste(soft, c, "source-over", _Tube.quality > 0 ? blur * this.#scale * 0.25 : 0);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = mode;
      ctx.drawImage(soft, this.#x + dx, this.#y + dy, this.#w, this.#h);
      ctx.restore();
    }
    /** Schuppen-Bänder quer zur Röhre. */
    scales(x, width, color, every = 3, lw = 1.6) {
      x.strokeStyle = color;
      x.lineWidth = lw;
      const S = this.S, n = Math.max(2, Math.round(this.cell * 0.22 / _Tube.STEP * every));
      for (let i = n; i < S.length; i += n) {
        const p = S[i], w = width(p.t) / 2, c = Math.cos(p.a), s = Math.sin(p.a);
        x.beginPath();
        x.moveTo(p.x - s * w, p.y + c * w);
        x.quadraticCurveTo(p.x + c * w * 0.5, p.y + s * w * 0.5, p.x + s * w, p.y - c * w);
        x.stroke();
      }
    }
    // ------------------------------------------------------------------ Kopf
    /** Blickrichtung des Kopfes = Richtung des Weges kurz hinter dem Kopf → dreht weich durch die Kurve. */
    angle(dir) {
      const k = this.S[0], h = this.S[Math.min(this.S.length - 1, Math.round(this.cell * 0.45 / _Tube.STEP))];
      return h === k ? Math.atan2(dir.y, dir.x) : Math.atan2(k.y - h.y, k.x - h.x);
    }
    /** Tropfen-Form: hinten schmal (geht in den Hals über), Mitte breit, vorne runde Schnauze. */
    static headPath(x, len, wid) {
      x.beginPath();
      x.moveTo(-len * 0.75, -wid * 0.5);
      x.bezierCurveTo(-len * 0.2, -wid * 1.05, len * 0.55, -wid * 0.95, len * 0.82, -wid * 0.25);
      x.quadraticCurveTo(len * 0.95, 0, len * 0.82, wid * 0.25);
      x.bezierCurveTo(len * 0.55, wid * 0.95, -len * 0.2, wid * 1.05, -len * 0.75, wid * 0.5);
      x.closePath();
    }
    /**
     * Schlangenkopf mit Licht, Rand, Augen (Schlitz-Pupille), Nasenlöchern und Zunge.
     * cols = [dunkel, mittel, hell] · dir = Laufrichtung {x, y}
     */
    head(x, cols, dir, time = 0, opt = {}) {
      const c = this.cell, { len = c * 0.66, wid = c * 0.42, eye = "#ffd84a", pupil = "#120a00", glow, tongue = true, rim } = opt;
      const k = this.S[0], ang = this.angle(dir);
      x.save();
      x.translate(k.x, k.y);
      x.rotate(ang);
      if (tongue && Math.sin(time / 170) > 0.15) {
        x.strokeStyle = "#ff2d55";
        x.lineWidth = Math.max(2, c * 0.08);
        x.lineCap = "round";
        x.beginPath();
        x.moveTo(len * 0.8, 0);
        x.lineTo(len * 1.12, 0);
        x.lineTo(len * 1.24, -c * 0.12);
        x.moveTo(len * 1.12, 0);
        x.lineTo(len * 1.24, c * 0.12);
        x.stroke();
      }
      _Tube.headPath(x, len, wid);
      x.lineWidth = Math.max(2, c * 0.07);
      x.strokeStyle = rim || cols[0];
      x.stroke();
      const lx = Math.cos(-ang) * -0.55 - Math.sin(-ang) * -0.8, ly = Math.sin(-ang) * -0.55 + Math.cos(-ang) * -0.8;
      const g = x.createRadialGradient(lx * wid * 0.6, ly * wid * 0.6, 1, 0, 0, len);
      g.addColorStop(0, cols[2]);
      g.addColorStop(0.45, cols[1]);
      g.addColorStop(1, cols[0]);
      x.fillStyle = g;
      x.fill();
      x.save();
      _Tube.headPath(x, len, wid);
      x.clip();
      x.fillStyle = "rgba(255,255,255,.35)";
      x.beginPath();
      x.ellipse(lx * wid * 0.5, ly * wid * 0.5, len * 0.35, wid * 0.25, Math.atan2(ly, lx), 0, Math.PI * 2);
      x.fill();
      x.restore();
      for (const s of [-1, 1]) {
        x.save();
        x.translate(len * 0.25, s * wid * 0.52);
        if (glow) {
          x.shadowColor = glow;
          x.shadowBlur = c * 0.4;
        }
        x.fillStyle = eye;
        x.beginPath();
        x.ellipse(0, 0, wid * 0.3, wid * 0.24, 0, 0, Math.PI * 2);
        x.fill();
        x.shadowBlur = 0;
        x.strokeStyle = "rgba(0,0,0,.35)";
        x.lineWidth = 1.2;
        x.stroke();
        x.fillStyle = pupil;
        x.beginPath();
        x.ellipse(wid * 0.05, 0, wid * 0.18, wid * 0.06, 0, 0, Math.PI * 2);
        x.fill();
        x.fillStyle = "rgba(255,255,255,.95)";
        x.beginPath();
        x.arc(-wid * 0.08, -wid * 0.08 * s, wid * 0.06, 0, Math.PI * 2);
        x.fill();
        x.restore();
      }
      x.fillStyle = "rgba(0,0,0,.45)";
      for (const s of [-1, 1]) {
        x.beginPath();
        x.ellipse(len * 0.72, s * wid * 0.15, c * 0.06, c * 0.035, 0, 0, Math.PI * 2);
        x.fill();
      }
      x.restore();
    }
    /** Breite der Röhre: vorne dick, hinten dünn. */
    static taper(cell, head, tail, pow = 1.2) {
      return (t) => cell * (head + (tail - head) * Math.pow(t, pow));
    }
  };

  // js/render/skins/ViperSkin.js
  var ViperSkin = class extends Skin {
    static id = "viper";
    static label = "⚡ Neon Viper";
    drawBoard(ctx, x, y, w, h, cell, time) {
      this._rect = { x, y, w, h };
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.save();
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.4);
        g.clip();
        const bg = g.createRadialGradient(x + w / 2, y + h / 2, cell, x + w / 2, y + h / 2, Math.max(w, h) * 0.75);
        bg.addColorStop(0, "#141a3e");
        bg.addColorStop(1, "#04050d");
        g.fillStyle = bg;
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        g.strokeStyle = "rgba(90,140,255,.07)";
        g.lineWidth = 1;
        const r = cell * 0.38, dy = r * 1.73;
        for (let py = y, row = 0; py < y + h + dy; py += dy / 2, row++) for (let px = x + row % 2 * r * 1.5; px < x + w + r * 3; px += r * 3) {
          g.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = k * Math.PI / 3;
            g.lineTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
          }
          g.closePath();
          g.stroke();
        }
        g.restore();
      });
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.lineWidth = Math.max(2, cell * 0.07);
        const lg = g.createLinearGradient(x, y, x + w, y + h);
        lg.addColorStop(0, "#00f0ff");
        lg.addColorStop(1, "#ff4fd8");
        g.strokeStyle = lg;
        g.shadowColor = "#7c5cff";
        g.shadowBlur = cell * 0.7;
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.4);
        g.stroke();
      }, "frame", 0.6 + Math.sin(time / 700) * 0.2);
    }
    drawFood(ctx, cx, cy, cell, puls, time) {
      const r = cell * 0.34 * puls, g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, 1, cx, cy, r);
      g.addColorStop(0, "#fff6dc");
      g.addColorStop(0.4, "#ffb020");
      g.addColorStop(1, "#ff2d78");
      ctx.save();
      ctx.shadowColor = "#ff7a2d";
      ctx.shadowBlur = cell;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      for (let k = 0; k < 3; k++) {
        const a = time / 500 + k * 2.1;
        ctx.fillStyle = "#ffd38a";
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * cell * 0.6, cy + Math.sin(a) * cell * 0.25, cell * 0.06, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    drawSnake(ctx, pts, cell, dir, time) {
      const T = new Tube(this._rect ?? Skin._around(pts, cell), pts, cell);
      const width = Tube.taper(cell, 0.8, 0.34, 1.3), hue = (t) => 190 + t * 130;
      const b = T.body(width, [
        { c: (t) => `hsl(${hue(t)},90%,16%)`, s: 1 },
        { c: (t) => `hsl(${hue(t)},95%,48%)`, s: 0.84, o: 0.04, b: 4 },
        { c: (t) => `hsl(${hue(t)},100%,72%)`, s: 0.46, o: 0.14, b: 6 },
        { c: "rgba(255,255,255,.95)", s: 0.13, o: 0.23, b: 1.5 }
      ]);
      const bx = b.getContext("2d");
      bx.save();
      bx.globalCompositeOperation = "source-atop";
      T.scales(bx, width, "rgba(8,0,40,.4)");
      bx.restore();
      T.head(bx, ["#062a6a", "#16b8ff", "#bffcff"], dir, time, { eye: "#ff4fd8", pupil: "#2a0030", glow: "#ff4fd8", rim: "#04163a" });
      T.bloom(ctx, b, cell * 0.5, 0.8);
      T.draw(ctx, b);
    }
  };

  // js/render/skins/GlassSkin.js
  var GlassSkin = class extends Skin {
    static id = "glas";
    static label = "💧 Liquid Glass";
    drawBoard(ctx, x, y, w, h, cell) {
      this._rect = { x, y, w, h };
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.save();
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        g.clip();
        const bg = g.createLinearGradient(0, y, 0, y + h);
        bg.addColorStop(0, "#1b2030");
        bg.addColorStop(1, "#0b0d14");
        g.fillStyle = bg;
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        const spot = g.createRadialGradient(x + w * 0.45, y + h * 0.35, 10, x + w * 0.45, y + h * 0.35, w * 0.6);
        spot.addColorStop(0, "rgba(120,200,255,.18)");
        spot.addColorStop(1, "transparent");
        g.fillStyle = spot;
        g.fillRect(x, y, w, h);
        g.strokeStyle = "rgba(160,220,255,.1)";
        g.lineWidth = 1;
        for (let px = x; px <= x + w; px += cell) {
          g.beginPath();
          g.moveTo(px, y);
          g.lineTo(px, y + h);
          g.stroke();
        }
        for (let py = y; py <= y + h; py += cell) {
          g.beginPath();
          g.moveTo(x, py);
          g.lineTo(x + w, py);
          g.stroke();
        }
        g.restore();
        g.strokeStyle = "rgba(200,240,255,.45)";
        g.lineWidth = Math.max(2, cell * 0.06);
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        g.stroke();
      });
    }
    drawFood(ctx, cx, cy, cell, puls) {
      const r = cell * 0.36 * puls;
      const sx = cx + r * 0.3, sy = cy + r * 1.1, sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 1.2);
      sg.addColorStop(0, "rgba(0,0,0,.55)");
      sg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(1, 0.3);
      ctx.translate(-sx, -sy);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      const g = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.45, 1, cx, cy, r * 1.3);
      g.addColorStop(0, "#ffb3b3");
      g.addColorStop(0.3, "#ef2b3a");
      g.addColorStop(1, "#6a0510");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx - r * 0.35, cy, r * 0.85, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.35, cy, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.7)";
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.5, cy - r * 0.35, r * 0.2, r * 0.38, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#4a2c12";
      ctx.lineWidth = Math.max(1.5, r * 0.15);
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.7);
      ctx.quadraticCurveTo(cx + r * 0.1, cy - r * 1.15, cx + r * 0.25, cy - r * 1.35);
      ctx.stroke();
      ctx.fillStyle = "#4fbf45";
      ctx.beginPath();
      ctx.ellipse(cx + r * 0.75, cy - r * 1.25, r * 0.55, r * 0.27, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    drawSnake(ctx, pts, cell, dir, time) {
      const T = new Tube(this._rect ?? Skin._around(pts, cell), pts, cell);
      const width = Tube.taper(cell, 0.82, 0.42, 1.2);
      T.shadow(ctx, width, { color: "#2ee6ff", blur: cell * 0.35, alpha: 0.45, dx: cell * 0.3, dy: cell * 0.55 });
      const glass = T.body(width, [
        { c: "rgba(120,230,255,1)", s: 1 },
        { c: "rgba(10,60,90,1)", s: 0.78, o: -0.02, b: 6 },
        { c: "rgba(120,240,255,1)", s: 0.3, o: -0.18, b: 6 },
        { c: "rgba(255,255,255,1)", s: 0.16, o: 0.26, b: 1.5 }
      ]);
      T.draw(ctx, glass, { alpha: 0.55 });
      const edge = T.canvas("edge"), ex = edge.getContext("2d");
      T.strokeAlong(ex, width, 0.14, "rgba(255,255,255,.95)", 0.26);
      ex.strokeStyle = "rgba(170,255,255,.95)";
      ex.lineWidth = Math.max(1.5, cell * 0.06);
      ex.lineCap = "round";
      ex.beginPath();
      T.S.forEach((p, i) => ex[i ? "lineTo" : "moveTo"](p.x, p.y));
      ex.stroke();
      ex.globalAlpha = 0.9;
      T.head(ex, ["#1b6f8f", "#7fe6ff", "#e6ffff"], dir, time, { eye: "#ffffff", pupil: "#0a1a22", rim: "#bff6ff" });
      T.bloom(ctx, edge, cell * 0.18, 0.6);
      T.draw(ctx, edge);
    }
  };

  // js/render/skins/LavaSkin.js
  var LavaSkin = class extends Skin {
    static id = "lava";
    static label = "🔥 Molten Core";
    drawBoard(ctx, x, y, w, h, cell, time) {
      this._rect = { x, y, w, h };
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.save();
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        g.clip();
        g.fillStyle = "#0a0506";
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        const heat = g.createRadialGradient(x + w * 0.45, y + h * 0.6, cell, x + w * 0.45, y + h * 0.6, w * 0.6);
        heat.addColorStop(0, "rgba(255,90,20,.15)");
        heat.addColorStop(1, "transparent");
        g.fillStyle = heat;
        g.fillRect(x, y, w, h);
        g.strokeStyle = "rgba(255,120,40,.07)";
        g.lineWidth = 1;
        for (let px = x; px <= x + w; px += cell) {
          g.beginPath();
          g.moveTo(px, y);
          g.lineTo(px, y + h);
          g.stroke();
        }
        for (let py = y; py <= y + h; py += cell) {
          g.beginPath();
          g.moveTo(x, py);
          g.lineTo(x + w, py);
          g.stroke();
        }
        g.restore();
      });
      ctx.save();
      this._roundRect(ctx, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
      ctx.clip();
      for (let i = 0; i < 60; i++) {
        const fy = y + h - (Skin._rand(i) * h + time * (0.01 + Skin._rand(i + 3) * 0.03)) % h;
        ctx.fillStyle = `rgba(255,${120 + Skin._rand(i + 1) * 120},40,${0.3 + Skin._rand(i + 2) * 0.6})`;
        ctx.beginPath();
        ctx.arc(x + Skin._rand(i + 5) * w, fy, 0.8 + Skin._rand(i + 4) * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.strokeStyle = "rgba(255,120,40,.7)";
        g.lineWidth = Math.max(2, cell * 0.07);
        g.shadowColor = "#ff5a14";
        g.shadowBlur = cell * 0.6;
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        g.stroke();
      }, "frame", 0.85 + Math.sin(time / 500) * 0.15);
    }
    drawFood(ctx, cx, cy, cell, puls, time) {
      const r = cell * 0.36 * puls;
      ctx.save();
      ctx.shadowColor = "#5fd2ff";
      ctx.shadowBlur = cell;
      const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.4, "#5fd2ff");
      g.addColorStop(1, "#1036c0");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(160,230,255,.8)";
      ctx.lineWidth = Math.max(1.5, cell * 0.05);
      const d = time / 300;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.5, d, d + 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.5, d + 3.1, d + 5);
      ctx.stroke();
      ctx.restore();
    }
    drawSnake(ctx, pts, cell, dir, time) {
      const T = new Tube(this._rect ?? Skin._around(pts, cell), pts, cell);
      const width = Tube.taper(cell, 0.84, 0.38, 1.1);
      const b = T.body(width, [{ c: "#3a0802", s: 1 }, { c: "#e0480c", s: 0.84, o: 0.03, b: 4 }, { c: "#ffb43a", s: 0.5, o: 0.1, b: 7 }, { c: "#fff4c0", s: 0.14, o: 0.22, b: 2 }]);
      const bx = b.getContext("2d");
      bx.save();
      bx.globalCompositeOperation = "source-atop";
      const n = Math.max(3, Math.round(cell * 0.3));
      for (let i = n; i < T.S.length; i += n) {
        const p = T.S[i], w = width(p.t) / 2;
        bx.save();
        bx.translate(p.x, p.y);
        bx.rotate(p.a);
        bx.fillStyle = "rgba(40,10,4,.85)";
        bx.beginPath();
        bx.moveTo(-w * 0.45, -w * 1.1);
        bx.lineTo(w * 0.35, -w * 1.1);
        bx.lineTo(w * 0.5, 0);
        bx.lineTo(w * 0.35, w * 1.1);
        bx.lineTo(-w * 0.45, w * 1.1);
        bx.lineTo(-w * 0.3, 0);
        bx.closePath();
        bx.fill();
        bx.strokeStyle = `rgba(255,${190 + Math.sin(time / 200 + i) * 50},90,.95)`;
        bx.lineWidth = Math.max(1, cell * 0.035);
        bx.beginPath();
        bx.moveTo(-w * 0.2, -w * 0.7);
        bx.lineTo(w * 0.1, -w * 0.15);
        bx.lineTo(-w * 0.05, w * 0.5);
        bx.stroke();
        bx.restore();
      }
      bx.restore();
      T.head(bx, ["#4a0e03", "#ff6a14", "#ffd08a"], dir, time, { eye: "#fff36a", pupil: "#3a0500", glow: "#ffd23a", rim: "#2a0602" });
      T.bloom(ctx, b, cell * 0.6, 0.8);
      T.draw(ctx, b);
    }
  };

  // js/render/skins/GalaxySkin.js
  var GalaxySkin = class extends Skin {
    static id = "galaxy";
    static label = "🌌 Galaxy Serpent";
    #texture = null;
    #texKey = "";
    // Galaxie-Bild nur einmal malen (schnell!)
    drawBoard(ctx, x, y, w, h, cell, time) {
      this._rect = { x, y, w, h };
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.save();
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        g.clip();
        g.fillStyle = "#02020a";
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        for (const [fx, fy, fr, col] of [[0.2, 0.25, 0.35, "rgba(140,40,220,.35)"], [0.78, 0.75, 0.4, "rgba(20,120,255,.28)"], [0.58, 0.18, 0.25, "rgba(255,60,150,.2)"]]) {
          const n = g.createRadialGradient(x + fx * w, y + fy * h, 0, x + fx * w, y + fy * h, fr * w);
          n.addColorStop(0, col);
          n.addColorStop(1, "transparent");
          g.fillStyle = n;
          g.fillRect(x, y, w, h);
        }
        const px = x + w * 0.88, py = y + h * 0.18, pr = cell * 1.1, pg = g.createRadialGradient(px - pr * 0.3, py - pr * 0.3, 2, px, py, pr);
        pg.addColorStop(0, "#ffe2b0");
        pg.addColorStop(0.6, "#d0702a");
        pg.addColorStop(1, "#3a1206");
        g.fillStyle = pg;
        g.beginPath();
        g.arc(px, py, pr, 0, Math.PI * 2);
        g.fill();
        g.restore();
        g.strokeStyle = "rgba(140,110,255,.6)";
        g.lineWidth = Math.max(2, cell * 0.06);
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        g.stroke();
      });
      ctx.save();
      this._roundRect(ctx, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
      ctx.clip();
      for (let i = 0; i < 160; i++) {
        const tw = 0.5 + 0.5 * Math.sin(time / 400 + i);
        ctx.fillStyle = `rgba(255,255,255,${(0.2 + Skin._rand(i) * 0.7) * (0.6 + 0.4 * tw)})`;
        ctx.beginPath();
        ctx.arc(x + Skin._rand(i + 7) * w, y + Skin._rand(i + 8) * h, Skin._rand(i + 9) * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    drawFood(ctx, cx, cy, cell, puls) {
      const r = cell * 0.28 * puls, g = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.4, 1, cx, cy, r * 1.1);
      g.addColorStop(0, "#d6fbff");
      g.addColorStop(1, "#2a5bd6");
      ctx.save();
      ctx.shadowColor = "#7fe8ff";
      ctx.shadowBlur = cell * 0.6;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "#ffd166";
      ctx.lineWidth = Math.max(1.5, cell * 0.07);
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 2, r * 0.6, -0.35, 0, Math.PI * 2);
      ctx.stroke();
    }
    /** Die Galaxie (Nebel + Sterne) einmal malen und merken. */
    #galaxy(T, x, y, w, h) {
      const key = `${Math.round(w)}x${Math.round(h)}`;
      if (this.#texKey === key) return this.#texture;
      const c = globalThis.OffscreenCanvas ? new OffscreenCanvas(Math.ceil(w), Math.ceil(h)) : Object.assign(document.createElement("canvas"), { width: Math.ceil(w), height: Math.ceil(h) });
      const g = c.getContext("2d"), lg = g.createLinearGradient(0, 0, w, h);
      lg.addColorStop(0, "#2a0b5e");
      lg.addColorStop(0.5, "#3b1aa8");
      lg.addColorStop(1, "#0a2a7a");
      g.fillStyle = lg;
      g.fillRect(0, 0, w, h);
      for (const [fx, fy, fr, col] of [[0.22, 0.45, 0.16, "rgba(255,80,200,.7)"], [0.47, 0.66, 0.17, "rgba(60,200,255,.65)"], [0.65, 0.44, 0.12, "rgba(255,170,60,.55)"], [0.85, 0.2, 0.15, "rgba(255,80,200,.6)"]]) {
        const n = g.createRadialGradient(fx * w, fy * h, 0, fx * w, fy * h, fr * w);
        n.addColorStop(0, col);
        n.addColorStop(1, "transparent");
        g.fillStyle = n;
        g.fillRect(0, 0, w, h);
      }
      for (let i = 0; i < w * h / 600; i++) {
        g.fillStyle = `rgba(255,255,255,${0.4 + Skin._rand(i + 40) * 0.6})`;
        g.beginPath();
        g.arc(Skin._rand(i + 41) * w, Skin._rand(i + 42) * h, 0.3 + Skin._rand(i + 43) * 1.3, 0, Math.PI * 2);
        g.fill();
      }
      this.#texture = c;
      this.#texKey = key;
      return c;
    }
    drawSnake(ctx, pts, cell, dir, time) {
      const rect = this._rect ?? Skin._around(pts, cell), T = new Tube(rect, pts, cell);
      const width = Tube.taper(cell, 0.82, 0.32, 1.2), tex = this.#galaxy(T, rect.x, rect.y, rect.w, rect.h);
      const gal = T.inside(width, (x) => x.drawImage(tex, rect.x, rect.y, rect.w, rect.h));
      Tube.paste(gal, T.greyShade(width), "overlay");
      const gx = gal.getContext("2d");
      T.head(gx, ["#2a2f4a", "#a8b0cc", "#ffffff"], dir, time, { eye: "#7fe8ff", pupil: "#05203a", glow: "#7fe8ff", tongue: false, rim: "#1a1d30" });
      const k = T.S[0], c = cell * 0.7;
      gx.save();
      gx.translate(k.x, k.y);
      gx.rotate(T.angle(dir));
      const vz = gx.createLinearGradient(0, -c * 0.4, c * 0.6, c * 0.4);
      vz.addColorStop(0, "rgba(255,200,120,.95)");
      vz.addColorStop(0.5, "rgba(120,60,200,.92)");
      vz.addColorStop(1, "rgba(20,40,120,.95)");
      gx.fillStyle = vz;
      gx.beginPath();
      gx.ellipse(c * 0.5, 0, c * 0.16, c * 0.34, 0, 0, Math.PI * 2);
      gx.fill();
      gx.fillStyle = "rgba(255,255,255,.8)";
      gx.beginPath();
      gx.ellipse(c * 0.46, -c * 0.14, c * 0.06, c * 0.17, 0.3, 0, Math.PI * 2);
      gx.fill();
      gx.restore();
      T.bloom(ctx, gal, cell * 0.4, 0.55);
      T.draw(ctx, gal);
    }
  };

  // js/render/skins/ToonSkin.js
  var ToonSkin = class _ToonSkin extends Skin {
    static id = "toon";
    static label = "🍭 Toon Pop";
    static #INK = "#2b1650";
    drawBoard(ctx, x, y, w, h, cell, time) {
      this._rect = { x, y, w, h };
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.save();
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.5);
        g.clip();
        const bg = g.createLinearGradient(0, y, 0, y + h);
        bg.addColorStop(0, "#8fd8ff");
        bg.addColorStop(1, "#ffe1f0");
        g.fillStyle = bg;
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        g.fillStyle = "rgba(255,255,255,.4)";
        for (let px = x + cell / 2; px < x + w; px += cell) for (let py = y + cell / 2; py < y + h; py += cell) {
          g.beginPath();
          g.arc(px, py, Math.max(1, cell * 0.05), 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
        g.strokeStyle = _ToonSkin.#INK;
        g.lineWidth = Math.max(3, cell * 0.14);
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.5);
        g.stroke();
      });
      ctx.save();
      this._roundRect(ctx, x - 6, y - 6, w + 12, h + 12, cell * 0.5);
      ctx.clip();
      for (let i = 0; i < 5; i++) {
        const s = cell * (0.6 + Skin._rand(i) * 0.5), cx = x + (Skin._rand(i + 1) * w + time * 8e-3 * (1 + i % 2)) % (w + s * 4) - s * 2, cy = y + Skin._rand(i + 2) * h;
        ctx.fillStyle = "rgba(255,255,255,.8)";
        for (const [dx, dy, r] of [[0, 0, 1], [1, 0.15, 0.85], [-1, 0.2, 0.7], [0.35, -0.55, 0.8]]) {
          ctx.beginPath();
          ctx.arc(cx + dx * s, cy + dy * s, r * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    drawFood(ctx, cx, cy, cell, puls, time) {
      const r = cell * 0.38 * puls;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = Math.max(2, cell * 0.11);
      ctx.beginPath();
      ctx.moveTo(cx, cy + r * 0.3);
      ctx.lineTo(cx + r * 0.2, cy + r * 1.9);
      ctx.stroke();
      ctx.save();
      ctx.translate(cx, cy - r * 0.2);
      ctx.rotate(time / 900);
      ctx.fillStyle = "#ff6fb1";
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = Math.max(1.5, r * 0.22);
      ctx.beginPath();
      for (let a = 0; a < 15; a += 0.25) ctx.lineTo(Math.cos(a) * a * r / 15, Math.sin(a) * a * r / 15);
      ctx.stroke();
      ctx.strokeStyle = _ToonSkin.#INK;
      ctx.lineWidth = Math.max(2, r * 0.22);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    drawSnake(ctx, pts, cell, dir, time) {
      const T = new Tube(this._rect ?? Skin._around(pts, cell), pts, cell);
      const width = Tube.taper(cell, 0.86, 0.52, 1.4), extra = cell * 0.1;
      T.shadow(ctx, (t) => width(t) + extra * 2, { dx: cell * 0.12, dy: cell * 0.22, blur: cell * 0.1, alpha: 0.22 });
      T.draw(ctx, T.silhouette(width, { extra, color: _ToonSkin.#INK, name: "outline" }));
      const b = T.body(width, [{ c: "#14a06c", s: 1 }, { c: "#34d399", s: 0.8, o: 0.04, b: 3 }, { c: "#a8f7cf", s: 0.38, o: 0.16, b: 5 }]);
      const bx = b.getContext("2d");
      bx.save();
      bx.globalCompositeOperation = "source-atop";
      const n = Math.max(3, Math.round(cell * 0.3));
      for (let i = Math.round(n / 2), k2 = 0; i < T.S.length; i += n, k2++) {
        const p = T.S[i], w2 = width(p.t) / 2;
        bx.fillStyle = k2 % 2 ? "#ffd23d" : "#ff6fb1";
        bx.beginPath();
        bx.arc(p.x, p.y + w2 * 0.08, w2 * 0.36, 0, Math.PI * 2);
        bx.fill();
        bx.fillStyle = "rgba(255,255,255,.7)";
        bx.beginPath();
        bx.arc(p.x - w2 * 0.12, p.y - w2 * 0.06, w2 * 0.1, 0, Math.PI * 2);
        bx.fill();
      }
      T.strokeAlong(bx, width, 0.13, "rgba(255,255,255,.85)", 0.22);
      bx.restore();
      const k = T.S[0], l = cell * 0.74, w = cell * 0.48, I = _ToonSkin.#INK;
      bx.save();
      bx.translate(k.x, k.y);
      bx.rotate(T.angle(dir));
      Tube.headPath(bx, l, w);
      bx.lineWidth = extra * 2;
      bx.strokeStyle = I;
      bx.stroke();
      const hg = bx.createRadialGradient(-w * 0.2, -w * 0.4, 2, l * 0.1, 0, l);
      hg.addColorStop(0, "#c4ffe2");
      hg.addColorStop(0.5, "#34d399");
      hg.addColorStop(1, "#14a06c");
      bx.fillStyle = hg;
      bx.fill();
      for (const s of [-1, 1]) {
        bx.fillStyle = "#fff";
        bx.beginPath();
        bx.ellipse(l * 0.2, s * w * 0.45, w * 0.36, w * 0.32, 0, 0, Math.PI * 2);
        bx.fill();
        bx.lineWidth = Math.max(2, cell * 0.07);
        bx.strokeStyle = I;
        bx.stroke();
        bx.fillStyle = I;
        bx.beginPath();
        bx.arc(l * 0.3, s * w * 0.45, w * 0.18, 0, Math.PI * 2);
        bx.fill();
        bx.fillStyle = "#fff";
        bx.beginPath();
        bx.arc(l * 0.25, s * w * 0.45 - w * 0.08, w * 0.07, 0, Math.PI * 2);
        bx.fill();
        bx.fillStyle = "rgba(255,90,140,.6)";
        bx.beginPath();
        bx.ellipse(-l * 0.12, s * w * 0.8, w * 0.15, w * 0.08, 0, 0, Math.PI * 2);
        bx.fill();
      }
      bx.strokeStyle = I;
      bx.lineWidth = Math.max(2, cell * 0.07);
      bx.lineCap = "round";
      bx.beginPath();
      bx.arc(l * 0.5, 0, w * 0.24, -1.1, 1.1);
      bx.stroke();
      bx.restore();
      T.draw(ctx, b);
    }
  };

  // js/render/skins/GoldSkin.js
  var GoldSkin = class _GoldSkin extends Skin {
    static id = "gold";
    static label = "🥂 Midnight Gold";
    static season = ["12-27", "01-06"];
    // nur in dieser Zeit am Handy wählbar (Monat-Tag)
    /** Welches Jahr feiern wir? Ab Weihnachten schon das nächste. */
    static year(now = /* @__PURE__ */ new Date()) {
      return now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
    }
    drawBoard(ctx, x, y, w, h, cell, time) {
      this._rect = { x, y, w, h };
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.save();
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        g.clip();
        const bg = g.createLinearGradient(0, y, 0, y + h);
        bg.addColorStop(0, "#03041a");
        bg.addColorStop(1, "#170a2e");
        g.fillStyle = bg;
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        g.font = `900 ${Math.min(w / 3.2, h * 0.6)}px system-ui, sans-serif`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = "rgba(255,200,80,.08)";
        g.fillText(String(_GoldSkin.year()), x + w / 2, y + h * 0.6);
        g.restore();
      });
      ctx.save();
      this._roundRect(ctx, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
      ctx.clip();
      const cols = ["#ff4fd8", "#ffd166", "#5ff3ff", "#7dff6a"];
      for (let f = 0; f < 4; f++) {
        const per = 2600 + f * 500, ph = (time + f * 900) % per / per, n = Math.floor((time + f * 900) / per);
        const fx = x + (0.15 + Skin._rand(f * 31 + n) * 0.7) * w, fy = y + (0.12 + Skin._rand(f * 17 + n) * 0.35) * h, r = cell * (1.6 + Skin._rand(f + n) * 1.2) * Math.min(1, ph * 1.6);
        ctx.globalAlpha = Math.max(0, 1 - ph);
        ctx.strokeStyle = cols[f];
        ctx.fillStyle = "#fff";
        ctx.lineWidth = Math.max(1, cell * 0.05);
        for (let k = 0; k < 30; k++) {
          const a = k / 30 * Math.PI * 2, ex = fx + Math.cos(a) * r, ey = fy + Math.sin(a) * r + r * ph * 0.25;
          ctx.beginPath();
          ctx.moveTo(fx + Math.cos(a) * r * 0.25, fy + Math.sin(a) * r * 0.25);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(ex, ey, Math.max(1, cell * 0.05), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      for (let i = 0; i < 70; i++) {
        const cy = y + (Skin._rand(i) * h + time * (0.02 + Skin._rand(i + 1) * 0.03)) % h;
        ctx.save();
        ctx.translate(x + Skin._rand(i + 2) * w, cy);
        ctx.rotate(time / 300 + i);
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = ["#ffd166", "#ff4fd8", "#5ff3ff", "#7dff6a", "#fff"][i % 5];
        ctx.fillRect(-cell * 0.1, -cell * 0.04, cell * 0.2, cell * 0.08);
        ctx.restore();
      }
      ctx.restore();
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.strokeStyle = "#ffd166";
        g.lineWidth = Math.max(2, cell * 0.07);
        g.shadowColor = "#ffd166";
        g.shadowBlur = cell * 0.5;
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        g.stroke();
      }, "frame");
    }
    drawFood(ctx, cx, cy, cell, puls) {
      const s = cell * 0.45 * puls;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.shadowColor = "#ffd166";
      ctx.shadowBlur = cell * 0.5;
      ctx.strokeStyle = "rgba(255,255,255,.9)";
      ctx.lineWidth = Math.max(1.5, s * 0.12);
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, -s * 0.9);
      ctx.lineTo(-s * 0.35, s * 0.1);
      ctx.quadraticCurveTo(0, s * 0.4, s * 0.35, s * 0.1);
      ctx.lineTo(s * 0.5, -s * 0.9);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,210,90,.85)";
      ctx.beginPath();
      ctx.moveTo(-s * 0.45, -s * 0.5);
      ctx.lineTo(-s * 0.35, s * 0.1);
      ctx.quadraticCurveTo(0, s * 0.4, s * 0.35, s * 0.1);
      ctx.lineTo(s * 0.45, -s * 0.5);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, s * 0.3);
      ctx.lineTo(0, s);
      ctx.moveTo(-s * 0.4, s);
      ctx.lineTo(s * 0.4, s);
      ctx.stroke();
      ctx.restore();
    }
    drawSnake(ctx, pts, cell, dir, time) {
      const T = new Tube(this._rect ?? Skin._around(pts, cell), pts, cell);
      const width = Tube.taper(cell, 0.8, 0.36, 1.2);
      T.shadow(ctx, width, { dx: cell * 0.15, dy: cell * 0.3, blur: cell * 0.25, alpha: 0.6 });
      const b = T.body(width, [{ c: "#4a2e02", s: 1 }, { c: "#c48a12", s: 0.84, o: 0.03, b: 4 }, { c: "#ffd659", s: 0.5, o: 0.12, b: 6 }, { c: "#ffffff", s: 0.14, o: 0.22, b: 1.5 }]);
      const bx = b.getContext("2d");
      bx.save();
      bx.globalCompositeOperation = "source-atop";
      for (let i = 0; i < T.S.length * 0.6; i++) {
        const p = T.S[Math.floor(Skin._rand(i + 70) * T.S.length)], w = width(p.t) / 2, gx = p.x + (Skin._rand(i + 1) - 0.5) * w * 1.7, gy = p.y + (Skin._rand(i + 2) - 0.5) * w * 1.7;
        const tw = 0.5 + 0.5 * Math.sin(time / 180 + i * 1.7);
        bx.fillStyle = `rgba(255,255,255,${(0.3 + Skin._rand(i) * 0.7) * tw})`;
        bx.beginPath();
        bx.arc(gx, gy, 0.5 + Skin._rand(i + 3) * 1.3, 0, Math.PI * 2);
        bx.fill();
        if (Skin._rand(i + 5) > 0.94 && tw > 0.8) {
          bx.strokeStyle = "rgba(255,255,255,.9)";
          bx.lineWidth = 1;
          bx.beginPath();
          bx.moveTo(gx - cell * 0.12, gy);
          bx.lineTo(gx + cell * 0.12, gy);
          bx.moveTo(gx, gy - cell * 0.12);
          bx.lineTo(gx, gy + cell * 0.12);
          bx.stroke();
        }
      }
      bx.restore();
      T.head(bx, ["#5a3a04", "#e9b42a", "#fff2b8"], dir, time, { eye: "#ffffff", pupil: "#2a1800", rim: "#3a2502" });
      const k = T.S[0], c = cell * 0.7;
      bx.save();
      bx.translate(k.x, k.y);
      bx.rotate(T.angle(dir));
      bx.translate(-c * 0.25, 0);
      bx.rotate(-Math.PI / 2 - 0.5);
      const hg = bx.createLinearGradient(-c * 0.3, 0, c * 0.3, 0);
      hg.addColorStop(0, "#ff4fd8");
      hg.addColorStop(1, "#8a2be2");
      bx.fillStyle = hg;
      bx.beginPath();
      bx.moveTo(-c * 0.3, 0);
      bx.lineTo(c * 0.3, 0);
      bx.lineTo(0, -c * 0.85);
      bx.fill();
      bx.fillStyle = "#ffd166";
      bx.fillRect(-c * 0.2, -c * 0.28, c * 0.4, c * 0.07);
      bx.fillRect(-c * 0.12, -c * 0.55, c * 0.24, c * 0.07);
      bx.beginPath();
      bx.arc(0, -c * 0.9, c * 0.12, 0, Math.PI * 2);
      bx.fill();
      bx.restore();
      T.bloom(ctx, b, cell * 0.35, 0.4);
      T.draw(ctx, b);
    }
  };

  // js/render/skins/NeonSkin.js
  var NeonSkin = class _NeonSkin extends Skin {
    static id = "neon";
    static label = "💡 Neon";
    static #HUE = 180;
    // Kopf-Farbton (Türkis)
    static #HUE_RANGE = 130;
    // bis zum Schwanz → Pink
    static #FRAME = "0, 240, 255";
    drawBoard(ctx, x, y, w, h, cell, time) {
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.fillStyle = "rgba(120, 160, 255, 0.16)";
        for (let py = y + cell / 2; py < y + h; py += cell) for (let px = x + cell / 2; px < x + w; px += cell) {
          g.beginPath();
          g.arc(px, py, Math.max(1, cell * 0.05), 0, Math.PI * 2);
          g.fill();
        }
      });
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.lineWidth = Math.max(2, cell * 0.08);
        g.strokeStyle = `rgb(${_NeonSkin.#FRAME})`;
        g.shadowColor = `rgb(${_NeonSkin.#FRAME})`;
        g.shadowBlur = cell * 0.7;
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.4);
        g.stroke();
      }, "frame", 0.65 + Math.sin(time / 700) * 0.2);
    }
    drawFood(ctx, cx, cy, cell, puls, time) {
      ctx.save();
      ctx.shadowColor = "#ff3d7f";
      ctx.shadowBlur = cell * 1.1;
      const g = ctx.createRadialGradient(cx - cell * 0.1, cy - cell * 0.1, 0, cx, cy, cell * 0.36 * puls);
      g.addColorStop(0, "#fff6d6");
      g.addColorStop(0.45, "#ff9f1c");
      g.addColorStop(1, "#ff3d7f");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.32 * puls, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(255, 200, 120, 0.7)";
      ctx.lineWidth = Math.max(1, cell * 0.04);
      const dreh = time / 400;
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.48, dreh, dreh + Math.PI * 1.2);
      ctx.stroke();
      ctx.restore();
    }
    drawSnake(ctx, pts, cell, dir) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let i = pts.length - 1; i > 0; i--) {
        const t = i / Math.max(1, pts.length - 1);
        const farbe = `hsl(${_NeonSkin.#HUE + t * _NeonSkin.#HUE_RANGE}, 100%, ${62 - t * 10}%)`;
        ctx.strokeStyle = farbe;
        ctx.shadowColor = farbe;
        ctx.shadowBlur = cell * 0.6;
        ctx.lineWidth = cell * (0.72 - t * 0.22);
        Skin._seg(ctx, pts, i);
      }
      const k = pts[0];
      ctx.fillStyle = "#7ffcff";
      ctx.shadowColor = `rgb(${_NeonSkin.#FRAME})`;
      ctx.shadowBlur = cell;
      ctx.beginPath();
      ctx.arc(k.x, k.y, cell * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      this._eyes(ctx, k.x, k.y, cell * 0.42, dir);
      ctx.restore();
    }
  };

  // js/render/skins/BallSkin.js
  var BallSkin = class extends Skin {
    static id = "kugeln";
    static label = "🧊 3D-Kugeln";
    drawBoard(ctx, x, y, w, h, cell) {
      this._bg(ctx, x, y, w, h, cell, (ctx2) => {
        const g = ctx2.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, "#1a2547");
        g.addColorStop(1, "#0b1020");
        ctx2.fillStyle = g;
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.4);
        ctx2.fill();
        ctx2.strokeStyle = "rgba(255, 255, 255, 0.06)";
        ctx2.lineWidth = 1;
        for (let px = x; px <= x + w; px += cell) {
          ctx2.beginPath();
          ctx2.moveTo(px, y);
          ctx2.lineTo(px, y + h);
          ctx2.stroke();
        }
        for (let py = y; py <= y + h; py += cell) {
          ctx2.beginPath();
          ctx2.moveTo(x, py);
          ctx2.lineTo(x + w, py);
          ctx2.stroke();
        }
        ctx2.strokeStyle = "rgba(160, 200, 255, 0.45)";
        ctx2.lineWidth = Math.max(2, cell * 0.08);
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.4);
        ctx2.stroke();
      });
    }
    #ball(ctx, x, y, r, licht, dunkel) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.beginPath();
      ctx.ellipse(x + r * 0.25, y + r * 0.85, r * 0.95, r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.18, licht);
      g.addColorStop(1, dunkel);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    drawFood(ctx, cx, cy, cell, puls) {
      this.#ball(ctx, cx, cy, cell * 0.36 * puls, "#ff6b6b", "#8b0000");
    }
    drawSnake(ctx, pts, cell, dir) {
      for (let i = pts.length - 1; i > 0; i--) {
        const t = 1 - i / Math.max(1, pts.length - 1);
        this.#ball(
          ctx,
          pts[i].x,
          pts[i].y,
          cell * (0.34 + 0.12 * t),
          `hsl(${110 + t * 40}, 80%, 55%)`,
          `hsl(${120 + t * 40}, 90%, 16%)`
        );
      }
      const k = pts[0];
      this.#ball(ctx, k.x, k.y, cell * 0.46, "#5eead4", "#065f46");
      this._eyes(ctx, k.x, k.y, cell * 0.42, dir, "#022");
    }
  };

  // js/render/skins/CoffeeSkin.js
  var CoffeeSkin = class extends Skin {
    static id = "kaffee";
    static label = "☕ Kaffeebohnen";
    drawBoard(ctx, x, y, w, h, cell) {
      this._bg(ctx, x, y, w, h, cell, (ctx2) => {
        const g = ctx2.createLinearGradient(x, y, x + w, y + h);
        g.addColorStop(0, "#f3e3c7");
        g.addColorStop(1, "#e0c393");
        ctx2.fillStyle = g;
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        ctx2.fill();
        ctx2.save();
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        ctx2.clip();
        ctx2.strokeStyle = "rgba(120, 80, 40, 0.13)";
        ctx2.lineWidth = Math.max(1, cell * 0.06);
        for (let py = y + cell * 0.4, n = 0; py < y + h; py += cell * 0.85, n++) {
          const a = (Skin._rand(n) - 0.5) * cell * 0.5;
          ctx2.beginPath();
          ctx2.moveTo(x - 6, py);
          ctx2.bezierCurveTo(x + w * 0.3, py + a, x + w * 0.65, py - a, x + w + 6, py + a * 0.4);
          ctx2.stroke();
        }
        ctx2.restore();
        ctx2.strokeStyle = "#7b4a24";
        ctx2.lineWidth = Math.max(3, cell * 0.12);
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.35);
        ctx2.stroke();
      });
    }
    drawFood(ctx, cx, cy, cell, puls) {
      const s = cell * 0.5 * puls;
      ctx.fillStyle = "rgba(80, 40, 10, 0.25)";
      ctx.fillRect(cx - s / 2 + 3, cy - s / 2 + 4, s, s);
      const g = ctx.createLinearGradient(cx - s / 2, cy - s / 2, cx + s / 2, cy + s / 2);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(1, "#e6ddd0");
      ctx.fillStyle = g;
      ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
      ctx.strokeStyle = "#cfc2ae";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - s / 2, cy - s / 2, s, s);
    }
    drawSnake(ctx, pts, cell, dir) {
      const n = Math.max(1, pts.length - 1);
      for (let i = pts.length - 1; i > 0; i--) {
        const p = pts[i], vor = pts.ecke?.[i - 1] ?? pts[i - 1], t = i / n;
        const lx = cell * (0.42 - 0.08 * t), ly = cell * (0.29 - 0.06 * t);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Skin._angle(p, vor) + (i % 2 ? 0.12 : -0.12));
        ctx.fillStyle = "rgba(60, 30, 10, 0.22)";
        ctx.beginPath();
        ctx.ellipse(cell * 0.05, cell * 0.08, lx, ly, 0, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createLinearGradient(0, -ly, 0, ly);
        g.addColorStop(0, "#9a5a2a");
        g.addColorStop(0.45, "#6b3818");
        g.addColorStop(1, "#3e1d0b");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(0, 0, lx, ly, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(40, 18, 6, 0.6)";
        ctx.lineWidth = Math.max(1, cell * 0.025);
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 220, 180, 0.28)";
        ctx.beginPath();
        ctx.ellipse(-lx * 0.25, -ly * 0.45, lx * 0.45, ly * 0.2, -0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#2a1206";
        ctx.lineWidth = Math.max(1, cell * 0.035);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-lx * 0.8, ly * 0.05);
        ctx.bezierCurveTo(-lx * 0.3, -ly * 0.35, lx * 0.3, ly * 0.35, lx * 0.8, -ly * 0.05);
        ctx.stroke();
        ctx.restore();
      }
      const k = pts[0], r = cell * 0.44;
      ctx.fillStyle = "rgba(60, 30, 10, 0.3)";
      ctx.beginPath();
      ctx.arc(k.x + 3, k.y + 4, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#d8cbb5";
      ctx.lineWidth = 2;
      const hw = Skin._headAngle(pts, cell, dir), hx = k.x - Math.cos(hw) * r * 1.05, hy = k.y - Math.sin(hw) * r * 1.05;
      ctx.beginPath();
      ctx.ellipse(hx, hy, r * 0.3, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(k.x, k.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      const cr = ctx.createRadialGradient(k.x - 3, k.y - 3, 1, k.x, k.y, r * 0.78);
      cr.addColorStop(0, "#e6b479");
      cr.addColorStop(1, "#7b4520");
      ctx.fillStyle = cr;
      ctx.beginPath();
      ctx.arc(k.x, k.y, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255, 245, 230, 0.85)";
      const s = r * 0.22, hxz = k.x - dir.x * r * 0.25, hyz = k.y - dir.y * r * 0.25;
      ctx.beginPath();
      ctx.arc(hxz - s * 0.5, hyz - s * 0.2, s * 0.55, 0, Math.PI * 2);
      ctx.arc(hxz + s * 0.5, hyz - s * 0.2, s * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(hxz - s, hyz);
      ctx.lineTo(hxz, hyz + s * 1.1);
      ctx.lineTo(hxz + s, hyz);
      ctx.fill();
      this._eyes(ctx, k.x + dir.x * r * 0.15, k.y + dir.y * r * 0.15, r * 0.6, dir, "#2b1408");
    }
  };

  // js/render/skins/PythonSkin.js
  var PythonSkin = class extends Skin {
    static id = "python";
    static label = "🐍 Echte Python";
    drawBoard(ctx, x, y, w, h, cell) {
      this._bg(ctx, x, y, w, h, cell, (ctx2) => {
        const g = ctx2.createRadialGradient(x + w / 2, y + h / 2, cell, x + w / 2, y + h / 2, Math.max(w, h) * 0.7);
        g.addColorStop(0, "#3f6b2a");
        g.addColorStop(1, "#1f3a15");
        ctx2.fillStyle = g;
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.3);
        ctx2.fill();
        ctx2.lineWidth = Math.max(1, cell * 0.05);
        const anzahl = Math.floor(w * h / (cell * cell) * 1.4);
        for (let i = 0; i < anzahl; i++) {
          const gx = x + Skin._rand(i) * w, gy = y + Skin._rand(i + 999) * h;
          ctx2.strokeStyle = `rgba(${130 + Skin._rand(i + 5) * 60}, ${175 + Skin._rand(i + 7) * 50}, 80, 0.28)`;
          ctx2.beginPath();
          ctx2.moveTo(gx, gy);
          ctx2.lineTo(gx + cell * 0.1, gy - cell * 0.28);
          ctx2.stroke();
        }
        ctx2.strokeStyle = "#5b3a1a";
        ctx2.lineWidth = Math.max(3, cell * 0.14);
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.3);
        ctx2.stroke();
      });
    }
    drawFood(ctx, cx, cy, cell, puls) {
      ctx.font = `${cell * 0.8 * puls}px "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🍎", cx, cy + cell * 0.04);
    }
    drawSnake(ctx, pts, cell, dir, time = 0) {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      const n = Math.max(1, pts.length - 1);
      for (let i = pts.length - 1; i > 0; i--) {
        const t = i / n, dicke = cell * (0.82 - 0.5 * t);
        ctx.lineWidth = dicke;
        ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
        Skin._seg(ctx, pts, i, 3, 4);
        ctx.strokeStyle = "#7a8b2c";
        Skin._seg(ctx, pts, i);
        ctx.lineWidth = dicke * 0.28;
        ctx.strokeStyle = "#c9c27a";
        Skin._seg(ctx, pts, i);
      }
      for (let i = 1; i < pts.length; i += 2) {
        const t = i / n, p = pts[i];
        ctx.fillStyle = "#4a2e12";
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, cell * (0.3 - 0.16 * t), cell * (0.18 - 0.08 * t), i, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#8b5a2b";
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, cell * (0.17 - 0.09 * t), cell * (0.09 - 0.04 * t), i, 0, Math.PI * 2);
        ctx.fill();
      }
      const k = pts[0];
      ctx.translate(k.x, k.y);
      ctx.rotate(Skin._headAngle(pts, cell, dir) - Math.PI / 2);
      ctx.scale(0.78, 0.78);
      if (Math.sin(time / 160) > 0.2) {
        ctx.strokeStyle = "#c0262d";
        ctx.lineWidth = Math.max(1.5, cell * 0.07);
        ctx.beginPath();
        ctx.moveTo(0, cell * 0.5);
        ctx.lineTo(0, cell * 0.85);
        ctx.lineTo(-cell * 0.14, cell * 1);
        ctx.moveTo(0, cell * 0.85);
        ctx.lineTo(cell * 0.14, cell * 1);
        ctx.stroke();
      }
      ctx.fillStyle = "#6b7a24";
      ctx.beginPath();
      ctx.moveTo(0, cell * 0.62);
      ctx.quadraticCurveTo(cell * 0.62, cell * 0.1, cell * 0.3, -cell * 0.45);
      ctx.lineTo(-cell * 0.3, -cell * 0.45);
      ctx.quadraticCurveTo(-cell * 0.62, cell * 0.1, 0, cell * 0.62);
      ctx.fill();
      ctx.fillStyle = "#4a2e12";
      ctx.beginPath();
      ctx.ellipse(0, -cell * 0.05, cell * 0.12, cell * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const s of [-1, 1]) {
        ctx.fillStyle = "#f2d24b";
        ctx.beginPath();
        ctx.arc(s * cell * 0.26, cell * 0.15, cell * 0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#111";
        ctx.fillRect(s * cell * 0.26 - cell * 0.03, cell * 0.04, cell * 0.06, cell * 0.22);
      }
      ctx.restore();
    }
  };

  // js/render/skins/TrainSkin.js
  var TrainSkin = class _TrainSkin extends Skin {
    static id = "zug";
    static label = "🚂 Zug";
    static #FARBEN = ["#e63946", "#f4a261", "#2a9d8f", "#457b9d", "#ffb703"];
    drawBoard(ctx, x, y, w, h, cell) {
      this._bg(ctx, x, y, w, h, cell, (ctx2) => {
        ctx2.fillStyle = "#2d3b2a";
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.3);
        ctx2.fill();
        ctx2.strokeStyle = "rgba(0, 0, 0, 0.22)";
        ctx2.lineWidth = 1;
        for (let px = x; px <= x + w; px += cell) {
          ctx2.beginPath();
          ctx2.moveTo(px, y);
          ctx2.lineTo(px, y + h);
          ctx2.stroke();
        }
        for (let py = y; py <= y + h; py += cell) {
          ctx2.beginPath();
          ctx2.moveTo(x, py);
          ctx2.lineTo(x + w, py);
          ctx2.stroke();
        }
        ctx2.strokeStyle = "#8d99ae";
        ctx2.lineWidth = Math.max(3, cell * 0.12);
        this._roundRect(ctx2, x - 6, y - 6, w + 12, h + 12, cell * 0.3);
        ctx2.stroke();
      });
    }
    drawFood(ctx, cx, cy, cell, puls) {
      ctx.font = `${cell * 0.8 * puls}px "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🧍", cx, cy + cell * 0.04);
    }
    drawSnake(ctx, pts, cell, dir, time = 0) {
      ctx.strokeStyle = "#6b4a2b";
      ctx.lineWidth = Math.max(2, cell * 0.12);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
        for (let k2 = 0; k2 < 1; k2 += 0.34) {
          const sx = a.x + dx * k2, sy = a.y + dy * k2;
          ctx.beginPath();
          ctx.moveTo(sx - dy / l * cell * 0.45, sy + dx / l * cell * 0.45);
          ctx.lineTo(sx + dy / l * cell * 0.45, sy - dx / l * cell * 0.45);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = "#b9c0c9";
      ctx.lineWidth = Math.max(1.5, cell * 0.07);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        pts.forEach((p, i) => {
          const n = pts[Math.min(i + 1, pts.length - 1)], v = pts[Math.max(i - 1, 0)];
          const dx = n.x - v.x, dy = n.y - v.y, l = Math.hypot(dx, dy) || 1;
          ctx[i ? "lineTo" : "moveTo"](p.x - dy / l * cell * 0.27 * s, p.y + dx / l * cell * 0.27 * s);
        });
        ctx.stroke();
      }
      const g = cell * 0.84;
      for (let i = pts.length - 1; i > 0; i--) {
        const p = pts[i];
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(Skin._angle(p, pts[i - 1]));
        ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
        ctx.fillRect(-g / 2 + 3, -g / 2 + 4, g, g);
        ctx.fillStyle = _TrainSkin.#FARBEN[i % _TrainSkin.#FARBEN.length];
        ctx.fillRect(-g / 2, -g / 2, g, g);
        ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
        ctx.fillRect(-g * 0.3, -g * 0.3, g * 0.6, g * 0.22);
        ctx.fillRect(-g * 0.3, g * 0.08, g * 0.6, g * 0.22);
        ctx.restore();
      }
      const k = pts[0];
      ctx.save();
      ctx.translate(k.x, k.y);
      ctx.rotate(Math.atan2(dir.y, dir.x));
      ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
      ctx.fillRect(-cell * 0.55 + 3, -cell * 0.48 + 4, cell * 1.1, cell * 0.96);
      ctx.fillStyle = "#1d3557";
      ctx.fillRect(-cell * 0.55, -cell * 0.48, cell * 1.1, cell * 0.96);
      ctx.fillStyle = "#e63946";
      ctx.fillRect(cell * 0.42, -cell * 0.48, cell * 0.14, cell * 0.96);
      ctx.fillStyle = "#222";
      ctx.beginPath();
      ctx.arc(cell * 0.12, 0, cell * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.arc(cell * 0.5, 0, cell * 0.11, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      for (let i = 0; i < 4; i++) {
        const auf = (time / 600 + i / 4) % 1;
        ctx.fillStyle = `rgba(235, 235, 245, ${0.55 * (1 - auf)})`;
        ctx.beginPath();
        ctx.arc(k.x + dir.x * cell * 0.12 - dir.y * auf * cell * 0.3, k.y + dir.y * cell * 0.12 - auf * cell * 1.1, cell * (0.18 + auf * 0.25), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  // js/render/skins/RetroSkin.js
  var RetroSkin = class _RetroSkin extends Skin {
    static id = "retro";
    static label = "👾 Retro-Handy";
    static #DUNKEL = "#0f380f";
    drawBoard(ctx, x, y, w, h, cell) {
      this._bg(ctx, x, y, w, h, cell, (ctx2) => {
        ctx2.fillStyle = "#9bbc0f";
        ctx2.fillRect(x - 6, y - 6, w + 12, h + 12);
        ctx2.fillStyle = "rgba(15, 56, 15, 0.07)";
        for (let px = x; px < x + w; px += cell) for (let py = y; py < y + h; py += cell) ctx2.fillRect(px + 2, py + 2, cell - 4, cell - 4);
        ctx2.strokeStyle = _RetroSkin.#DUNKEL;
        ctx2.lineWidth = Math.max(3, cell * 0.16);
        ctx2.strokeRect(x - 6, y - 6, w + 12, h + 12);
      });
    }
    drawFood(ctx, cx, cy, cell) {
      const s = cell * 0.17;
      ctx.fillStyle = _RetroSkin.#DUNKEL;
      ctx.fillRect(cx - s, cy - s * 3, s * 2, s * 1.4);
      ctx.fillRect(cx - s, cy + s * 1.6, s * 2, s * 1.4);
      ctx.fillRect(cx - s * 3, cy - s, s * 1.4, s * 2);
      ctx.fillRect(cx + s * 1.6, cy - s, s * 1.4, s * 2);
    }
    drawSnake(ctx, pts, cell, dir) {
      ctx.fillStyle = _RetroSkin.#DUNKEL;
      const g = cell * 0.82;
      for (let i = pts.length - 1; i >= 0; i--) ctx.fillRect(pts[i].x - g / 2, pts[i].y - g / 2, g, g);
      const k = pts[0], quer = { x: -dir.y, y: dir.x }, a = cell * 0.13;
      ctx.fillStyle = "#9bbc0f";
      for (const s of [-1, 1]) ctx.fillRect(k.x + dir.x * cell * 0.15 + quer.x * s * cell * 0.2 - a / 2, k.y + dir.y * cell * 0.15 + quer.y * s * cell * 0.2 - a / 2, a, a);
    }
  };

  // js/render/skins/RainbowSkin.js
  var RainbowSkin = class extends Skin {
    static id = "regenbogen";
    static label = "🌈 Regenbogen";
    drawBoard(ctx, x, y, w, h, cell, time) {
      this._rect = { x, y, w, h };
      this._bg(ctx, x, y, w, h, cell, (g) => {
        g.save();
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.4);
        g.clip();
        const bg = g.createRadialGradient(x + w / 2, y + h / 2, cell, x + w / 2, y + h / 2, Math.max(w, h) * 0.75);
        bg.addColorStop(0, "#1b1436");
        bg.addColorStop(1, "#06040f");
        g.fillStyle = bg;
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        for (let py = y + cell / 2, j = 0; py < y + h; py += cell, j++) for (let px = x + cell / 2, i = 0; px < x + w; px += cell, i++) {
          g.fillStyle = `hsla(${(i * 11 + j * 7) % 360}, 90%, 70%, 0.13)`;
          g.beginPath();
          g.arc(px, py, Math.max(1, cell * 0.05), 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      });
      this._bg(ctx, x, y, w, h, cell, (g) => {
        const lg = g.createConicGradient(0, x + w / 2, y + h / 2);
        [0, 60, 120, 180, 240, 300, 360].forEach((hh, i) => lg.addColorStop(i / 6, `hsl(${hh}, 100%, 62%)`));
        g.strokeStyle = lg;
        g.lineWidth = Math.max(2, cell * 0.08);
        this._roundRect(g, x - 6, y - 6, w + 12, h + 12, cell * 0.4);
        g.stroke();
      }, "frame", 0.65 + Math.sin(time / 700) * 0.2);
    }
    drawFood(ctx, cx, cy, cell, puls, time) {
      const r = cell * 0.33 * puls, hh = time / 8 % 360;
      const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, 1, cx, cy, r);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.45, `hsl(${hh}, 100%, 65%)`);
      g.addColorStop(1, `hsl(${(hh + 90) % 360}, 100%, 45%)`);
      ctx.save();
      ctx.shadowColor = `hsl(${hh}, 100%, 60%)`;
      ctx.shadowBlur = cell;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    drawSnake(ctx, pts, cell, dir, time) {
      const T = new Tube(this._rect ?? Skin._around(pts, cell), pts, cell);
      const width = Tube.taper(cell, 0.8, 0.36, 1.3);
      const hue = (t) => (t * 300 - time / 6) % 360;
      const b = T.body(width, [
        { c: (t) => `hsl(${hue(t)},80%,18%)`, s: 1 },
        { c: (t) => `hsl(${hue(t)},100%,52%)`, s: 0.84, o: 0.04, b: 4 },
        { c: (t) => `hsl(${hue(t)},100%,76%)`, s: 0.46, o: 0.14, b: 6 },
        { c: "rgba(255,255,255,.95)", s: 0.13, o: 0.23, b: 1.5 }
      ]);
      const bx = b.getContext("2d");
      const kh = hue(0);
      T.head(
        bx,
        [`hsl(${kh},80%,22%)`, `hsl(${kh},100%,55%)`, `hsl(${kh},100%,85%)`],
        dir,
        time,
        { eye: "#ffffff", pupil: "#14002a", glow: `hsl(${kh},100%,70%)`, rim: "#100020" }
      );
      T.bloom(ctx, b, cell * 0.55, 0.9);
      T.draw(ctx, b);
      const s = pts[pts.length - 1];
      ctx.save();
      for (let k = 0; k < 5; k++) {
        const a = time / 300 + k * 1.3, rr = cell * (0.35 + 0.25 * Math.sin(time / 200 + k));
        ctx.fillStyle = `hsl(${(k * 72 + time / 5) % 360}, 100%, 70%)`;
        ctx.beginPath();
        ctx.arc(s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr, Math.max(1.5, cell * 0.06), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  };

  // js/render/skins/SkinCatalog.js
  var SkinCatalog = class _SkinCatalog {
    // Saison-Looks zuerst (stehen in ihrer Zeit ganz vorne), dann die 3D-Editionen, dann die Klassiker
    static KINDS = [
      GoldSkin,
      ViperSkin,
      RainbowSkin,
      GlassSkin,
      LavaSkin,
      GalaxySkin,
      ToonSkin,
      NeonSkin,
      BallSkin,
      CoffeeSkin,
      PythonSkin,
      TrainSkin,
      RetroSkin
    ];
    static DEFAULT = ViperSkin.id;
    /** Looks, die man gerade wählen kann (Saison-Looks nur in ihrer Zeit). */
    static available(now = /* @__PURE__ */ new Date()) {
      return _SkinCatalog.KINDS.filter((K) => Skin.inSeason(K, now));
    }
    static #instanzen = /* @__PURE__ */ new Map();
    static ids() {
      return _SkinCatalog.KINDS.map((K) => K.id);
    }
    static has(id) {
      return _SkinCatalog.ids().includes(id);
    }
    /** Passender Look – oder ⚡ Neon Viper (Standard). */
    static get(id) {
      if (!_SkinCatalog.has(id)) id = _SkinCatalog.DEFAULT;
      if (!_SkinCatalog.#instanzen.has(id)) {
        const K = _SkinCatalog.KINDS.find((k) => k.id === id);
        _SkinCatalog.#instanzen.set(id, new K());
      }
      return _SkinCatalog.#instanzen.get(id);
    }
  };

  // js/render/HandHint.js
  // 3D-Hand, die zeigt, was man tun kann. Vorab in 3D gerechnet (12 Bilder), hier nur noch abgespielt → kostet fast nichts.
  var HandHint = class _HandHint {
    static #SPITZE = [[0.396,0.104],[0.433,0.133],[0.465,0.175],[0.494,0.229],[0.519,0.287],[0.333,0.283],[0.394,0.287],[0.456,0.287],[0.519,0.287],[0.581,0.287],[0.642,0.283],[0.702,0.283]];
    // wo die Fingerspitze in jedem Bild liegt (0 … 1)
    static #bild = (() => {
      const b = new Image();
      b.src = "data:image/webp;base64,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";
      return b;
    })();
    /** Hand mit der Fingerspitze genau auf (x, y). druck 0 … 1 = Finger senkt sich, dreh -1 … 1 = Hand dreht mit. */
    static draw(ctx, x, y, size, { druck = 1, dreh = 0, alpha = 1 } = {}) {
      const b = _HandHint.#bild;
      ctx.save();
      ctx.globalAlpha *= alpha;
      if (!b.complete || !b.naturalWidth) {
        ctx.font = `${size * 0.6}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText("👆", x, y);
        ctx.restore();
        return;
      }
      const n = druck < 1 ? Math.round(Math.max(0, druck) * 4) : 5 + Math.round((Math.max(-1, Math.min(1, dreh)) + 1) * 3);
      const [sx, sy] = _HandHint.#SPITZE[n], g = b.naturalWidth / 4;
      const hoch = (1 - druck) * size * 0.12;
      ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
      ctx.shadowBlur = size * 0.06;
      ctx.shadowOffsetY = size * 0.05 + hoch;
      ctx.drawImage(b, n % 4 * g, Math.floor(n / 4) * g, g, g, x - sx * size, y - sy * size - hoch, size, size);
      ctx.restore();
    }
    static #ring(ctx, x, y, r, a, farbe) {
      ctx.save();
      ctx.globalAlpha *= Math.max(0, a);
      ctx.strokeStyle = farbe;
      ctx.lineWidth = Math.max(2, r * 0.12);
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    static #spur(ctx, x0, y0, x1, y1, breit, farbe, a) {
      if (Math.hypot(x1 - x0, y1 - y0) < 2) return;
      ctx.save();
      ctx.globalAlpha *= a;
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(1, farbe);
      ctx.strokeStyle = g;
      ctx.lineWidth = breit;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.restore();
    }
    static #weich(t) {
      t = Math.max(0, Math.min(1, t));
      return t * t * (3 - 2 * t);
    }
    /** Schleife: (optional) 1× tippen, dann wischen nach rechts, oben, links, unten. (x, y) = Mitte der Bewegung. */
    static show(ctx, x, y, size, time, { tippen = true, farbe = "#00f0ff" } = {}) {
      const W = _HandHint.#weich, weg = size * 0.36, TIPP = tippen ? 1300 : 0, WISCH = 950;
      const t = time % (TIPP + WISCH * 4);
      if (t < TIPP) {
        const druck = W((t - 200) / 220) - W((t - 650) / 220);
        for (const v of [420, 560]) {
          const k = (t - v) / 700;
          if (k > 0 && k < 1) _HandHint.#ring(ctx, x, y, size * (0.06 + 0.3 * k), 1 - k, farbe);
        }
        _HandHint.draw(ctx, x, y, size, { druck: Math.min(0.99, druck) });
        return;
      }
      const i = Math.floor((t - TIPP) / WISCH), k = (t - TIPP) % WISCH / WISCH;
      const [vx, vy] = [[1, 0], [0, -1], [-1, 0], [0, 1]][i];
      const s = W((k - 0.12) / 0.55), druck = W(k / 0.12) - W((k - 0.75) / 0.2);
      const x0 = x - vx * weg / 2, y0 = y - vy * weg / 2, x1 = x0 + vx * weg * s, y1 = y0 + vy * weg * s;
      _HandHint.#spur(ctx, x0, y0, x1, y1, size * 0.09, farbe, Math.max(0, druck));
      _HandHint.draw(ctx, x1, y1, size, { druck: druck > 0.97 ? 1 : druck, dreh: vx * Math.sin(s * Math.PI) * 0.8 });
    }
    /** Hand + zwei Zeilen Text untereinander, mittig um (cx, cy). h = Gesamthöhe. */
    static panel(ctx, cx, cy, w, h, time, titel, unter, { farbe = "#00f0ff", schrift = "system-ui, sans-serif" } = {}) {
      const size = Math.min(h * 0.8, w * 0.8);
      const zeile = (text, y, px, gewicht, f) => {
        ctx.font = `${gewicht} ${px}px ${schrift}`;
        ctx.fillStyle = f;
        ctx.fillText(text, cx, y, w);
      };
      ctx.save();
      ctx.shadowBlur = 0;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      _HandHint.show(ctx, cx, cy - h * 0.36, size, time, { farbe });
      if (titel) zeile(titel, cy + h * 0.31, h * 0.115, 900, "#ffffff");
      if (unter) zeile(unter, cy + h * 0.44, h * 0.08, 600, "rgba(200, 215, 255, 0.85)");
      ctx.restore();
    }
  };

  // js/render/Renderer.js
  var THEME = {
    bgInner: "#11163a",
    // Hintergrund Mitte
    bgOuter: "#04050c",
    // Hintergrund Rand
    grid: "rgba(120, 160, 255, 0.16)",
    frame: "0, 240, 255",
    // Neon-Rahmen (als RGB, weil die Helligkeit "atmet")
    snakeHue: 180,
    // Kopf-Farbton (180 = Türkis)
    snakeHueRange: 130,
    // bis zum Schwanz +130 → Pink
    head: "#7ffcff",
    food: "#ff9f1c",
    foodGlow: "#ff3d7f",
    gold: "#ffc800",
    // Gold-Produkt
    portal: "#7ffcff",
    // 🌀 Portal-Rahmen
    text: "#e8f6ff",
    textDim: "rgba(180, 200, 255, 0.6)",
    danger: "#ff3d7f",
    font: 'system-ui, "Segoe UI", sans-serif'
  };
  var Renderer = class _Renderer {
    #canvas;
    #ctx;
    // der "Pinsel" des Canvas
    #width = 0;
    // Größe in CSS-Pixeln
    #height = 0;
    #hudHeight = 0;
    // Platz über dem Spielfeld für Punkte & Zeit
    #originX = 0;
    // wo das Spielfeld links oben anfängt
    #originY = 0;
    #flash = 0;
    // rotes Aufblitzen nach einem Crash (1 → 0)
    #shake = 0;
    // Wackeln nach einem Crash
    #particles = [];
    // Funken beim Fressen
    #lastTime = 0;
    #qrImages = {};
    // QR-Codes als Bild (unsichtbare Leinwände): 1 = Spieler 1, 2 = ⚔️ Spieler 2
    #popups = [];
    // schwebende Texte wie "+10"
    #stars = [];
    // Sterne im Hintergrund
    #frameMs = 16.7;
    // gemessene Zeit pro Bild (geglättet) – für die automatische Qualität
    #slowSince = 0;
    // seit wann ruckelt es?
    #fastSince = 0;
    // seit wann läuft es flüssig?
    constructor(canvas) {
      this.#canvas = canvas;
      this.#ctx = canvas.getContext("2d");
      for (let i = 0; i < 90; i++) {
        this.#stars.push({
          x: Math.random(),
          y: Math.random(),
          r: 0.4 + Math.random() * 1.4,
          speed: 2e-3 + Math.random() * 6e-3,
          phase: Math.random() * 6.3
        });
      }
    }
    /**
     * Auflösung, in der gemalt wird:
     *   'uhd'  = immer 3840 × 2160 (hochkant 2160 × 3840) – für große Displays, gestochen scharf auf 4K,
     *            auch wenn Windows skaliert (z. B. 150 %) oder der Bildschirm kleiner ist
     *   'fhd'  = immer 1920 × 1080 (hochkant 1080 × 1920) – schont schwache PCs
     *   'auto' = so scharf wie der Bildschirm (devicePixelRatio)
     * Einstellen: index.html?aufloesung=fhd
     * Alles wird relativ zur Bildschirmgröße gemalt → passt von Laptop bis Ultra-HD-Wand, quer und hochkant.
     */
    static #aufloesung = "auto";
    static setResolution(wert) {
      const w = String(wert).toLowerCase();
      _Renderer.#aufloesung = ["fhd", "uhd"].includes(w) ? w : "auto";
    }
    static get resolution() {
      return _Renderer.#aufloesung;
    }
    /** Pixel pro CSS-Pixel für die gewählte Auflösung (lange Seite = 3840 bzw. 1920). */
    static #scale(w, h) {
      const lang = Math.max(w, h) || 1;
      if (_Renderer.#aufloesung === "uhd") return 3840 / lang;
      if (_Renderer.#aufloesung === "fhd") return 1920 / lang;
      return HANDY ? Math.min(2.5, window.devicePixelRatio || 1) : window.devicePixelRatio || 1;
    }
    /**
     * Flüssig vor scharf: Schafft der PC die gewählte Auflösung nicht (unter ~45 Bilder/s), malt der Renderer
     * automatisch etwas gröber (Stufen: 100 % → 75 % → 50 % der Pixel pro Seite, nie unter Full HD-Schärfe pro CSS-Pixel 1:1 … 0,5).
     * So bewegt sich die Schlange auf jedem PC weich – auf einem starken PC bleibt es bei vollem Ultra HD.
     */
    static #STUFEN = [1, 0.75, 0.5];
    #stufe = 0;
    // Index in #STUFEN
    #ruheBis = 0;
    // nach einer Änderung kurz nicht messen (Umbau der Zwischenspeicher)
    #fenster = null;
    // Ruckel-Zähler der letzten 2 s
    #ruckelFrei = 0;
    // wie viele 2-s-Fenster hintereinander ohne Ruckeln
    /** Pixel pro CSS-Pixel, die gerade wirklich benutzt werden (gewählte Auflösung × automatische Stufe). */
    #dpr() {
      const ziel = _Renderer.#scale(window.innerWidth, window.innerHeight);
      return Math.max(0.5, ziel * _Renderer.#STUFEN[this.#stufe]);
    }
    /** Canvas an die Bildschirmgröße anpassen – in der gewählten Auflösung (für große Displays: Ultra HD). */
    resize() {
      const dpr = this.#dpr();
      this.#ruheBis = Uhr.now() + 600;
      Skin.pixelScale = dpr;
      Tube.pixelScale = dpr;
      console.info(`🖥️ Auflösung: ${Math.round(window.innerWidth * dpr)} × ${Math.round(window.innerHeight * dpr)} (${_Renderer.#aufloesung}${this.#stufe ? `, automatisch ${_Renderer.#STUFEN[this.#stufe] * 100} % für flüssige Bewegung` : ""})`);
      this.#width = window.innerWidth;
      this.#height = window.innerHeight;
      this.#canvas.width = Math.round(this.#width * dpr);
      this.#canvas.height = Math.round(this.#height * dpr);
      this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.#hudHeight = HANDY ? 52 : Math.min(this.#width, this.#height) * 0.08;
    }
    /** Wie viel Platz hat das Spielfeld? (Rand rundherum + Platz für die Anzeige oben) */
    availableSize() {
      if (HANDY) return { width: this.#width - 16, height: this.#height - this.#hudHeight - 20 };
      const rand = Math.min(this.#width, this.#height) * 0.04;
      return { width: this.#width - rand * 2, height: this.#height - rand * 2 - this.#hudHeight * 2 };
    }
    /** QR-Code aus einer Adresse malen (direkt im Browser, auf eine unsichtbare Leinwand). slot 2 = ⚔️ Spieler 2 */
    setQrText(text, slot = 1) {
      const leinwand = document.createElement("canvas");
      try {
        drawQr(leinwand, text, 512, { margin: 1 });
        this.#qrImages[slot] = leinwand;
      } catch (err) {
        console.error("QR-Code ging nicht:", err);
        this.#qrImages[slot] = null;
      }
    }
    /** Schwebender Text über einem Feld, z. B. "+10" beim Fressen. */
    popup(pos, board, text) {
      const cell = board.cellSize;
      this.#popups.push({
        x: this.#originX + pos.x * cell + cell / 2,
        y: this.#originY + pos.y * cell,
        text,
        life: 1,
        size: Math.max(14, cell * 0.7)
      });
    }
    /** Die Schlange zerfällt in Funken (Game Over durch Kollision). */
    explode(snake, board) {
      const cell = board.cellSize;
      const segs = snake.getSegments();
      segs.forEach((seg, i) => {
        const t = i / Math.max(1, segs.length - 1);
        for (let k = 0; k < 7; k++) {
          const winkel = Math.random() * Math.PI * 2;
          const tempo = cell * (1 + Math.random() * 4);
          this.#particles.push({
            x: this.#originX + seg.x * cell + cell / 2,
            y: this.#originY + seg.y * cell + cell / 2,
            vx: Math.cos(winkel) * tempo,
            vy: Math.sin(winkel) * tempo,
            life: 1.3,
            size: cell * (0.08 + Math.random() * 0.12),
            hue: THEME.snakeHue + t * THEME.snakeHueRange
          });
        }
      });
    }
    crash() {
      this.#flash = 1;
      this.#shake = 1;
    }
    /** Funkenregen an einem Feld (beim Fressen). */
    burst(pos, board) {
      const cell = board.cellSize;
      const cx = this.#originX + pos.x * cell + cell / 2;
      const cy = this.#originY + pos.y * cell + cell / 2;
      for (let i = 0; i < 26; i++) {
        const winkel = Math.random() * Math.PI * 2;
        const tempo = cell * (2 + Math.random() * 5);
        this.#particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(winkel) * tempo,
          vy: Math.sin(winkel) * tempo,
          life: 1,
          size: cell * (0.06 + Math.random() * 0.1),
          hue: 20 + Math.random() * 320
        });
      }
    }
    /**
     * Ein ganzes Bild malen (ca. 60× pro Sekunde).
     * scene = { board, racers: [{ snake, skin, alpha, opacity, turbo, tag }], boardSkin (null = ⚔️ neutral),
     *           food, extra, rocks, pendingRocks, mode, effects, duo, score, name, seconds, hud, overlay, time }
     */
    draw(scene) {
      const { board, time } = scene;
      const ctx = this.#ctx;
      const dt = Math.min((time - this.#lastTime) / 1e3, 0.05);
      this.#adaptQuality(time, time - this.#lastTime);
      this.#lastTime = time;
      const cell = board.cellSize;
      this.#originX = Math.floor((this.#width - board.cols * cell) / 2);
      this.#originY = HANDY ? Math.floor(this.#hudHeight + 8 + (this.#height - this.#hudHeight - 20 - board.rows * cell) / 2) : Math.floor((this.#height - board.rows * cell) / 2 + this.#hudHeight * 0.5);
      ctx.save();
      if (this.#shake > 0) {
        const s = this.#shake * 12;
        ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
        this.#shake = this.#shake < 0.02 ? 0 : this.#shake * 0.88;
      }
      const skin = SkinCatalog.get(scene.boardSkin ?? "neon");
      this.#drawBackground(time);
      if (scene.boardSkin) skin.drawBoard(ctx, this.#originX, this.#originY, board.cols * cell, board.rows * cell, cell, time);
      else this.#drawNeutralBoard(board, time);
      const portal = scene.mode?.isPortal?.() ?? false;
      if (portal) this.#drawPortalFrame(board, time);
      (scene.rocks ?? []).forEach((r, i) => (
        // 🪨 Steine (Aussehen je Look)
        skin.drawRock(ctx, this.#originX + r.x * cell + cell / 2, this.#originY + r.y * cell + cell / 2, cell, i + r.x * 7 + r.y * 13)
      ));
      (scene.pendingRocks ?? []).forEach((r) => this.#drawRockWarning(r, cell, time));
      this.#drawFood(scene.food, cell, time, skin);
      if (scene.extra) this.#drawFood(scene.extra, cell, time, skin);
      for (const r of scene.racers ?? []) {
        ctx.globalAlpha = r.opacity ?? 1;
        if (r.turbo) this.#drawTurboTrail(r, cell, time, board);
        this.#drawSnake(r.snake, cell, r.alpha ?? 1, SkinCatalog.get(r.skin), time, board, portal, r.halo);
        ctx.globalAlpha = 1;
        if (r.tag) this.#drawTag(r, cell, board);
      }
      this.#drawParticles(dt);
      this.#drawPopups(dt);
      if (scene.hud !== false) this.#drawHud(scene, board, time);
      if (scene.overlay) this.#drawOverlay(scene.overlay, board, time);
      ctx.restore();
      if (this.#flash > 0) {
        ctx.fillStyle = `rgba(255, 40, 90, ${this.#flash * 0.35})`;
        ctx.fillRect(0, 0, this.#width, this.#height);
        this.#flash = this.#flash < 0.02 ? 0 : this.#flash * 0.9;
      }
    }
    /**
     * Automatische Qualität (wie in modernen Spielen): Ruckelt es 1,5 s lang (unter ~45 Bilder/s),
     * schalten die 3D-Looks eine Stufe runter. Läuft es 8 s lang flüssig, geht es wieder hoch.
     * Test am PC: ?q=0 / ?q=1 / ?q=2 setzt eine feste Stufe.
     */
    #adaptQuality(time, ms) {
      if (_Renderer.#fixedQuality !== null) {
        Tube.quality = _Renderer.#fixedQuality;
        return;
      }
      if (ms <= 0 || ms > 250) return;
      if (time < this.#ruheBis) {
        this.#slowSince = 0;
        this.#fastSince = 0;
        this.#frameMs = 16.7;
        this.#fenster = null;
        return;
      }
      this.#frameMs = this.#frameMs * 0.9 + ms * 0.1;
      this.#fenster ??= { start: time, alle: 0, spaet: 0 };
      this.#fenster.alle++;
      if (ms > 25) this.#fenster.spaet++;
      let ruckelt = false;
      if (time - this.#fenster.start >= 2e3) {
        ruckelt = this.#fenster.spaet / this.#fenster.alle > 0.06;
        this.#ruckelFrei = ruckelt ? 0 : this.#ruckelFrei + 1;
        this.#fenster = { start: time, alle: 0, spaet: 0 };
      }
      if (ruckelt || this.#frameMs > 21 && this.#slowSince && time - this.#slowSince > 900) {
        this.#slowSince = time;
        this.#fastSince = 0;
        if (this.#stufe < _Renderer.#STUFEN.length - 1 && this.#dpr() > 0.5) {
          this.#stufe++;
          this.resize();
        } else if (Tube.quality > 0) Tube.quality--;
        return;
      }
      if (this.#frameMs > 21) {
        this.#fastSince = 0;
        if (!this.#slowSince) this.#slowSince = time;
        return;
      }
      this.#slowSince = 0;
      if (this.#frameMs < 17.5 && this.#ruckelFrei >= 5) {
        if (!this.#fastSince) this.#fastSince = time;
        else if (time - this.#fastSince > 8e3 && Tube.quality < 2) {
          Tube.quality++;
          this.#fastSince = time;
          this.#ruckelFrei = 0;
        }
      }
    }
    static #fixedQuality = (() => {
      const q = new URLSearchParams(globalThis.location?.search ?? "").get("q");
      return q === null ? null : Math.max(0, Math.min(2, Number(q) || 0));
    })();
    /** Für Tests/Anzeige: aktuelle Qualitätsstufe der 3D-Looks. */
    quality() {
      return Tube.quality;
    }
    /** ⚔️ Duo: neutrales Spielfeld – dunkel, feines Raster, grauer Rahmen. Kein Look hat "Heimvorteil". */
    #drawNeutralBoard(board, time) {
      const ctx = this.#ctx, cell = board.cellSize;
      const x = this.#originX, y = this.#originY, w = board.cols * cell, h = board.rows * cell;
      ctx.save();
      ctx.fillStyle = "#0b0f22";
      this.#roundRect(x, y, w, h, cell * 0.35);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < board.cols; i++) {
        ctx.moveTo(x + i * cell + 0.5, y);
        ctx.lineTo(x + i * cell + 0.5, y + h);
      }
      for (let j = 1; j < board.rows; j++) {
        ctx.moveTo(x, y + j * cell + 0.5);
        ctx.lineTo(x + w, y + j * cell + 0.5);
      }
      ctx.stroke();
      ctx.strokeStyle = "rgba(200, 210, 240, 0.35)";
      ctx.lineWidth = Math.max(2, cell * 0.06);
      this.#roundRect(x - 4, y - 4, w + 8, h + 8, cell * 0.4);
      ctx.stroke();
      ctx.restore();
    }
    /** 🪨 Gleich kommt ein Stein: roter, gestrichelter Kreis mit "!" – blinkt immer schneller. */
    #drawRockWarning({ pos, at }, cell, time) {
      const ctx = this.#ctx;
      const cx = this.#originX + pos.x * cell + cell / 2, cy = this.#originY + pos.y * cell + cell / 2;
      const rest = Math.max(0, at - time);
      const blink = 0.45 + 0.55 * Math.abs(Math.sin(time / (60 + rest / 12)));
      ctx.save();
      ctx.globalAlpha = blink;
      ctx.strokeStyle = "#ff5f5f";
      ctx.fillStyle = "rgba(255, 60, 60, 0.15)";
      ctx.lineWidth = Math.max(2, cell * 0.08);
      ctx.setLineDash([cell * 0.18, cell * 0.12]);
      ctx.lineDashOffset = -time / 30;
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#ff7070";
      ctx.font = `900 ${cell * 0.62}px ${THEME.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("!", cx, cy + cell * 0.03);
      ctx.restore();
    }
    /** Kopf-Position in Pixeln (mit flüssigem Zwischenschritt) */
    #headPx(snake, cell, alpha, board) {
      const k = snake.getSegments()[0], v = snake.getPreviousSegments()[0] ?? k;
      const nah = Math.abs(k.x - v.x) + Math.abs(k.y - v.y) === 1;
      const a = nah ? alpha : 1;
      return {
        x: this.#originX + (v.x + (k.x - v.x) * a) * cell + cell / 2,
        y: this.#originY + (v.y + (k.y - v.y) * a) * cell + cell / 2
      };
    }
    /**
     * ⚔️ Duo: breite, weich leuchtende Spur in der Spielerfarbe unter der Schlange.
     * So sieht man JEDE Schlange auf dem dunklen Feld – auch dunkle oder durchsichtige Looks (👾 Retro, 💧 Glas, ☕ Kaffee).
     */
    #drawHalo(weg, cell, farbe) {
      if (!weg?.length) return;
      const ctx = this.#ctx;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = farbe;
      ctx.beginPath();
      weg.forEach((p, i) => ctx[i ? "lineTo" : "moveTo"](p.x, p.y));
      if (weg.length === 1) ctx.lineTo(weg[0].x + 0.1, weg[0].y);
      const a = ctx.globalAlpha;
      ctx.globalAlpha = a * 0.22;
      ctx.lineWidth = cell * 1.25;
      ctx.stroke();
      ctx.globalAlpha = a * 0.55;
      ctx.lineWidth = cell * 0.95;
      ctx.stroke();
      ctx.globalAlpha = a;
      ctx.strokeStyle = "#0b0f22";
      ctx.lineWidth = cell * 0.78;
      ctx.stroke();
      ctx.restore();
    }
    /** ⚡ Turbo: gelbe Tempo-Streifen hinter dem Kopf */
    #drawTurboTrail(r, cell, time, board) {
      const ctx = this.#ctx;
      const k = this.#headPx(r.snake, cell, r.alpha ?? 1, board);
      const v = r.snake.getDirection().toVector();
      const quer = { x: -v.y, y: v.x };
      ctx.save();
      ctx.lineCap = "round";
      for (let i = -2; i <= 2; i++) {
        const lang = cell * (2.6 + (i * 7 + Math.floor(time / 70)) % 3 * 0.8);
        const sx = k.x - v.x * cell * 0.7 + quer.x * i * cell * 0.17, sy = k.y - v.y * cell * 0.7 + quer.y * i * cell * 0.17;
        const g = ctx.createLinearGradient(sx, sy, sx - v.x * lang, sy - v.y * lang);
        g.addColorStop(0, "rgba(255, 236, 140, 0.95)");
        g.addColorStop(1, "rgba(255, 210, 63, 0)");
        ctx.strokeStyle = g;
        ctx.lineWidth = Math.max(2.5, cell * 0.11);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - v.x * lang, sy - v.y * lang);
        ctx.stroke();
      }
      ctx.restore();
    }
    /** ⚔️ Duo: kleines Schild "1" / "2" über dem Kopf in der Farbe des Spielers */
    #drawTag(r, cell, board) {
      const ctx = this.#ctx;
      const k = this.#headPx(r.snake, cell, r.alpha ?? 1, board);
      const rr = Math.max(9, cell * 0.36), y = k.y - cell * 0.95;
      ctx.save();
      ctx.globalAlpha = Math.max(0.4, r.opacity ?? 1);
      ctx.fillStyle = r.tag.color;
      ctx.shadowColor = r.tag.color;
      ctx.shadowBlur = cell * 0.5;
      ctx.beginPath();
      ctx.arc(k.x, y, rr, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(k.x - rr * 0.45, y + rr * 0.8);
      ctx.lineTo(k.x + rr * 0.45, y + rr * 0.8);
      ctx.lineTo(k.x, y + rr * 1.45);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#031018";
      ctx.font = `900 ${rr * 1.25}px ${THEME.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(r.tag.text, k.x, y + rr * 0.06);
      ctx.restore();
    }
    #drawBackground(time) {
      const ctx = this.#ctx;
      const g = ctx.createRadialGradient(
        this.#width / 2,
        this.#height / 2,
        0,
        this.#width / 2,
        this.#height / 2,
        Math.max(this.#width, this.#height) * 0.75
      );
      g.addColorStop(0, THEME.bgInner);
      g.addColorStop(1, THEME.bgOuter);
      ctx.fillStyle = g;
      ctx.fillRect(-20, -20, this.#width + 40, this.#height + 40);
      for (const st of this.#stars) {
        const y = (st.y + time / 1e3 * st.speed) % 1 * this.#height;
        ctx.globalAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(time / 600 + st.phase));
        ctx.fillStyle = "#bcd4ff";
        ctx.beginPath();
        ctx.arc(st.x * this.#width, y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    /**
     * Futter malen – je nach Sorte (FoodKind):
     *  NORMAL = je nach Look, GOLD = goldener Stern, POWER = 🦸 Superkraft-Kugel.
     * Gold und Kugel haben einen Ring, der wie eine Uhr abläuft, und blinken kurz vor dem Verschwinden.
     */
    #drawFood(food, cell, time, skin) {
      const pos = food.getPosition();
      if (!pos) return;
      const ctx = this.#ctx;
      const cx = this.#originX + pos.x * cell + cell / 2;
      const cy = this.#originY + pos.y * cell + cell / 2;
      const t = Math.min(1, Math.max(0, (time - food.getSpawnedAt()) / 350));
      const pop = Math.max(1e-3, 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2));
      const puls = (1 + Math.sin(time / 180) * 0.12) * pop;
      const rest = food.remaining(time);
      const kind = food.getKind().name;
      ctx.save();
      if (rest < 0.3) ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(time / 90));
      if (kind === "GOLD") this.#drawStar(cx, cy, cell * 0.46 * puls, time);
      else if (kind === "POWER") this.#drawPowerBall(cx, cy, cell * 0.42 * puls, time);
      else if (kind === "NORMAL") skin.drawFood(ctx, cx, cy, cell, puls, time);
      else this.#drawIconBall(cx, cy, cell * 0.44 * puls, food.getKind(), time);
      if (rest < 1) {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = kind === "GOLD" ? THEME.gold : kind === "POWER" ? _Renderer.#slot(time).color : food.getKind().color;
        ctx.lineWidth = Math.max(2, cell * 0.06);
        ctx.beginPath();
        ctx.arc(cx, cy, cell * 0.62, -Math.PI / 2, -Math.PI / 2 + rest * Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    /** Gold-Produkt: drehender goldener Stern mit Glanz. */
    #drawStar(cx, cy, r, time) {
      const ctx = this.#ctx;
      const dreh = time / 900;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const radius = i % 2 === 0 ? r : r * 0.45;
        const w = dreh + i * Math.PI / 5 - Math.PI / 2;
        ctx.lineTo(cx + Math.cos(w) * radius, cy + Math.sin(w) * radius);
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(cx, cy - r * 0.3, 0, cx, cy, r);
      g.addColorStop(0, "#fffbe0");
      g.addColorStop(0.5, THEME.gold);
      g.addColorStop(1, "#ff8a00");
      ctx.fillStyle = g;
      ctx.shadowColor = THEME.gold;
      ctx.shadowBlur = r * 2.2;
      ctx.fill();
    }
    /** Welche Kraft zeigt die Kugel gerade? Wechselt alle 0,3 s – wie ein Spielautomat (Überraschung!). */
    static #slot(time) {
      return Power.ALL[Math.floor(time / 300) % Power.ALL.length];
    }
    /** 🦸 Superkraft-Kugel: leuchtende Glaskugel, innen wechseln die Symbole der Kräfte. */
    #drawPowerBall(cx, cy, r, time) {
      const ctx = this.#ctx, k = _Renderer.#slot(time);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.shadowColor = k.color;
      ctx.shadowBlur = r * 1.6;
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, 1, 0, 0, r);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.35, k.color);
      g.addColorStop(1, "#1a1040");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.font = `${r * 1.15}px ${THEME.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(k.icon, 0, r * 0.08);
      ctx.restore();
    }
    /** Spezial-Kugeln (⚡ Turbo, 🪨 Hindernis): leuchtende Kugel mit Symbol in der Farbe der Sorte. */
    #drawIconBall(cx, cy, r, kind, time) {
      const ctx = this.#ctx;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.shadowColor = kind.color;
      ctx.shadowBlur = r * 1.6;
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, 1, 0, 0, r);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.35, kind.color);
      g.addColorStop(1, "#1a1040");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.font = `${r * 1.05}px ${THEME.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(kind.icon, 0, r * 0.08);
      ctx.restore();
    }
    /** 🌀 Portal: gestrichelter, leuchtender Rahmen – die Striche wandern langsam ("hier kommt man durch"). */
    #drawPortalFrame(board, time) {
      const ctx = this.#ctx, cell = board.cellSize, rand = Math.max(4, cell * 0.12);
      const x = this.#originX - rand, y = this.#originY - rand, w = board.cols * cell + rand * 2, h = board.rows * cell + rand * 2;
      const dünn = Math.max(2.5, cell * 0.08);
      ctx.save();
      ctx.strokeStyle = THEME.portal;
      ctx.setLineDash([cell * 0.5, cell * 0.35]);
      ctx.lineDashOffset = -time / 40;
      ctx.globalAlpha = 0.18 + 0.06 * Math.sin(time / 400);
      ctx.lineWidth = dünn * 4;
      ctx.strokeRect(x, y, w, h);
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = dünn;
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
    /**
     * Schlange: Positionen ausrechnen ("Daumenkino"), malen macht der Look.
     * 🌀 Portal: Die Felder werden "abgewickelt" (z. B. x = -1 statt 18), damit der Körper
     * zusammenhängt. Dann wird die Schlange bis zu 2× gemalt (einmal verschoben) und aufs Feld
     * zugeschnitten → beim Durchgehen halb rechts, halb links – ohne Sprung.
     */
    #drawSnake(snake, cell, alpha, skin, time, board, portal = false, halo = null) {
      const { jetzt, vorher } = _Renderer.unwrap(snake.getSegments(), snake.getPreviousSegments(), board.cols, board.rows);
      const v = snake.getDirection().toVector();
      const ctx = this.#ctx;
      const xs = jetzt.concat(vorher).map((p) => p.x), ys = jetzt.concat(vorher).map((p) => p.y);
      for (const kx of portal ? [0, -1, 1] : [0]) {
        for (const ky of portal ? [0, -1, 1] : [0]) {
          const dx = kx * board.cols, dy = ky * board.rows;
          if (Math.max(...xs) + dx < -1 || Math.min(...xs) + dx > board.cols || Math.max(...ys) + dy < -1 || Math.min(...ys) + dy > board.rows) continue;
          const ox = this.#originX + dx * cell, oy = this.#originY + dy * cell;
          const mitte = (p) => ({ x: ox + p.x * cell + cell / 2, y: oy + p.y * cell + cell / 2 });
          const punkte = jetzt.map((seg, i) => {
            const alt = vorher[i] ?? seg;
            return {
              x: ox + (alt.x + (seg.x - alt.x) * alpha) * cell + cell / 2,
              y: oy + (alt.y + (seg.y - alt.y) * alpha) * cell + cell / 2
            };
          });
          punkte.ecke = punkte.map((p, i) => i < punkte.length - 1 && vorher[i] ? mitte(vorher[i]) : null);
          punkte.pfad = _Renderer.pfad(punkte);
          ctx.save();
          if (portal) {
            ctx.beginPath();
            ctx.rect(this.#originX, this.#originY, board.cols * cell, board.rows * cell);
            ctx.clip();
          }
          if (halo) this.#drawHalo(punkte.pfad, cell, halo);
          skin.drawSnake(ctx, punkte, cell, { x: v.x, y: v.y }, time);
          ctx.restore();
        }
      }
    }
    /**
     * Felder "abwickeln": Jedes Segment wird so verschoben (± Breite/Höhe), dass es direkt neben
     * seinem Vorgänger liegt. Ohne Portal ändert sich nichts (Nachbarn sind ja schon Nachbarn).
     * Statisch und ohne Bildschirm → im Unit-Test prüfbar.
     */
    static unwrap(segs, prev, cols, rows) {
      const nah = (v, ref, n) => v + n * Math.round((ref - v) / n);
      const jetzt = [], vorher = [];
      segs.forEach((s, i) => {
        const j = i === 0 ? { x: s.x, y: s.y } : { x: nah(s.x, jetzt[i - 1].x, cols), y: nah(s.y, jetzt[i - 1].y, rows) };
        jetzt.push(j);
        const p = prev[i];
        if (p) vorher.push({ x: nah(p.x, j.x, cols), y: nah(p.y, j.y, rows) });
      });
      return { jetzt, vorher };
    }
    /**
     * Weg der Schlange als Linie: Segment-Punkte + Ecken, gerade Stücke zusammengefasst.
     * So bleibt die Kurve immer an derselben Stelle stehen, und die Schlange gleitet hindurch.
     */
    static pfad(punkte) {
      const roh = [];
      punkte.forEach((p, i) => {
        roh.push(p);
        if (punkte.ecke?.[i]) roh.push(punkte.ecke[i]);
      });
      const weg = [];
      for (const p of roh) {
        const a = weg[weg.length - 1];
        if (a && Math.hypot(p.x - a.x, p.y - a.y) < 0.01) continue;
        const b = weg[weg.length - 2];
        if (a && b && Math.abs((a.x - b.x) * (p.y - a.y) - (a.y - b.y) * (p.x - a.x)) < 0.01 && (a.x - b.x) * (p.x - a.x) + (a.y - b.y) * (p.y - a.y) > 0) weg[weg.length - 1] = p;
        else weg.push(p);
      }
      return weg;
    }
    /** Anzeige über dem Spielfeld: Punkte links, Name + Spielart (+ aktive Superkraft) Mitte, Zeit rechts. */
    #drawHud(scene, board, time) {
      if (scene.duo) {
        this.#drawDuoHud(scene, board, time);
        return;
      }
      const { score, seconds, name, mode } = scene;
      const effects = scene.effects ?? [];
      const ctx = this.#ctx;
      const left = HANDY ? 12 : this.#originX;
      const right = HANDY ? this.#width - 64 : this.#originX + board.cols * board.cellSize;
      const y = this.#originY - this.#hudHeight * 0.45;
      const groß = this.#hudHeight * 0.55;
      const klein = this.#hudHeight * 0.24;
      ctx.save();
      ctx.textBaseline = "alphabetic";
      ctx.textAlign = "left";
      ctx.fillStyle = THEME.textDim;
      ctx.font = `700 ${klein}px ${THEME.font}`;
      ctx.fillText("PUNKTE", left, y - groß * 0.95);
      ctx.fillStyle = THEME.text;
      ctx.shadowColor = `rgb(${THEME.frame})`;
      ctx.shadowBlur = 14;
      ctx.font = `800 ${groß}px ${THEME.font}`;
      ctx.fillText(String(score), left, y);
      const mx = (left + right) / 2;
      ctx.textAlign = "center";
      ctx.shadowBlur = 0;
      ctx.fillStyle = THEME.textDim;
      const zeile = HANDY ? "" : [name, mode?.label?.()].filter(Boolean).join("  ·  ");
      if (effects.length) {
        ctx.font = `600 ${klein}px ${THEME.font}`;
        ctx.fillText(zeile, mx, y - groß * 0.95);
        this.#drawPills(effects, mx, y - groß * 0.32, groß * 0.62, time);
      } else if (zeile) {
        ctx.font = `600 ${klein * 1.2}px ${THEME.font}`;
        ctx.fillText(zeile, mx, y - groß * 0.2);
      }
      const s = Math.ceil(seconds);
      const knapp = s <= 10;
      ctx.textAlign = "right";
      ctx.shadowBlur = 0;
      ctx.fillStyle = THEME.textDim;
      ctx.font = `700 ${klein}px ${THEME.font}`;
      ctx.fillText("ZEIT", right, y - groß * 0.95);
      ctx.fillStyle = knapp ? THEME.danger : THEME.text;
      ctx.shadowColor = knapp ? THEME.danger : `rgb(${THEME.frame})`;
      ctx.shadowBlur = knapp ? 10 + Math.sin(time / 120) * 8 : 14;
      ctx.font = `800 ${groß}px ${THEME.font}`;
      ctx.fillText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, right, y);
      ctx.restore();
    }
    /** Mehrere Pillen nebeneinander (z. B. 🛡️ Schild + 🌈 ×2 Punkte), zusammen mittig um cx. */
    #drawPills(effects, cx, cy, h, time) {
      const ctx = this.#ctx;
      ctx.save();
      ctx.font = `800 ${h * 0.55}px ${THEME.font}`;
      const breiten = effects.map((e) => ctx.measureText(`${e.kind.icon} ${e.kind.name.toUpperCase()}`).width + h * 1.9);
      ctx.restore();
      const abstand = h * 0.3;
      let x = cx - (breiten.reduce((a, b) => a + b, 0) + abstand * (effects.length - 1)) / 2;
      effects.forEach((e, i) => {
        this.#drawPowerPill(e, x + breiten[i] / 2, cy, h, time);
        x += breiten[i] + abstand;
      });
    }
    /**
     * ⚔️ Duo-Anzeige: links Spieler 1 (Türkis), rechts Spieler 2 (Pink), Mitte Zeit + Spielart.
     * Unter dem Namen: aktive Kräfte/Verwandlungen des Spielers.
     */
    #drawDuoHud({ duo, seconds, mode }, board, time) {
      const ctx = this.#ctx;
      const left = HANDY ? 12 : this.#originX;
      const right = HANDY ? this.#width - 64 : this.#originX + board.cols * board.cellSize;
      const y = this.#originY - this.#hudHeight * 0.45;
      const groß = this.#hudHeight * 0.55;
      const klein = this.#hudHeight * 0.24;
      ctx.save();
      ctx.textBaseline = "alphabetic";
      duo.forEach((p, i) => {
        const rechts = i === 1;
        const x = rechts ? right : left;
        ctx.textAlign = rechts ? "right" : "left";
        ctx.shadowBlur = 0;
        ctx.fillStyle = p.color;
        ctx.font = `800 ${klein}px ${THEME.font}`;
        const label = p.bot ? "🤖 ROBOTER" : duo.some((q) => q.bot) ? "● PLAYER" : rechts ? "PLAYER 2 ●" : "● PLAYER 1";
        ctx.fillText(label, x, y - groß * 0.95);
        ctx.fillStyle = THEME.text;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 14;
        ctx.font = `800 ${groß}px ${THEME.font}`;
        ctx.fillText(String(p.score), x, y);
        const breit = ctx.measureText(String(p.score)).width;
        if (p.effects?.length) {
          const h = groß * 0.55;
          ctx.save();
          ctx.font = `800 ${h * 0.55}px ${THEME.font}`;
          const w = p.effects.map((e) => ctx.measureText(`${e.kind.icon} ${e.kind.name.toUpperCase()}`).width + h * 1.9);
          ctx.restore();
          let px = rechts ? x - breit - h * 0.5 : x + breit + h * 0.5;
          p.effects.forEach((e, k) => {
            const mitte = rechts ? px - w[k] / 2 : px + w[k] / 2;
            this.#drawPowerPill(e, mitte, y - groß * 0.33, h, time);
            px += (rechts ? -1 : 1) * (w[k] + h * 0.3);
          });
        }
      });
      const mx = (left + right) / 2;
      const s = Math.ceil(seconds), knapp = s <= 10;
      ctx.textAlign = "center";
      ctx.shadowBlur = 0;
      ctx.fillStyle = THEME.textDim;
      ctx.font = `700 ${klein}px ${THEME.font}`;
      ctx.fillText(`${duo.some((p) => p.bot) ? "🤖 VS. ROBOTER" : "⚔️ BATTLE"} · ${mode?.isPortal?.() ? "🌀 PORTAL" : "🧱 KLASSISCH"}`, mx, y - groß * 0.95 - (HANDY ? 999 : 0));
      ctx.fillStyle = knapp ? THEME.danger : THEME.text;
      ctx.shadowColor = knapp ? THEME.danger : "rgba(255,255,255,0.4)";
      ctx.shadowBlur = knapp ? 10 + Math.sin(time / 120) * 8 : 8;
      ctx.font = `800 ${groß}px ${THEME.font}`;
      ctx.fillText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, mx, y);
      ctx.restore();
    }
    /** Aktive Superkraft oben in der Mitte: "🛡️ SCHILD" + Ring, der wie eine Uhr abläuft. Kurz vor Ende blinkt sie. */
    #drawPowerPill({ kind, rest }, cx, cy, h, time) {
      const ctx = this.#ctx;
      const text = `${kind.icon} ${kind.name.toUpperCase()}`;
      ctx.save();
      ctx.font = `800 ${h * 0.55}px ${THEME.font}`;
      const w = ctx.measureText(text).width + h * 1.9;
      if (rest < 0.25) ctx.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(time / 90));
      ctx.fillStyle = "rgba(10, 14, 34, 0.75)";
      ctx.strokeStyle = kind.color;
      ctx.lineWidth = 2;
      ctx.shadowColor = kind.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = THEME.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, cx - h * 0.35, cy + h * 0.03);
      ctx.strokeStyle = kind.color;
      ctx.lineWidth = Math.max(2, h * 0.1);
      ctx.beginPath();
      ctx.arc(cx + w / 2 - h * 0.55, cy, h * 0.24, -Math.PI / 2, -Math.PI / 2 + rest * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    /**
     * Text über dem Spielfeld: Titel, Countdown-Zahl, Game Over …
     * overlay = { title?, big?, phase?, score?, badge?, subtitle?, url?, qr?, record?, hint? }
     */
    /** Startbildschirm: zwei Wege zu spielen – am Handy (QR) oder direkt hier (Hand zeigt Tippen und Wischen). */
    #drawChoice(w, h, cx, basis, time) {
      const ctx = this.#ctx, { qr, top, hintY, zeile } = this.#joinCache.geo;
      const opt = { schrift: THEME.font, farbe: `rgb(${THEME.frame})` };
      if (h > w) {
        const oben = hintY + zeile * 0.1, platz = this.#originY + h - oben - basis * 0.3;
        ctx.save();
        ctx.font = `700 ${zeile * 0.8}px ${THEME.font}`;
        ctx.fillStyle = "rgba(225, 235, 255, 0.95)";
        ctx.fillText("📱 scannen  ·  oder  ·  👇 hier spielen", cx, oben, w * 0.9);
        ctx.restore();
        HandHint.panel(ctx, cx, oben + zeile * 0.8 + (platz - zeile * 0.8) / 2, w * 0.8, Math.min(platz - zeile * 0.8, basis * 5), time, "TIPPEN & WISCHEN", "direkt hier am Bildschirm", opt);
        return;
      }
      const rand = (w - qr * 1.3) / 2, ph = Math.min(h * 0.62, rand * 0.9), my = top + qr / 2;
      HandHint.panel(ctx, cx + qr * 0.65 + rand / 2, my, rand * 0.86, ph, time, "TIPPEN & WISCHEN", "direkt hier am Bildschirm", opt);
      const lx = cx - qr * 0.65 - rand / 2, schwebt = Math.sin(time / 500) * ph * 0.02;
      ctx.save();
      ctx.fillStyle = THEME.text;
      ctx.font = `${ph * 0.4}px ${THEME.font}`;
      ctx.fillText("📱", lx, my - ph * 0.1 + schwebt);
      ctx.font = `900 ${ph * 0.115}px ${THEME.font}`;
      ctx.fillText("SCANNEN", lx, my + ph * 0.31, rand * 0.86);
      ctx.font = `600 ${ph * 0.08}px ${THEME.font}`;
      ctx.fillStyle = "rgba(200, 215, 255, 0.85)";
      ctx.fillText("mit dem Handy spielen", lx, my + ph * 0.44, rand * 0.86);
      ctx.restore();
    }
    /** Hand ohne QR-Code: im Countdown (neben bzw. unter der Zahl) oder wenn das Internet fehlt. */
    #drawHands(art, w, h, cx, cy, basis, time) {
      const ctx = this.#ctx, quer = w >= h, size = Math.min(w, h) * (quer ? 0.3 : 0.26);
      const orte = art === "zwei" ? quer ? [[-0.36, -0.12], [0.36, -0.12]] : [[0.25, -0.4], [-0.25, 0.22]] : quer ? [[0.34, -0.12]] : [[0, 0.2]];
      orte.forEach(([x, y], i) => HandHint.show(ctx, cx + w * x, cy + h * y, size, time + i * 475, { tippen: art === "offline", farbe: i ? "#ff3d7f" : `rgb(${THEME.frame})` }));
    }
    #drawOverlay(o, board, time) {
      const ctx = this.#ctx;
      const cell = board.cellSize;
      const w = board.cols * cell, h = board.rows * cell;
      const cx = this.#originX + w / 2;
      const cy = this.#originY + h / 2;
      const basis = Math.min(w / 10, h / 6);
      ctx.save();
      ctx.fillStyle = `rgba(4, 5, 12, ${o.veil ?? 0.62})`;
      this.#roundRect(this.#originX, this.#originY, w, h, cell * 0.35);
      ctx.fill();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const qrBild = o.qr ? this.#qrImages[o.qr] : null;
      if (qrBild) {
        this.#drawJoinCached(o, w, h, cx, basis, time, qrBild);
        if (o.hand) this.#drawChoice(w, h, cx, basis, time);
        ctx.restore();
        return;
      }
      if (o.hand) this.#drawHands(o.hand, w, h, cx, cy, basis, time);
      if (o.badge) {
        ctx.font = `800 ${basis * 0.42}px ${THEME.font}`;
        ctx.fillStyle = THEME.food;
        ctx.globalAlpha = 0.75 + Math.sin(time / 150) * 0.25;
        ctx.fillText(o.badge, cx, cy - basis * 2.15);
        ctx.globalAlpha = 1;
      }
      if (o.big) {
        const skala = 1.5 - o.phase * 0.5;
        ctx.globalAlpha = 1 - o.phase * 0.6;
        const breit = o.big.length > 2 ? 0.55 : 1;
        ctx.font = `900 ${basis * 2.6 * skala * breit}px ${THEME.font}`;
        ctx.fillStyle = THEME.text;
        ctx.shadowColor = `rgb(${THEME.frame})`;
        ctx.shadowBlur = 40;
        ctx.fillText(o.big, cx, cy - basis * 0.3);
        ctx.globalAlpha = 1;
      }
      if (o.title) {
        ctx.font = `900 ${basis * 1.35}px ${THEME.font}`;
        ctx.letterSpacing = `${basis * 0.12}px`;
        ctx.fillStyle = THEME.text;
        ctx.shadowColor = o.titleColor ?? (o.title === "GAME OVER" ? THEME.danger : `rgb(${THEME.frame})`);
        ctx.shadowBlur = 30 + Math.sin(time / 300) * 10;
        const breit = ctx.measureText(o.title).width + basis * 0.12 * o.title.length;
        if (breit > w * 0.86) {
          const f = w * 0.86 / breit;
          ctx.font = `900 ${basis * 1.35 * f}px ${THEME.font}`;
          ctx.letterSpacing = `${basis * 0.12 * f}px`;
        }
        ctx.fillText(o.title, cx, cy - basis * (o.score !== void 0 || o.scoreText ? 1.25 : 0.55));
        ctx.letterSpacing = "0px";
      }
      ctx.shadowBlur = 0;
      if (o.score !== void 0 || o.scoreText) {
        ctx.font = `800 ${basis * 0.9}px ${THEME.font}`;
        ctx.fillStyle = THEME.food;
        ctx.shadowColor = THEME.foodGlow;
        ctx.shadowBlur = 20;
        ctx.fillText(o.scoreText ?? `${o.score} Punkte`, cx, cy - basis * 0.05);
        ctx.shadowBlur = 0;
      }
      if (o.subtitle) {
        ctx.font = `600 ${basis * 0.38}px ${THEME.font}`;
        ctx.fillStyle = THEME.text;
        ctx.fillText(o.subtitle, cx, cy + basis * (o.big ? 1.25 : o.url ? 0.55 : 0.75));
      }
      if (o.url) {
        ctx.font = `700 ${Math.min(basis * 0.36, w * 0.9 / (o.url.length * 0.6))}px ui-monospace, Consolas, monospace`;
        ctx.fillStyle = `rgb(${THEME.frame})`;
        ctx.shadowColor = `rgb(${THEME.frame})`;
        ctx.shadowBlur = 12;
        ctx.fillText(o.url, cx, cy + basis * 1.1);
        ctx.shadowBlur = 0;
      }
      if (o.hint) {
        ctx.font = `500 ${HANDY ? Math.max(14, basis * 0.28) : basis * 0.28}px ${THEME.font}`;
        ctx.fillStyle = HANDY ? "rgba(225, 235, 255, 0.85)" : THEME.textDim;
        ctx.fillText(o.hint, cx, cy + basis * (o.big ? HANDY ? 1.95 : 1.75 : o.url ? 1.65 : HANDY ? 1.45 : 1.3), w * 0.94);
      }
      ctx.restore();
    }
    /**
     * Warte-Bildschirm: Titel, großer QR-Code mit "scannenden" Neon-Ecken, Text darunter.
     * Alles untereinander, damit es quer UND hochkant passt.
     */
    /**
     * Warte-Bildschirm aus dem Zwischenspeicher: Titel, QR-Karte und Texte (mit teuren Leucht-Schatten) werden nur
     * EINMAL gemalt – danach jedes Bild nur noch hineinkopiert. Nur die "atmenden" Neon-Ecken werden live gemalt.
     * Vorher kostete das Leuchten jedes Bild viel Zeit → die Demo-Schlange dahinter ruckelte.
     */
    #joinCache = null;
    #drawJoinCached(o, w, h, cx, basis, time, qrBild) {
      const key = [w, h, cx, basis, o.title, o.subtitle, o.record, !!o.hint, this.#canvas.width, this.#canvas.height, this.#originX, this.#originY].join("|");
      if (!this.#joinCache || this.#joinCache.key !== key || this.#joinCache.qr !== qrBild) {
        const c = document.createElement("canvas");
        c.width = this.#canvas.width;
        c.height = this.#canvas.height;
        const g = c.getContext("2d");
        g.setTransform(this.#ctx.getTransform());
        g.textAlign = "center";
        g.textBaseline = "middle";
        const echt = this.#ctx;
        this.#ctx = g;
        let geo;
        try {
          geo = this.#drawJoinScreen(o, w, h, cx, basis, 0, qrBild, true);
        } finally {
          this.#ctx = echt;
        }
        this.#joinCache = { key, qr: qrBild, c, geo };
      }
      const ctx = this.#ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.#joinCache.c, 0, 0);
      ctx.restore();
      if (o.hint) {
        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `500 ${this.#joinCache.geo.zeile * 0.5}px ${THEME.font}`;
        ctx.fillStyle = THEME.textDim;
        ctx.fillText(o.hint, cx, this.#joinCache.geo.hintY);
        ctx.restore();
      }
      const { qr, top } = this.#joinCache.geo;
      const abstand = qr * 0.07 + Math.sin(time / 350) * qr * 0.02, arm = qr * 0.16;
      ctx.save();
      ctx.strokeStyle = `rgb(${THEME.frame})`;
      ctx.lineCap = "round";
      for (const [breit, alpha] of [[Math.max(8, qr * 0.06), 0.25], [Math.max(3, qr * 0.022), 1]]) {
        ctx.lineWidth = breit;
        ctx.globalAlpha = alpha;
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const ex = cx + sx * (qr / 2 + abstand), ey = top + qr / 2 + sy * (qr / 2 + abstand);
          ctx.beginPath();
          ctx.moveTo(ex, ey - sy * arm);
          ctx.lineTo(ex, ey);
          ctx.lineTo(ex - sx * arm, ey);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    #drawJoinScreen(o, w, h, cx, basis, time, qrBild, ohneEcken = false) {
      const ctx = this.#ctx;
      const hochkant = h > w;
      const titel = basis * 0.95;
      const zeile = basis * 0.42;
      const zeilen = 1 + (o.hint ? 1 : 0) + (o.record ? 1 : 0);
      const rest = titel + basis * 0.8 + zeile * zeilen * 1.25 + basis * 0.6;
      const qr = Math.min(w * (hochkant ? 0.62 : 0.4), h - rest);
      const gesamt = titel + basis * 0.35 + qr + basis * 0.45 + zeile * zeilen * 1.25;
      let y = this.#originY + (h - gesamt) / 2;
      ctx.font = `900 ${titel}px ${THEME.font}`;
      ctx.letterSpacing = `${basis * 0.1}px`;
      ctx.fillStyle = THEME.text;
      ctx.shadowColor = `rgb(${THEME.frame})`;
      ctx.shadowBlur = 26 + Math.sin(time / 300) * 8;
      ctx.fillText(o.title, cx, y + titel / 2);
      ctx.letterSpacing = "0px";
      y += titel + basis * 0.35;
      const pad = qr * 0.06;
      const x = cx - qr / 2;
      ctx.shadowBlur = 30;
      ctx.fillStyle = "#ffffff";
      this.#roundRect(x, y, qr, qr, qr * 0.06);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(qrBild, x + pad, y + pad, qr - pad * 2, qr - pad * 2);
      ctx.imageSmoothingEnabled = true;
      const qrTop = y;
      if (!ohneEcken) {
        const abstand = qr * 0.07 + Math.sin(time / 350) * qr * 0.02;
        const arm = qr * 0.16;
        ctx.strokeStyle = `rgb(${THEME.frame})`;
        ctx.shadowColor = `rgb(${THEME.frame})`;
        ctx.shadowBlur = 14;
        ctx.lineWidth = Math.max(3, qr * 0.022);
        ctx.lineCap = "round";
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const ex = cx + sx * (qr / 2 + abstand);
          const ey = y + qr / 2 + sy * (qr / 2 + abstand);
          ctx.beginPath();
          ctx.moveTo(ex, ey - sy * arm);
          ctx.lineTo(ex, ey);
          ctx.lineTo(ex - sx * arm, ey);
          ctx.stroke();
        }
      }
      ctx.shadowBlur = 0;
      y += qr + basis * 0.45 + zeile / 2;
      ctx.font = `700 ${zeile}px ${THEME.font}`;
      ctx.fillStyle = THEME.text;
      ctx.fillText(o.subtitle, cx, y, w * 0.94);
      y += zeile * 1.25;
      if (o.record) {
        ctx.font = `700 ${zeile * 0.85}px ${THEME.font}`;
        ctx.fillStyle = THEME.food;
        ctx.fillText(o.record, cx, y);
        y += zeile * 1.25;
      }
      ctx.font = `500 ${zeile * 0.5}px ${THEME.font}`;
      ctx.fillStyle = THEME.textDim;
      if (o.hint && !ohneEcken) ctx.fillText(o.hint, cx, y);
      return { qr, top: qrTop, hintY: y, zeile };
    }
    #drawPopups(dt) {
      const ctx = this.#ctx;
      ctx.save();
      ctx.textAlign = "center";
      for (const p of this.#popups) {
        p.y -= p.size * 2.2 * dt;
        p.life -= dt * 1.2;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.font = `900 ${p.size}px ${THEME.font}`;
        ctx.fillStyle = THEME.food;
        ctx.shadowColor = THEME.foodGlow;
        ctx.shadowBlur = 14;
        ctx.fillText(p.text, p.x, p.y);
      }
      ctx.restore();
      this.#popups = this.#popups.filter((p) => p.life > 0);
    }
    #drawParticles(dt) {
      const ctx = this.#ctx;
      const bremse = Math.pow(0.92, dt * 60);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const p of this.#particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= bremse;
        p.vy *= bremse;
        p.life -= dt * 1.6;
        const a = Math.max(0, Math.min(1, p.life));
        if (!a) continue;
        ctx.fillStyle = `hsl(${p.hue}, 100%, 65%)`;
        ctx.globalAlpha = a * 0.25;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      this.#particles = this.#particles.filter((p) => p.life > 0);
    }
    #roundRect(x, y, w, h, r) {
      const ctx = this.#ctx;
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  };

  // js/core/Turn.js
  var Turn = class _Turn {
    static LEFT = new _Turn("LEFT");
    static RIGHT = new _Turn("RIGHT");
    constructor(name) {
      this.name = name;
      Object.freeze(this);
    }
    /** Aus der aktuellen Richtung die neue machen. */
    apply(dir) {
      return this === _Turn.LEFT ? dir.turnLeft() : dir.turnRight();
    }
  };

  // js/input/InputBuffer.js
  var InputBuffer = class {
    #queue = [];
    #maxSize = 3;
    // mehr als 3 gemerkte Tipps wäre verwirrend
    push(dir) {
      const letzte = this.#queue[this.#queue.length - 1];
      if (letzte === dir && !(dir instanceof Turn)) return;
      if (this.#queue.length >= this.#maxSize) this.#queue.shift();
      this.#queue.push(dir);
    }
    /**
     * Die älteste SINNVOLLE Richtung herausgeben (oder null, wenn keine da ist).
     * @param {(dir) => boolean} istSinnvoll  z. B. "keine 180°-Wende und nicht schon dieselbe Richtung"
     * @param {Direction} [aktuell]             wohin die Schlange gerade fährt (für Drehungen)
     */
    next(istSinnvoll = () => true, aktuell = null) {
      while (this.#queue.length) {
        const eintrag = this.#queue.shift();
        const dir = eintrag instanceof Turn ? aktuell ? eintrag.apply(aktuell) : null : eintrag;
        if (!dir) continue;
        if (istSinnvoll(dir)) return dir;
      }
      return null;
    }
    /** Wartet eine Richtung, die wirklich etwas ändert? (nimmt nichts heraus) */
    hasUseful(istSinnvoll, aktuell = null) {
      return this.#queue.some((e) => {
        const dir = e instanceof Turn ? aktuell && e.apply(aktuell) : e;
        return !!dir && istSinnvoll(dir);
      });
    }
    size() {
      return this.#queue.length;
    }
    clear() {
      this.#queue = [];
    }
  };

  // js/input/InputSource.js
  var InputSource = class _InputSource {
    _buffer = new InputBuffer();
    #actionHandler = null;
    constructor() {
      if (new.target === _InputSource) {
        throw new Error("InputSource ist abstrakt – bitte ein Kind davon benutzen.");
      }
    }
    /**
     * Das Spiel fragt: "Wohin?" – Kinder dürfen das überschreiben (Polymorphie!).
     * @param {(dir) => boolean} [istSinnvoll]  Filter vom Spiel: unnütze Richtungen überspringen
     * @param {Direction} [aktuell]               Richtung der Schlange (für Drehungen der 2-Daumen-Steuerung)
     */
    nextDirection(istSinnvoll, aktuell) {
      return this._buffer.next(istSinnvoll, aktuell);
    }
    /** Wartet eine Kurve? Dann läuft die Spiel-Uhr bis zum nächsten Schritt schneller → die Schlange reagiert früher. */
    isPending(istSinnvoll, aktuell) {
      return this._buffer.hasUseful(istSinnvoll, aktuell);
    }
    static EILE = 2;
    // so viel schneller (nur für diesen einen Schritt)
    /** Alte Eingaben wegwerfen (z. B. vor dem Countdown). */
    clear() {
      this._buffer.clear();
    }
    /** Das Game meldet sich an: "Sag mir Bescheid bei join / start / leave." */
    onAction(handler) {
      this.#actionHandler = handler;
    }
    /**
     * Für die Kinder: eine Aktion weitermelden. (geschützt → "_")
     * @param {string} action  'join' | 'start' | 'leave'
     * @param {*} [data]       Zusatz, z. B. { name: 'Mia' } beim Beitreten
     */
    _emitAction(action, data) {
      if (this.#actionHandler) this.#actionHandler(action, data);
    }
    // ---- abstrakt: MUSS jedes Kind selbst schreiben ----
    start() {
      throw new Error(`${this.constructor.name} muss start() selbst schreiben`);
    }
    stop() {
      throw new Error(`${this.constructor.name} muss stop() selbst schreiben`);
    }
  };

  // js/input/KeyboardInput.js
  var KeyboardInput = class _KeyboardInput extends InputSource {
    static #KEYS = {
      ArrowUp: Direction.UP,
      KeyW: Direction.UP,
      ArrowDown: Direction.DOWN,
      KeyS: Direction.DOWN,
      ArrowLeft: Direction.LEFT,
      KeyA: Direction.LEFT,
      ArrowRight: Direction.RIGHT,
      KeyD: Direction.RIGHT
    };
    static #ACTIONS = { Space: "start", Enter: "start", Escape: "leave" };
    // Die beiden abstrakten Methoden – hier mit Leben gefüllt:
    start() {
      window.addEventListener("keydown", this.#onKey);
    }
    stop() {
      window.removeEventListener("keydown", this.#onKey);
    }
    /** Richtungstaste gedrückt (LocalInput verteilt sie im Duo auf zwei Spieler). */
    _direction(dir) {
      this._buffer.push(dir);
    }
    #onKey = (event) => {
      if (event.repeat) return;
      const dir = _KeyboardInput.#KEYS[event.code];
      const action = _KeyboardInput.#ACTIONS[event.code];
      if (dir) {
        event.preventDefault();
        this._direction(dir, event.code);
      } else if (action) {
        event.preventDefault();
        this._emitAction(action);
      }
    };
  };

  // js/input/TouchFx.js
  // Kleiner Pfeil in die erkannte Richtung, wenn eine Kurve gewischt wurde. Beim bloßen Berühren erscheint nichts.
  var TouchFx = class {
    swipe(dir, x, y) {
      const v = dir.toVector();
      const el = document.createElement("div");
      el.className = "tfx-pfeil";
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.setProperty("--w", `${Math.atan2(v.y, v.x)}rad`);
      document.body.append(el);
      setTimeout(() => el.remove(), 420);
    }
  };

  // js/input/TouchSwipe.js
  // Finger auf dem Kiosk / Touch-Tisch (oder Maus). Was eine Bewegung bedeutet, hängt vom Modus ab:
  //   "steer" = lenken: kurze Wege, Richtung wechseln ohne abzusetzen
  //   "ui"    = Menüs: Tippen, oder deutlich wischen
  //   "card"  = Karte ziehen (Preis-Auswahl): sie hängt am Finger, erst Loslassen entscheidet
  //   "wait"  = gerade nichts – ein aufgelegter Finger bleibt aber bekannt und wirkt im nächsten Modus sofort
  var TouchSwipe = class _TouchSwipe {
    static TAP_MS = 900;
    // länger gedrückt = kein Tipp (z. B. aufgelegte Hand); in Menüs großzügiger
    static ZIEH_START = 10;
    // so viele Pixel, bis die Karte am Finger hängt
    #fingers = /* @__PURE__ */ new Map();
    // jeder Finger zählt für sich → ein aufgelegter Arm stört nicht
    #mode = "ui";
    #dragId = null;
    #fx = new TouchFx();
    #onSwipe;
    #onTap;
    #onDrag;
    constructor({ onSwipe, onTap, onDrag = () => {} }) {
      this.#onSwipe = onSwipe;
      this.#onTap = onTap;
      this.#onDrag = onDrag;
    }
    // capture: true, weil der KioskGuard Berührungen am window stoppt (für den Browser, nicht für uns)
    start() {
      window.addEventListener("pointerdown", this.#down, true);
      window.addEventListener("pointermove", this.#move, true);
      window.addEventListener("pointerup", this.#up, true);
      window.addEventListener("pointercancel", this.#cancel, true);
      window.addEventListener("blur", this.#blur);
    }
    stop() {
      window.removeEventListener("pointerdown", this.#down, true);
      window.removeEventListener("pointermove", this.#move, true);
      window.removeEventListener("pointerup", this.#up, true);
      window.removeEventListener("pointercancel", this.#cancel, true);
      window.removeEventListener("blur", this.#blur);
      this.reset();
    }
    setMode(mode) {
      if (mode === this.#mode) return;
      this.#endDrag();
      this.#mode = mode;
      // Wer beim Spielende noch lenkt, soll damit nicht die Karte ziehen: dafür neu aufsetzen
      if (mode !== "card") for (const f of this.#fingers.values()) f.alt = mode === "wait";
      this.rebase();
    }
    /** Aufliegende Finger zählen ab JETZT neu (ab da, wo sie gerade sind) – niemand muss absetzen. */
    rebase() {
      for (const f of this.#fingers.values()) {
        f.x = f.lx;
        f.y = f.ly;
        f.dir = null;
        f.swiped = true;
      }
    }
    /** Finger, die gerade aufliegen, zählen nicht mehr – erst eine neue Berührung. */
    reset() {
      this.#endDrag();
      this.#fingers.clear();
    }
    #endDrag() {
      if (this.#dragId === null) return;
      this.#dragId = null;
      this.#onDrag({ phase: "cancel", dx: 0, vx: 0 });
    }
    /** Nötiger Weg in CSS-Pixeln: Lenken 2 % der kurzen Bildschirmseite (14–28), Menüs 4 % (24–60). */
    #minWeg() {
      const s = Math.min(window.innerWidth, window.innerHeight);
      return this.#mode === "steer" ? Math.max(14, Math.min(28, s * 0.02)) : Math.max(24, Math.min(60, s * 0.04));
    }
    /** Mauszeiger nur zeigen, wenn wirklich eine Maus benutzt wird. */
    #zeiger(e) {
      document.documentElement.classList.toggle("maus", e.pointerType === "mouse");
    }
    #down = (e) => {
      this.#zeiger(e);
      if (e.target?.closest?.(".h-ui")) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const x = e.clientX, y = e.clientY;
      // e.timeStamp = echte Zeit der Berührung – stimmt auch, wenn das Gerät gerade kurz hängt
      this.#fingers.set(e.pointerId, { x, y, startX: x, startY: y, lx: x, ly: y, at: e.timeStamp, zeit: e.timeStamp, vx: null, weit: 0, dir: null, swiped: this.#dragId !== null, alt: false });
    };
    #move = (e) => {
      this.#zeiger(e);
      const f = this.#fingers.get(e.pointerId);
      if (!f) return;
      // alle Zwischenpunkte seit dem letzten Bild → auch schnelle Ecken werden erkannt
      const punkte = e.getCoalescedEvents?.() ?? [];
      for (const p of punkte.length ? punkte : [e]) this.#point(e.pointerId, f, p.clientX, p.clientY, p.timeStamp);
    };
    #point(id, f, x, y, zeit) {
      const dt = zeit - f.zeit;
      if (dt > 0) {
        const v = (x - f.lx) / dt;
        f.vx = f.vx === null ? v : f.vx * 0.6 + v * 0.4;
        f.zeit = zeit;
      }
      f.lx = x;
      f.ly = y;
      f.weit = Math.max(f.weit, Math.hypot(x - f.startX, y - f.startY));
      if (this.#mode === "wait") return;
      if (this.#mode === "card") {
        this.#pull(id, f);
        return;
      }
      const dx = x - f.x, dy = y - f.y, ax = Math.abs(dx), ay = Math.abs(dy), weg = this.#minWeg();
      const dir = ax > ay ? dx > 0 ? Direction.RIGHT : Direction.LEFT : dy > 0 ? Direction.DOWN : Direction.UP;
      const lang = Math.max(ax, ay), kurz = Math.min(ax, ay);
      if (dir === f.dir) {
        // weiter geradeaus: Messpunkt mitnehmen → die nächste Kurve zählt genau ab der Ecke
        if (lang >= weg / 2) {
          f.x = x;
          f.y = y;
        }
        return;
      }
      // genau schräg? Dann kurz abwarten, bis die Richtung klar ist
      if (lang < weg || lang < kurz * 1.2 && lang < weg * 2) return;
      f.x = x;
      f.y = y;
      f.dir = dir;
      f.swiped = true;
      if (this.#mode === "steer") this.#fx.swipe(dir, x, y);
      this.#onSwipe(dir, f.startX, f.startY);
    }
    #pull(id, f) {
      if (f.alt || this.#dragId !== null && this.#dragId !== id) return;
      const dx = f.lx - f.x;
      if (this.#dragId === null) {
        if (Math.abs(dx) < _TouchSwipe.ZIEH_START || Math.abs(dx) < Math.abs(f.ly - f.y) * 0.7) return;
        this.#dragId = id;
        // ab jetzt zählt nur dieser Finger: Arm oder zweite Hand dürfen beim Abheben nichts auslösen
        for (const g of this.#fingers.values()) g.swiped = true;
      }
      this.#onDrag({ phase: "move", dx, vx: f.vx ?? 0 });
    }
    #up = (e) => {
      const f = this.#fingers.get(e.pointerId);
      // Abheben meldet oft denselben Punkt (gerundet) noch einmal – das darf den Schwung nicht bremsen
      if (f && Math.hypot(e.clientX - f.lx, e.clientY - f.ly) >= 3) this.#move(e);
      this.#fingers.delete(e.pointerId);
      if (!f) return;
      const kurz = e.timeStamp - f.at;
      if (this.#dragId === e.pointerId) {
        // etwas verwackelter Tipp? Dann ist es ein Tipp und kein Ziehen
        if (f.weit < 24 && kurz < 350) {
          this.#endDrag();
          this.#onTap(e.clientX, e.clientY);
          return;
        }
        this.#dragId = null;
        this.#onDrag({ phase: "end", dx: f.lx - f.x, vx: e.timeStamp - f.zeit < 90 ? f.vx ?? 0 : 0 });
        return;
      }
      if (this.#mode !== "wait" && !f.swiped && !f.alt && kurz <= _TouchSwipe.TAP_MS * (this.#mode === "ui" ? 1.7 : 1)) this.#onTap(e.clientX, e.clientY);
    };
    #cancel = (e) => {
      if (this.#dragId === e.pointerId) this.#endDrag();
      this.#fingers.delete(e.pointerId);
    };
    #blur = () => this.reset();
  };

  // js/input/LocalInput.js
  // Alles, was man direkt am Gerät bedient: Tastatur + Touch. Beides darf man im selben Spiel mischen.
  // ⚔️ Duo an EINEM Gerät: Player 1 = linke (hochkant: obere) Hälfte + WASD, Player 2 = andere Hälfte + Pfeiltasten.
  var LocalInput = class extends KeyboardInput {
    #partner = null;
    // SeatInput von Player 2 – nur im Duo an einem Gerät
    #touch = new TouchSwipe({
      onSwipe: (dir, x, y) => {
        if (this.#partner && this.#isSecondHalf(x, y)) {
          this.#partner.push(dir);
          return;
        }
        this._buffer.push(dir);
        this._emitAction("swipe", dir);
      },
      onTap: (x, y) => this._emitAction("tap", { x, y })
    });
    setPartner(seat) {
      this.#partner = seat;
    }
    /** Es zählt, wo der Finger AUFGESETZT wurde – beim Wischen darf er über die Mitte. */
    #isSecondHalf(x, y) {
      return window.innerWidth >= window.innerHeight ? x > window.innerWidth / 2 : y > window.innerHeight / 2;
    }
    _direction(dir, code) {
      if (this.#partner && code.startsWith("Arrow")) this.#partner.push(dir);
      else super._direction(dir);
    }
    start() {
      super.start();
      this.#touch.start();
    }
    stop() {
      super.stop();
      this.#touch.stop();
    }
    clear() {
      super.clear();
      this.#touch.rebase();
    }
    setTouchMode(mode) {
      this.#touch.setMode(mode);
    }
    /** Diese Berührung ist erledigt (Menü: ein Wisch = eine Schlange weiter). */
    endTouch() {
      this.clear();
      this.#touch.reset();
    }
  };

  // js/input/SeatInput.js
  // Player 2 am selben Gerät: bekommt seine Richtungen vom LocalInput.
  var SeatInput = class extends InputSource {
    push(dir) {
      this._buffer.push(dir);
    }
    start() {
    }
    stop() {
    }
  };

  // js/input/DemoAutopilot.js
  var DemoAutopilot = class extends InputSource {
    #snake = null;
    #food = null;
    #board = null;
    #portal = false;
    // 🌀 durch die Wand erlaubt?
    #rocks = [];
    // 🪨 Steine (gleiche Liste wie im Game)
    #others = () => [];
    // 🤖 Duo: Felder der ANDEREN Schlange (frisch bei jedem Schritt)
    #mistakes = 0;
    // 🤖 wie oft er "daneben denkt" (0 = perfekt, 0.15 = schlagbar)
    /**
     * Der Roboter im ⚔️ Duo ist auch ein DemoAutopilot – nur mit Gegner und kleinen Fehlern.
     * @param {number} [mistakes]  Anteil der Schritte, in denen er eine zufällige SICHERE Richtung nimmt
     */
    constructor({ mistakes = 0 } = {}) {
      super();
      this.#mistakes = mistakes;
    }
    /** Welche Schlange soll ich steuern, wo ist Futter, wie groß ist das Feld? (+ Portal, Steine, Gegner) */
    setTarget(snake, food, board, { portal = false, rocks = [], others = () => [] } = {}) {
      this.#snake = snake;
      this.#food = food;
      this.#board = board;
      this.#portal = portal;
      this.#rocks = rocks;
      this.#others = others;
    }
    // Der Computer braucht keine Tasten und kein Handy → nichts zu tun.
    start() {
    }
    stop() {
    }
    /**
     * Überschrieben! So "denkt" der Computer:
     *  1. Welche Richtungen sind möglich? (geradeaus, links, rechts – nie zurück)
     *  2. Welche davon sind sicher? (keine Wand, kein Körper, genug Platz danach)
     *  3. Von den sicheren: die, die am nächsten zum Futter führt.
     */
    nextDirection() {
      if (!this.#snake) return null;
      const jetzt = this.#snake.getDirection();
      const kandidaten = [Direction.UP, Direction.DOWN, Direction.LEFT, Direction.RIGHT].filter((d) => !d.isOpposite(jetzt));
      const bewertet = kandidaten.map((d) => ({ d, ...this.#rate(d) })).filter((k) => k.safe);
      if (bewertet.length === 0) return jetzt;
      const ziel = this.#food.getPosition();
      const länge = this.#snake.getSegments().length;
      const geräumig = bewertet.filter((k) => k.space >= länge);
      const auswahl = geräumig.length ? geräumig : bewertet;
      if (this.#mistakes > 0 && Math.random() < this.#mistakes) {
        return auswahl[Math.floor(Math.random() * auswahl.length)].d;
      }
      auswahl.sort((a, b) => this.#distance(a.next, ziel) - this.#distance(b.next, ziel) || Math.random() - 0.5);
      return auswahl[0].d;
    }
    /** Ist die Richtung sicher und wie viel Platz bleibt danach? */
    #rate(dir) {
      const segs = this.#snake.getSegments();
      const next = this.#step(segs[0], dir.toVector());
      const gegner = this.#others();
      const körper = segs.slice(0, -1).concat(this.#rocks, gegner);
      const safe = this.#board.isInside(next) && !körper.some((s) => s.equals(next));
      return { next, safe, space: safe ? this.#freeSpace(next, körper) : 0 };
    }
    /** Flutfüllung: Wie viele Felder erreicht man von "start" aus? (wie Wasser, das ausläuft) */
    #freeSpace(start2, körper) {
      const besetzt = new Set(körper.map((p) => `${p.x},${p.y}`));
      const gesehen = /* @__PURE__ */ new Set([`${start2.x},${start2.y}`]);
      const offen = [start2];
      const schritte = [Direction.UP, Direction.DOWN, Direction.LEFT, Direction.RIGHT].map((d) => d.toVector());
      while (offen.length) {
        const p = offen.pop();
        for (const s of schritte) {
          const n = this.#step(p, s);
          const key = `${n.x},${n.y}`;
          if (!gesehen.has(key) && !besetzt.has(key) && this.#board.isInside(n)) {
            gesehen.add(key);
            offen.push(n);
          }
        }
      }
      return gesehen.size;
    }
    /** Ein Feld weiter – im Portal-Modus auf die andere Seite. */
    #step(p, v) {
      const n = p.add(v);
      return this.#portal ? this.#board.wrap(n) : n;
    }
    #distance(a, b) {
      let dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
      if (this.#portal) {
        dx = Math.min(dx, this.#board.cols - dx);
        dy = Math.min(dy, this.#board.rows - dy);
      }
      return dx + dy;
    }
  };

  // js/input/PhoneInput.js
  var PhoneInput = class extends InputSource {
    #connection;
    #activeId = null;
    // Nummer des Handys, das gerade spielt
    #waiting = /* @__PURE__ */ new Set();
    // Handys, die "besetzt" gesehen haben
    #seat;
    // 1 oder 2
    #partner = null;
    // der andere Türsteher (⚔️ Duo)
    #accepting;
    // Sitz 2: darf gerade jemand rein?
    /**
     * @param {object} connection
     * @param {{seat?: number}} [opt]  seat 2 = zweiter Spieler (⚔️ Duo)
     */
    constructor(connection, { seat = 1 } = {}) {
      super();
      this.#connection = connection;
      this.#seat = seat;
      this.#accepting = seat === 1;
    }
    /** Den anderen Türsteher kennenlernen (⚔️ Duo). */
    setPartner(other) {
      this.#partner = other;
    }
    /** Sitz 2: Tür auf (Display wartet auf Spieler 2) oder zu. */
    accept(on) {
      if (this.#seat !== 1) this.#accepting = on;
    }
    isAccepting() {
      return this.#accepting && this.#activeId === null;
    }
    /** Gehört dieses Handy schon zu mir? */
    owns(id) {
      return id !== null && id === this.#activeId;
    }
    /** Hören wir an derselben Leitung? */
    sharesLine(other) {
      return !!other && other.#connection === this.#connection;
    }
    start() {
      this.#connection.onMessage((msg) => this.#onMessage(msg));
    }
    stop() {
      this.release();
    }
    /** Game sagt: "Ja, du darfst spielen." */
    welcome(data) {
      this.notify("welcome", data);
    }
    /** Game sagt: "Gerade nicht" → das Handy kommt auf die Warteliste. */
    reject() {
      if (this.#activeId === null) return;
      this.#connection.send("busy", null, this.#activeId);
      this.#waiting.add(this.#activeId);
      this.#activeId = null;
    }
    /** Spieler ist fertig → Tür auf für den Nächsten. */
    release() {
      if (this.#activeId !== null) this.#connection.send("bye", null, this.#activeId);
      this.#activeId = null;
      this.#waiting.forEach((id) => this.#connection.send("free", null, id));
      this.#waiting.clear();
    }
    /** Nachricht an das spielende Handy (z. B. Punkte, Game Over). */
    notify(type, data) {
      if (this.#activeId !== null) this.#connection.send(type, data, this.#activeId);
    }
    hasPlayer() {
      return this.#activeId !== null;
    }
    #onMessage(msg) {
      const { type, data, from } = msg;
      const nachbar = this.sharesLine(this.#partner) ? this.#partner : null;
      if (nachbar?.owns(from)) return;
      if (type === "join") {
        if (!this.#accepting) return;
        if (this.#activeId === null) {
          this.#activeId = from;
          this.#waiting.delete(from);
          this._emitAction("join", data);
        } else if (from !== this.#activeId) {
          if (nachbar?.isAccepting()) return;
          this.#connection.send("busy", null, from);
          this.#waiting.add(from);
        }
        return;
      }
      if (type === "left") {
        this.#waiting.delete(from);
        if (from === this.#activeId) {
          this.#activeId = null;
          this._emitAction("leave");
        }
        return;
      }
      if (from !== this.#activeId) return;
      if (type === "dir") {
        const dir = Direction[data];
        if (dir instanceof Direction) this._buffer.push(dir);
      } else if (type === "turn") {
        const turn = Turn[data];
        if (turn instanceof Turn) this._buffer.push(turn);
      } else if (type === "action" && (data === "start" || data === "leave")) {
        this._emitAction(data);
      }
    }
  };

  // js/game/DailyHero.js
  var DailyHero = class _DailyHero {
    static KEY = "snake-held";
    #storage;
    #memory = null;
    // falls der Browser nichts speichern darf
    /** @param {Storage|null} storage  localStorage (im Test: ein einfacher Ersatz) */
    constructor(storage = globalThis.localStorage ?? null) {
      this.#storage = storage;
    }
    /** "2026-11-19" – Datum nach der Uhr des Kiosks (nicht UTC). */
    static dayKey(now = /* @__PURE__ */ new Date()) {
      const z = (n) => String(n).padStart(2, "0");
      return `${now.getFullYear()}-${z(now.getMonth() + 1)}-${z(now.getDate())}`;
    }
    /** Der heutige Held – oder null (noch niemand / neuer Tag). */
    get(now = /* @__PURE__ */ new Date()) {
      const h = this.#read();
      return h && h.day === _DailyHero.dayKey(now) ? { name: h.name, score: h.score } : null;
    }
    /** Neue Punktzahl melden. true = NEUER HELD DES TAGES! */
    submit(name, score, now = /* @__PURE__ */ new Date()) {
      if (!(score > 0)) return false;
      const held = this.get(now);
      if (held && score <= held.score) return false;
      this.#write({ day: _DailyHero.dayKey(now), name: String(name).slice(0, 12), score });
      return true;
    }
    #read() {
      try {
        const raw = this.#storage?.getItem(_DailyHero.KEY);
        if (raw) return JSON.parse(raw);
      } catch {
      }
      return this.#memory;
    }
    #write(h) {
      this.#memory = h;
      try {
        this.#storage?.setItem(_DailyHero.KEY, JSON.stringify(h));
      } catch {
      }
    }
  };

  // js/ui/StartMenu.js
  // Auswahl am Display – das Gleiche wie am Handy (SkinPicker + ModePicker), dazu Duo an einem Gerät, Turbo und Steine.
  // Der KioskGuard hält Berührungen von den Knöpfen fern → Game meldet jeden Tipp mit tap(x, y), hier wird nachgesehen, was dort liegt.
  var StartMenu = class _StartMenu {
    static GROUPS = [
      { key: "walls", options: [["portal", "🌀", "Portal"], ["klassisch", "🧱", "Klassisch"]] },
      { key: "gegner", options: [["solo", "👤", "Solo"], ["hier", "👥", "Duo hier"], ["handy", "📱", "Duo Handy"], ["bot", "🤖", "Roboter"]] },
      { key: "extras", options: [["turbo", "⚡", "Turbo"], ["rocks", "🪨", "Steine"]] }
    ];
    static HILFE = {
      solo: "Allein gegen die Zeit",
      hier: "Zu zweit an diesem Bildschirm",
      handy: "Player 2 scannt gleich einen QR-Code",
      bot: "Du gegen den Roboter"
    };
    static SPERRE_MS = 350;
    // ein Doppel-Tipp am Start soll nicht gleich etwas auswählen
    static IDLE_MS = 3e4;
    // so lange ohne Eingabe → zurück zum Startbildschirm
    #wahl;
    #looks = [];
    #index = 0;
    #skins = /* @__PURE__ */ new Map();
    // eigene Look-Objekte: sonst streiten sich Vorschau und Spielfeld um den Hintergrund-Speicher
    #zeile = 0;
    // Tastatur: 0 = Schlange, 1–3 = Gruppen
    #tasten = false;
    #openedAt = 0;
    #usedAt = 0;
    #lastDraw = 0;
    #box = null;
    #onStart;
    #onClose;
    constructor({ onStart, onClose }) {
      this.#onStart = onStart;
      this.#onClose = onClose;
      const m = GameMode.fromUrl();
      this.#wahl = { walls: m.walls, gegner: m.bot ? "bot" : "solo", turbo: m.turbo, rocks: m.rocks };
    }
    open() {
      const bisher = this.#looks[this.#index]?.id ?? new URLSearchParams(location.search).get("skin") ?? SkinCatalog.DEFAULT;
      this.#looks = SkinCatalog.available();
      const id = this.#looks.some((K) => K.id === bisher) ? bisher : SkinCatalog.DEFAULT;
      this.#index = Math.max(0, this.#looks.findIndex((K) => K.id === id));
      if (!this.#box) this.#build();
      this.#zeile = 0;
      this.#tasten = false;
      this.#openedAt = this.#usedAt = Uhr.now();
      this.#box.hidden = false;
      this.#paint();
    }
    close() {
      if (this.#box) this.#box.hidden = true;
    }
    isIdle(now) {
      return now - this.#usedAt >= _StartMenu.IDLE_MS;
    }
    /** { look, mode: { walls, duo, bot, turbo, rocks }, hier } – hier = Player 2 spielt am selben Gerät */
    getChoice() {
      const w = this.#wahl;
      return {
        look: this.#looks[this.#index].id,
        mode: { walls: w.walls, duo: w.gegner !== "solo", bot: w.gegner === "bot", turbo: w.turbo, rocks: w.rocks },
        hier: w.gegner === "hier"
      };
    }
    tap(x, y) {
      if (Uhr.now() - this.#openedAt < _StartMenu.SPERRE_MS) return;
      this.#tasten = false;
      this.#do(document.elementFromPoint(x, y)?.closest?.("[data-act]")?.dataset.act);
    }
    /** Nächster (+1) oder vorheriger (-1) Look – im Kreis. */
    step(n) {
      this.#index = (this.#index + n + this.#looks.length) % this.#looks.length;
      this.#touchUp();
    }
    start() {
      this.#onStart(this.getChoice());
    }
    /** Pfeiltasten: hoch/runter = Zeile, links/rechts = Wert ändern. */
    key(dir) {
      this.#tasten = true;
      const { x, y } = dir.toVector();
      if (y) this.#zeile = Math.max(0, Math.min(_StartMenu.GROUPS.length, this.#zeile + y));
      else if (this.#zeile === 0) {
        this.step(x);
        return;
      } else {
        const g = _StartMenu.GROUPS[this.#zeile - 1];
        if (g.key === "extras") {
          // links = Turbo, rechts = Steine umschalten
          this.#do(`extras:${g.options[x < 0 ? 0 : 1][0]}`);
          return;
        }
        const i = g.options.findIndex(([id]) => id === this.#wahl[g.key]);
        this.#wahl[g.key] = g.options[Math.max(0, Math.min(g.options.length - 1, i + x))][0];
      }
      this.#touchUp();
    }
    /** Vorschau ca. 30× pro Sekunde malen (gleicher Code wie im Spiel). */
    draw(time) {
      if (time - this.#lastDraw < 33) return;
      this.#lastDraw = time;
      const c = this.#box.querySelector("canvas"), dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth, h = c.clientHeight;
      if (!w || !h) return;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const ctx = c.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const K = this.#looks[this.#index];
      if (!this.#skins.has(K.id)) this.#skins.set(K.id, new K());
      const skin = this.#skins.get(K.id);
      const cols = 10, rows = 4, cell = Math.floor(Math.min((w - 16) / cols, (h - 12) / rows));
      const ox = (w - cols * cell) / 2, oy = (h - rows * cell) / 2;
      skin.drawBoard(ctx, ox, oy, cols * cell, rows * cell, cell, time);
      const pts = [[7, 1], [6, 1], [5, 1], [4, 1], [4, 2], [3, 2], [2, 2], [1, 2]].map(([x, y]) => ({ x: ox + (x + 0.5) * cell, y: oy + (y + 0.5) * cell }));
      pts.ecke = pts.map(() => null);
      pts.pfad = pts;
      skin.drawFood(ctx, ox + 8.7 * cell, oy + 1.5 * cell, cell, 1 + Math.sin(time / 180) * 0.12, time);
      skin.drawSnake(ctx, pts, cell, { x: 1, y: 0 }, time);
    }
    #do(act) {
      if (!act) return;
      const [was, wert] = act.split(":");
      if (was === "start") this.start();
      else if (was === "close") this.#onClose();
      else if (was === "look") this.step(Number(wert));
      else {
        if (was === "extras") this.#wahl[wert] = !this.#wahl[wert];
        else this.#wahl[was] = wert;
        this.#touchUp();
      }
    }
    #touchUp() {
      this.#usedAt = Uhr.now();
      this.#lastDraw = 0;
      this.#paint();
    }
    #build() {
      const box = document.createElement("div");
      box.className = "startmenu";
      const gruppe = (g) => `<div class="sm-row" data-key="${g.key}">${g.options.map(([id, icon, text]) => `<button type="button" tabindex="-1" data-act="${g.key}:${id}"><span>${icon}</span>${text}</button>`).join("")}</div>`;
      box.innerHTML = `<div class="sm-card">
        <button type="button" tabindex="-1" class="sm-x" data-act="close" aria-label="Schließen">✕</button>
        <div class="sm-title">WÄHLE DEIN SPIEL</div>
        <div class="sm-look" data-key="look"><button type="button" tabindex="-1" data-act="look:-1" aria-label="Vorherige Schlange">◀</button><canvas></canvas><button type="button" tabindex="-1" data-act="look:1" aria-label="Nächste Schlange">▶</button></div>
        <div class="sm-name"></div>
        ${_StartMenu.GROUPS.map(gruppe).join("")}
        <div class="sm-help"></div>
        <button type="button" tabindex="-1" class="sm-start" data-act="start">▶ SPIELEN</button>
      </div>`;
      document.body.append(box);
      this.#box = box;
    }
    #paint() {
      const w = this.#wahl, box = this.#box;
      const K = this.#looks[this.#index];
      box.querySelector(".sm-name").textContent = `${K.label}  ·  ${this.#index + 1} / ${this.#looks.length}`;
      box.querySelector(".sm-help").textContent = _StartMenu.HILFE[w.gegner];
      box.querySelectorAll(".sm-row button").forEach((b) => {
        const [key, id] = b.dataset.act.split(":");
        const an = key === "extras" ? w[id] : w[key] === id;
        b.classList.toggle("sel", an);
        b.setAttribute("aria-pressed", String(an));
      });
      const zeilen = ["look", ..._StartMenu.GROUPS.map((g) => g.key)];
      box.querySelectorAll("[data-key]").forEach((z) => z.classList.toggle("fokus", this.#tasten && z.dataset.key === zeilen[this.#zeile]));
    }
  };

  // js/ui/HandyUi.js
  // Nur wenn das Spiel selbst auf einem Handy läuft: Pause-Knopf und die Karten "Pause" und "Game Over" mit großen Knöpfen.
  var HandyUi = class {
    #knopf;
    #karte;
    #stand = "";
    #aktionen;
    constructor(aktionen) {
      this.#aktionen = aktionen;
      this.#knopf = document.createElement("button");
      this.#knopf.className = "h-ui h-pause";
      this.#knopf.setAttribute("aria-label", "Pause");
      this.#knopf.textContent = "II";
      this.#knopf.hidden = true;
      this.#knopf.onclick = () => aktionen.pause();
      this.#karte = document.createElement("div");
      this.#karte.className = "h-ui h-karte";
      this.#karte.hidden = true;
      document.body.append(this.#knopf, this.#karte);
    }
    /** stand: "" | "spiel" | "pause" | "ende" – baut nur neu, wenn sich etwas ändert. */
    zeige(stand, text = {}) {
      if (stand === this.#stand) return;
      this.#stand = stand;
      this.#knopf.hidden = stand !== "spiel";
      this.#karte.hidden = stand !== "pause" && stand !== "ende";
      if (this.#karte.hidden) return;
      const a = this.#aktionen;
      const zeile = (cls, inhalt) => {
        const p = document.createElement("p");
        p.className = cls;
        p.textContent = inhalt;
        return p;
      };
      const knopf = (cls, inhalt, fn) => {
        const b = document.createElement("button");
        b.className = cls;
        b.textContent = inhalt;
        const ab = performance.now() + 400;      // ein letzter Tipp aus dem Spiel soll nichts auslösen
        b.onclick = () => { if (performance.now() >= ab) fn(); };
        return b;
      };
      const teile = [zeile("h-titel", text.titel)];
      if (text.punkte) teile.push(zeile("h-punkte", text.punkte));
      if (text.rekord) teile.push(zeile("h-rekord", text.rekord));
      if (text.info) teile.push(zeile("h-info", text.info));
      teile.push(stand === "pause" ? knopf("h-gross", "Weiterspielen", a.weiter) : knopf("h-gross", "Nochmal spielen", a.nochmal));
      teile.push(knopf("h-klein", stand === "pause" ? "Spiel beenden" : "Anderes Spiel wählen", a.menue));
      this.#karte.replaceChildren(...teile);
    }
  };

  // js/game/Game.js
  var Game = class _Game {
    #state = GameState.DEMO;
    #board = new Board();
    #racers = [];
    // 1 Schlange (Solo/Demo) oder 2 (⚔️ Duo)
    #food = new Food();
    // das normale Produkt – liegt immer da
    #extra = null;
    // Spezial-Kugel – nur manchmal
    #rocks = [];
    // 🪨 Steine (immer dieselbe Liste – der Autopilot kennt sie)
    #pendingRocks = [];
    // 🪨 kommen gleich: { pos, at } – vorher blinkt eine Warnung
    #hero = new DailyHero();
    // 🏆 Held des Tages
    #newHero = false;
    #timer = new RoundTimer();
    #connection;
    // Leitung für Spieler 1: PeerConnection
    #connection2;
    // Leitung für Spieler 2 (eigene Verbindung, eigener QR-Code)
    #keyboard = new LocalInput();
    // Mensch direkt am Gerät: Tastatur oder Touch
    #seat2 = new SeatInput();
    // Player 2 am selben Gerät (⚔️ Duo hier)
    #duoHier = false;
    // spielt Player 2 am selben Gerät?
    #menu = new StartMenu({ onStart: (wahl) => this.#startFromMenu(wahl), onClose: () => this.startDemo() });
    #phone;
    // Handy von Spieler 1
    #phone2;
    // Handy von Spieler 2 (⚔️ Duo)
    #autopilot = new DemoAutopilot();
    // Computer für den Warte-Bildschirm
    #bot = new DemoAutopilot({ mistakes: _Game.BOT_MISTAKES });
    // 🤖 Roboter als Spieler 2 im Duo
    #human = null;
    // Gerät von Spieler 1 (Tastatur oder Handy)
    #human2 = null;
    // Gerät von Spieler 2 (nur Duo)
    #joinUrl = "";
    // Adresse für den QR-Code 
    #joinUrl2 = "";
    // ⚔️ Duo: QR-Code für Spieler 2
    #paired = false;
    // Handy hat gescannt, aber noch nicht SPIELEN gedrückt
    #paired2 = false;
    #demoTickMs = 110;
    // Demo-Schlange fährt in festem Tempo
    #demoMaxLength = 28;
    // zu lang? → neue Demo-Runde
    #player = null;
    // Spieler 1
    #player2 = null;
    // Spieler 2 (⚔️ Duo)
    #renderer;
    // Handy: Bildschirm wurde im Spiel gedreht → Raster vor der nächsten Runde neu berechnen
    #neuPassen = false;
    #malen = false;
    #handyUi = HANDY ? new HandyUi({
      pause: () => this.pause(),
      weiter: () => this.resume(),
      nochmal: () => this.restart(),
      menue: () => {
        this.resume();
        this.leave();
        this.#openMenu();
      }
    }) : null;
    #lastTime = 0;
    #countdownStart = 0;
    #lobbyStart = 0;
    #endReason = "";
    #result = null;
    // ⚔️ Duo: { winner: Racer | null }
    #finalSeconds = 90;
    // Restzeit, die nach Game Over stehen bleibt
    #gameOverAt = 0;
    // wann war Game Over? (für die automatische Rückkehr)
    #autoLeaveMs = 1e4;
    // Kiosk: nach 10 s ohne Entscheidung zurück zur Demo
    #runStart = 0;
    // wann ging's los? (für das "LOS!")
    #demoSkin = 0;
    // Demo zeigt reihum alle Looks (Werbung für die Auswahl)
    static LOBBY_MS = 3e4;
    // ⚔️ so lange wartet das Display auf Spieler 2, dann kommt der 🤖 Roboter
    static BOT_MISTAKES = 0.12;
    // 🤖 so oft (12 % der Schritte) nimmt der Roboter nicht den besten Weg → schlagbar
    static BOT_NAME = "Roboter";
    static ROCKS_START = 3;
    // nur Test am PC: ?rocks=1
    static ROCKS_MAX = 12;
    static ROCK_WARN_MS = 2e3;
    // 🪨 so lange blinkt die Warnung, bevor der Stein da ist
    static RESPAWN_MS = 2e3;
    // ⚔️ Duo: so lange ist eine gecrashte Schlange weg
    static RESPAWN_GHOST_MS = 2e3;
    // ⚔️ … und danach so lange unverwundbar (blinkt)
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {object} connection   Leitung zum Handy (PeerConnection)
     * @param {object} [connection2] Leitung für Spieler 2. 
     *                              (Man nennt das "Dependency Injection": die Leitung wird von außen gereicht.)
     */
    constructor(canvas, connection, connection2 = connection) {
      this.#connection = connection;
      this.#connection2 = connection2;
      this.#phone = new PhoneInput(connection);
      this.#phone2 = new PhoneInput(connection2, { seat: 2 });
      this.#phone.setPartner(this.#phone2);
      this.#phone2.setPartner(this.#phone);
      this.#renderer = new Renderer(canvas);
      this.#keyboard.onAction((action, data) => this.#onAction(action, this.#keyboard, data));
      this.#phone.onAction((action, data) => this.#onAction(action, this.#phone, data));
      this.#phone2.onAction((action, data) => this.#onAction(action, this.#phone2, data));
      window.addEventListener("resize", () => this.#onResize());
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) this.pause();
      });
    }
    start() {
      this.#renderer.resize();
      this.#fitBoard();
      this.#keyboard.start();
      this.#autopilot.start();
      this.#phone.start();
      this.#phone2.start();
      this.#connection.onJoinUrl((url) => {
        this.#joinUrl = url;
        if (url) this.#renderer.setQrText(url, 1);
        if (this.#connection2 === this.#connection) this.#setJoinUrl2(url);
      });
      this.#connection.onPairing?.((on) => {
        this.#paired = on;
      });
      if (this.#connection2 !== this.#connection) {
        this.#connection2.onJoinUrl((url) => this.#setJoinUrl2(url));
        this.#connection2.onPairing?.((on) => {
          this.#paired2 = on;
        });
      }
      if (!HANDY) this.#connection.open();
      this.startDemo();
      requestAnimationFrame(this.#frame);
    }
    /** Warten auf einen Spieler – der Computer spielt solange vor. */
    startDemo() {
      this.#menu.close();
      this.#state = GameState.DEMO;
      this.#player = null;
      this.#player2 = null;
      this.#result = null;
      if (this.#neuPassen) {
        this.#neuPassen = false;
        this.#fitBoard();
      }
      this.#newField();
    }
    /** Handy: Spiel anhalten – per Knopf, beim Drehen oder wenn die Seite in den Hintergrund geht. */
    pause() {
      if (!HANDY || this.#state !== GameState.COUNTDOWN && this.#state !== GameState.RUNNING) return;
      Uhr.halt();
    }
    resume() {
      Uhr.weiter();
      this.#lastTime = Uhr.now();
      this.#keyboard.clear();
    }
    #zeigeHandyUi() {
      if (Uhr.steht) {
        this.#handyUi.zeige("pause", { titel: "Pause", info: window.innerHeight > window.innerWidth !== this.#board.rows > this.#board.cols ? "Dreh dein Handy wieder zurück" : "" });
      } else if (this.#state === GameState.GAME_OVER) {
        const duo = this.#isDuo(), w = this.#result?.winner;
        this.#handyUi.zeige("ende", {
          titel: duo ? w ? `${this.#seatLabel(w)} gewinnt!` : "Unentschieden!" : "Game Over",
          punkte: duo ? this.#racers.map((r) => r.player.getScore()).join(" : ") : `${this.#player.getScore()} Punkte`,
          rekord: this.#newHero ? "🏆 Neuer Tagesrekord!" : this.#heroLine().replace("Held des Tages", "Tagesrekord"),
          info: this.#endReason
        });
      } else {
        this.#handyUi.zeige(this.#state === GameState.COUNTDOWN || this.#state === GameState.RUNNING ? "spiel" : "");
      }
    }
    /** Ein Spieler kommt dazu (per Handy – oder Leertaste im Test-Modus). */
    join(player) {
      this.#player = player;
      const m = player.getMode();
      if (m.bot) this.#addBot();
      else if (m.duo && this.#duoHier) this.#addLocalPlayer();
      else if (m.duo) this.#openLobby();
      else this.startCountdown();
    }
    /** 3 – 2 – 1 … (Solo oder ⚔️ Duo – je nachdem, ob Spieler 2 da ist) */
    startCountdown() {
      this.#result = null;
      if (this.#neuPassen) {
        this.#neuPassen = false;
        this.#fitBoard();
      }
      this.#state = GameState.COUNTDOWN;
      this.#newField(this.#player.getMode());
      this.#player.resetScore();
      this.#player2?.resetScore();
      this.#racers.forEach((r) => r.input.clear());
      this.#countdownStart = Uhr.now();
      this.#notifyAll("countdown");
    }
    /**
     * Ein Spielschritt für EINE Schlange – wie im Aktivitätsdiagramm "Spielschleife":
     * Eingabe → bewegen → Wand/Körper/Gegner? → Futter? → Kugel?
     * @returns {boolean} false = Feld wurde neu aufgebaut (Demo) oder Runde ist vorbei
     */
    step(racer) {
      const demo = this.#isDemo();
      const snake = racer.snake;
      const dir = racer.input.nextDirection((d) => snake.canTurn(d), snake.getDirection());
      if (dir) {
        snake.setDirection(dir);
        if (!demo && racer.input !== this.#bot) this.#timer.registerInput();
      }
      const mode = this.#mode();
      snake.move(mode.isPortal() ? this.#board : null);
      let kopf = snake.head();
      const gegner = this.#racers.find((r) => r !== racer && r.alive);
      const raus = !this.#board.isInside(kopf);
      const gegnerTreffer = !!gegner && gegner.snake.occupies(kopf);
      if (raus || snake.hitsSelf() || this.#isRock(kopf) || gegnerTreffer) {
        if (!demo && this.#survive(racer, kopf)) {
          if (raus) {
            snake.wrapHead(this.#board);
            kopf = snake.head();
          }
        } else {
          if (demo) {
            this.#newField();
            return false;
          }
          const kopfAnKopf = gegnerTreffer && gegner.snake.head().equals(kopf);
          this.#crash(racer, this.#isRock(kopf) ? "ein Stein!" : gegnerTreffer ? kopfAnKopf ? "Kopf an Kopf!" : "in den Gegner!" : "Kollision!");
          if (kopfAnKopf && !gegner.isGhost()) this.#crash(gegner, "Kopf an Kopf!");
          if (!this.#isDuo()) this.#endRound();
          return false;
        }
      }
      if (!demo && racer.powerIs(Power.MAGNET)) this.#pullFood(kopf);
      if (this.#food.isAt(kopf)) {
        snake.grow();
        this.#renderer.burst(kopf, this.#board);
        this.#food.respawn(this.#board, snake, this.#taken(racer));
        if (!demo) {
          const p = racer.points(this.#food.getPoints());
          this.#renderer.popup(kopf, this.#board, `+${p}`);
          racer.player.addPoints(p);
          this.#timer.speedUp();
          this.#addTestRocks(racer);
          if (HANDY && racer.input !== this.#bot) navigator.vibrate?.(12);
          this.#sendScore(racer);
        }
        this.#maybeSpawnExtra();
      }
      if (this.#extra?.isAt(kopf)) this.#eatExtra(racer, kopf, demo);
      if (demo && snake.getSegments().length > this.#demoMaxLength) {
        this.#newField();
        return false;
      }
      return true;
    }
    /** "Erneut spielen": gleiche Spieler, neue Runde, zurück zum Countdown. */
    restart() {
      if (this.#state === GameState.GAME_OVER) this.startCountdown();
    }
    /** "Spiel verlassen": zurück zum Warte-Bildschirm (im Duo verlassen beide). */
    leave() {
      this.#phone.release();
      this.#phone2.release();
      this.#human = null;
      this.#human2 = null;
      this.#keyboard.setPartner(null);
      this.#closeLobby();
      this.startDemo();
    }
    /**
     * Nur zum Testen am PC (Adresse mit ?test=1, dann in der Konsole: snakeTest.eat('TURBO')):
     * Schlange von Spieler 1 (oder 2) frisst sofort eine Spezial-Kugel dieser Sorte.
     */
    testEat(kindName, seat = 1) {
      const kind = FoodKind[kindName], racer = this.#racers.find((r) => r.seat === seat) ?? this.#racers[0];
      if (!(kind instanceof FoodKind) || !racer) return false;
      this.#extra = new Food(kind);
      this.#eatExtra(racer, racer.snake.head(), this.#isDemo());
      return true;
    }
    /** Nur zum Testen: welche Looks fahren gerade? (z. B. ['kaffee', 'toon']) */
    testLooks() {
      return this.#racers.map((r) => r.look);
    }
    /** Nur zum Testen: Zustand auf einen Blick (Schlangen, Futter, Felder). */
    testInfo() {
      return {
        state: this.#state,
        cols: this.#board.cols,
        rows: this.#board.rows,
        food: this.#food.getPosition() && { x: this.#food.getPosition().x, y: this.#food.getPosition().y },
        racers: this.#racers.map((r) => ({
          seat: r.seat,
          look: r.look,
          alive: r.alive,
          len: r.snake.getSegments().length,
          head: { x: r.snake.head().x, y: r.snake.head().y },
          dir: r.snake.getDirection().name,
          score: r.player?.getScore() ?? 0,
          bot: r.input === this.#bot,
          ghost: r.isGhost(),
          effects: r.effects().map((e) => e.kind.id),
          ms: Math.round(this.#tickMs(r, Uhr.now()))
        })),
        rocks: this.#rocks.length,
        pending: this.#pendingRocks.length,
        extra: this.#extra?.getKind().name ?? null,
        walls: this.#mode().walls,
        duo: this.#isDuo()
      };
    }
    // ---------------- ⚔️ Duo: Warten auf Spieler 2 ----------------
    /** Player 2 spielt am selben Gerät (andere Bildschirmhälfte / Pfeiltasten). */
    #addLocalPlayer() {
      this.#human2 = this.#seat2;
      this.#keyboard.setPartner(this.#seat2);
      this.#player2 = new Player(Player.defaultName(2), _Game.#otherLook(this.#player.getSkin()), this.#player.getMode());
      this.startCountdown();
    }
    #openLobby() {
      this.#state = GameState.LOBBY;
      this.#lobbyStart = Uhr.now();
      this.#phone2.accept(true);
      if (this.#connection2 !== this.#connection) this.#connection2.open();
      this.#phone.notify("lobby");
    }
    /** Spieler 2 kommt nicht mehr dazu (Zeit um, Spieler 1 will allein, oder alles vorbei). */
    #closeLobby() {
      this.#phone2.accept(false);
      if (this.#connection2 !== this.#connection && !this.#human2) this.#connection2.close?.();
      this.#paired2 = false;
    }
    /** 🤖 Der Roboter wird Spieler 2 (gewählt – oder niemand hat den zweiten QR-Code gescannt). */
    #addBot() {
      this.#closeLobby();
      this.#human2 = this.#bot;
      const look = _Game.#otherLook(this.#player.getSkin());
      if (!this.#player.getMode().bot) {
        this.#player = new Player(this.#soloName(), this.#player.getSkin(), this.#player.getMode().vsBot());
      }
      this.#player2 = new Player(_Game.BOT_NAME, look, this.#player.getMode());
      this.#phone.notify("duo");
      this.startCountdown();
    }
    /** Spieler 1 will nicht warten → allein spielen. */
    #startSolo() {
      this.#closeLobby();
      this.#player = new Player(this.#soloName(), this.#player.getSkin(), this.#player.getMode().solo());
      this.startCountdown();
    }
    #setJoinUrl2(url) {
      this.#joinUrl2 = url;
      if (url) this.#renderer.setQrText(url, 2);
    }
    // ---------------- private Helfer ----------------
    #isDemo() {
      return [GameState.DEMO, GameState.MENU, GameState.LOBBY].includes(this.#state);
    }
    #isDuo() {
      return this.#racers.length > 1;
    }
    /** Nur zwei Menschen brauchen Nummern: "PLAYER 1" / "PLAYER 2" – gegen den Roboter reicht "PLAYER". */
    #seatLabel(racer) {
      if (racer.input === this.#bot) return "🤖 ROBOTER";
      return this.#human2 === this.#bot ? "PLAYER" : `PLAYER ${racer.seat}`;
    }
    /** Doch kein Duo (Roboter oder allein)? Dann heißt "Player 1" wieder "Player". */
    #soloName() {
      const name = this.#player.getName();
      return name === Player.defaultName(1) ? Player.defaultName() : name;
    }
    /** Schlange kaputt: Funken, Wackeln, und sie fährt nicht mehr. */
    #crash(racer, reason) {
      if (!racer.alive) return;
      racer.alive = false;
      racer.crashReason = reason;
      racer.crashes++;
      if (HANDY && racer.input !== this.#bot) navigator.vibrate?.([50, 40, 50]);
      racer.power = null;
      racer.boosts.clear();
      this.#renderer.explode(racer.snake, this.#board);
      if (this.#isDuo()) {
        racer.respawnAt = Uhr.now() + _Game.RESPAWN_MS;
        this.#renderer.popup(this.#board.wrap(racer.snake.head()), this.#board, `💥 ${reason}`);
        this.#renderer.crash();
        this.#sendScore(racer);
      }
    }
    /** ⚔️ Duo: Schlange kommt zurück – frisch (Länge 3), an einem freien Platz weit weg vom Gegner, 2 s unverwundbar. */
    #respawn(racer, now) {
      const platz = this.#safeSpawn(racer);
      racer.snake = new Snake(platz.pos, 3, platz.dir);
      racer.alive = true;
      racer.acc = 0;
      racer.ghostUntil = now + _Game.RESPAWN_GHOST_MS;
      racer.input.clear();
      if (racer.input === this.#bot) this.#aimBot();
      this.#renderer.burst(platz.pos, this.#board);
      this.#renderer.popup(platz.pos, this.#board, `${this.#seatLabel(racer)} ZURÜCK!`);
    }
    /** Freier Startplatz: die nächsten 6 Felder in Fahrtrichtung frei, mindestens 8 Felder vom Gegner-Kopf weg. */
    #safeSpawn(racer) {
      const dirs = [Direction.RIGHT, Direction.LEFT, Direction.DOWN, Direction.UP];
      const portal = this.#mode().isPortal();
      const besetzt = new Set([...this.#rocks, ...this.#pendingCells(), ...this.#otherSegments(racer)].map((p) => `${p.x},${p.y}`));
      const gegner = this.#racers.find((r) => r !== racer);
      let bester = null;
      for (let versuch = 0; versuch < 300; versuch++) {
        const pos = new Position(2 + Math.floor(Math.random() * (this.#board.cols - 4)), 2 + Math.floor(Math.random() * (this.#board.rows - 4)));
        const dir = dirs[Math.floor(Math.random() * 4)];
        const v = dir.toVector();
        let frei = true;
        for (let n = -2; n <= 6 && frei; n++) {
          let p = new Position(pos.x + v.x * n, pos.y + v.y * n);
          if (portal) p = this.#board.wrap(p);
          if (!this.#board.isInside(p) || besetzt.has(`${p.x},${p.y}`)) frei = false;
        }
        if (!frei) continue;
        const weit = gegner?.alive ? Math.abs(pos.x - gegner.snake.head().x) + Math.abs(pos.y - gegner.snake.head().y) : 99;
        if (weit >= 8) return { pos, dir };
        if (!bester) bester = { pos, dir };
      }
      return bester ?? { pos: this.#board.center(), dir: Direction.RIGHT };
    }
    /** Vielleicht taucht eine Spezial-Kugel auf (nie zwei gleichzeitig). */
    #maybeSpawnExtra() {
      if (this.#extra) return;
      const kind = FoodKind.rollSpecial();
      if (!kind) return;
      this.#extra = new Food(kind);
      this.#extra.respawn(this.#board, this.#racers[0].snake, [this.#food.getPosition(), ...this.#rocks, ...this.#pendingCells(), ...this.#otherSegments(this.#racers[0])]);
    }
    /** Spezial-Kugel gefressen → Wirkung je nach Sorte. */
    #eatExtra(racer, kopf, demo) {
      const kind = this.#extra.getKind();
      this.#extra = null;
      this.#renderer.burst(kopf, this.#board);
      const now = Uhr.now();
      if (demo) return;
      if (kind.points) racer.player.addPoints(racer.points(kind.points, now));
      if (kind === FoodKind.GOLD) {
        racer.snake.grow();
        this.#renderer.popup(kopf, this.#board, `★ +${racer.points(kind.points, now)}`);
      } else if (kind === FoodKind.POWER) {
        const kraft = Power.random();
        racer.power = { kind: kraft, until: now + kraft.durationMs };
        this.#renderer.popup(kopf, this.#board, `${kraft.icon} ${kraft.name.toUpperCase()}!`);
        this.#renderer.burst(kopf, this.#board);
      } else if (kind === FoodKind.TURBO) {
        racer.addBoost(Boost.TURBO, now);
        this.#renderer.popup(kopf, this.#board, "⚡ TURBO!");
      } else if (kind === FoodKind.ROCKS) {
        this.#renderer.popup(kopf, this.#board, "🪨 VORSICHT – STEINE!");
        this.#dropRocks(3, now);
      }
      this.#sendScore(racer);
    }
    /** Ein anderer Look (nur VOR dem Spiel: 🤖 Roboter / Spieler 2 mit gleichem Look wie Spieler 1). */
    static #otherLook(jetzt) {
      const looks = SkinCatalog.available().map((K) => K.id).filter((id) => id !== jetzt && id !== "regenbogen");
      return looks[Math.floor(Math.random() * looks.length)] ?? jetzt;
    }
    /** 🪨 n Steine "ankündigen": erst blinkt eine Warnung, nach 2 s liegt der Stein da. */
    #dropRocks(n, now) {
      for (let i = 0; i < n && this.#rocks.length + this.#pendingRocks.length < _Game.ROCKS_MAX; i++) {
        const p = this.#freeRockCell();
        if (p) this.#pendingRocks.push({ pos: p, at: now + _Game.ROCK_WARN_MS });
      }
    }
    /** Angekündigte Steine landen – außer gerade liegt eine Schlange oder Futter darauf. */
    #landRocks(now) {
      const fällig = this.#pendingRocks.filter((r) => now >= r.at);
      if (!fällig.length) return;
      this.#pendingRocks = this.#pendingRocks.filter((r) => now < r.at);
      for (const { pos } of fällig) {
        const besetzt = this.#racers.some((r) => r.snake.occupies(pos)) || this.#food.isAt(pos) || this.#extra?.isAt(pos);
        if (!besetzt) this.#rocks.push(pos);
      }
    }
    /** Freies Feld für einen Stein – nie direkt vor oder neben einem Kopf. */
    #freeRockCell() {
      const vorKöpfen = this.#racers.flatMap((r) => {
        const k = r.snake.head(), v = r.snake.getDirection().toVector();
        return [1, 2, 3, 4].map((n) => this.#board.wrap(new Position(k.x + v.x * n, k.y + v.y * n)));
      });
      const besetzt = [
        this.#food.getPosition(),
        ...this.#takenByExtra(),
        ...this.#rocks,
        ...this.#pendingCells(),
        ...vorKöpfen,
        ...this.#racers.flatMap((r) => r.snake.getSegments())
      ];
      for (let versuch = 0; versuch < 30; versuch++) {
        const p = this.#board.randomFreeCell(besetzt);
        if (!p) return null;
        if (this.#racers.some((r) => Math.abs(p.x - r.snake.head().x) + Math.abs(p.y - r.snake.head().y) <= 2)) continue;
        return p;
      }
      return null;
    }
    #pendingCells() {
      return this.#pendingRocks.map((r) => r.pos);
    }
    /** Crash – aber 🛡️ Schild oder "Geist"? Dann überlebt die Schlange. */
    #survive(racer, kopf) {
      const jetzt = Uhr.now();
      if (racer.isGhost(jetzt)) return true;
      if (!racer.powerIs(Power.SHIELD, jetzt)) return false;
      racer.power = null;
      racer.ghostUntil = jetzt + Power.GHOST_MS;
      this.#renderer.popup(this.#board.wrap(kopf), this.#board, "🛡️ GERETTET!");
      this.#renderer.burst(this.#board.wrap(kopf), this.#board);
      this.#sendScore(racer);
      return true;
    }
    /** 🧲 Magnet: Futter rutscht ein Feld näher zum Kopf (wenn es nah genug ist und das Feld frei). */
    #pullFood(kopf) {
      const f = this.#food.getPosition();
      let dx = kopf.x - f.x, dy = kopf.y - f.y;
      if (this.#mode().isPortal()) {
        const c = this.#board.cols, r = this.#board.rows;
        if (Math.abs(dx) > c / 2) dx -= Math.sign(dx) * c;
        if (Math.abs(dy) > r / 2) dy -= Math.sign(dy) * r;
      }
      const weit = Math.abs(dx) + Math.abs(dy);
      if (weit <= 1 || weit > Power.MAGNET_RANGE) return;
      const schritt = Math.abs(dx) >= Math.abs(dy) ? new Position(Math.sign(dx), 0) : new Position(0, Math.sign(dy));
      const ziel = this.#board.wrap(f.add(schritt));
      const besetzt = this.#racers.some((r) => r.snake.occupies(ziel)) || this.#isRock(ziel) || this.#extra?.isAt(ziel);
      if (!besetzt) this.#food.moveTo(ziel);
    }
    #isRock(pos) {
      return this.#rocks.some((r) => r.equals(pos));
    }
    /** Nur Test am PC (?rocks=1): Start mit 3 Steinen, alle 50 Punkte einer mehr. */
    #addTestRocks(racer) {
      if (!this.#mode().rocks || !racer.player) return;
      const soll = Math.min(_Game.ROCKS_MAX, _Game.ROCKS_START + Math.floor(racer.player.getScore() / 50));
      while (this.#rocks.length < soll) {
        const p = this.#freeRockCell();
        if (!p) break;
        this.#rocks.push(p);
      }
    }
    /** Spielart: Spieler hat gewählt – die Demo zeigt immer den Standard (🌀 Portal). */
    #mode() {
      return this.#player && !this.#isDemo() ? this.#player.getMode() : GameMode.DEFAULT;
    }
    /** Felder, auf denen gerade ein Extra liegt (damit nichts übereinander liegt). */
    #takenByExtra() {
      return this.#extra ? [this.#extra.getPosition()] : [];
    }
    /** Körper der ANDEREN Schlangen */
    #otherSegments(racer) {
      return this.#racers.filter((r) => r !== racer).flatMap((r) => r.snake.getSegments());
    }
    /** Was darf das neue Futter nicht treffen? (Extra, Steine, Warnungen, andere Schlangen) */
    #taken(racer) {
      return [...this.#takenByExtra(), ...this.#rocks, ...this.#pendingCells(), ...this.#otherSegments(racer)];
    }
    /** Punkte + aktive Kraft an das Handy dieses Spielers (lokaler Modus). */
    #sendScore(racer) {
      if (!racer.player) return;
      const input = racer.seat === 2 ? this.#phone2 : this.#phone;
      input.notify("score", { score: racer.player.getScore(), power: racer.effectId() });
    }
    #notifyAll(type, data) {
      this.#phone.notify(type, data);
      if (this.#human2 === this.#phone2) this.#phone2.notify(type, data);
    }
    #endRound() {
      const duo = this.#isDuo();
      this.#state = GameState.GAME_OVER;
      this.#finalSeconds = this.#timer.remainingSeconds();
      this.#gameOverAt = Uhr.now();
      const crashed = this.#racers.filter((r) => !r.alive);
      if (crashed.length && !duo) this.#renderer.crash();
      this.#racers.forEach((r) => {
        r.power = null;
        r.boosts.clear();
        r.alive = true;
      });
      if (duo) {
        const [a, b] = this.#racers;
        const sa = a.player.getScore(), sb = b.player.getScore();
        const winner = sa === sb ? null : sa > sb ? a : b;
        this.#result = { winner };
        this.#endReason = `${this.#timer.isIdle() ? "Zu lange nichts gedrückt" : "Die Zeit ist um!"}  ·  Crashs ${a.crashes} : ${b.crashes}`;
      } else {
        this.#result = null;
        this.#endReason = crashed.length ? `Autsch – ${crashed[0].crashReason}` : this.#timer.isIdle() ? "Zu lange nichts gedrückt" : "Die Zeit ist um!";
      }
      this.#newHero = false;
      for (const r of this.#racers) {
        if (r.input === this.#bot) continue;
        if (this.#hero.submit(r.player.getName(), r.player.getScore())) this.#newHero = true;
      }
      const held = this.#hero.get();
      for (const r of this.#racers) {
        const input = r.seat === 2 ? this.#phone2 : this.#phone;
        const gewonnen = duo ? this.#result.winner === r ? "🏆 Gewonnen!" : this.#result.winner ? "Verloren" : "Unentschieden" : "";
        input.notify("gameover", {
          score: r.player.getScore(),
          reason: [gewonnen, this.#endReason].filter(Boolean).join(" · "),
          best: held?.score ?? 0,
          heroName: held?.name ?? "",
          record: this.#newHero && held?.name === r.player.getName(),
          autoLeave: this.#autoLeaveMs / 1e3
        });
      }
    }
    /**
     * Aktionen von Tastatur oder Handy. "source" sagt, von welchem Gerät sie kommt.
     *  join  (Handy will spielen) · start (spielen / erneut) · leave (beenden)
     */
    #onAction(action, source, data) {
      if (this.#state === GameState.MENU && source === this.#keyboard) {
        this.#menuAction(action, data);
        return;
      }
      if (action === "swipe") return;
      // Wischen lenkt nur (und blättert im Menü)
      const frei = this.#state === GameState.DEMO || this.#state === GameState.MENU;
      if (action === "tap") {
        if (HANDY && this.#state === GameState.GAME_OVER) return;
        // Handy: dafür gibt es die Knöpfe auf der Karte
        // Touch: Tippen startet. Nach Game Over / in der Lobby kurz warten, damit ein letzter Tipp nichts auslöst.
        const seit = { [GameState.GAME_OVER]: this.#gameOverAt, [GameState.LOBBY]: this.#lobbyStart }[this.#state];
        if (!frei && !(Uhr.now() - seit >= 800)) return;
        action = "start";
      }
      if (action === "join") {
        if (source === this.#phone2) {
          if (this.#state === GameState.LOBBY) this.#secondJoins(data);
          else this.#phone2.reject();
        } else if (frei) {
          this.#phone.welcome({ seat: 1, duo: data?.mode?.duo === true });
          this.#duoHier = false;
          this.#beginWith(this.#phone, data?.name, data?.skin, data?.mode);
        } else {
          this.#phone.reject();
        }
      } else if (action === "start") {
        if (frei && source === this.#keyboard) this.#openMenu();
        else if (this.#state === GameState.LOBBY && source === this.#human) this.#startSolo();
        else if (source === this.#human || this.#human2 && source === this.#human2) this.restart();
      } else if (action === "leave") {
        if (!frei && (source === this.#human || this.#human2 && source === this.#human2)) this.leave();
      }
    }
    /** Am Display getippt → Schlange und Spielart wählen (die Demo läuft dahinter weiter). */
    #openMenu() {
      this.#state = GameState.MENU;
      this.#keyboard.clear();
      this.#menu.open();
    }
    #menuAction(action, data) {
      if (action === "tap") this.#menu.tap(data.x, data.y);
      else if (action === "start") this.#menu.start();
      else if (action === "leave") this.startDemo();
      else if (action === "swipe") {
        this.#keyboard.endTouch();
        // ein Wisch = eine Schlange weiter, wie am Handy: nach links = nächste
        if (data === Direction.LEFT) this.#menu.step(1);
        else if (data === Direction.RIGHT) this.#menu.step(-1);
      }
    }
    #startFromMenu({ look, mode, hier }) {
      this.#duoHier = hier;
      this.#beginWith(this.#keyboard, "", look, mode);
    }
    /** Wunschname vom Handy (optional) – sonst "Player" (Duo: "Player 1"). */
    #beginWith(device, wunschName, wunschLook, wunschModus) {
      this.#human = device;
      this.#human2 = null;
      this.#player2 = null;
      this.#menu.close();
      this.#keyboard.setPartner(null);
      const look = wunschLook ?? new URLSearchParams(location.search).get("skin");
      const modus = wunschModus ? GameMode.from(wunschModus) : GameMode.fromUrl();
      const name = Player.cleanName(wunschName) || Player.defaultName(modus.duo && !modus.bot ? 1 : 0);
      this.join(new Player(name, SkinCatalog.has(look) ? look : SkinCatalog.DEFAULT, modus));
    }
    /** ⚔️ Spieler 2 ist da → Countdown für beide. Gleicher Look wie Spieler 1? Dann bekommt er einen anderen. */
    #secondJoins(data) {
      this.#phone2.accept(false);
      this.#phone2.welcome({ seat: 2, duo: true });
      this.#human2 = this.#phone2;
      const name = Player.cleanName(data?.name) || Player.defaultName(2);
      let look = SkinCatalog.has(data?.skin) ? data.skin : SkinCatalog.DEFAULT;
      if (look === this.#player.getSkin()) look = _Game.#otherLook(look);
      this.#player2 = new Player(name, look, this.#player.getMode());
      this.#phone.notify("duo");
      this.startCountdown();
    }
    /** Neues Feld: Schlange(n), Futter (+ Steine, wenn ?rocks=1). */
    #newField(mode = GameMode.DEFAULT) {
      const c = this.#board.center();
      if (this.#isDemo()) {
        this.#demoSkin++;
        this.#racers = [new Racer({ snake: new Snake(c), input: this.#autopilot, look: this.#demoLook() })];
      } else if (this.#player2) {
        const quer = this.#board.cols >= this.#board.rows;
        const a = quer ? new Position(Math.floor(this.#board.cols * 0.25), Math.floor(this.#board.rows * 0.3)) : new Position(Math.floor(this.#board.cols * 0.3), Math.floor(this.#board.rows * 0.25));
        const b = quer ? new Position(this.#board.cols - 1 - a.x, this.#board.rows - 1 - a.y) : new Position(this.#board.cols - 1 - a.x, this.#board.rows - 1 - a.y);
        this.#racers = [
          new Racer({ snake: new Snake(a, 3, quer ? Direction.RIGHT : Direction.DOWN), input: this.#human, player: this.#player, seat: 1, look: this.#player.getSkin() }),
          new Racer({ snake: new Snake(b, 3, quer ? Direction.LEFT : Direction.UP), input: this.#human2, player: this.#player2, seat: 2, look: this.#player2.getSkin() })
        ];
      } else {
        this.#racers = [new Racer({ snake: new Snake(c), input: this.#human, player: this.#player, seat: 1, look: this.#player.getSkin() })];
      }
      this.#rocks.length = 0;
      this.#pendingRocks = [];
      this.#extra = null;
      const erste = this.#racers[0];
      if (mode.rocks) for (let i = 0; i < _Game.ROCKS_START; i++) {
        const p = this.#freeRockCell();
        if (p) this.#rocks.push(p);
      }
      this.#food.respawn(this.#board, erste.snake, this.#taken(erste));
      this.#autopilot.setTarget(erste.snake, this.#food, this.#board, { portal: mode.isPortal(), rocks: this.#rocks });
      this.#aimBot(mode);
    }
    /** 🤖 Roboter kennt seine (aktuelle) Schlange, Futter, Steine und den Gegner. Nach jedem Neustart der Schlange neu. */
    #aimBot(mode = this.#mode()) {
      const robo = this.#racers.find((r) => r.input === this.#bot);
      if (!robo) return;
      const gegner = this.#racers.find((r) => r !== robo);
      this.#bot.setTarget(robo.snake, this.#food, this.#board, {
        portal: mode.isPortal(),
        rocks: this.#rocks,
        others: () => {
          if (!gegner?.alive) return [];
          const k = gegner.snake.head(), v = gegner.snake.getDirection().toVector();
          const vorn = [1, 2].map((n) => this.#board.wrap(new Position(k.x + v.x * n, k.y + v.y * n)));
          return [...gegner.snake.getSegments(), ...vorn];
        }
      });
    }
    #fitBoard() {
      const { width, height } = this.#renderer.availableSize();
      if (HANDY) this.#board.fitHandy(width, height);
      else this.#board.fitTo(width, height);
    }
    /** Bildschirm gedreht oder Fenster verändert → Raster neu berechnen, zurück zum Start. */
    #onResize() {
      this.#renderer.resize();
      if (HANDY && (this.#state === GameState.COUNTDOWN || this.#state === GameState.RUNNING)) {
        const { width, height } = this.#renderer.availableSize();
        const gedreht = height > width !== this.#board.rows > this.#board.cols;
        this.#board.rescale(width, height);
        if (gedreht && this.#state === GameState.COUNTDOWN) {
          this.#neuPassen = true;
          this.startCountdown();
          return;
        }
        if (gedreht) this.pause();
        this.#neuPassen = true;
        this.#malen = true;
        return;
      }
      if (HANDY && this.#state === GameState.GAME_OVER) {
        const { width, height } = this.#renderer.availableSize();
        this.#board.rescale(width, height);
        this.#neuPassen = true;
        return;
      }
      this.#fitBoard();
      if ([GameState.COUNTDOWN, GameState.RUNNING, GameState.GAME_OVER].includes(this.#state) && this.#player) this.startCountdown();
      else if (this.#state === GameState.LOBBY || this.#state === GameState.MENU) this.#newField();
      else this.startDemo();
    }
    /**
     * Die Spiel-Uhr (läuft ca. 60× pro Sekunde):
     *  - LOGIK: feste Schritte – jede Schlange in ihrem eigenen Takt (⚡ Turbo / 🐢 Zeitlupe)
     *  - BILD:  jedes Mal neu malen, mit "alpha" zwischen zwei Schritten → flüssig
     */
    #frame = (zeit) => {
      if (HANDY) this.#zeigeHandyUi();
      if (Uhr.steht && !this.#malen) {
        requestAnimationFrame(this.#frame);
        return;
      }
      this.#malen = false;
      const time = Uhr.steht ? Uhr.now() : zeit - Uhr.versatz;
      const delta = Math.max(0, Math.min(time - this.#lastTime, 250));
      this.#lastTime = time;
      this.#keyboard.setTouchMode(this.#state === GameState.RUNNING || this.#state === GameState.COUNTDOWN ? "steer" : "ui");
      if (this.#state === GameState.COUNTDOWN && time - this.#countdownStart >= 3e3) {
        this.#state = GameState.RUNNING;
        this.#timer.start(this.#player.getMode().turbo, HANDY ? Infinity : this.#isDuo() ? 20 : 10);
        this.#notifyAll("play");
        this.#racers.forEach((r) => {
          r.acc = 0;
        });
        this.#runStart = time;
      }
      if (this.#state === GameState.MENU) {
        const taste = this.#keyboard.nextDirection();
        if (taste) this.#menu.key(taste);
        this.#menu.draw(time);
        if (this.#menu.isIdle(time)) this.startDemo();
      }
      if (this.#state === GameState.LOBBY && time - this.#lobbyStart >= _Game.LOBBY_MS) this.#addBot();
      if (!HANDY && this.#state === GameState.GAME_OVER && time - this.#gameOverAt >= this.#autoLeaveMs) {
        this.leave();
      }
      const bewegt = this.#state === GameState.RUNNING || this.#isDemo();
      if (bewegt) {
        const startState = this.#state;
        for (const racer of [...this.#racers]) {
          if (!racer.alive) continue;
          const eilt = this.#state === GameState.RUNNING && racer.input.isPending((d) => racer.snake.canTurn(d), racer.snake.getDirection());
          racer.acc += delta * (eilt ? InputSource.EILE : 1);
          let ms = this.#tickMs(racer, time);
          while (this.#state === startState && this.#racers.includes(racer) && racer.alive && racer.acc >= ms) {
            racer.acc -= ms;
            if (!this.step(racer)) break;
            ms = this.#tickMs(racer, time);
          }
        }
        if (this.#extra?.isExpired()) this.#extra = null;
        this.#landRocks(time);
        if (this.#state === GameState.RUNNING && this.#timer.isTimeUp()) this.#endRound();
      }
      if (this.#state === GameState.RUNNING) {
        for (const r of this.#racers) if (!r.alive && r.respawnAt && time >= r.respawnAt) this.#respawn(r, time);
      }
      for (const r of this.#racers) {
        if (r.expire(time) && r.player && this.#state === GameState.RUNNING) this.#sendScore(r);
      }
      const duo = this.#isDuo();
      const gameOver = this.#state === GameState.GAME_OVER;
      const lead = this.#racers[0];
      this.#renderer.draw({
        board: this.#board,
        racers: this.#racers.filter((r) => r.alive || gameOver || !duo).map((r) => {
          const ms = this.#tickMs(r, time);
          return {
            snake: r.snake,
            skin: r.look,
            // Look bleibt das ganze Spiel gleich
            alpha: bewegt && r.alive ? Math.min(1, r.acc / ms) : 1,
            opacity: gameOver ? this.#result?.winner === r ? 0.55 : 0.2 : r.isGhost(time) ? 0.35 + 0.25 * Math.abs(Math.sin(time / 60)) : 1,
            // Game Over / Schild-Geist: durchsichtig
            turbo: r.hasBoost(Boost.TURBO, time),
            tag: duo ? { text: r.input === this.#bot ? "🤖" : String(r.seat), color: r.color } : null,
            halo: duo ? r.color : null
            // ⚔️ Leucht-Spur in der Spielerfarbe → jede Schlange gut sichtbar
          };
        }),
        boardSkin: duo ? null : lead.look,
        // ⚔️ Duo: neutraler Hintergrund
        food: this.#food,
        extra: this.#extra,
        rocks: this.#rocks,
        pendingRocks: this.#pendingRocks,
        mode: this.#mode(),
        effects: !duo && lead.player ? lead.effects(time) : [],
        duo: duo ? this.#racers.map((r) => ({
          name: r.player.getName(),
          score: r.player.getScore(),
          color: r.color,
          seat: r.seat,
          bot: r.input === this.#bot,
          effects: r.effects(time)
        })) : null,
        score: this.#player ? this.#player.getScore() : 0,
        name: this.#player ? this.#player.getName() : "",
        seconds: this.#hudSeconds(),
        hud: !this.#isDemo(),
        // im Warte-Bildschirm keine Punkte/Zeit
        overlay: this.#overlay(time),
        time
      });
      requestAnimationFrame(this.#frame);
    };
    /** Look der Demo-Schlange: reihum alle, die es gerade gibt (in der Saison z. B. auch 🥂 Gold). */
    #demoLook() {
      const looks = SkinCatalog.available();
      return looks[this.#demoSkin % looks.length].id;
    }
    #tickMs(racer, now) {
      if (this.#isDemo()) return this.#demoTickMs;
      return racer.interval(this.#timer.tickMs, now);
    }
    #hudSeconds() {
      if (this.#state === GameState.RUNNING) return this.#timer.remainingSeconds();
      if (this.#state === GameState.GAME_OVER) return this.#finalSeconds;
      return 90;
    }
    /** "🏆 Held des Tages: Mia · 340" – oder leer, wenn heute noch niemand gespielt hat. */
    #heroLine() {
      const h = this.#hero.get();
      return h ? `🏆 Held des Tages: ${h.name} · ${h.score}` : "";
    }
    /** Kurze Hilfe im Countdown – nur, wenn direkt am Gerät gespielt wird. */
    #steerHint() {
      if (this.#human !== this.#keyboard) return "";
      if (this.#human2 !== this.#seat2) return HANDY ? "Wische irgendwo in die gewünschte Richtung" : "Wische in die Richtung, in die die Schlange fahren soll";
      const quer = window.innerWidth >= window.innerHeight;
      if (HANDY) return `Player 1 wischt ${quer ? "links" : "oben"}  ·  Player 2 ${quer ? "rechts" : "unten"}`;
      return `Player 1 wischt ${quer ? "links" : "oben"} (WASD)  ·  Player 2 ${quer ? "rechts" : "unten"} (Pfeiltasten)`;
    }
    /** Welcher Text liegt gerade über dem Spielfeld? (Der Renderer malt ihn nur.) */
    #overlay(time) {
      switch (this.#state) {
        case GameState.DEMO:
          if (HANDY) return { title: "SNAKE", subtitle: "Tippen & losspielen!", hint: "Am Computer geöffnet wird dein Handy zum Controller", hand: "offline", veil: 0.3 };
          if (this.#paired) {
            return { title: "SNAKE", subtitle: "📱 Handy verbunden!", hint: "Tippe am Handy auf SPIELEN", veil: 0.45 };
          }
          return this.#joinUrl ? {
            title: "SNAKE",
            qr: 1,
            subtitle: "Du hast die Wahl!",
            hand: "start",
            url: this.#joinUrl,
            record: this.#heroLine(),
            veil: 0.45
          } : { title: "SNAKE", subtitle: "Tippen & losspielen!", hint: "QR-Code wird vorbereitet …", hand: "offline", veil: 0.3 };
        case GameState.MENU:
          return { veil: 0.55 };
        case GameState.LOBBY: {
          const rest = Math.max(0, Math.ceil((_Game.LOBBY_MS - (time - this.#lobbyStart)) / 1e3));
          if (this.#paired2) {
            return { title: "⚔️ PLAYER 2", subtitle: "📱 Handy verbunden!", hint: "Tippe am Handy auf SPIELEN", veil: 0.5 };
          }
          return this.#joinUrl2 ? {
            title: "⚔️ PLAYER 2?",
            qr: 2,
            subtitle: "Scannen & mitspielen!",
            hint: `In ${rest} s kommt der 🤖 Roboter  ·  ${this.#human === this.#keyboard ? "Tippen" : "Player 1 am Handy"}: allein spielen`,
            veil: 0.5
          } : { title: "⚔️ DUO", subtitle: "Zweiter QR-Code wird vorbereitet …", hint: `🤖 Roboter in ${rest} s`, veil: 0.4 };
        }
        case GameState.COUNTDOWN: {
          const zahl = 3 - Math.floor((time - this.#countdownStart) / 1e3);
          const wer = this.#human2 === this.#bot ? "Du gegen den 🤖 Roboter – mach dich bereit!" : this.#player2 ? "Player 1 vs. Player 2 – macht euch bereit!" : `${this.#player.getName()}, mach dich bereit!`;
          return { big: String(Math.max(1, zahl)), phase: (time - this.#countdownStart) % 1e3 / 1e3, subtitle: wer, hint: this.#steerHint(), hand: this.#human !== this.#keyboard ? "" : this.#human2 === this.#seat2 ? "zwei" : "lenken" };
        }
        case GameState.GAME_OVER: {
          if (HANDY) return { veil: 0.6 };
          const rest = Math.ceil((this.#autoLeaveMs - (time - this.#gameOverAt)) / 1e3);
          const wie = this.#human === this.#keyboard ? "Tippen oder LEERTASTE = nochmal  ·  ESC = beenden" : "Am Handy: nochmal spielen oder beenden";
          if (this.#isDuo()) {
            const [a, b] = this.#racers;
            const w = this.#result?.winner;
            return {
              title: w ? `${this.#seatLabel(w)} GEWINNT!` : "UNENTSCHIEDEN!",
              titleColor: w?.color,
              scoreText: `${a.player.getScore()} : ${b.player.getScore()}`,
              badge: this.#newHero ? "🦸 NEUER HELD DES TAGES!" : "",
              subtitle: this.#endReason,
              hint: `${wie}  ·  zurück in ${Math.max(0, rest)} s`
            };
          }
          return {
            title: "GAME OVER",
            score: this.#player.getScore(),
            badge: this.#newHero ? "🦸 NEUER HELD DES TAGES!" : "",
            subtitle: `${this.#player.getName()} · ${this.#endReason}`,
            hint: `${wie}  ·  zurück in ${Math.max(0, rest)} s`
          };
        }
        case GameState.RUNNING: {
          const t = (time - this.#runStart) / 700;
          return t < 1 ? { big: "LOS!", phase: t, veil: 0 } : null;
        }
        default:
          return null;
      }
    }
  };

  // js/kiosk/KioskGuard.js
  var KioskGuard = class {
    #wakeLock = null;
    // die "Bitte-nicht-einschlafen"-Erlaubnis des Browsers
    start() {
      this.#blockMenus();
      this.#blockTouch();
      this.#keepAwake();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") this.#keepAwake();
      });
    }
    /** Bildschirm wach halten. Klappt nur auf "sicheren" Seiten (localhost oder https). */
    async #keepAwake() {
      try {
        this.#wakeLock = await navigator.wakeLock?.request("screen") ?? null;
      } catch {
        this.#wakeLock = null;
      }
    }
    /** Jede Berührung abfangen, bevor der Browser etwas damit macht (scrollen, zoomen, markieren …). Das Spiel selbst bekommt sie trotzdem → TouchSwipe. */
    #blockTouch() {
      const stopp = (e) => {
        if (e.target?.closest?.(".h-ui")) return;
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
      };
      const opt = { passive: false, capture: true };
      for (const typ of [
        "touchstart",
        "touchmove",
        "touchend",
        "touchcancel",
        "gesturestart",
        "gesturechange",
        "gestureend",
        "dblclick",
        "selectstart"
      ]) {
        window.addEventListener(typ, stopp, opt);
      }
      for (const typ of ["pointerdown", "pointermove", "pointerup"]) {
        window.addEventListener(typ, (e) => {
          if (e.pointerType !== "mouse") stopp(e);
        }, opt);
      }
      document.documentElement.classList.add("kiosk");
    }
    #blockMenus() {
      const stopp = (e) => e.preventDefault();
      document.addEventListener("contextmenu", stopp);
      document.addEventListener("dragstart", stopp);
      window.addEventListener("wheel", (e) => {
        if (e.ctrlKey) e.preventDefault();
      }, { passive: false });
    }
  };

  // js/main.js
  new KioskGuard().start();
  function start() {
    const params = new URLSearchParams(location.search);
    Renderer.setResolution(params.get("aufloesung") ?? "auto");
    const connection = new PeerConnection();
    const connection2 = new PeerConnection({ seat: 2 });
    const game = new Game(document.getElementById("spielfeld"), connection, connection2);
    game.start();
    if (params.has("test")) window.snakeTest = { eat: (sorte, sitz) => game.testEat(sorte, sitz), looks: () => game.testLooks(), info: () => game.testInfo() };
  }
  start();
})();

  