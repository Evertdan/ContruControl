'use client';

// Notices in this device: the permission and the subscription are of the browser, not of the account.

/** On an iPhone they only exist once the app is installed. */
export const canRing = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const registration = () => navigator.serviceWorker.getRegistration();

export async function isRinging(): Promise<boolean> {
  return canRing() && Notification.permission === 'granted' && Boolean(await (await registration())?.pushManager.getSubscription());
}

/** Asks for the permission, so it must start with a touch. What it answers goes to the server. */
export async function startRinging(key: string): Promise<PushSubscriptionJSON | 'denied'> {
  if ((await Notification.requestPermission()) !== 'granted') return 'denied';
  const push = (await navigator.serviceWorker.ready).pushManager;
  // One made with other keys would never sound.
  await (await push.getSubscription())?.unsubscribe();
  return (await push.subscribe({ userVisibleOnly: true, applicationServerKey: key })).toJSON();
}

/** The service of the browser tells the server that it is gone the next time it calls. */
export async function stopRinging(): Promise<void> {
  if (canRing()) await (await (await registration())?.pushManager.getSubscription())?.unsubscribe();
}
