
  document.body.style.cssText = 'margin:0;background:#17212e';
  document.adoptedStyleSheets = [panelSheet()];
  document.body.append(buildPanel('min-height:100vh;', () => window.parent.postMessage({ to: 'artwork-profiles-uploader/frame', op: 'close' }, STEAM)));
})();
