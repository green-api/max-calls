const m = {
  hungup: "hung up",
  rejected: "declined",
  canceled: "cancelled",
  missed: "no answer",
  busy: "busy",
  stale: "connection to the call lost",
  gone: "the call no longer exists",
  video_not_in_tariff: "video calls are not in the plan"
};
function w(n) {
  const t = (n ?? "").trim();
  if (!t)
    return "";
  const e = t.toLowerCase();
  return e.endsWith("connect_failed") ? "could not connect" : m[e] ?? e.replace(/_/g, " ");
}
class v extends Error {
  cause;
  constructor(t) {
    const e = w(t);
    super(e ? `Call ended: ${e}` : "Call ended"), this.name = "CallEndedError", this.cause = t;
  }
}
const p = 500, g = 1e4, C = 4e3, y = 4999;
class S extends EventTarget {
  #e;
  #t = null;
  #n = !1;
  #a = !1;
  #c = p;
  #r = null;
  constructor(t) {
    super(), this.#e = t, this.#s();
  }
  send(t) {
    if (this.#t?.readyState !== WebSocket.OPEN)
      throw new Error("ReconnectingSocket is not connected");
    this.#t.send(JSON.stringify(t));
  }
  get connected() {
    return this.#t?.readyState === WebSocket.OPEN;
  }
  /** The server refused: the socket is closed and will not reconnect until a new one is made. */
  get refused() {
    return this.#a;
  }
  close() {
    this.#n = !0, this.#r !== null && (clearTimeout(this.#r), this.#r = null), this.#t?.close(), this.#t = null;
  }
  #s() {
    const t = new WebSocket(this.#e);
    this.#t = t, t.addEventListener("open", () => {
      this.#c = p, this.dispatchEvent(new CustomEvent("connect"));
    }), t.addEventListener("message", (e) => {
      let s;
      try {
        s = JSON.parse(e.data);
      } catch {
        return;
      }
      this.dispatchEvent(new CustomEvent("message", { detail: s }));
    }), t.addEventListener("close", (e) => {
      if (this.#t !== t || (this.#t = null, this.#n)) return;
      const s = e.code >= C && e.code <= y;
      this.#a = this.#a || s, this.dispatchEvent(
        new CustomEvent("disconnect", {
          detail: {
            reason: e.reason || "connection closed",
            code: e.code,
            permanent: s
          }
        })
      ), !s && this.#o();
    }), t.addEventListener("error", () => {
      t.close();
    });
  }
  #o() {
    const t = this.#c;
    this.#c = Math.min(this.#c * 2, g), this.#r = setTimeout(() => {
      this.#r = null, this.#s();
    }, t);
  }
}
const T = /* @__PURE__ */ new Set(["inc-call", "out-call", "on-call"]);
function d(n) {
  return T.has(n);
}
const k = 4404, I = 4409, L = /* @__PURE__ */ new Set([
  "call is held by another operator",
  "call is taken by another operator"
]), O = 1e4, _ = 32;
function N(n) {
  if (!("callId" in n)) return n;
  const t = { state: n.state };
  return n.state !== "idle" && (t.info = { id: n.callId, wid: n.wid ?? "", name: "" }), n.reason && (t.reason = n.reason), n.video && (t.video = !0), n.videoOrientation !== void 0 && (t.videoOrientation = n.videoOrientation), n.videoRequested && (t.videoRequested = !0), t;
}
class A extends EventTarget {
  #e;
  #t;
  #n;
  #a = null;
  #c = [];
  /** Incoming calls already reported with `incoming-call`. */
  #r = /* @__PURE__ */ new Set();
  #s = null;
  #o = null;
  #f = [];
  #l = null;
  // A bridge raised again after a socket drop has to come back the same.
  #w = 1;
  #d = !1;
  #p = [];
  #E = !1;
  #i = null;
  // The bridge was up when the socket dropped: on reconnect, if the call is still running
  // on the server, WebRTC has to be re-established by us.
  #u = !1;
  /** The error frame has already told the listener why the server is closing the socket. */
  #m = !1;
  #g = !1;
  #C;
  #y = !1;
  #h;
  constructor(t, e, s = /* @__PURE__ */ new Map()) {
    super(), this.#e = t, this.#n = e || void 0, this.#h = s, this.#t = new S(
      t.buildWsUrl("callsRtc", e ? `?callId=${encodeURIComponent(e)}` : "")
    ), this.#t.addEventListener("connect", () => this.dispatchEvent(new CustomEvent("connect"))), this.#t.addEventListener(
      "disconnect",
      (i) => this.#R(i.detail.reason, i.detail.code, i.detail.permanent)
    ), this.#t.addEventListener(
      "message",
      (i) => {
        this.#A(i.detail);
      }
    );
  }
  get state() {
    return this.#a;
  }
  /** The call this connection was opened for; `undefined` when it follows the main call. */
  get callId() {
    return this.#n;
  }
  /** Every call of the instance as the last `calls` event listed them. */
  get calls() {
    return this.#c;
  }
  /** Whether a WebRTC bridge is up right now (not merely an active call on the server). */
  get hasAudioBridge() {
    return this.#s !== null;
  }
  /** The same as `hasAudioBridge`. */
  get hasVideoBridge() {
    return this.#s !== null && this.#f.length > 0;
  }
  /** Whether our camera is being sent right now. */
  get cameraOn() {
    return this.#l !== null;
  }
  /** The same as `startBridge()` without options. */
  startAudioBridge() {
    return this.startBridge();
  }
  /** Raises the WebRTC bridge of the call. Resolves once the server has answered. */
  startBridge(t = {}) {
    if (this.#s || this.#i)
      return Promise.reject(new Error("Audio bridge already starting or active"));
    if (this.#n && this.#h.has(this.#n))
      return Promise.reject(new v(this.#h.get(this.#n)));
    const e = !!(t.video || t.camera), s = !!t.force;
    return this.#w = Math.max(1, Math.floor(t.videoSlots ?? 1)) || 1, this.#d = e, new Promise((i, a) => {
      const r = { resolve: i, reject: a };
      this.#i = r, this.#L(e, s, r).catch((c) => {
        this.#i === r && (this.#i = null, this.#v(!1), a(c instanceof Error ? c : new Error(String(c))));
      });
    });
  }
  async stopAudioBridge() {
    this.#u = !1, this.#v(!0);
  }
  async setCamera(t) {
    if (!this.#s)
      throw new Error("No bridge to put the camera on");
    await (t ? this.startCamera() : this.stopCamera());
  }
  /** Turns the camera on. The call is told separately, with `GreenApiVoipClient.startVideo`. */
  async startCamera() {
    this.#d = !0;
    try {
      await this.#S();
    } catch (t) {
      throw this.#d = !1, t;
    }
  }
  /** Turns the camera off. The call is told separately, with `GreenApiVoipClient.stopVideo`. */
  async stopCamera() {
    this.#d = !1;
    const t = this.#l;
    t && (this.#l = null, await this.#f[0]?.sender.replaceTrack(null), t.stop(), this.#o?.removeTrack(t), this.#o && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#o })));
  }
  close() {
    this.#u = !1;
    const t = this.#i;
    this.#i = null, this.#v(!1), t?.reject(new Error("Connection closed")), this.#t.close();
  }
  async #L(t, e, s) {
    const i = await navigator.mediaDevices.getUserMedia({ audio: !0 });
    if (this.#i !== s) {
      i.getTracks().forEach((o) => o.stop());
      return;
    }
    this.#o = i, this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: i }));
    const a = await this.#e.get("callsGetIceServers");
    if (this.#i !== s) return;
    const r = new RTCPeerConnection({ iceServers: a });
    this.#s = r, this.#E = !1, this.#p = [];
    for (const o of i.getTracks())
      r.addTrack(o, i);
    this.#f = [
      r.addTransceiver("video", { direction: "sendrecv", streams: [i] })
    ];
    for (let o = 1; o < this.#w; o++)
      this.#f.push(r.addTransceiver("video", { direction: "recvonly" }));
    r.addEventListener("icecandidate", (o) => {
      o.candidate && this.#t.send({ type: "ice-candidate", candidate: o.candidate.toJSON() });
    });
    const c = new MediaStream();
    if (r.addEventListener("track", (o) => {
      const u = this.#f.indexOf(o.transceiver);
      if (u >= 0) {
        const f = new MediaStream([o.track]);
        this.dispatchEvent(new CustomEvent("remote-video-ready", { detail: { slot: u, stream: f } })), u === 0 && this.dispatchEvent(new CustomEvent("remote-video", { detail: f }));
      }
      u > 0 || (c.addTrack(o.track), this.dispatchEvent(new CustomEvent("remote-stream-ready", { detail: c })));
    }), t && await this.#S().catch((o) => {
      this.#s === r && (this.#d = !1, this.dispatchEvent(
        new CustomEvent("camera-unavailable", {
          detail: { message: o instanceof Error ? o.message : String(o) }
        })
      ));
    }), await this.#O(), this.#s !== r) return;
    const l = await r.createOffer();
    await r.setLocalDescription(l), this.#t.send(e ? { type: "offer", offer: l, force: !0 } : { type: "offer", offer: l });
  }
  #O() {
    return this.#t.connected ? Promise.resolve() : new Promise((t, e) => {
      const s = () => {
        clearTimeout(i), t();
      }, i = setTimeout(() => {
        this.#t.removeEventListener("connect", s), e(new Error("The calls socket did not open"));
      }, O);
      this.#t.addEventListener("connect", s, { once: !0 });
    });
  }
  async #S() {
    const t = this.#s, e = this.#f[0]?.sender;
    if (!t || !e)
      throw new Error("No bridge to put the camera on");
    if (this.#l) return;
    const s = await navigator.mediaDevices.getUserMedia({ video: !0 }), [i] = s.getVideoTracks();
    if (this.#s !== t || !this.#d || this.#l) {
      i?.stop();
      return;
    }
    await e.replaceTrack(i), this.#l = i, i.addEventListener("ended", () => this.#_(i), { once: !0 }), this.#o?.addTrack(i), this.#o && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#o }));
  }
  #_(t) {
    this.#l === t && (this.#l = null, this.#d = !1, this.#f[0]?.sender.replaceTrack(null).catch(() => {
    }), this.#o?.removeTrack(t), this.#o && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#o })), this.dispatchEvent(new CustomEvent("camera-ended")));
  }
  #N(t) {
    this.dispatchEvent(
      new CustomEvent("error", {
        detail: { message: t instanceof Error ? t.message : String(t) }
      })
    );
  }
  #v(t) {
    t && this.#s && this.#t.send({ type: "stop" }), this.#s?.close(), this.#s = null, this.#o?.getTracks().forEach((e) => e.stop()), this.#o = null, this.#f = [], this.#l = null, this.#p = [], this.#E = !1;
  }
  async #A(t) {
    switch (t.type) {
      case "state":
        this.#g = !0, this.#b(N(t.state));
        return;
      case "calls":
        this.#M(t.calls);
        return;
      case "answer": {
        if (!this.#s) return;
        await this.#s.setRemoteDescription(t.answer), this.#E = !0;
        for (const e of this.#p)
          await this.#s.addIceCandidate(e);
        this.#p = [], this.#i?.resolve(), this.#i = null;
        return;
      }
      case "ice-candidate":
        this.#E ? await this.#s?.addIceCandidate(t.candidate) : this.#p.push(t.candidate);
        return;
      case "error": {
        if (!this.#g) {
          this.#C = t.message;
          return;
        }
        if (L.has(t.message)) {
          if (this.#n) {
            this.#I(t.message);
            return;
          }
          this.#i || this.#v(!1);
        }
        if (this.#i) {
          const e = this.#i;
          this.#i = null, this.#v(!1), e.reject(new Error(t.message));
          return;
        }
        this.#m = !0, this.dispatchEvent(new CustomEvent("error", { detail: { message: t.message } }));
        return;
      }
    }
  }
  #M(t) {
    this.#c = t;
    for (const e of this.#r)
      t.some((s) => s.callId === e) || this.#r.delete(e);
    this.dispatchEvent(new CustomEvent("calls", { detail: t }));
    for (const e of t.slice(1))
      e.state === "inc-call" && this.#T({ id: e.callId, wid: e.wid, name: "" });
  }
  /** Reports an incoming call once, however many frames show it ringing. */
  #T(t) {
    return this.#r.has(t.id) ? !1 : (this.#r.add(t.id), this.dispatchEvent(new CustomEvent("incoming-call", { detail: t })), !0);
  }
  #b(t) {
    const e = this.#a, s = e?.state;
    this.#a = t, this.dispatchEvent(new CustomEvent("state", { detail: t }));
    const i = d(t.state) && !!(e?.info && t.info && e.info.id !== t.info.id);
    if (s && d(s) && (i || !d(t.state)) && (this.#k(e?.info?.id, t.reason, !i), !i)) {
      this.#r.clear(), this.#n && this.#t.close();
      return;
    }
    t.state === "inc-call" && t.info && this.#T(t.info) || this.#u && d(t.state) && !this.#s && !this.#i && (this.#u = !1, this.#B());
  }
  #k(t, e, s) {
    t && !this.#h.get(t) && (this.#h.delete(t), this.#h.set(t, e), this.#h.size > _ && this.#h.delete(this.#h.keys().next().value)), this.#u = !1;
    const i = this.#i;
    this.#i = null, this.#v(s), i?.reject(new v(e)), this.dispatchEvent(
      new CustomEvent("end-call", {
        detail: { reason: "call-ended", ...e && { cause: e }, ...t && { callId: t } }
      })
    );
  }
  async #B() {
    try {
      await this.startBridge({ video: this.#d, videoSlots: this.#w });
    } catch (t) {
      this.#N(t);
    }
  }
  #I(t) {
    if (this.#y) return;
    this.#y = !0, this.#u = !1, this.#d = !1;
    const e = this.#i;
    this.#i = null, this.#v(!1), this.#a = null, this.#t.close(), this.dispatchEvent(new CustomEvent("taken", { detail: { callId: this.#n } })), e?.reject(new Error(t));
  }
  #R(t, e, s) {
    if (e === I) {
      this.#I(t || "call is taken by another operator");
      return;
    }
    const i = this.#a?.state, a = this.#a?.info?.id, r = this.#s !== null, c = this.#C;
    if (this.#C = void 0, this.#g = !1, this.#c = [], this.#r.clear(), this.#n && e === k) {
      this.#a = null, this.#k(this.#n, this.#h.get(this.#n) ?? "gone", !1), this.#m = !1, this.dispatchEvent(new CustomEvent("disconnect", { detail: { reason: t, code: e, permanent: s } }));
      return;
    }
    if (this.#i) {
      const l = this.#i;
      this.#i = null, l.reject(
        new Error(c ?? (s ? t : "Socket disconnected during negotiation"))
      );
    }
    this.#v(!1), i && d(i) ? (this.#u = r, s && (this.#u = !1), this.#u || (this.#a = null, this.dispatchEvent(
      new CustomEvent("end-call", {
        detail: { reason: "connection-lost", ...a && { callId: a } }
      })
    ))) : this.#a = null, (s || c) && !this.#m && this.dispatchEvent(new CustomEvent("error", { detail: { message: c ?? t } })), this.#m = !1, this.dispatchEvent(new CustomEvent("disconnect", { detail: { reason: t, code: e, permanent: s } }));
  }
}
class E extends Error {
  constructor(t, e, s) {
    super(`${t} failed: ${e} ${s}`), this.method = t, this.status = e, this.body = s, this.name = "GreenApiError";
  }
  method;
  status;
  body;
  get reason() {
    try {
      const t = JSON.parse(this.body).message;
      return typeof t == "string" ? t : this.body;
    } catch {
      return this.body;
    }
  }
}
class M extends EventTarget {
  #e;
  #t;
  #n = [];
  #a = !0;
  #c = null;
  constructor(t, e) {
    super(), this.#e = t, this.#t = e, this.#r();
  }
  get calls() {
    return this.#n;
  }
  get running() {
    return this.#a;
  }
  stop() {
    this.#a = !1, this.#c && clearTimeout(this.#c), this.#c = null;
  }
  async #r() {
    try {
      const t = await this.#e();
      if (!this.#a) return;
      this.#s(t);
    } catch (t) {
      if (!this.#a) return;
      const e = t instanceof E && t.status === 403;
      if (e && this.stop(), this.dispatchEvent(new CustomEvent("error", { detail: { error: t, stopped: e } })), e) return;
    }
    this.#c = setTimeout(() => {
      this.#r();
    }, this.#t);
  }
  #s(t) {
    const e = new Map(this.#n.map((a) => [a.callId, JSON.stringify(a)])), s = new Set(t.map((a) => a.callId));
    let i = e.size !== t.length;
    this.#n = t;
    for (const a of t) {
      const r = e.get(a.callId);
      r === void 0 ? (i = !0, this.dispatchEvent(new CustomEvent("added", { detail: { call: a } }))) : r !== JSON.stringify(a) && (i = !0, this.dispatchEvent(new CustomEvent("updated", { detail: { call: a } })));
    }
    for (const a of e.keys())
      s.has(a) || (i = !0, this.dispatchEvent(new CustomEvent("ended", { detail: { callId: a } })));
    i && this.dispatchEvent(new CustomEvent("change", { detail: { calls: t } }));
  }
}
class b {
  #e;
  #t;
  #n;
  constructor(t) {
    this.#e = t.idInstance, this.#t = t.apiTokenInstance, this.#n = t.apiUrl.replace(/\/+$/, "");
  }
  buildUrl(t) {
    return `${this.#n}/waInstance${this.#e}/${t}/${this.#t}`;
  }
  buildWsUrl(t, e = "") {
    return this.buildUrl(t).replace(/^http/, "ws") + e;
  }
  get(t) {
    return this.#a(t, { method: "GET" });
  }
  post(t, e) {
    return this.#a(t, {
      method: "POST",
      headers: e !== void 0 ? { "Content-Type": "application/json" } : void 0,
      body: e !== void 0 ? JSON.stringify(e) : void 0
    });
  }
  async #a(t, e) {
    const s = await fetch(this.buildUrl(t), e);
    if (!s.ok) {
      const a = await s.text().catch(() => "");
      throw new E(t, s.status, a);
    }
    if (s.status === 204)
      return;
    const i = await s.text();
    if (i)
      return JSON.parse(i);
  }
}
function h(n) {
  return n ? { callId: n } : void 0;
}
function B(n) {
  return `${n.replace(/\D/g, "")}@c.us`;
}
class R {
  #e;
  #t = /* @__PURE__ */ new Map();
  constructor(t) {
    this.#e = new b(t);
  }
  getCallState() {
    return this.#e.get("callsState");
  }
  async listCalls() {
    return (await this.getCallState()).calls ?? [];
  }
  getIceServers() {
    return this.#e.get("callsGetIceServers");
  }
  /**
   * Starts a call to a chat: `12345678`, a group chat `-123456789012345`, or a phone number
   * written as `79991234567@c.us` (see `phoneToChatId`). The chatId is sent as it is.
   * With `video` the call starts with the camera on. Resolves with the `callId` of the new
   * call. An instance allowed several calls at once can dial again while a call is running.
   */
  async dial(t, e = {}) {
    const { callId: s } = await this.#e.post(
      "callsDial",
      e.video ? { chatId: t.trim(), video: !0 } : { chatId: t.trim() }
    );
    return s;
  }
  /** Tells the call that our camera is on. The picture itself comes from `setCamera`. */
  async startVideo(t) {
    await this.#e.post("callsVideo", { action: "start", ...h(t) });
  }
  /** Starts taking the video of the peers without turning our own camera on. */
  async acceptVideo(t) {
    await this.#e.post("callsVideo", { action: "accept", ...h(t) });
  }
  /** Tells the call that our camera is off. The peers' video keeps coming. */
  async stopVideo(t) {
    await this.#e.post("callsVideo", { action: "stop", ...h(t) });
  }
  async accept(t) {
    await this.#e.post("callsAccept", h(t));
  }
  async reject(t) {
    await this.#e.post("callsReject", h(t));
  }
  async hangUp(t) {
    await this.#e.post("callsHangUp", h(t));
  }
  /**
   * Opens the connection of the calls. Without a `callId` it follows the main call of the
   * instance and reports every call: `incoming-call` for each new incoming one, `calls` with
   * the whole list. With a `callId` it carries that one call — its state and its bridge — and
   * closes itself when the call ends: one such connection per call run at the same time.
   */
  connectCalls(t) {
    const e = typeof t == "string" ? t : t?.callId;
    return new A(this.#e, e, this.#t);
  }
  watchCalls(t = {}) {
    return new M(() => this.listCalls(), t.intervalMs ?? 1e3);
  }
}
export {
  v as CallEndedError,
  A as CallsConnection,
  M as CallsWatcher,
  E as GreenApiError,
  R as GreenApiVoipClient,
  w as describeCallEnd,
  B as phoneToChatId
};
