/** The browser offers the installation once per visit, sometimes before any component is ready, so it is kept here. */
export type InstallOffer = Event & { prompt: () => Promise<unknown> };

let current: InstallOffer | undefined;
const listeners = new Set<() => void>();
const change = (offer?: InstallOffer) => { current = offer; listeners.forEach((listener) => listener()); };

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // the browser would show its own notice
    change(event as InstallOffer);
  });
  window.addEventListener('appinstalled', () => change());
}

export const installOffer = () => current;
export function onInstallOffer(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
