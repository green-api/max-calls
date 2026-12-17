class h extends EventTarget {
  #e;
  #t = null;
  #c = !1;
  #n = !1;
  #l = 500;
  #r = null;
  constructor(t) {
    super(), this.#e = t, this.#i();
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
    return this.#n;
  }
  close() {
    this.#c = !0, this.#r !== null && (clearTimeout(this.#r), this.#r = null), this.#t?.close(), this.#t = null;
  }
  #i() {
    const t = new WebSocket(this.#e);
    this.#t = t, t.addEventListener("open", () => {
      this.#l = 500, this.dispatchEvent(new CustomEvent("connect"));
    }), t.addEventListener("message", (e) => {
      let i;
      try {
        i = JSON.parse(e.data);
      } catch {
        return;
      }
      this.dispatchEvent(new CustomEvent("message", { detail: i }));
    }), t.addEventListener("close", (e) => {
      if (this.#t !== t || (this.#t = null, this.#c)) return;
      const i = e.code >= 4e3 && e.code <= 4999;
      this.#n = this.#n || i, this.dispatchEvent(
        new CustomEvent("disconnect", {
          detail: {
            reason: e.reason || "connection closed",
            code: e.code,
            permanent: i
          }
        })
      ), !i && this.#s();
    }), t.addEventListener("error", () => {
      t.close();
    });
  }
  #s() {
    const t = this.#l;
    this.#l = Math.min(this.#l * 2, 1e4), this.#r = setTimeout(() => {
      this.#r = null, this.#i();
    }, t);
  }
}
const u = /* @__PURE__ */ new Set(["inc-call", "out-call", "on-call"]);
function d(n) {
  return u.has(n);
}
function f(n) {
  if (!("callId" in n)) return n;
  const t = { state: n.state };
  return n.state !== "idle" && (t.info = { id: n.callId, wid: n.wid ?? "", name: "" }), n.reason && (t.reason = n.reason), n.video && (t.video = !0), n.videoOrientation !== void 0 && (t.videoOrientation = n.videoOrientation), n.videoRequested && (t.videoRequested = !0), t;
}
class v extends EventTarget {
  #e;
  #t;
  #c;
  #n = null;
  #l = [];
  /** Incoming calls already reported with `incoming-call`. */
  #r = /* @__PURE__ */ new Set();
  #i = null;
  #s = null;
  #o = [];
  #d = null;
  // What the bridge was raised with and whether the camera was on: a bridge raised again
  // after a socket drop has to come back the same.
  #m = {};
  #u = !1;
  #v = [];
  #p = !1;
  #a = null;
  // The bridge was up when the socket dropped: on reconnect, if the call is still running
  // on the server, WebRTC has to be re-established by us.
  #h = !1;
  /** The error frame has already told the listener why the server is closing the socket. */
  #E = !1;
  constructor(t, e) {
    super(), this.#e = t, this.#c = e || void 0, this.#t = new h(
      t.buildWsUrl("callsRtc", e ? `?callId=${encodeURIComponent(e)}` : "")
    ), this.#t.addEventListener("connect", () => this.dispatchEvent(new CustomEvent("connect"))), this.#t.addEventListener(
      "disconnect",
      (i) => this.#_(i.detail.reason, i.detail.code, i.detail.permanent)
    ), this.#t.addEventListener(
      "message",
      (i) => {
        this.#T(i.detail);
      }
    );
  }
  get state() {
    return this.#n;
  }
  /** The call this connection was opened for; `undefined` when it follows the main call. */
  get callId() {
    return this.#c;
  }
  /** Every call of the instance as the last `calls` event listed them. */
  get calls() {
    return this.#l;
  }
  /** Whether a WebRTC bridge is up right now (not merely an active call on the server). */
  get hasAudioBridge() {
    return this.#i !== null;
  }
  /** Whether the bridge that is up was raised with video. */
  get hasVideoBridge() {
    return this.#i !== null && this.#o.length > 0;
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
    return this.#i || this.#a ? Promise.reject(new Error("Audio bridge already starting or active")) : (this.#m = { ...t }, this.#u = !!t.camera, new Promise((e, i) => {
      this.#a = { resolve: e, reject: i }, this.#S(t).catch((s) => {
        this.#a && (this.#a = null, this.#f(!1), i(s instanceof Error ? s : new Error(String(s))));
      });
    }));
  }
  async stopAudioBridge() {
    this.#h = !1, this.#f(!0);
  }
  /**
   * Turns the camera on and sends it into the call. Needs a bridge raised with video. The
   * call itself is told separately, with `GreenApiVoipClient.startVideo`.
   */
  async startCamera() {
    this.#u = !0, await this.#w();
  }
  /** Turns the camera off. The call is told separately, with `GreenApiVoipClient.stopVideo`. */
  async stopCamera() {
    this.#u = !1;
    const t = this.#d;
    t && (this.#d = null, await this.#o[0]?.sender.replaceTrack(null), t.stop(), this.#s?.removeTrack(t), this.#s && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#s })));
  }
  close() {
    this.#h = !1, this.#f(!1), this.#t.close();
  }
  async #S(t) {
    const e = await navigator.mediaDevices.getUserMedia({ audio: !0 });
    this.#s = e, this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: e }));
    const i = await this.#e.get("callsGetIceServers"), s = new RTCPeerConnection({ iceServers: i });
    this.#i = s, this.#p = !1, this.#v = [];
    for (const a of e.getTracks())
      s.addTrack(a, e);
    if (this.#o = [], t.video || t.camera) {
      const a = Math.max(1, Math.floor(t.videoSlots ?? 1));
      this.#o.push(
        s.addTransceiver("video", { direction: "sendrecv", streams: [e] })
      );
      for (let c = 1; c < a; c++)
        this.#o.push(s.addTransceiver("video", { direction: "recvonly" }));
    }
    s.addEventListener("icecandidate", (a) => {
      a.candidate && this.#t.send({ type: "ice-candidate", candidate: a.candidate.toJSON() });
    });
    const r = new MediaStream();
    if (s.addEventListener("track", (a) => {
      const c = this.#o.indexOf(a.transceiver);
      c >= 0 && this.dispatchEvent(
        new CustomEvent("remote-video-ready", {
          detail: { slot: c, stream: new MediaStream([a.track]) }
        })
      ), !(c > 0) && (r.addTrack(a.track), this.dispatchEvent(new CustomEvent("remote-stream-ready", { detail: r })));
    }), t.camera && await this.#w().catch((a) => this.#g(a)), this.#t.connected || await new Promise((a) => {
      this.#t.addEventListener("connect", a, { once: !0 });
    }), this.#i !== s) return;
    const l = await s.createOffer();
    await s.setLocalDescription(l), this.#t.send({ type: "offer", offer: l });
  }
  async #w() {
    const t = this.#i, e = this.#o[0]?.sender;
    if (!t || !e)
      throw new Error("The bridge carries no video: raise it with startBridge({ video: true })");
    if (this.#d) return;
    const i = await navigator.mediaDevices.getUserMedia({ video: !0 }), [s] = i.getVideoTracks();
    if (this.#i !== t || !this.#u || this.#d) {
      s?.stop();
      return;
    }
    await e.replaceTrack(s), this.#d = s, s.addEventListener("ended", () => this.#y(s), { once: !0 }), this.#s?.addTrack(s), this.#s && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#s }));
  }
  #y(t) {
    this.#d === t && (this.#d = null, this.#u = !1, this.#o[0]?.sender.replaceTrack(null).catch(() => {
    }), this.#s?.removeTrack(t), this.#s && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#s })), this.dispatchEvent(new CustomEvent("camera-ended")));
  }
  #g(t) {
    this.dispatchEvent(
      new CustomEvent("error", {
        detail: { message: t instanceof Error ? t.message : String(t) }
      })
    );
  }
  #f(t) {
    t && this.#i && this.#t.send({ type: "stop" }), this.#i?.close(), this.#i = null, this.#s?.getTracks().forEach((e) => e.stop()), this.#s = null, this.#o = [], this.#d = null, this.#v = [], this.#p = !1;
  }
  async #T(t) {
    switch (t.type) {
      case "state":
        this.#I(f(t.state));
        return;
      case "calls":
        this.#k(t.calls);
        return;
      case "answer": {
        if (!this.#i) return;
        await this.#i.setRemoteDescription(t.answer), this.#p = !0;
        for (const e of this.#v)
          await this.#i.addIceCandidate(e);
        this.#v = [], this.#a?.resolve(), this.#a = null;
        return;
      }
      case "ice-candidate":
        this.#p ? await this.#i?.addIceCandidate(t.candidate) : this.#v.push(t.candidate);
        return;
      case "error": {
        if (this.#a) {
          const e = this.#a;
          this.#a = null, this.#f(!1), e.reject(new Error(t.message));
          return;
        }
        this.#E = !0, this.dispatchEvent(new CustomEvent("error", { detail: { message: t.message } }));
        return;
      }
    }
  }
  #k(t) {
    this.#l = t;
    for (const e of this.#r)
      t.some((i) => i.callId === e) || this.#r.delete(e);
    this.dispatchEvent(new CustomEvent("calls", { detail: t }));
    for (const e of t.slice(1))
      e.state === "inc-call" && this.#C({ id: e.callId, wid: e.wid, name: "" });
  }
  /** Reports an incoming call once, however many frames show it ringing. */
  #C(t) {
    return this.#r.has(t.id) ? !1 : (this.#r.add(t.id), this.dispatchEvent(new CustomEvent("incoming-call", { detail: t })), !0);
  }
  #I(t) {
    const e = this.#n, i = e?.state;
    this.#n = t, this.dispatchEvent(new CustomEvent("state", { detail: t }));
    const s = d(t.state) && !!(e?.info && t.info && e.info.id !== t.info.id);
    if (i && d(i) && (s || !d(t.state)) && (this.#h = !1, this.#f(!s), this.dispatchEvent(
      new CustomEvent("end-call", {
        detail: t.reason ? { reason: "call-ended", cause: t.reason } : { reason: "call-ended" }
      })
    ), !s)) {
      this.#r.clear(), this.#c && this.#t.close();
      return;
    }
    t.state === "inc-call" && t.info && this.#C(t.info) || this.#h && d(t.state) && !this.#i && !this.#a && (this.#h = !1, this.#A());
  }
  async #A() {
    try {
      await this.startBridge({ ...this.#m, camera: this.#u });
    } catch (t) {
      this.#g(t);
    }
  }
  #_(t, e, i) {
    const s = this.#n?.state, r = this.#i !== null;
    if (this.#l = [], this.#r.clear(), this.#a) {
      const l = this.#a;
      this.#a = null, l.reject(new Error("Socket disconnected during negotiation"));
    }
    this.#f(!1), s && d(s) ? (this.#h = r, i && (this.#h = !1), this.#h || (this.#n = null, this.dispatchEvent(new CustomEvent("end-call", { detail: { reason: "connection-lost" } })))) : this.#n = null, i && !this.#E && this.dispatchEvent(new CustomEvent("error", { detail: { message: t } })), this.#E = !1, this.dispatchEvent(new CustomEvent("disconnect", { detail: { reason: t, code: e, permanent: i } }));
  }
}
class p {
  #e;
  #t;
  #c;
  constructor(t) {
    this.#e = t.idInstance, this.#t = t.apiTokenInstance, this.#c = t.apiUrl.replace(/\/+$/, "");
  }
  buildUrl(t) {
    return `${this.#c}/waInstance${this.#e}/${t}/${this.#t}`;
  }
  buildWsUrl(t, e = "") {
    return this.buildUrl(t).replace(/^http/, "ws") + e;
  }
  get(t) {
    return this.#n(t, { method: "GET" });
  }
  post(t, e) {
    return this.#n(t, {
      method: "POST",
      headers: e !== void 0 ? { "Content-Type": "application/json" } : void 0,
      body: e !== void 0 ? JSON.stringify(e) : void 0
    });
  }
  async #n(t, e) {
    const i = await fetch(this.buildUrl(t), e);
    if (!i.ok) {
      const r = await i.text().catch(() => "");
      throw new Error(`${t} failed: ${i.status} ${r}`);
    }
    if (i.status === 204)
      return;
    const s = await i.text();
    if (s)
      return JSON.parse(s);
  }
}
function o(n) {
  return n ? { callId: n } : void 0;
}
function m(n) {
  return `${n.replace(/\D/g, "")}@c.us`;
}
class w {
  #e;
  constructor(t) {
    this.#e = new p(t);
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
    const { callId: i } = await this.#e.post(
      "callsDial",
      e.video ? { chatId: t.trim(), video: !0 } : { chatId: t.trim() }
    );
    return i;
  }
  /** Tells the call that our camera is on. The picture itself comes from `startCamera`. */
  async startVideo(t) {
    await this.#e.post("callsVideo", { action: "start", ...o(t) });
  }
  /** Starts taking the video of the peers without turning our own camera on. */
  async acceptVideo(t) {
    await this.#e.post("callsVideo", { action: "accept", ...o(t) });
  }
  /** Tells the call that our camera is off. The peers' video keeps coming. */
  async stopVideo(t) {
    await this.#e.post("callsVideo", { action: "stop", ...o(t) });
  }
  async accept(t) {
    await this.#e.post("callsAccept", o(t));
  }
  async reject(t) {
    await this.#e.post("callsReject", o(t));
  }
  async hangUp(t) {
    await this.#e.post("callsHangUp", o(t));
  }
  /**
   * Opens the connection of the calls. Without a `callId` it follows the main call of the
   * instance and reports every call: `incoming-call` for each new incoming one, `calls` with
   * the whole list. With a `callId` it carries that one call — its state and its bridge — and
   * closes itself when the call ends: one such connection per call run at the same time.
   */
  connectCalls(t) {
    return new v(this.#e, t);
  }
}
const E = {
  hungup: "hung up",
  rejected: "declined",
  canceled: "cancelled",
  missed: "no answer",
  busy: "busy",
  stale: "connection to the call lost",
  gone: "the call no longer exists",
  video_not_in_tariff: "video calls are not in the plan"
};
function g(n) {
  const t = (n ?? "").trim();
  if (!t)
    return "";
  const e = t.toLowerCase();
  return e.endsWith("connect_failed") ? "could not connect" : E[e] ?? e.replace(/_/g, " ");
}
export {
  v as CallsConnection,
  w as GreenApiVoipClient,
  g as describeCallEnd,
  m as phoneToChatId
};
