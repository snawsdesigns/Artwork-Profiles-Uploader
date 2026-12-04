// bg.js: the toolbar button opens the uploader page. Nothing else happens here.
chrome.action.onClicked.addListener(() => { chrome.tabs.create({ url: 'https://steamcommunity.com/chat/?swu' }); });
