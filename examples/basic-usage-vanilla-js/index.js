import {
  CallEndedError,
  GreenApiVoipClient,
  describeCallEnd,
  phoneToChatId,
} from '@green-api/max-api-calls-client-js';

import { installNetworkLogging } from './network-log.js';

const $ = (id) => document.getElementById(id);
const logEl = $('log');

const CONNECTION_STORAGE_KEY = 'gaVoipDemo:connection';

function loadSavedConnection() {
  try {
    const raw = localStorage.getItem(CONNECTION_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.apiUrl === 'string') $('apiUrl').value = saved.apiUrl;
    if (typeof saved.idInstance === 'string') $('idInstance').value = saved.idInstance;
    if (typeof saved.apiTokenInstance === 'string') {
      $('apiTokenInstance').value = saved.apiTokenInstance;
    }
  } catch {
    // localStorage is unavailable or the data is broken — just leave the fields empty
  }
}

function saveConnection() {
  try {
    localStorage.setItem(
      CONNECTION_STORAGE_KEY,
      JSON.stringify({
        apiUrl: $('apiUrl').value,
        idInstance: $('idInstance').value,
        apiTokenInstance: $('apiTokenInstance').value,
      }),
    );
  } catch {
    // localStorage is unavailable — just do not save
  }
}

loadSavedConnection();

function log(...args) {
  const line = `[${new Date().toISOString().slice(11, 23)}] ${args
    .map((a) => (typeof a === 'string' ? a : JSON.stringify(a)))
    .join(' ')}`;
  logEl.textContent += `${line}\n`;
  logEl.scrollTop = logEl.scrollHeight;
}

let redactToken = '';
installNetworkLogging(log, () => redactToken);

function show(el, visible) {
  el.style.display = visible ? '' : 'none';
}

const connectFieldset = $('connectFieldset');
const stateFieldset = $('stateFieldset');
const stateSpan = $('state');
const dialFieldset = $('dialFieldset');
const dialTargetInput = $('dialTarget');
const dialKindSelect = $('dialKind');

const DIAL_PLACEHOLDERS = { chatId: '12345678 or -123456789012345', phone: '79991234567' };

dialKindSelect.addEventListener('change', () => {
  dialTargetInput.placeholder = DIAL_PLACEHOLDERS[dialKindSelect.value];
});

// MAX addresses a peer by chatId, which goes to the server as typed. A phone number is the
// same field with `@c.us`; a value that already carries a domain is left alone.
function dialChatId() {
  const value = dialTargetInput.value.trim();
  const isPhone = dialKindSelect.value === 'phone' && !value.includes('@');

  return isPhone ? phoneToChatId(value) : value;
}
const incomingFieldset = $('incomingFieldset');
const incomingCallInfo = $('incomingCallInfo');
const activeCallFieldset = $('activeCallFieldset');
const connectMediaButton = $('connectMediaButton');
const hangUpButton = $('hangUpButton');
const remoteAudio = $('remoteAudio');
const cameraButton = $('cameraButton');
const acceptVideoButton = $('acceptVideoButton');
const videoRow = $('videoRow');
const remoteVideo = $('remoteVideo');
const localVideo = $('localVideo');

let client = null;
let calls = null;
let call = null;
const ringing = new Map();

const isTalking = (connection) => ['out-call', 'on-call'].includes(connection?.state?.state);

function incomingCall() {
  return call ? undefined : ringing.values().next().value;
}

function strayCallId() {
  return !call && isTalking(calls) ? calls.state.info?.id : undefined;
}

// Each block is shown only for the states it belongs to.
function render() {
  const incoming = incomingCall();
  const stray = Boolean(strayCallId());
  const kind = call ? (call.state?.state ?? 'connecting') : incoming ? 'inc-call' : 'idle';

  stateSpan.textContent = kind;
  stateSpan.classList.toggle('incoming', kind === 'inc-call');
  show(dialFieldset, kind === 'idle');
  show(incomingFieldset, Boolean(incoming));
  incomingCallInfo.textContent = incoming ? `${incoming.name} (${incoming.wid})` : '';
  show(activeCallFieldset, Boolean(call) || stray);
  show(hangUpButton, Boolean(call));
  show(connectMediaButton, stray || (isTalking(call) && !call.hasAudioBridge));
  refreshVideo();
}

// The video controls follow two things: the state frame (does the call take video, has the
// peer turned a camera on) and the bridge of this tab (is our camera being sent).
function refreshVideo() {
  const state = call?.state;
  const talking = state?.state === 'on-call';
  const cameraOn = Boolean(call?.cameraOn);

  show(cameraButton, talking && Boolean(call?.hasAudioBridge));
  cameraButton.textContent = cameraOn ? 'Camera off' : 'Camera on';
  show(acceptVideoButton, talking && Boolean(state?.videoRequested));
  show(videoRow, Boolean(state?.video) || cameraOn);
  show(localVideo, cameraOn);
}

function clearMedia() {
  remoteAudio.srcObject = null;
  remoteVideo.srcObject = null;
  localVideo.srcObject = null;
}

function resetUi() {
  connectFieldset.disabled = false;
  show(stateFieldset, false);
  show(dialFieldset, false);
  show(incomingFieldset, false);
  show(activeCallFieldset, false);
  show(connectMediaButton, false);
  show(cameraButton, false);
  show(acceptVideoButton, false);
  show(videoRow, false);
  clearMedia();
  stateSpan.textContent = '-';
  stateSpan.classList.remove('incoming');
  incomingCallInfo.textContent = '';
}

function isRinging(callId) {
  const main = calls?.state;
  return (
    (main?.state === 'inc-call' && main.info?.id === callId) ||
    Boolean(calls?.calls.some((item) => item.callId === callId && item.state === 'inc-call'))
  );
}

function pruneRinging() {
  for (const callId of ringing.keys()) {
    if (!isRinging(callId)) ringing.delete(callId);
  }
  render();
}

function dropCall(target = call) {
  target?.close();
  if (!target || target !== call) return;
  call = null;
  clearMedia();
  render();
}

function carryCall(callId) {
  dropCall();
  const target = client.connectCalls({ callId });
  let cameraRefused = false;
  const dropVideo = () => {
    cameraRefused = false;
    client.stopVideo(callId).catch((error) => log('error: stopVideo:', error.message));
  };
  call = target;

  target.addEventListener('error', (event) => log('error: call:', event.detail.message));
  target.addEventListener('disconnect', (event) => {
    if (event.detail.permanent) dropCall(target);
  });

  target.addEventListener('state', (event) => {
    log('state:', event.detail);
    if (cameraRefused && event.detail.state === 'on-call') dropVideo();
    render();
  });
  target.addEventListener('taken', () => {
    log('call: taken by another operator');
    dropCall(target);
  });
  target.addEventListener('camera-unavailable', (event) => {
    log('camera: unavailable:', event.detail.message);
    if (target.state?.state === 'on-call') dropVideo();
    else cameraRefused = true;
    refreshVideo();
  });

  target.addEventListener('end-call', (event) => {
    const { reason, cause } = event.detail;
    // The server's word is kept next to the readable phrase: the word is what the logs name.
    const why = describeCallEnd(cause) || (reason === 'connection-lost' ? 'connection lost' : '');
    log(why ? `call ended: ${why}` : 'call ended', cause ? `(${cause})` : '');
    dropCall(target);
  });

  // Fired again when the camera goes on or off: the stream is the same, its tracks are not.
  target.addEventListener('local-stream-ready', (event) => {
    log('local-stream-ready', target.cameraOn ? '(microphone and camera)' : '(microphone)');
    localVideo.srcObject = event.detail;
    refreshVideo();
  });
  // The camera went away by itself. The call still shows it as on, so the call is told.
  target.addEventListener('camera-ended', () => {
    log('camera: stopped on its own');
    client.stopVideo(callId).catch((error) => log('error: stopVideo:', error.message));
    refreshVideo();
  });
  // One stream carries the peer's sound and picture. The sound plays in the audio element,
  // so the video element stays muted, or the peer would be heard twice.
  target.addEventListener('remote-stream-ready', (event) => {
    remoteAudio.srcObject = event.detail;
    remoteAudio.play().catch(() => {});
    remoteVideo.srcObject = event.detail;
    remoteVideo.play().catch(() => {});
    render();
  });

  render();
  return target;
}

$('connectButton').addEventListener('click', () => {
  saveConnection();
  redactToken = $('apiTokenInstance').value;

  client = new GreenApiVoipClient({
    apiUrl: $('apiUrl').value,
    idInstance: $('idInstance').value,
    apiTokenInstance: $('apiTokenInstance').value,
  });

  connectFieldset.disabled = true;
  show(stateFieldset, true);

  calls = client.connectCalls();
  calls.addEventListener('connect', () => log('calls: connect'));
  calls.addEventListener('disconnect', (event) => {
    pruneRinging();
    if (event.detail.permanent) {
      log('refused by the server:', event.detail.reason, `(code ${event.detail.code})`);
      log('there will be no reconnect: calls are unavailable for this instance');

      return;
    }

    log('calls: disconnect', event.detail.reason);
  });
  calls.addEventListener('error', (event) => log('error: calls:', event.detail.message));

  calls.addEventListener('state', (event) => {
    log('instance:', event.detail);
    pruneRinging();
  });
  calls.addEventListener('calls', (event) => {
    log('calls:', event.detail.map((item) => `${item.callId} ${item.state}`).join(', ') || 'none');
    pruneRinging();
  });
  calls.addEventListener('end-call', pruneRinging);

  calls.addEventListener('incoming-call', (event) => {
    ringing.set(event.detail.id, event.detail);
    render();
  });
});

$('resetButton').addEventListener('click', () => {
  dropCall();
  calls?.close();
  client = null;
  calls = null;
  ringing.clear();
  resetUi();
});

// The order is "signalling first, bridge second", and it is not arbitrary: the bridge
// belongs to a call, and an offer without a call is refused ("no active call"). The
// bridge, in turn, counts as up only once the answer arrives, so
// "bridge, then dial" would wait for an answer that comes only after the dial — and would
// wait forever. For accept the call already exists (inc-call), but the order is kept the
// same so the example teaches one practice rather than two.
// A failed bridge does not cancel the call: the server keeps it, and the
// "Join the call audio" button raises the bridge again.
async function thenBridge(action, actionErrorPrefix, bridgeOptions) {
  let callId;
  try {
    callId = await action();
  } catch (error) {
    log(`error: ${actionErrorPrefix}:`, error.message);
    return;
  }
  const target = carryCall(callId);
  try {
    await target.startBridge(bridgeOptions);
  } catch (error) {
    if (!(error instanceof CallEndedError)) log('error: startBridge:', error.message);
  }
  render();
}

// A video call starts with our camera on: the server is told by `video` in the dial, and the
// bridge opens the camera at once.
$('dialButton').addEventListener('click', () => {
  const video = $('dialVideo').checked;

  thenBridge(() => client.dial(dialChatId(), { video }), 'dial', { video });
});

// An incoming call is answered with the camera off, whatever the caller started it with: the
// camera is turned on by its own button.
$('acceptButton').addEventListener('click', () => {
  const callId = incomingCall()?.id;
  if (!callId) return;
  ringing.delete(callId);

  thenBridge(() => client.accept(callId).then(() => callId), 'accept');
});

// The camera is two things at once: the picture, which the bridge sends, and the word to the
// call that the camera is on, without which the peers are not shown the picture.
cameraButton.addEventListener('click', async () => {
  const target = call;
  if (!target) return;
  cameraButton.disabled = true;
  try {
    if (target.cameraOn) {
      await target.setCamera(false);
      await client.stopVideo(target.callId);
      log('camera: off');
    } else {
      await target.setCamera(true);
      await client.startVideo(target.callId);
      log('camera: on');
    }
  } catch (error) {
    log('error: camera:', error.message);
  } finally {
    cameraButton.disabled = false;
    refreshVideo();
  }
});

// The peer has turned a camera on and this side takes no video yet.
acceptVideoButton.addEventListener('click', () => {
  if (!call) return;
  client.acceptVideo(call.callId).catch((error) => log('error: acceptVideo:', error.message));
});

// The call is already running on the server (the page was reloaded mid-conversation, say)
// and this tab has no WebRTC bridge yet — so just raise the bridge, without dial/accept
// (the call is active anyway).
connectMediaButton.addEventListener('click', async () => {
  const strayId = strayCallId();
  const target = call ?? (strayId ? carryCall(strayId) : null);
  if (!target) return;
  connectMediaButton.disabled = true;
  try {
    await target.startBridge();
    log('audio bridge: joined manually');
  } catch (error) {
    log('error: connectMedia:', error.message);
    if (strayId) dropCall(target);
  } finally {
    connectMediaButton.disabled = false;
    render();
  }
});

$('rejectButton').addEventListener('click', () => {
  const callId = incomingCall()?.id;
  if (!callId) return;
  ringing.delete(callId);
  render();
  client.reject(callId).catch((error) => log('error: reject:', error.message));
});

$('hangUpButton').addEventListener('click', () => {
  if (!call) return;
  client.hangUp(call.callId).catch((error) => log('error: hangUp:', error.message));
});

$('clearLogButton').addEventListener('click', () => {
  logEl.textContent = '';
});
