import { useSyncExternalStore } from 'react';

const never = () => () => {};
/** The phone keeps one page for any record, so which one it is comes only from the address. */
export const useAskedId = (name = 'id') => useSyncExternalStore(never, () => new URLSearchParams(window.location.search).get(name) ?? '', () => undefined);
