import { FC, useEffect, useState } from 'react';

import { CallInfo, CallsConnection } from '@green-api/max-api-calls-client-js';
import { Layout } from 'antd';
import { Outlet, useNavigate } from 'react-router-dom';

import Header from 'components/header';
import IncomingCall from 'components/incoming-call';
import { notifyError } from 'components/notify-error';
import { useAppSelector } from 'hooks/redux';
import { useActions } from 'hooks/useActions';
import { useCallsConnection } from 'hooks/useCallsConnection';
import { Routes } from 'router/routes';
import { selectHasActiveCall } from 'store/slices/call-slice';
import { selectAuth, selectCredentials } from 'store/slices/user-slice';
import { carryCall, getClient } from 'voip';

const isRinging = (connection: CallsConnection, callId: string): boolean =>
  (connection.state?.state === 'inc-call' && connection.state.info?.id === callId) ||
  connection.calls.some((call) => call.callId === callId && call.state === 'inc-call');

const BaseLayout: FC = () => {
  const { idInstance, apiTokenInstance, apiUrl } = useAppSelector(selectCredentials);
  const isAuth = useAppSelector(selectAuth);

  const navigate = useNavigate();

  const { setHasActiveCall } = useActions();
  const connection = useCallsConnection();

  const hasActiveCall = useAppSelector(selectHasActiveCall);

  const [ringing, setRinging] = useState<CallInfo[]>([]);

  useEffect(() => {
    if (!isAuth || !idInstance || !apiTokenInstance || !apiUrl) {
      navigate(Routes.AUTH);
    }
  }, [isAuth, navigate]);

  useEffect(() => {
    if (!connection) {
      return;
    }

    const onIncoming = (event: Event) => {
      const info = (event as CustomEvent<CallInfo>).detail;

      setRinging((list) => [...list, info]);
    };

    // The caller gave up, or another device answered: the prompt has to go by itself, or it
    // would sit there offering a call that no longer exists.
    const prune = () => setRinging((list) => list.filter((call) => isRinging(connection, call.id)));

    const pruneOn = ['state', 'calls', 'end-call', 'disconnect'];

    connection.addEventListener('incoming-call', onIncoming);
    pruneOn.forEach((type) => connection.addEventListener(type, prune));

    return () => {
      connection.removeEventListener('incoming-call', onIncoming);
      pruneOn.forEach((type) => connection.removeEventListener(type, prune));
      setRinging([]);
    };
  }, [connection]);

  const incoming = hasActiveCall ? undefined : ringing[0];

  const dismiss = (callId: string) =>
    setRinging((list) => list.filter((call) => call.id !== callId));

  // Answering is two steps: accept tells the server, and the bridge is what actually carries
  // the sound. Signalling comes first — an offer without a call is refused. The camera stays
  // off whatever the caller started with: it is turned on from the call screen.
  const onAccept = async (callId: string) => {
    dismiss(callId);

    try {
      await getClient().accept(callId);
      await carryCall(callId);

      setHasActiveCall(true);
      navigate(`/call/${idInstance}`);
    } catch (err) {
      notifyError(err);
    }
  };

  const onReject = async (callId: string) => {
    dismiss(callId);

    try {
      await getClient().reject(callId);
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <Layout className="app">
      <Header />
      <Layout.Content>
        <Outlet />
      </Layout.Content>
      {incoming && (
        <IncomingCall
          key={incoming.id}
          info={incoming}
          onAccept={() => onAccept(incoming.id)}
          onReject={() => onReject(incoming.id)}
        />
      )}
    </Layout>
  );
};

export default BaseLayout;
