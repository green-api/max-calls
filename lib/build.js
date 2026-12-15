class h extends EventTarget {
  #e;
  #s = null;
  #r = !1;
  #t = !1;
  #i = 500;
  #n = null;
  constructor(t) {
    super(), this.#e = t, this.#c();
  }
  send(t) {
    if (this.#s?.readyState !== WebSocket.OPEN)
      throw new Error("ReconnectingSocket is not connected");
    this.#s.send(JSON.stringify(t));
  }
  /** The server refused: the socket is closed and will not reconnect until a new one is made. */
  get refused() {
    return this.#t;
  }
  close() {
    this.#r = !0, this.#n !== null && (clearTimeout(this.#n), this.#n = null), this.#s?.close(), this.#s = null;
  }
  #c() {
    const t = new WebSocket(this.#e);
    this.#s = t, t.addEventListener("open", () => {
      this.#i = 500, this.dispatchEvent(new CustomEvent("connect"));
    }), t.addEventListener("message", (e) => {
      let i;
      try {
        i = JSON.parse(e.data);
      } catch {
        return;
      }
      this.dispatchEvent(new CustomEvent("message", { detail: i }));
    }), t.addEventListener("close", (e) => {
      if (this.#s !== t || (this.#s = null, this.#r)) return;
      const i = e.code >= 4e3 && e.code <= 4999;
      this.#t = this.#t || i, this.dispatchEvent(
        new CustomEvent("disconnect", {
          detail: {
            reason: e.reason || "connection closed",
            code: e.code,
            permanent: i
          }
        })
      ), !i && this.#u();
    }), t.addEventListener("error", () => {
      t.close();
    });
  }
  #u() {
    const t = this.#i;
    this.#i = Math.min(this.#i * 2, 1e4), this.#n = setTimeout(() => {
      this.#n = null, this.#c();
    }, t);
  }
}
const l = /* @__PURE__ */ new Set(["inc-call", "out-call", "on-call"]);
function o(a) {
  return l.has(a);
}
class u extends EventTarget {
  #e;
  #s;
  #r = null;
  #t = null;
  #i = null;
  #n = [];
  #c = null;
  // What the bridge was raised with and whether the camera was on: a bridge raised again
  // after a socket drop has to come back the same.
  #u = {};
  #d = !1;
  #l = [];
  #f = !1;
  #a = null;
  // The bridge was up when the socket dropped: on reconnect, if the call is still running
  // on the server, WebRTC has to be re-established by us.
  #o = !1;
  /** The error frame has already told the listener why the server is closing the socket. */
  #p = !1;
  constructor(t) {
    super(), this.#e = t, this.#s = new h(t.buildWsUrl("callsRtc")), this.#s.addEventListener("connect", () => this.dispatchEvent(new CustomEvent("connect"))), this.#s.addEventListener(
      "disconnect",
      (e) => this.#T(e.detail.reason, e.detail.code, e.detail.permanent)
    ), this.#s.addEventListener(
      "message",
      (e) => {
        this.#g(e.detail);
      }
    );
  }
  get state() {
    return this.#r;
  }
  /** Whether a WebRTC bridge is up right now (not merely an active call on the server). */
  get hasAudioBridge() {
    return this.#t !== null;
  }
  /** Whether the bridge that is up was raised with video. */
  get hasVideoBridge() {
    return this.#t !== null && this.#n.length > 0;
  }
  /** Whether our camera is being sent right now. */
  get cameraOn() {
    return this.#c !== null;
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
    return this.#t || this.#a ? Promise.reject(new Error("Audio bridge already starting or active")) : (this.#u = { ...t }, this.#d = !!t.camera, new Promise((e, i) => {
      this.#a = { resolve: e, reject: i }, this.#m(t).catch((s) => {
        this.#a && (this.#a = null, this.#h(!1), i(s instanceof Error ? s : new Error(String(s))));
      });
    }));
  }
  async stopAudioBridge() {
    this.#o = !1, this.#h(!0);
  }
  /**
   * Turns the camera on and sends it into the call. Needs a bridge raised with video. The
   * call itself is told separately, with `GreenApiVoipClient.startVideo`.
   */
  async startCamera() {
    this.#d = !0, await this.#v();
  }
  /** Turns the camera off. The call is told separately, with `GreenApiVoipClient.stopVideo`. */
  async stopCamera() {
    this.#d = !1;
    const t = this.#c;
    t && (this.#c = null, await this.#n[0]?.sender.replaceTrack(null), t.stop(), this.#i?.removeTrack(t), this.#i && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#i })));
  }
  close() {
    this.#o = !1, this.#h(!1), this.#s.close();
  }
  async #m(t) {
    const e = await navigator.mediaDevices.getUserMedia({ audio: !0 });
    this.#i = e, this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: e }));
    const i = await this.#e.get("callsGetIceServers"), s = new RTCPeerConnection({ iceServers: i });
    this.#t = s, this.#f = !1, this.#l = [];
    for (const n of e.getTracks())
      s.addTrack(n, e);
    if (this.#n = [], t.video || t.camera) {
      const n = Math.max(1, Math.floor(t.videoSlots ?? 1));
      this.#n.push(
        s.addTransceiver("video", { direction: "sendrecv", streams: [e] })
      );
      for (let c = 1; c < n; c++)
        this.#n.push(s.addTransceiver("video", { direction: "recvonly" }));
    }
    s.addEventListener("icecandidate", (n) => {
      n.candidate && this.#s.send({ type: "ice-candidate", candidate: n.candidate.toJSON() });
    });
    const r = new MediaStream();
    s.addEventListener("track", (n) => {
      const c = this.#n.indexOf(n.transceiver);
      c >= 0 && this.dispatchEvent(
        new CustomEvent("remote-video-ready", {
          detail: { slot: c, stream: new MediaStream([n.track]) }
        })
      ), !(c > 0) && (r.addTrack(n.track), this.dispatchEvent(new CustomEvent("remote-stream-ready", { detail: r })));
    }), t.camera && await this.#v().catch((n) => this.#E(n));
    const d = await s.createOffer();
    await s.setLocalDescription(d), this.#s.send({ type: "offer", offer: d });
  }
  async #v() {
    const t = this.#t, e = this.#n[0]?.sender;
    if (!t || !e)
      throw new Error("The bridge carries no video: raise it with startBridge({ video: true })");
    if (this.#c) return;
    const i = await navigator.mediaDevices.getUserMedia({ video: !0 }), [s] = i.getVideoTracks();
    if (this.#t !== t || !this.#d || this.#c) {
      s?.stop();
      return;
    }
    await e.replaceTrack(s), this.#c = s, s.addEventListener("ended", () => this.#w(s), { once: !0 }), this.#i?.addTrack(s), this.#i && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#i }));
  }
  #w(t) {
    this.#c === t && (this.#c = null, this.#d = !1, this.#n[0]?.sender.replaceTrack(null).catch(() => {
    }), this.#i?.removeTrack(t), this.#i && this.dispatchEvent(new CustomEvent("local-stream-ready", { detail: this.#i })), this.dispatchEvent(new CustomEvent("camera-ended")));
  }
  #E(t) {
    this.dispatchEvent(
      new CustomEvent("error", {
        detail: { message: t instanceof Error ? t.message : String(t) }
      })
    );
  }
  #h(t) {
    t && this.#t && this.#s.send({ type: "stop" }), this.#t?.close(), this.#t = null, this.#i?.getTracks().forEach((e) => e.stop()), this.#i = null, this.#n = [], this.#c = null, this.#l = [], this.#f = !1;
  }
  async #g(t) {
    switch (t.type) {
      case "state":
        this.#C(t.state);
        return;
      case "answer": {
        if (!this.#t) return;
        await this.#t.setRemoteDescription(t.answer), this.#f = !0;
        for (const e of this.#l)
          await this.#t.addIceCandidate(e);
        this.#l = [], this.#a?.resolve(), this.#a = null;
        return;
      }
      case "ice-candidate":
        this.#f ? await this.#t?.addIceCandidate(t.candidate) : this.#l.push(t.candidate);
        return;
      case "error": {
        if (this.#a) {
          const e = this.#a;
          this.#a = null, this.#h(!1), e.reject(new Error(t.message));
          return;
        }
        this.#p = !0, this.dispatchEvent(new CustomEvent("error", { detail: { message: t.message } }));
        return;
      }
    }
  }
  #C(t) {
    const e = this.#r?.state;
    if (this.#r = t, this.dispatchEvent(new CustomEvent("state", { detail: t })), t.state === "inc-call" && e !== "inc-call" && t.info) {
      this.dispatchEvent(new CustomEvent("incoming-call", { detail: t.info }));
      return;
    }
    if (e && o(e) && !o(t.state)) {
      this.#o = !1, this.#h(!0), this.dispatchEvent(
        new CustomEvent("end-call", {
          detail: t.reason ? { reason: "call-ended", cause: t.reason } : { reason: "call-ended" }
        })
      );
      return;
    }
    this.#o && o(t.state) && !this.#t && !this.#a && (this.#o = !1, this.#S());
  }
  async #S() {
    try {
      await this.startBridge({ ...this.#u, camera: this.#d });
    } catch (t) {
      this.#E(t);
    }
  }
  #T(t, e, i) {
    const s = this.#r?.state;
    if (s && o(s)) {
      if (this.#o = this.#t !== null, this.#a) {
        const r = this.#a;
        this.#a = null, r.reject(new Error("Socket disconnected during negotiation"));
      }
      this.#h(!1), i && (this.#o = !1), this.#o || (this.#r = null, this.dispatchEvent(new CustomEvent("end-call", { detail: { reason: "connection-lost" } })));
    } else
      this.#r = null;
    i && !this.#p && this.dispatchEvent(new CustomEvent("error", { detail: { message: t } })), this.#p = !1, this.dispatchEvent(new CustomEvent("disconnect", { detail: { reason: t, code: e, permanent: i } }));
  }
}
class f {
  #e;
  #s;
  #r;
  constructor(t) {
    this.#e = t.idInstance, this.#s = t.apiTokenInstance, this.#r = t.apiUrl.replace(/\/+$/, "");
  }
  buildUrl(t) {
    return `${this.#r}/waInstance${this.#e}/${t}/${this.#s}`;
  }
  buildWsUrl(t) {
    return this.buildUrl(t).replace(/^http/, "ws");
  }
  get(t) {
    return this.#t(t, { method: "GET" });
  }
  post(t, e) {
    return this.#t(t, {
      method: "POST",
      headers: e !== void 0 ? { "Content-Type": "application/json" } : void 0,
      body: e !== void 0 ? JSON.stringify(e) : void 0
    });
  }
  async #t(t, e) {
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
function v(a) {
  return `${a.replace(/\D/g, "")}@c.us`;
}
class E {
  #e;
  constructor(t) {
    this.#e = new f(t);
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
   * With `video` the call starts with the camera on.
   */
  async dial(t, e = {}) {
    await this.#e.post(
      "callsDial",
      e.video ? { chatId: t.trim(), video: !0 } : { chatId: t.trim() }
    );
  }
  /** Tells the call that our camera is on. The picture itself comes from `startCamera`. */
  async startVideo() {
    await this.#e.post("callsVideo", { action: "start" });
  }
  /** Starts taking the video of the peers without turning our own camera on. */
  async acceptVideo() {
    await this.#e.post("callsVideo", { action: "accept" });
  }
  /** Tells the call that our camera is off. The peers' video keeps coming. */
  async stopVideo() {
    await this.#e.post("callsVideo", { action: "stop" });
  }
  async accept() {
    await this.#e.post("callsAccept");
  }
  async reject() {
    await this.#e.post("callsReject");
  }
  async hangUp() {
    await this.#e.post("callsHangUp");
  }
  connectCalls() {
    return new u(this.#e);
  }
}
const p = {
  hungup: "hung up",
  rejected: "declined",
  canceled: "cancelled",
  missed: "no answer",
  busy: "busy",
  stale: "connection to the call lost",
  gone: "the call no longer exists",
  video_not_in_tariff: "video calls are not in the plan"
};
function m(a) {
  const t = (a ?? "").trim();
  if (!t)
    return "";
  const e = t.toLowerCase();
  return e.endsWith("connect_failed") ? "could not connect" : p[e] ?? e.replace(/_/g, " ");
}
export {
  u as CallsConnection,
  E as GreenApiVoipClient,
  m as describeCallEnd,
  v as phoneToChatId
};
