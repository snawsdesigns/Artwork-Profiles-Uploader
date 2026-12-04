
  document.body.style.cssText = 'margin:0;background:#17212e';
  document.adoptedStyleSheets = [panelSheet()];
  const panel = buildPanel('', () => window.parent.postMessage({ to: 'artwork-profiles-uploader/frame', op: 'close' }, STEAM));
  document.body.append(panel);
  // Tell the frame how tall the panel is, so it fits with no empty space below.
  new ResizeObserver(() => window.parent.postMessage({ to: 'artwork-profiles-uploader/frame', op: 'size', height: panel.offsetHeight + 2 }, STEAM)).observe(panel);
})();
