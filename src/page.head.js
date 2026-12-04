// page.js: runs inside the Steam Chat page (https://steamcommunity.com/chat/?swu).
// Its only job is to pass three kinds of request to Steam over the connection the chat already has.
// It never sees file contents (only size, checksum and a random name) and does not read cookies,
// passwords or chat messages.
(() => {
  'use strict';
  if (window !== top || !new URLSearchParams(location.search).has('swu')) return; // the normal chat is left alone

