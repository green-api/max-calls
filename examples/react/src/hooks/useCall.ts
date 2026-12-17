import { useSyncExternalStore } from 'react';

import { CallsConnection } from '@green-api/max-api-calls-client-js';

import { getCall, onCallChange } from 'voip';

export const useCall = (): CallsConnection | null => useSyncExternalStore(onCallChange, getCall);
