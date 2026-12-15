import {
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
const remoteAudio = $('remoteAudio');
const cameraButton = $('cameraButton');
const acceptVideoButton = $('acceptVideoButton');
const videoRow = $('videoRow');
const remoteVideo = $('remoteVideo');
const localVideo = $('localVideo');

// Every bridge of this example is raised with video. It costs nothing while no camera is on,
// and the camera can then be turned on, or the peer's video shown, without raising it again.
const VIDEO_BRIDGE = { video: true };

let client = null;
let calls = null;

// Each block is shown only for the states it belongs to. The state comes from
// CallsConnection.state, which the server sends on connect and on every change.
function render(kind) {
  show(dialFieldset, kind === 'idle');
  show(incomingFieldset, kind === 'inc-call');
  show(activeCallFieldset, kind === 'inc-call' || kind === 'out-call' || kind === 'on-call');
}

// The call is already running on the server (out-call/on-call) but this tab has no
// WebRTC bridge: either the page was reloaded mid-call, or the socket is restoring
// itself (see calls-connection.ts) and the button is not needed.
// Not shown for inc-call — "Accept" is already there.
function refreshConnectMediaButton() {
  const kind = calls?.state?.state;
  const needsManualConnect = (kind === 'out-call' || kind === 'on-call') && !calls.hasAudioBridge;
  show(connectMediaButton, needsManualConnect);
}

// The video controls follow two things: the state frame (does the call take video, has the
// peer turned a camera on) and the bridge of this tab (is our camera being sent).
function refreshVideo() {
  const state = calls?.state;
  const talking = state?.state === 'on-call';
  const cameraOn = Boolean(calls?.cameraOn);

  show(cameraButton, talking && Boolean(calls?.hasVideoBridge));
  cameraButton.textContent = cameraOn ? 'Camera off' : 'Camera on';
  show(acceptVideoButton, talking && Boolean(state?.videoRequested));
  show(videoRow, Boolean(state?.video) || cameraOn);
  show(localVideo, cameraOn);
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
  remoteVideo.srcObject = null;
  localVideo.srcObject = null;
  stateSpan.textContent = '-';
  stateSpan.classList.remove('incoming');
  incomingCallInfo.textContent = '';
  remoteAudio.srcObject = null;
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
    if (event.detail.permanent) {
      log('refused by the server:', event.detail.reason, `(code ${event.detail.code})`);
      log('there will be no reconnect: calls are unavailable for this instance');

      return;
    }

    log('calls: disconnect', event.detail.reason);
  });
  calls.addEventListener('error', (event) => log('error: calls:', event.detail.message));

  calls.addEventListener('state', (event) => {
    const kind = event.detail.state;
    stateSpan.textContent = kind;
    stateSpan.classList.toggle('incoming', kind === 'inc-call');
    log('state:', event.detail);
    render(kind);
    refreshConnectMediaButton();
    refreshVideo();
  });

  calls.addEventListener('incoming-call', (event) => {
    const info = event.detail;
    incomingCallInfo.textContent = `${info.name} (${info.wid})`;
  });

  calls.addEventListener('end-call', (event) => {
    const { reason, cause } = event.detail;
    // The server's word is kept next to the readable phrase: the word is what the logs name.
    const why = describeCallEnd(cause) || (reason === 'connection-lost' ? 'connection lost' : '');
    log(why ? `call ended: ${why}` : 'call ended', cause ? `(${cause})` : '');
    incomingCallInfo.textContent = '';
    remoteAudio.srcObject = null;
    remoteVideo.srcObject = null;
    localVideo.srcObject = null;
    refreshVideo();
  });

  // Fired again when the camera goes on or off: the stream is the same, its tracks are not.
  calls.addEventListener('local-stream-ready', (event) => {
    log('local-stream-ready', calls.cameraOn ? '(microphone and camera)' : '(microphone)');
    localVideo.srcObject = event.detail;
    refreshVideo();
  });
  // The camera went away by itself. The call still shows it as on, so the call is told.
  calls.addEventListener('camera-ended', () => {
    log('camera: stopped on its own');
    client.stopVideo().catch((error) => log('error: stopVideo:', error.message));
    refreshVideo();
  });
  // One stream carries the peer's sound and picture. The sound plays in the audio element,
  // so the video element stays muted, or the peer would be heard twice.
  calls.addEventListener('remote-stream-ready', (event) => {
    remoteAudio.srcObject = event.detail;
    remoteAudio.play().catch(() => {});
    remoteVideo.srcObject = event.detail;
    remoteVideo.play().catch(() => {});
    refreshConnectMediaButton();
    refreshVideo();
  });
});

$('resetButton').addEventListener('click', () => {
  calls?.close();
  client = null;
  calls = null;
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
  try {
    await action();
  } catch (error) {
    log(`error: ${actionErrorPrefix}:`, error.message);
    return;
  }
  try {
    await calls.startBridge(bridgeOptions);
  } catch (error) {
    log('error: startBridge:', error.message);
  }
  refreshVideo();
}

// A video call starts with our camera on: the server is told by `video` in the dial, and the
// bridge opens the camera at once.
$('dialButton').addEventListener('click', () => {
  const video = $('dialVideo').checked;

  thenBridge(() => client.dial(dialChatId(), { video }), 'dial', { ...VIDEO_BRIDGE, camera: video });
});

// An incoming call is answered with the camera off, whatever the caller started it with: the
// camera is turned on by its own button.
$('acceptButton').addEventListener('click', () => {
  thenBridge(() => client.accept(), 'accept', VIDEO_BRIDGE);
});

// The camera is two things at once: the picture, which the bridge sends, and the word to the
// call that the camera is on, without which the peers are not shown the picture.
cameraButton.addEventListener('click', async () => {
  cameraButton.disabled = true;
  try {
    if (calls.cameraOn) {
      await calls.stopCamera();
      await client.stopVideo();
      log('camera: off');
    } else {
      await calls.startCamera();
      await client.startVideo();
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
  client.acceptVideo().catch((error) => log('error: acceptVideo:', error.message));
});

// The call is already running on the server (the page was reloaded mid-conversation, say)
// and this tab has no WebRTC bridge yet — so just raise the bridge, without dial/accept
// (the call is active anyway).
connectMediaButton.addEventListener('click', async () => {
  connectMediaButton.disabled = true;
  try {
    await calls.startBridge(VIDEO_BRIDGE);
    log('audio bridge: joined manually');
  } catch (error) {
    log('error: connectMedia:', error.message);
  } finally {
    connectMediaButton.disabled = false;
    refreshConnectMediaButton();
  }
});

$('rejectButton').addEventListener('click', () => {
  client.reject().catch((error) => log('error: reject:', error.message));
});

$('hangUpButton').addEventListener('click', () => {
  client.hangUp().catch((error) => log('error: hangUp:', error.message));
});

$('clearLogButton').addEventListener('click', () => {
  logEl.textContent = '';
});
