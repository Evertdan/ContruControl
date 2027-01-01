import { missingFromCopy } from '../domain/copy-content';

/** Whether somebody turned it on. It is off until the conditions of the owner are met: docs/07. */
export const isSwitchOn = () => process.env.ERASE_CLOSED_ACCOUNTS === 'on';
/** Whether closed accounts are really erased: the switch alone is not enough while the copy is incomplete. */
export const isErasing = () => isSwitchOn() && missingFromCopy.length === 0;
