// frame.js: runs on https://steamcommunity.com/chat/?swu in the extension's isolated world.
// It shows the uploader panel (an extension page) in a frame, and carries messages between that frame and
// page.js. It handles no files. Only the extension's own frame is listened to, checked by window and origin.
(() => {
  'use strict';
  if (window !== top || !new URLSearchParams(location.search).has('swu')) return; // the normal chat is left alone
  const PANEL_URL = chrome.runtime.getURL('panel.html'), PANEL_ORIGIN = new URL(PANEL_URL).origin;

  document.getElementById('artwork-profiles-uploader')?.remove();
  const frame = Object.assign(document.createElement('iframe'), { id: 'artwork-profiles-uploader', title: 'Artwork Profiles Uploader', src: PANEL_URL });
  frame.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;width:420px;height:520px;max-height:calc(100vh - 32px);border:1px solid #34485f;border-radius:8px;background:#17212e;box-shadow:0 12px 32px rgba(5,10,16,.6);color-scheme:normal';
  document.body.append(frame);

  addEventListener('message', event => {
    const message = event.data;
    if (!message || typeof message !== 'object') return;
    if (event.source === frame.contentWindow && event.origin === PANEL_ORIGIN) {
      // from the panel: a request for Steam goes on to page.js; "close" removes the frame, "size" sets its height
      if (message.to === 'artwork-profiles-uploader/steam') window.postMessage({ to: message.to, id: message.id, op: message.op, args: message.args }, location.origin);
      else if (message.to === 'artwork-profiles-uploader/frame' && message.op === 'close') frame.remove();
      // the panel reports how tall its content is, so the frame fits it with no empty space
      else if (message.to === 'artwork-profiles-uploader/frame' && message.op === 'size' && Number.isFinite(message.height)) frame.style.height = Math.min(2000, Math.max(200, Math.ceil(message.height))) + 'px';
    } else if (event.source === window && message.from === 'artwork-profiles-uploader/steam' && frame.contentWindow) {
      // from page.js: the answer goes back to the panel, and only to the extension's own origin
      frame.contentWindow.postMessage({ from: message.from, id: message.id, ok: message.ok, result: message.result, error: message.error }, PANEL_ORIGIN);
    }
  });
})();
