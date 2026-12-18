const v = {
  hungup: "hung up",
  rejected: "declined",
  canceled: "cancelled",
  missed: "no answer",
  busy: "busy",
  stale: "connection to the call lost",
  gone: "the call no longer exists",
  video_not_in_tariff: "video calls are not in the plan"
};
function p(n) {
  const t = (n ?? "").trim();
  if (!t)
    return "";
  const e = t.toLowerCase();
  return e.endsWith("connect_failed") ? "could not connect" : v[e] ?? e.replace(/_/g, " ");
}
class u extends Error {
  cause;
  constructor(t) {
    const e = p(t);
    super(e ? `Call ended: ${e}` : "Call ended"), this.name = "CallEndedError", this.cause = t;
  }
}
const f = 500, E = 1e4, m = 4e3, w = 4999;
class g extends EventTarget {
  #e;
  #t = null;
  #n = !1;
  #a = !1;
  #l = f;
  #c = null;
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
    this.#n = !0, this.#c !== null && (clearTimeout(this.#c), this.#c = null), this.#t?.close(), this.#t = null;
  }
  #s() {
    const t = new WebSocket(this.#e);
    this.#t = t, t.addEventListener("open", () => {
      this.#l = f, this.dispatchEvent(new CustomEvent("connect"));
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
      const s = e.code >= m && e.code <= w;
      this.#a = this.#a || s, this.dispatchEvent(
        new CustomEvent("disconnect", {
          detail: {
            reason: e.reason || "connection closed",
            code: e.code,
            permanent: s
          }
        })
      ), !s && this.#r();
    }), t.addEventListener("error", () => {
      t.close();
    });
  }
  #r() {
    const t = this.#l;
    this.#l = Math.min(this.#l * 2, E), this.#c = setTimeout(() => {
      this.#c = null, this.#s();
    }, t);
  }
}
const C = /* @__PURE__ */ new Set(["inc-call", "out-call", "on-call"]);
function d(n) {
  return C.has(n);
}
const S = 4404, y = 32;
function T(n) {
  if (!("callId" in n)) return n;
  const t = { state: n.state };
  return n.state !== "idle" && (t.info = { id: n.callId, wid: n.wid ?? "", name: "" }), n.reason && (t.reason = n.reason), n.video && (t.video = !0), n.videoOrientation !== void 0 && (t.videoOrientation = n.videoOrientation), n.videoRequested && (t.videoRequested = !0), t;
}
class k extends EventTarget {
  #e;
  #t;
  #n;
  #a = null;
  #l = [];
  /** Incoming calls already reported with `incoming-call`. */
  #c = /* @__PURE__ */ new Set();
  #s = null;
  #r = null;
  #h = [];
  #d = null;
  // What the bridge was raised with and whether the camera was on: a bridge raised again
  // after a socket drop has to come back the same.
  #C = {};
  #f = !1;
  #p = [];
  #E = !1;
  #i = null;
  // The bridge was up when the socket dropped: on reconnect, if the call is still running
  // on the server, WebRTC has to be re-established by us.
  #u = !1;
  /** The error frame has already told the listener why the server is closing the socket. */
  #m = !1;
  #w = !1;
  #g;
  #o;
  constructor(t, e, s = /* @__PURE__ */ new Map()) {
    super(), this.#e = t, this.#n = e || void 0, this.#o = s, this.#t = new g(
      t.buildWsUrl("callsRtc", e ? `?callId=${encodeURIComponent(e)}` : "")
    ), this.#t.addEventListener("connect", () => this.dispatchEvent(new CustomEvent("connect"))), this.#t.addEventListener(
      "disconnect",
      (i) => this.#M(i.detail.reason, i.detail.code, i.detail.permanent)
    ), this.#t.addEventListener(
      "message",
      (i) => {
        this.#_(i.detail);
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
    return this.#l;
  }
  /** Whether a WebRTC bridge is up right now (not merely an active call on the server). */
  get hasAudioBridge() {
    return this.#s !== null;
  }
  /** Whether the bridge that is up was raised with video. */
  get hasVideoBridge() {
    return this.#s !== null && this.#h.length > 0;
  }
  /** Whether our camera is being sent right now. */
  get cameraOn() {
    return this.#d !== null;
  }
  /** The audio bridge alone. The same as `startBridge()` without options. */
  startAudioBridge() {
    return this.startBridge();
  }
  /**
   * Raises the WebRTC bridge of the call: audio, and video when asked for (see
   * `BridgeOptions`). Resolves once the server has answered.
   */
  startBridge(t = {}) {
    return this.#s || this.#i ? Promise.reject(new Error("Audio bridge already starting or active")) : this.#n && this.#o.has(this.#n) ? Promise.reject(new u(this.#o.get(this.#n))) : (this.#C = { ...t }, this.#f = !!t.camera, new Promise((e, s) => {
      const i = { resolve: e, reject: s };
      this.#i = i, this.#L(t, i).catch((a) => {
        this.#i && (this.#i = null, this.#v(!1), s(a instanceof Error ? a : new Error(String(a))));
      });
    }));
  }
  async stopAudioBridge() {
    this.#u = !1, this.#v(!0);
  }
  /**
   * Turns the camera on and sends it into the call. Needs a bridge raised with video. The
   * call itself is told separately, with `GreenApiVoipClient.startVideo`.
   */
  async startCamera() {
    this.#f = !0, await this.#S();
  }
  /** Turns the camera off. The call is told separately, with `GreenApiVoipClient.stopVideo`. */
  async stopCamera() {
    this.#f = !1;
    const t = this.#d;
    t && (this.#d = null, await this.#h[0]?.sender.replaceTrack(null), t.stop(), this.#r?.removeTrack(t), this.#r && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#r })));
  }
  close() {
    this.#u = !1, this.#v(!1), this.#t.close();
  }
  async #L(t, e) {
    const s = await navigator.mediaDevices.getUserMedia({ audio: !0 });
    if (this.#i !== e) {
      s.getTracks().forEach((r) => r.stop());
      return;
    }
    this.#r = s, this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: s }));
    const i = await this.#e.get("callsGetIceServers");
    if (this.#i !== e) return;
    const a = new RTCPeerConnection({ iceServers: i });
    this.#s = a, this.#E = !1, this.#p = [];
    for (const r of s.getTracks())
      a.addTrack(r, s);
    if (this.#h = [], t.video || t.camera) {
      const r = Math.max(1, Math.floor(t.videoSlots ?? 1));
      this.#h.push(
        a.addTransceiver("video", { direction: "sendrecv", streams: [s] })
      );
      for (let o = 1; o < r; o++)
        this.#h.push(a.addTransceiver("video", { direction: "recvonly" }));
    }
    a.addEventListener("icecandidate", (r) => {
      r.candidate && this.#t.send({ type: "ice-candidate", candidate: r.candidate.toJSON() });
    });
    const l = new MediaStream();
    if (a.addEventListener("track", (r) => {
      const o = this.#h.indexOf(r.transceiver);
      o >= 0 && this.dispatchEvent(
        new CustomEvent("remote-video-ready", {
          detail: { slot: o, stream: new MediaStream([r.track]) }
        })
      ), !(o > 0) && (l.addTrack(r.track), this.dispatchEvent(new CustomEvent("remote-stream-ready", { detail: l })));
    }), t.camera && await this.#S().catch((r) => this.#y(r)), this.#t.connected || await new Promise((r) => {
      this.#t.addEventListener("connect", r, { once: !0 });
    }), this.#s !== a) return;
    const c = await a.createOffer();
    await a.setLocalDescription(c), this.#t.send({ type: "offer", offer: c });
  }
  async #S() {
    const t = this.#s, e = this.#h[0]?.sender;
    if (!t || !e)
      throw new Error("The bridge carries no video: raise it with startBridge({ video: true })");
    if (this.#d) return;
    const s = await navigator.mediaDevices.getUserMedia({ video: !0 }), [i] = s.getVideoTracks();
    if (this.#s !== t || !this.#f || this.#d) {
      i?.stop();
      return;
    }
    await e.replaceTrack(i), this.#d = i, i.addEventListener("ended", () => this.#O(i), { once: !0 }), this.#r?.addTrack(i), this.#r && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#r }));
  }
  #O(t) {
    this.#d === t && (this.#d = null, this.#f = !1, this.#h[0]?.sender.replaceTrack(null).catch(() => {
    }), this.#r?.removeTrack(t), this.#r && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#r })), this.dispatchEvent(new CustomEvent("camera-ended")));
  }
  #y(t) {
    this.dispatchEvent(
      new CustomEvent("error", {
        detail: { message: t instanceof Error ? t.message : String(t) }
      })
    );
  }
  #v(t) {
    t && this.#s && this.#t.send({ type: "stop" }), this.#s?.close(), this.#s = null, this.#r?.getTracks().forEach((e) => e.stop()), this.#r = null, this.#h = [], this.#d = null, this.#p = [], this.#E = !1;
  }
  async #_(t) {
    switch (t.type) {
      case "state":
        this.#w = !0, this.#A(T(t.state));
        return;
      case "calls":
        this.#I(t.calls);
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
        if (!this.#w) {
          this.#g = t.message;
          return;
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
  #I(t) {
    this.#l = t;
    for (const e of this.#c)
      t.some((s) => s.callId === e) || this.#c.delete(e);
    this.dispatchEvent(new CustomEvent("calls", { detail: t }));
    for (const e of t.slice(1))
      e.state === "inc-call" && this.#T({ id: e.callId, wid: e.wid, name: "" });
  }
  /** Reports an incoming call once, however many frames show it ringing. */
  #T(t) {
    return this.#c.has(t.id) ? !1 : (this.#c.add(t.id), this.dispatchEvent(new CustomEvent("incoming-call", { detail: t })), !0);
  }
  #A(t) {
    const e = this.#a, s = e?.state;
    this.#a = t, this.dispatchEvent(new CustomEvent("state", { detail: t }));
    const i = d(t.state) && !!(e?.info && t.info && e.info.id !== t.info.id);
    if (s && d(s) && (i || !d(t.state)) && (this.#k(e?.info?.id, t.reason, !i), !i)) {
      this.#c.clear(), this.#n && this.#t.close();
      return;
    }
    t.state === "inc-call" && t.info && this.#T(t.info) || this.#u && d(t.state) && !this.#s && !this.#i && (this.#u = !1, this.#B());
  }
  #k(t, e, s) {
    t && !this.#o.get(t) && (this.#o.delete(t), this.#o.set(t, e), this.#o.size > y && this.#o.delete(this.#o.keys().next().value)), this.#u = !1;
    const i = this.#i;
    this.#i = null, this.#v(s), i?.reject(new u(e)), this.dispatchEvent(
      new CustomEvent("end-call", {
        detail: { reason: "call-ended", ...e && { cause: e }, ...t && { callId: t } }
      })
    );
  }
  async #B() {
    try {
      await this.startBridge({ ...this.#C, camera: this.#f });
    } catch (t) {
      this.#y(t);
    }
  }
  #M(t, e, s) {
    const i = this.#a?.state, a = this.#a?.info?.id, l = this.#s !== null, c = this.#g;
    if (this.#g = void 0, this.#w = !1, this.#l = [], this.#c.clear(), this.#n && e === S) {
      this.#a = null, this.#k(this.#n, this.#o.get(this.#n) ?? "gone", !1), this.#m = !1, this.dispatchEvent(new CustomEvent("disconnect", { detail: { reason: t, code: e, permanent: s } }));
      return;
    }
    if (this.#i) {
      const r = this.#i;
      this.#i = null, r.reject(
        new Error(c ?? (s ? t : "Socket disconnected during negotiation"))
      );
    }
    this.#v(!1), i && d(i) ? (this.#u = l, s && (this.#u = !1), this.#u || (this.#a = null, this.dispatchEvent(
      new CustomEvent("end-call", {
        detail: { reason: "connection-lost", ...a && { callId: a } }
      })
    ))) : this.#a = null, (s || c) && !this.#m && this.dispatchEvent(new CustomEvent("error", { detail: { message: c ?? t } })), this.#m = !1, this.dispatchEvent(new CustomEvent("disconnect", { detail: { reason: t, code: e, permanent: s } }));
  }
}
class L {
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
      throw new Error(`${t} failed: ${s.status} ${a}`);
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
function O(n) {
  return `${n.replace(/\D/g, "")}@c.us`;
}
class _ {
  #e;
  #t = /* @__PURE__ */ new Map();
  constructor(t) {
    this.#e = new L(t);
  }
  getCallState() {
    return this.#e.get("callsState");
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
  /** Tells the call that our camera is on. The picture itself comes from `startCamera`. */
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
    return new k(this.#e, t, this.#t);
  }
}
export {
  u as CallEndedError,
  k as CallsConnection,
  _ as GreenApiVoipClient,
  p as describeCallEnd,
  O as phoneToChatId
};
