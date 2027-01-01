import type { FocusEvent } from 'react';

/** In a row that scrolls, a browser leaves half out what gets the focus with the keyboard. */
export const reveal = ({ target }: FocusEvent<HTMLElement>) => { if (target.matches(':focus-visible')) target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
