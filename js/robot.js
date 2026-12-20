// Talks to the robot over Web Bluetooth: one JSON object per line, request
// -> response matched by "id". Pairing and the WiFi password use Web Crypto
// only (ECDH P-256, HKDF-SHA256, HMAC-SHA256, AES-256-GCM), exactly as
// described in docs/CONFIG_PROTOCOL.md of the firmware.

export const SERVICE = "8f3a0001-5d2c-4e8b-9b6a-726f626f7431";
const RX_CHAR = "8f3a0002-5d2c-4e8b-9b6a-726f626f7431";   // page -> robot
const TX_CHAR = "8f3a0003-5d2c-4e8b-9b6a-726f626f7431";   // robot -> page
const CHUNK = 180;            // safe write size for any negotiated MTU
const PAIR_INFO = "robot-ruview pair v1|";

const { subtle } = crypto;
const enc = new TextEncoder();
export const b64 = u8 => btoa(String.fromCharCode(...new Uint8Array(u8)));
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export class RobotError extends Error {
  constructor(message, reply = {}) {
    super(message);
    this.reply = reply;
  }
}

// Session key from the robot's hello and the 6-digit code; returns
// {pub, proof} for the pair request and the keys to keep.
export async function derivePairing(robotPubB64, nonceB64, code) {
  const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
  const peer = await subtle.importKey("raw", unb64(robotPubB64), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const z = await subtle.deriveBits({ name: "ECDH", public: peer }, kp.privateKey, 256);
  const ikm = await subtle.importKey("raw", z, "HKDF", false, ["deriveBits"]);
  const key = await subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: unb64(nonceB64), info: enc.encode(PAIR_INFO + code) }, ikm, 256);
  const hmac = await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const aes = await subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  const proof = new Uint8Array(await subtle.sign("HMAC", hmac, enc.encode("client")));
  return { pub: b64(pub), proof: b64(proof), hmac, aes };
}

export class Robot extends EventTarget {
  constructor() {
    super();
    this.device = null;
    this.rx = this.tx = null;
    this.pending = new Map();
    this.nextId = 1;
    this.buf = "";
    this.decoder = new TextDecoder();
    this.writeQ = Promise.resolve();
    this.info = null;       // hello reply
    this.keys = null;       // after pairing
    this.connected = false;
    this.onDisconnect = this.onDisconnect.bind(this);
    this.onData = this.onData.bind(this);
  }

  static supported() { return "bluetooth" in navigator; }

  get name() { return this.device?.name || (this.info ? "Robot-" + this.info.device.toUpperCase() : "Robot"); }
  get paired() { return !!this.info?.pair?.paired; }

  // Opens the browser's device chooser. Must run from a click.
  async choose() {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: "Robot-" }, { services: [SERVICE] }],
      optionalServices: [SERVICE],
    });
    if (this.device && this.device !== device) this.device.removeEventListener("gattserverdisconnected", this.onDisconnect);
    this.device = device;
    device.addEventListener("gattserverdisconnected", this.onDisconnect);
    return device;
  }

  // Connects to the chosen device and says hello. A new connection means a
  // new code on the robot's screen, so pairing starts over.
  async connect() {
    if (!this.device) throw new RobotError("Chưa chọn robot");
    this.keys = null;
    this.buf = "";
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(SERVICE);
    this.rx = await svc.getCharacteristic(RX_CHAR);
    this.tx = await svc.getCharacteristic(TX_CHAR);
    this.tx.addEventListener("characteristicvaluechanged", this.onData);
    await this.tx.startNotifications();
    this.connected = true;
    this.info = await this.call("hello");
    return this.info;
  }

  disconnect() {
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    else this.onDisconnect();
  }

  onDisconnect() {
    if (this.tx) this.tx.removeEventListener("characteristicvaluechanged", this.onData);
    const was = this.connected;
    this.connected = false;
    this.keys = null;
    if (this.info?.pair) this.info.pair.paired = false;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new RobotError("Mất kết nối với robot"));
    }
    this.pending.clear();
    if (was) this.dispatchEvent(new Event("disconnected"));
  }

  onData(ev) {
    const v = ev.target.value;
    this.buf += this.decoder.decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), { stream: true });
    let nl;
    while ((nl = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      if (!line.startsWith("{")) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      const p = this.pending.get(msg.id);
      if (!p) continue;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok === false) p.reject(new RobotError(msg.error || "Lỗi không rõ", msg));
      else p.resolve(msg);
    }
  }

  write(text) {
    const bytes = enc.encode(text);
    const job = this.writeQ.then(async () => {
      for (let i = 0; i < bytes.length; i += CHUNK) {
        const part = bytes.slice(i, i + CHUNK);
        if (this.rx.writeValueWithResponse) await this.rx.writeValueWithResponse(part);
        else await this.rx.writeValue(part);
      }
    });
    this.writeQ = job.catch(() => {});
    return job;
  }

  // Sends one command; resolves with the reply, rejects with RobotError.
  call(cmd, args = {}, timeoutMs = 6000) {
    if (!this.connected) return Promise.reject(new RobotError("Chưa kết nối robot"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new RobotError("Robot không trả lời (" + cmd + ")"));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.write(JSON.stringify({ id, cmd, ...args }) + "\n").catch(e => {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(new RobotError("Không gửi được: " + e.message));
      });
    });
  }

  // Proves we know the code on the OLED and checks the robot knows it too.
  // Wrong code: RobotError with reply.attempts_left.
  async pair(code) {
    const p = this.info?.pair;
    if (!p?.required || p.paired) return true;
    const keys = await derivePairing(p.pub, p.nonce, code);
    const r = await this.call("pair", { pub: keys.pub, proof: keys.proof });
    if (!r.proof || !(await subtle.verify("HMAC", keys.hmac, unb64(r.proof), enc.encode("robot")))) {
      this.disconnect();
      throw new RobotError("Robot trả lời sai: có thể không phải robot của bạn. Đã ngắt kết nối.");
    }
    this.keys = keys;
    p.paired = true;
    return true;
  }

  // {iv, ct} for wifi.set pass_enc.
  async encrypt(text) {
    if (!this.keys) throw new RobotError("Chưa ghép nối");
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await subtle.encrypt({ name: "AES-GCM", iv }, this.keys.aes, enc.encode(text));
    return { iv: b64(iv), ct: b64(ct) };
  }
}
