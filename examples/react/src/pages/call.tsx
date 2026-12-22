import { FC, useEffect, useMemo, useState } from 'react';

import { CallState, describeCallEnd } from '@green-api/max-api-calls-client-js';
import { CallEnd, Mic, MicOff, Videocam, VideocamOff } from '@mui/icons-material';
import { Button, notification } from 'antd';
import { Navigate } from 'react-router-dom';

import { formatAddress } from 'common';
import CountUpTimer from 'components/count-up-timer';
import { notifyError } from 'components/notify-error';
import PeerAvatar from 'components/peer-avatar';
import StreamVisualizer from 'components/stream-visualizer';
import { useAppSelector } from 'hooks/redux';
import { useActions } from 'hooks/useActions';
import { useCall } from 'hooks/useCall';
import { LOCAL_VIDEO, REMOTE_VIDEO, useVoip } from 'hooks/useVoip';
import { Routes } from 'router/routes';
import { useGetContactsQuery } from 'services/endpoints';
import { selectHasActiveCall } from 'store/slices/call-slice';
import { selectCredentials } from 'store/slices/user-slice';
import 'styles/pages/call.css';
import {
  getCameraState,
  getClient,
  getMicrophoneState,
  onCameraChange,
  onMicrophoneChange,
  setCameraOn,
  setMicrophoneMuted,
} from 'voip';
import { startRingback } from 'voip/ringing';

/** Initials only make sense for a name; a bare address gets the icon instead. */
const initialsOf = (label: string): string =>
  /^[\d\s+]+$/.test(label) || !label
    ? ''
    : label
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase();

/**
 * Puts a stream on a video element. The stream object stays the same for the whole call and
 * gains or loses its video track, so it is set once and left alone: setting it again would
 * restart the picture.
 */
const showStream = (node: HTMLVideoElement | null, stream: MediaStream | null): void => {
  if (node && node.srcObject !== stream) {
    node.srcObject = stream;
  }
};

const Call: FC = () => {
  const { provideMediaRef, remoteMediaStream, localMediaStream } = useVoip();
  const hasActiveCall = useAppSelector(selectHasActiveCall);

  const { setHasActiveCall } = useActions();

  // Rendered from the module rather than from a copy of it: the microphone can change under
  // this screen — a reconnect replaces it mid-call — and a button that only remembers its
  // own clicks would go on claiming a mute that no longer holds.
  const [mic, setMic] = useState(getMicrophoneState);
  const [camera, setCamera] = useState(getCameraState);
  // From the state frame: whether this side takes the peer's video, and whether the peer has
  // turned a camera on while it does not.
  const [takesVideo, setTakesVideo] = useState(false);
  const [videoRequested, setVideoRequested] = useState(false);
  const [status, setStatus] = useState('Connecting…');
  const [peerName, setPeerName] = useState('');
  const [peerChatId, setPeerChatId] = useState('');
  const connection = useCall();

  const credentials = useAppSelector(selectCredentials);
  // Served from the cache the main screen already filled; the call screen only reads it.
  const { data: contacts } = useGetContactsQuery(credentials, { skip: !credentials.idInstance });

  /**
   * The peer among the saved contacts, matched on its chat id.
   *
   * The state frame names the peer by chat id and usually carries no name. The contact list
   * is keyed by the same chat id, so it can put a name to it.
   */
  const known = useMemo(
    () => contacts?.find((contact) => contact.id === peerChatId),
    [contacts, peerChatId]
  );

  const name = peerName || known?.contactName?.trim() || known?.name?.trim() || '';
  const address = peerChatId ? formatAddress(peerChatId) : '';

  useEffect(() => {
    if (!connection) {
      return;
    }

    // `cause` is the server's own word for why the call ended — `HUNGUP`, `REJECTED`,
    // `BUSY` and so on. It is absent when our own socket dropped.
    const endCallHandler = (event: Event) => {
      const { cause, reason } = (event as CustomEvent<{ cause?: string; reason?: string }>).detail;
      // The server's word is for logs; a person gets a short phrase instead of `HUNGUP`.
      const why = describeCallEnd(cause) || (reason === 'connection-lost' ? 'connection lost' : '');

      setHasActiveCall(false);

      notification.info({
        message: why ? `Call ended: ${why}` : 'Call ended',
        duration: 10,
      });
    };

    const takenHandler = () => {
      setHasActiveCall(false);

      notification.info({ message: 'The call was taken by another operator', duration: 10 });
    };

    const apply = (state: CallState) => {
      setStatus(state.state === 'on-call' ? 'In call' : 'Ringing…');
      setPeerName(state.info?.name?.trim() ?? '');
      setPeerChatId(state.info?.wid ?? '');
      setTakesVideo(Boolean(state.video));
      setVideoRequested(Boolean(state.videoRequested));
    };

    const callStateHandler = (event: Event) => apply((event as CustomEvent<CallState>).detail);

    connection.addEventListener('end-call', endCallHandler);
    connection.addEventListener('taken', takenHandler);
    connection.addEventListener('state', callStateHandler);

    // The state frame that started this call arrived before the screen existed.
    if (connection.state) {
      apply(connection.state);
    }

    return () => {
      connection.removeEventListener('end-call', endCallHandler);
      connection.removeEventListener('taken', takenHandler);
      connection.removeEventListener('state', callStateHandler);
    };
  }, [connection]);

  // Subscribed after the first read, and read again on subscribing: the microphone may have
  // arrived between the two, and a listener alone would never hear about what it missed.
  useEffect(() => {
    setMic(getMicrophoneState());

    return onMicrophoneChange(setMic);
  }, []);

  // The camera is read the same way as the microphone, and for the same reason.
  useEffect(() => {
    setCamera(getCameraState());

    return onCameraChange(setCamera);
  }, []);

  const { available: canMute, muted } = mic;
  const onToggleMute = () => setMicrophoneMuted(!muted);

  const onToggleCamera = async () => {
    try {
      await setCameraOn(!camera.on);
    } catch (err) {
      notifyError(err);
    }
  };

  // The peer's camera is on and this side takes no video yet: taking it is the user's call,
  // not the app's — a picture nobody asked for is a surprise in the wrong direction.
  const onShowVideo = async () => {
    try {
      await getClient().acceptVideo(connection?.callId);
    } catch (err) {
      notifyError(err);
    }
  };

  const ringing = status !== 'In call';
  const showVideo = !ringing && (takesVideo || camera.on);

  // Ringback for as long as the far end has not picked up. Declared above the redirect
  // below so the hook order never depends on whether a call is up.
  useEffect(() => {
    if (!hasActiveCall || !ringing) {
      return;
    }

    return startRingback();
  }, [hasActiveCall, ringing]);

  const onClickEndCall = async () => {
    try {
      if (connection?.callId) {
        await getClient().hangUp(connection.callId);
      }

      setHasActiveCall(false);
    } catch (err) {
      notifyError(err);
    }
  };

  if (!hasActiveCall) {
    return <Navigate to={Routes.MAIN} replace />;
  }

  return (
    <div className="page">
      <div className="card call-card">
        <PeerAvatar
          chatId={peerChatId}
          fallback={initialsOf(name)}
          size="lg"
          className={ringing ? 'call-card__avatar--ringing' : ''}
        />

        {/* The name leads when there is one, and the address stays underneath rather than
            being replaced by it: on a call you want to know both who it is and on which of
            their addresses you reached them. With no name the address is the heading, and
            repeating it below would say nothing twice. */}
        <div className="call-card__who">
          <h1 className="call-card__name">{name || address || 'Unknown number'}</h1>
          {name && address && <div className="call-card__address">{address}</div>}
          <div className="call-card__status">{status}</div>
        </div>

        <div className="call-card__timer">
          <CountUpTimer />
        </div>

        {showVideo && (
          <div className="call-card__video">
            {/* Muted on purpose: the sound of the call plays in the audio element below, and
                the same stream here would say everything twice. */}
            <video
              className="call-card__video-remote"
              ref={(node) => showStream(node, remoteMediaStream.current)}
              autoPlay
              playsInline
              muted
              aria-label="Peer's video"
            />
            {camera.on && (
              <video
                className="call-card__video-local"
                ref={(node) => showStream(node, localMediaStream.current)}
                autoPlay
                playsInline
                muted
                aria-label="Your camera"
              />
            )}
          </div>
        )}

        {videoRequested && !ringing && (
          <div className="call-card__video-ask">
            <span>The peer has turned the camera on</span>
            <Button onClick={onShowVideo}>Show video</Button>
          </div>
        )}

        <div className="call-card__waves">
          <figure className="wave">
            <div className="wave__canvas">
              {localMediaStream.current && (
                <StreamVisualizer remoteStream={localMediaStream.current} />
              )}
            </div>
            {/* Says why the meter is flat: a muted mic looks exactly like a broken one. */}
            <figcaption className={`wave__label ${muted ? 'wave__label--muted' : ''}`}>
              {muted ? 'You · muted' : 'You'}
            </figcaption>
          </figure>
          <figure className="wave">
            <div className="wave__canvas">
              {remoteMediaStream.current && (
                <StreamVisualizer remoteStream={remoteMediaStream.current} />
              )}
            </div>
            <figcaption className="wave__label">Peer</figcaption>
          </figure>
        </div>

        <div className="call-card__controls">
          {/* Muting is local: the track stops producing sound, and nothing is sent to the
              server about it — so the peer hears silence rather than being told. */}
          <Button
            onClick={onToggleMute}
            disabled={!canMute}
            shape="circle"
            className={`call-card__control ${muted ? 'call-card__control--on' : ''}`}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            aria-pressed={muted}
            icon={muted ? <MicOff sx={{ fontSize: 26 }} /> : <Mic sx={{ fontSize: 26 }} />}
          />

          {/* Filled while the camera is on, like the mute: what is being sent out of the room
              should never be a guess. */}
          <Button
            onClick={onToggleCamera}
            disabled={ringing || !camera.available}
            shape="circle"
            className={`call-card__control ${camera.on ? 'call-card__control--on' : ''}`}
            aria-label={camera.on ? 'Turn camera off' : 'Turn camera on'}
            aria-pressed={camera.on}
            icon={
              camera.on ? <Videocam sx={{ fontSize: 26 }} /> : <VideocamOff sx={{ fontSize: 26 }} />
            }
          />

          <Button
            onClick={onClickEndCall}
            type="primary"
            danger
            shape="circle"
            className="call-card__hangup"
            aria-label="Hang up"
            icon={<CallEnd sx={{ fontSize: 26 }} />}
          />
        </div>
      </div>

      {/* Where the sound actually comes out. Hidden, never removed. */}
      <div className="call-audio">
        <audio ref={(node) => provideMediaRef(LOCAL_VIDEO, node)} autoPlay muted />
        <audio ref={(node) => provideMediaRef(REMOTE_VIDEO, node)} autoPlay />
      </div>
    </div>
  );
};

export default Call;
