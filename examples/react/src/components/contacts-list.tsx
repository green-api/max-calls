import { FC, useCallback, useState } from 'react';

import { Phone } from '@mui/icons-material';
import { Button, List } from 'antd';
import { useNavigate } from 'react-router-dom';

import {
  CHAT_ID,
  Contact,
  GetContactsResponse,
  formatAddress,
  phoneAddress,
  pickAddress,
} from 'common';
import { notifyError } from 'components/notify-error';
import PeerAvatar from 'components/peer-avatar';
import SearchForm from 'components/search-form';
import { useAppSelector } from 'hooks/redux';
import { useActions } from 'hooks/useActions';
import { useGetContactsQuery } from 'services/endpoints';
import { selectAddressing } from 'store/slices/call-slice';
import { selectCredentials } from 'store/slices/user-slice';
import 'styles/components/contact-list.css';
import { VIDEO_BRIDGE, getClient, getConnection } from 'voip';

/**
 * One array to stand in for "no contacts yet", shared by every render.
 *
 * `contacts || []` would build a new array each time, and that array is a dependency of the
 * search effect, which writes its result back into this component's state — a render loop
 * for as long as the query has no data.
 */
const NO_CONTACTS: GetContactsResponse = [];

/** The saved name, or the pushname. Undefined for a contact that carries neither. */
const nameOf = (contact: { contactName?: string; name?: string }): string | undefined =>
  contact.contactName?.trim() || contact.name?.trim() || undefined;

/** What to head the row with: the name if there is one, otherwise the number itself. */
const displayNameOf = (contact: { contactName?: string; name?: string; id: string }): string =>
  nameOf(contact) ?? formatAddress(contact.id);

/** Up to two letters for the avatar disc; a digit-only name keeps its first digits. */
const initialsOf = (contact: { contactName?: string; name?: string; id: string }): string =>
  displayNameOf(contact)
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

const ContactsList: FC = () => {
  const credentials = useAppSelector(selectCredentials);

  const { data: contacts, isLoading } = useGetContactsQuery(credentials, {
    skip: !credentials.idInstance,
  });

  const [searchResult, setSearchResult] = useState(contacts);

  const { setActivePeer, setHasActiveCall } = useActions();
  // Which of a contact's addresses a row hands over — the dialler owns that choice.
  const addressing = useAppSelector(selectAddressing);
  const navigate = useNavigate();

  const [pageSize] = useState(8);

  /** Dial straight from the row: the shortcut for when the number needs no checking. */
  const callNow = async (contact: Contact) => {
    try {
      await getClient().dial(pickAddress(contact, addressing));
      await getConnection()?.startBridge(VIDEO_BRIDGE);

      setHasActiveCall(true);
      navigate(`/call/${credentials.idInstance}`);
    } catch (err) {
      notifyError(err);
      // Leaving the peer in the field is what makes a retry one click rather than a search.
      setActivePeer({ id: contact.id, phone: contact.phone });
    }
  };

  const handleSearch = useCallback((filteredList: GetContactsResponse) => {
    setSearchResult(filteredList);
  }, []);

  return (
    <>
      <List
        className="contact-list card"
        // The list's own spinner rather than one in place of the list: the column keeps its
        // box and its search field while the contacts load, and the spinner sits in the
        // middle of it instead of collapsing the card to a strip at the top of the page.
        loading={{ spinning: isLoading, size: 'large' }}
        // A group chat stays in the list: it is called by its chat id like any other chat.
        dataSource={searchResult}
        size="large"
        // Nothing to page through until the contacts are here, and a pager that reads
        // "1 / 0" under the spinner looks like a failure rather than a wait.
        pagination={
          isLoading
            ? false
            : {
                pageSize: pageSize,
                size: 'small',
                // A column this narrow cannot hold a page strip and a size picker side by
                // side — they spilled past the card. `simple` keeps it to prev / 1 of N /
                // next.
                simple: true,
                align: 'center',
                showSizeChanger: false,
              }
        }
        header={<SearchForm list={contacts ?? NO_CONTACTS} onSearch={handleSearch} />}
        renderItem={(item) => {
          return (
            <List.Item
              className="contact-list__item"
              onClick={() => setActivePeer({ id: item.id, phone: item.phone })}
              actions={[
                <Button
                  key="call"
                  type="primary"
                  shape="circle"
                  className="contact-list__call"
                  aria-label={`Call ${displayNameOf(item)}`}
                  icon={<Phone sx={{ fontSize: 16 }} />}
                  onClick={(event) => {
                    event.stopPropagation();
                    void callNow(item);
                  }}
                />,
              ]}
            >
              <List.Item.Meta
                avatar={<PeerAvatar chatId={item.id} fallback={initialsOf(item)} />}
                title={<span className="contact-list__name">{displayNameOf(item)}</span>}
                description={
                  // Both of a contact's addresses: a peer can be reached by number or by
                  // chat id, and which one a click hands over depends on the dialler's
                  // current mode — so the one it would use is the one marked here.
                  <span className="contact-list__addresses">
                    {item.phone && (
                      <span
                        className={`contact-list__id ${
                          addressing !== CHAT_ID ? 'contact-list__id--active' : ''
                        }`}
                      >
                        {formatAddress(phoneAddress(item.phone))}
                      </span>
                    )}
                    {/* A nameless contact is already headed by its chat id — repeating it
                        underneath would say nothing twice. */}
                    {(nameOf(item) || item.phone) && (
                      <span
                        className={`contact-list__id contact-list__id--chat ${
                          addressing === CHAT_ID || !item.phone ? 'contact-list__id--active' : ''
                        }`}
                      >
                        {formatAddress(item.id)}
                      </span>
                    )}
                  </span>
                }
              />
            </List.Item>
          );
        }}
      />
    </>
  );
};

export default ContactsList;
