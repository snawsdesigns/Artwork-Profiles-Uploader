// bg.js: the toolbar button opens the uploader page. Nothing else happens here.
// An uploader tab that is already open is brought forward instead of opening another one. If its panel was closed,
// the tab is reloaded to show it again (with no panel open, no upload can be running there).
// The tab is found without any extra permission: every tab is asked, and only the uploader's own tab runs frame.js
// (include_globs in the manifest), so only it answers. The others fail at once.
async function openUploader() {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  const answers = await Promise.all(tabs.map(tab => chrome.tabs.sendMessage(tab.id, 'artwork-profiles-uploader/is-open').then(open => ({ tab, open }), () => null)));
  const found = answers.find(answer => answer && answer.open === true) || answers.find(Boolean);
  if (!found) return chrome.tabs.create({ url: 'https://steamcommunity.com/chat/?swu' });
  if (found.open !== true) await chrome.tabs.reload(found.tab.id);
  await chrome.tabs.update(found.tab.id, { active: true });
  await chrome.windows.update(found.tab.windowId, { focused: true }).catch(() => {});
}
chrome.action.onClicked.addListener(() => { openUploader(); });
