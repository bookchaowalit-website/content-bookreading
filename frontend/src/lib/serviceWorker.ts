/**
 * The service worker (public/sw.js) keeps the pages of the reading room, so that they open without a network. It is
 * only installed for a reader who keeps chapters offline or allows notifications.
 */
const supported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

/** Installs it and waits until the pages are kept. False when this browser cannot, or it did not work. */
export async function keepPagesOffline(): Promise<boolean> {
  if (!supported()) return false;
  try {
    await navigator.serviceWorker.register('/sw.js');
    const { active } = await navigator.serviceWorker.ready;
    if (!active) return false;
    return await new Promise<boolean>(resolve => {
      const { port1, port2 } = new MessageChannel();
      const late = setTimeout(resolve, 60_000, false);
      port1.onmessage = ({ data }) => {
        clearTimeout(late);
        resolve(data === true);
      };
      active.postMessage('keep-pages', [port2]);
    });
  } catch (err) {
    console.error('Failed to keep the pages offline:', err);
    return false;
  }
}

/** The kept pages belong to one release; a browser that has them gets the new ones. */
export async function refreshKeptPages(): Promise<void> {
  if (!supported() || !navigator.onLine) return;
  if (await navigator.serviceWorker.getRegistration()) await keepPagesOffline();
}

export async function showThroughWorker(title: string, options: NotificationOptions): Promise<boolean> {
  const registration = supported() ? await navigator.serviceWorker.getRegistration() : undefined;
  if (!registration?.active) return false;
  await registration.showNotification(title, options);
  return true;
}
