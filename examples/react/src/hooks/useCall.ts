import { useSyncExternalStore } from 'react';

import { CallsConnection } from '@green-api/max-calls';

import { getCall, onCallChange } from 'voip';

export const useCall = (): CallsConnection | null => useSyncExternalStore(onCallChange, getCall);
