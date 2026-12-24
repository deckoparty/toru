import { useEffect } from 'react';
import { APP_ICON_URL, APP_NAME, appIconCanvas, MARK_SIZE } from '../lib/brand';
import { inTauri, updateSpaceIcon } from '../lib/bridge';

export function SpaceBrandRuntime() {
  useEffect(() => {
    const paintTitle = () => { document.title = APP_NAME; };
    paintTitle();
    window.addEventListener('languagechange', paintTitle);
    return () => window.removeEventListener('languagechange', paintTitle);
  }, []);
  useEffect(() => {
    let node = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!node) {
      node = document.createElement('link');
      node.rel = 'icon';
      document.head.append(node);
    }
    node.href = APP_ICON_URL;
    if (!inTauri) return;
    let stale = false;
    void appIconCanvas().then(({ canvas, context }) => {
      if (stale) return;
      const rgba = Array.from(context.getImageData(0, 0, MARK_SIZE, MARK_SIZE).data);
      const png = canvas.toDataURL('image/png').split(',')[1];
      return updateSpaceIcon(rgba, png);
    }).catch(() => {
      // Keep the packaged icon if the OS cannot refresh the window or Dock.
    });
    return () => { stale = true; };
  }, []);
  return null;
}
