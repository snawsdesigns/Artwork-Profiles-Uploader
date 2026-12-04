// console.js: the variant WITHOUT an extension. Paste it into the DevTools console (F12) on
// https://steamcommunity.com/chat/ after the friends list has loaded.
// A page cannot send the file to Steam's storage itself (the browser forbids it), so for each file this
// script saves a ready-to-send copy to your Downloads folder and shows one PowerShell command to run.
// It does not read cookies, passwords or chat messages.
// WARNING: nothing here is protected from other scripts on the page. Another Steam-related extension could
// replace the command that is shown. Use a clean browser profile, and check that the command starts with
// curl.exe and contains exactly one address of the form https://steamcloud...
(() => {
  'use strict';
  if (location.origin !== 'https://steamcommunity.com' || !location.pathname.startsWith('/chat')) { alert('Open https://steamcommunity.com/chat/ first.'); return; }

