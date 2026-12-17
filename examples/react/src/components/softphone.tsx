import { FC, useEffect, useMemo, useRef, useState } from 'react';

import { Backspace, Phone, Videocam } from '@mui/icons-material';
import { Button, Segmented, Select } from 'antd';
import { AsYouType, CountryCode } from 'libphonenumber-js';
import { useNavigate } from 'react-router-dom';

import {
  Addressing,
  CHAT_ID,
  COUNTRIES,
  DEFAULT_COUNTRY,
  cleanChatId,
  countryByCode,
  parseAddress,
  phoneAddress,
  pickAddress,
  toDialTarget,
} from 'common';
import { isQuotaError, notifyError } from 'components/notify-error';
import { useAppSelector } from 'hooks/redux';
import { useActions } from 'hooks/useActions';
import { useGetAccountSettingsQuery } from 'services/endpoints';
import { selectActivePeer, selectAddressing } from 'store/slices/call-slice';
import { selectCredentials } from 'store/slices/user-slice';
import 'styles/components/softphone.css';
import { VIDEO_BRIDGE, carryCall, getClient } from 'voip';

/** The keypad, in the order a phone has always had it. */
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

/** The letters under the digits: they are what makes a keypad read as a phone. */
const LETTERS: Record<string, string> = {
  '2': 'ABC',
  '3': 'DEF',
  '4': 'GHI',
  '5': 'JKL',
  '6': 'MNO',
  '7': 'PQRS',
  '8': 'TUV',
  '9': 'WXYZ',
};

/** The two kinds of address, as the switch above the number names them. */
type AddressKind = 'phone' | 'chat';

/** What the `*` key becomes when a chat id is dialled: the sign of a group chat. */
const SIGN_KEY = '±';

/**
 * The dialler, for both kinds of address.
 *
 * A phone number is chosen by country and formatted as that country writes it; a chat id has
 * no country and no format, so the field shows it as it is. The switch at the top chooses
 * between them, and a phone number then gets its country picker. Which of the two is in play is
 * visible in the same place either way — the chip to the left of the number — because
 * dialling the right digits to the wrong kind of address fails in a way that is hard to
 * read from the error.
 */
const Softphone: FC = () => {
  const credentials = useAppSelector(selectCredentials);
  const activePeer = useAppSelector(selectActivePeer);
  // The kind of address lives in the store because the contact list reads it too: it is
  // what decides whether a row hands over its number or its chat id.
  const addressing = useAppSelector(selectAddressing);

  const navigate = useNavigate();
  const { setHasActiveCall, setAddressing, setDefaultAddressing, setActivePeer } = useActions();

  const { data: settings } = useGetAccountSettingsQuery(credentials, {
    skip: !credentials.idInstance,
  });

  const [digits, setDigits] = useState('');
  const [dialling, setDialling] = useState(false);
  // The call button shakes and goes red for a moment when the quota refuses the call.
  const [denied, setDenied] = useState(false);
  const deniedTimer = useRef<number>();

  useEffect(() => () => window.clearTimeout(deniedTimer.current), []);

  // The instance's own number is the best guess at who the user calls: start there rather
  // than at some arbitrary default. The store applies it only while nothing has been chosen,
  // so this cannot take the country back from the user on a later mount.
  useEffect(() => {
    if (!settings?.phone) {
      return;
    }

    const own = parseAddress(phoneAddress(settings.phone));

    if (own.addressing) {
      setDefaultAddressing(own.addressing);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.phone]);

  // A contact is picked in the list, and stays picked: this re-resolves it whenever the
  // kind of addressing changes, so switching to a country swaps the chat id for that peer's
  // number rather than leaving its digits sitting under the wrong label. A peer with no known
  // number comes back as a chat id, and the chip follows it — there is nothing else to dial.
  useEffect(() => {
    if (!activePeer) {
      return;
    }

    const picked = parseAddress(pickAddress(activePeer, addressing));
    // Never stay on a country for something that is a chat id: that would send the chat id
    // as a phone number and reach nobody.
    const next = picked.addressing ?? (picked.isChatId ? CHAT_ID : DEFAULT_COUNTRY);

    if (next !== addressing) {
      setAddressing(next);
    }

    setDigits(picked.digits);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePeer, addressing]);

  const isChatId = addressing === CHAT_ID;
  const country = isChatId ? undefined : countryByCode(addressing as CountryCode);

  // The country to come back to when the switch returns from chat id to phone number.
  const lastCountry = useRef<CountryCode>();

  useEffect(() => {
    if (addressing !== CHAT_ID) {
      lastCountry.current = addressing;
    }
  }, [addressing]);

  /** A phone as its country writes it; a chat id as it is. */
  const shown = useMemo(
    () => (isChatId ? digits : new AsYouType(addressing as CountryCode).input(digits)),
    [isChatId, addressing, digits]
  );

  // A chat id may carry a minus in front of its digits.
  const limit = isChatId ? 21 : 15;

  /** What the field may hold: digits, and for a chat id a minus in front. */
  const sanitize = (value: string): string =>
    (isChatId ? cleanChatId(value) : value.replace(/\D/g, '')).slice(0, limit);

  /** Editing by hand detaches the field from the contact it was filled from. */
  const edit = (next: (current: string) => string) => {
    setActivePeer(null);
    setDigits(next);
  };

  /**
   * Choosing the kind of address is the user's decision, and it has to stick.
   *
   * The picked contact stays only if it actually has an address of the chosen kind — its
   * chat id when chat id is chosen, a number of that country when a country is chosen.
   * Otherwise it is let go, because the effect above would resolve it straight back to its
   * own kind and undo the choice a render later. Digits go too, but only when the kind itself
   * flips, since a chat id means nothing under a country and a number means nothing as a
   * chat id.
   */
  const changeAddressing = (next: Addressing) => {
    const nextIsChatId = next === CHAT_ID;
    const peerFits =
      activePeer !== null && parseAddress(pickAddress(activePeer, next)).addressing === next;

    if (!peerFits) {
      setActivePeer(null);

      if (nextIsChatId !== isChatId) {
        setDigits('');
      }
    }

    setAddressing(next);
  };

  /**
   * The switch between a phone number and a chat id.
   *
   * Going back to a phone number needs a country: the picked contact's own when it has a
   * number, otherwise the one that was in use before, otherwise the instance's.
   */
  const changeKind = (kind: AddressKind) => {
    if (kind === 'chat') {
      changeAddressing(CHAT_ID);

      return;
    }

    const ofPeer = activePeer?.phone
      ? parseAddress(phoneAddress(activePeer.phone)).addressing
      : undefined;
    const own = settings?.phone ? parseAddress(phoneAddress(settings.phone)).addressing : undefined;

    changeAddressing(ofPeer ?? lastCountry.current ?? own ?? DEFAULT_COUNTRY);
  };

  // Digits only, whichever kind is being dialled. `*` and `#` used to be accepted for phone
  // numbers, where they went straight into the dialled address while the formatter dropped
  // them from the field — so the number on screen and the number called were not the same.
  // A chat id has one more thing to enter: the minus of a group chat, which the sign key
  // puts in front of the digits or takes away.
  const press = (key: string) =>
    edit((current) =>
      key === SIGN_KEY
        ? current.startsWith('-')
          ? current.slice(1)
          : `-${current}`
        : (current + key).slice(0, limit)
    );
  const erase = () => edit((current) => current.slice(0, -1));

  const onCall = async (video = false) => {
    if (!digits || dialling) {
      return;
    }

    setDialling(true);

    try {
      // Signalling first, bridge second: an offer without a call on the server is refused.
      // A video call starts with the camera on: the server is told in the dial, and the
      // bridge opens the camera as it comes up.
      const callId = await getClient().dial(toDialTarget(addressing, digits), { video });

      await carryCall(callId, { ...VIDEO_BRIDGE, camera: video });

      setHasActiveCall(true);
      navigate(`/call/${credentials.idInstance}`);
    } catch (err) {
      notifyError(err);

      if (isQuotaError(err)) {
        window.clearTimeout(deniedTimer.current);
        setDenied(false);
        // A frame apart, so a second refusal restarts the animation instead of being ignored.
        requestAnimationFrame(() => {
          setDenied(true);
          deniedTimer.current = window.setTimeout(() => setDenied(false), 1600);
        });
      }
    } finally {
      setDialling(false);
    }
  };

  return (
    <div className="card softphone">
      <Segmented<AddressKind>
        className="softphone__kind"
        block
        value={isChatId ? 'chat' : 'phone'}
        onChange={changeKind}
        aria-label="Address kind"
        options={[
          { value: 'phone', label: 'Phone number' },
          { value: 'chat', label: 'Chat ID' },
        ]}
      />

      <div className="softphone__display">
        {isChatId ? (
          // Nothing to pick for a chat id: the switch above already names the kind, and the
          // field says what goes into it. The spacer keeps the id centred against the eraser.
          <span className="softphone__spacer" aria-hidden="true" />
        ) : (
          <Select<Addressing>
            className="softphone__country"
            value={addressing}
            onChange={changeAddressing}
            showSearch
            optionFilterProp="label"
            popupMatchSelectWidth={300}
            aria-label="Country"
            labelRender={() => (
              <span className="softphone__country-value">
                <span className="softphone__flag">{country?.flag}</span>+{country?.callingCode}
              </span>
            )}
            options={COUNTRIES.map((item) => ({
              value: item.code as Addressing,
              label: `${item.flag} ${item.name} +${item.callingCode}`,
            }))}
          />
        )}

        <input
          className="softphone__number"
          value={shown}
          onChange={(event) => edit(() => sanitize(event.target.value))}
          placeholder={isChatId ? 'Chat ID' : 'Phone number'}
          inputMode={isChatId ? 'text' : 'numeric'}
          aria-label={isChatId ? 'Chat id to dial' : 'Number to dial'}
        />

        <button
          className="softphone__erase"
          onClick={erase}
          disabled={!digits}
          aria-label="Erase"
          type="button"
        >
          <Backspace sx={{ fontSize: 20 }} />
        </button>
      </div>

      <div className="softphone__keys">
        {KEYS.map((source) => {
          // Dialling a chat id, the star gives way to the sign of a group chat.
          const key = isChatId && source === '*' ? SIGN_KEY : source;

          return (
            <button
              className="softphone__key"
              key={source}
              onClick={() => press(key)}
              // Kept in the grid because a keypad without them does not read as one, but
              // they dial nothing here: an address is digits.
              disabled={key !== SIGN_KEY && !/\d/.test(key)}
              aria-label={key === SIGN_KEY ? 'Group chat sign' : undefined}
              type="button"
            >
              <span className="softphone__digit">{key}</span>
              <span className="softphone__letters">
                {isChatId ? (key === SIGN_KEY ? 'GROUP' : ' ') : (LETTERS[key] ?? ' ')}
              </span>
            </button>
          );
        })}
      </div>

      <div className="softphone__actions">
        <Button
          className={`softphone__call ${denied ? 'softphone__call--denied' : ''}`}
          type="primary"
          shape="circle"
          onClick={() => onCall()}
          loading={dialling}
          disabled={!digits}
          aria-label="Call"
          icon={
            <>
              <Phone sx={{ fontSize: 26 }} />
              {denied && (
                <svg
                  className="softphone__call-slash"
                  width="40"
                  height="40"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <line x1="4" y1="20" x2="20" y2="4" />
                </svg>
              )}
            </>
          }
        />
        {/* The same call with the camera on from the start. Smaller than the call button: it is
          the less common of the two, and two equal discs would make every call a decision. */}
        <Button
          className="softphone__video"
          shape="circle"
          onClick={() => onCall(true)}
          disabled={!digits || dialling}
          aria-label="Video call"
          icon={<Videocam sx={{ fontSize: 22 }} />}
        />
      </div>
    </div>
  );
};

export default Softphone;
