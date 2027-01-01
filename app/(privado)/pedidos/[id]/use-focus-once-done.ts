import { useEffect, useRef } from 'react';

/** Once it is done the button that opened the panel leaves, so whoever used it continues from what it was about. */
export function useFocusOnceDone<Kind extends HTMLElement>(isOpen: boolean, isDone: boolean) {
  const place = useRef<Kind>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) wasOpen.current = true;
    else if (wasOpen.current && isDone) { wasOpen.current = false; place.current?.focus(); }
  }, [isOpen, isDone]);
  return place;
}
