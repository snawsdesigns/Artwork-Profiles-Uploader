// Offline end-to-end test: real Chromium, a fake Steam Chat page and a fake storage server on 127.0.0.1.
// Nothing leaves the machine: every host name resolves to 127.0.0.1 or to "not found".
// Needs Node, Playwright with Chromium (npm i playwright && npx playwright install chromium) and openssl.
// Run: node tests/offline-test.cjs        Not covered: the real Steam servers.
const { chromium } = require('playwright');
const fs = require('fs'), https = require('https'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..'), EXT = path.join(ROOT, 'extension');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'artwork-profiles-uploader-test-'));
const tmp = (...parts) => path.join(TMP, ...parts);
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', tmp('key.pem'), '-out', tmp('cert.pem'), '-days', '1', '-subj', '/CN=test'], { stdio: 'ignore' });
fs.mkdirSync(tmp('files'));
const GIF = Buffer.from('474946383961010001008000000000ffffff2c00000000010001000002024401003b', 'hex'); // 1x1 GIF, ends with 3B
for (const name of ['1.gif', '2.gif', '10.gif']) fs.writeFileSync(tmp('files', name), GIF);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c6360000200000500017a5eab3f0000000049454e44ae426082', 'hex'); // 1x1 PNG, ends with 82
fs.writeFileSync(tmp('files', '1.png'), PNG);
fs.writeFileSync(tmp('files', 'notes.txt'), 'x');
fs.writeFileSync(tmp('files', 'big.gif'), Buffer.alloc(5 * 1024 * 1024 + 1));
fs.mkdirSync(tmp('many')); for (let i = 1; i <= 43; i++) fs.writeFileSync(tmp('many', i + '.gif'), GIF);
// Access to the storage hosts is an optional permission, granted in a Chrome prompt that a test cannot click.
// Most checks use a copy whose manifest grants it up front; the real manifest is checked at the end.
const GRANTED = tmp('granted-extension'); fs.cpSync(EXT, GRANTED, { recursive: true });
{ const m = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')); m.host_permissions = m.optional_host_permissions; fs.writeFileSync(path.join(GRANTED, 'manifest.json'), JSON.stringify(m)); }

// The message codec is taken from page.js so that the fake Steam speaks the same format.
const pageSource = fs.readFileSync(path.join(EXT, 'page.js'), 'utf8');
const CODEC = pageSource.slice(pageSource.indexOf('// ===== Steam messages ====='), pageSource.indexOf('// ===== Talking to Steam'));

// Installed in a page: a stand-in for Steam Chat's logged-in connection. Behaviour is steered through window.fake.
function installFakeSteam() {
  const fake = window.fake = { host: null, path: null, extraHeader: 'x-goog-meta-test', sent: [], titles: [], publish: null, nextItem: 3850000000n, flip: 0 };
  const socket = new EventTarget(); socket.readyState = 1;
  const frame = (code, header, body) => {
    const h = pbEncode(Header, header), out = new Uint8Array(8 + h.length + body.length), view = new DataView(out.buffer);
    view.setUint32(0, (code | 0x80000000) >>> 0, true); view.setUint32(4, h.length, true); out.set(h, 8); out.set(body, 8 + h.length); return out;
  };
  const deliver = bytes => setTimeout(() => socket.dispatchEvent(new MessageEvent('message', { data: bytes.buffer })), 5);
  const gzip = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  socket.send = async bytes => {
    const code = new DataView(bytes.buffer).getUint32(0, true) & 0x7fffffff, headerEnd = 8 + new DataView(bytes.buffer).getUint32(4, true);
    const header = pbDecode(Header, bytes.subarray(8, headerEnd)), body = bytes.subarray(headerEnd);
    const replyHeader = { jobid_target: header.jobid_source, eresult: 1 };
    fake.sent.push(header.target_job_name || code);
    deliver(frame(5, { jobid_target: '999' }, new Uint8Array([10, 3, 1, 2, 3]))); // unrelated traffic that must be ignored
    if (header.target_job_name === 'Cloud.BeginHTTPUpload#1') {
      if (fake.holdBegin) return; // the answer never comes, so Cancel can be tried while it is awaited
      const host = fake.host || (fake.flip++ % 2 ? 'steamcloud-dub.s3.dualstack.eu-west-1.amazonaws.com' : 'steamcloud-eu-ams.storage.googleapis.com');
      deliver(frame(147, replyHeader, pbEncode(BeginUploadResponse, { url_host: host, url_path: fake.path || '/ugc/' + header.jobid_source + '?X-Goog-Signature=abc&x=1', use_https: true,
        request_headers: [{ name: 'Content-Type', value: 'image/gif' }, { name: 'Content-Length', value: '999' }, { name: fake.extraHeader, value: 'b' }] })));
    } else if (header.target_job_name === 'PublishedFile.Update#1') {
      (fake.updates ||= []).push(pbDecode(UpdateRequest, body));
      const result = fake.updateResult; fake.updateResult = 0; // another result than 1 (OK) once, when set
      deliver(frame(147, { jobid_target: header.jobid_source, eresult: result || 1 }, new Uint8Array(0)));
    } else if (header.target_job_name === 'Cloud.CommitHTTPUpload#1') {
      deliver(frame(147, replyHeader, pbEncode(CommitUploadResponse, { file_committed: true })));
      if (fake.closeBeforePublish) { fake.closeBeforePublish = false; setTimeout(() => { socket.readyState = 3; }, 1); } // closes before the publish request can leave
    } else if (code === 7311) {
      fake.publish = pbDecode(PublishFileRequest, body); fake.titles.push(fake.publish.title);
      if (fake.holdPublish) return; // the answer never comes, so Cancel can be tried while publishing
      if (fake.closeOnPublish) { fake.closeOnPublish = false; fake.nextItem++; setTimeout(() => socket.dispatchEvent(new Event('close')), 5); return; } // published, but the answer is lost
      // The reply arrives inside a gzipped batch, after a neighbour whose header cannot be decoded.
      const broken = new Uint8Array([5, 0, 0, 0x80, 1, 0, 0, 0, 0x0f]);
      const result = fake.publishResult; fake.publishResult = 0; // another result than 1 (OK), without an item
      const good = frame(7312, replyHeader, pbEncode(PublishFileResponse, result ? { eresult: result } : { eresult: 1, published_file_id: String(++fake.nextItem) }));
      const packed = new Uint8Array(8 + broken.length + good.length), view = new DataView(packed.buffer);
      view.setUint32(0, broken.length, true); packed.set(broken, 4); view.setUint32(4 + broken.length, good.length, true); packed.set(good, 8 + broken.length);
      deliver(frame(1, {}, pbEncode(Multi, { size_unzipped: packed.length, message_body: await gzip(packed) })));
    }
  };
  window.g_FriendsUIApp = { m_CMInterface: { BIsConnected: () => true, m_bLoggedOn: true, m_Socket: socket,
    m_steamid: { ConvertTo64BitString: () => '76561190000000001' }, m_Session: { m_nSessionID: 7 } } };
}

(async () => {
  const received = []; let failAt = 0, seen = 0, drop = 0; // failAt: which of the next uploads the storage server refuses; drop: how many to cut off with no answer
  const storage = https.createServer({ key: fs.readFileSync(tmp('key.pem')), cert: fs.readFileSync(tmp('cert.pem')) }, (req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      received.push({ host: req.headers.host, url: req.url, type: req.headers['content-type'], cookie: req.headers.cookie, auth: req.headers.authorization, referer: req.headers.referer, body: Buffer.concat(chunks) });
      if (drop > 0) { drop--; req.socket.destroy(); return; } // a dropped connection: the browser reports "Failed to fetch"
      if (req.url.startsWith('/slow')) { res.writeHead(403); res.write('x'); return; }
      if (req.url.startsWith('/hang')) { setTimeout(() => res.destroy(), 20000); return; } // never answers, so Cancel can be tried during an upload
      if ((failAt && ++seen === failAt) || req.url.startsWith('/deny')) res.writeHead(403).end('<Error><Code>SignatureDoesNotMatch</Code>\n<Message>The   signature does not match</Message></Error>'); else if (req.url.startsWith('/redirect')) res.writeHead(307, { Location: 'https://steamcloud-other.storage.googleapis.com/stolen' }).end(); else res.writeHead(200).end();
    });
  });
  await new Promise(ready => storage.listen(8443, '127.0.0.1', ready));

  const results = [];
  const check = (name, pass, detail = '') => { results.push(!!pass); console.log((pass ? 'ok    ' : 'FAIL  ') + name + (detail ? '   [' + String(detail).replace(/\s+/g, ' ').slice(0, 150) + ']' : '')); };
  const context = await chromium.launchPersistentContext(tmp('profile'), { channel: 'chromium', headless: true, acceptDownloads: true, args: [
    `--disable-extensions-except=${GRANTED}`, `--load-extension=${GRANTED}`, '--ignore-certificate-errors', '--no-proxy-server',
    '--host-resolver-rules=MAP *.storage.googleapis.com 127.0.0.1:8443, MAP *.amazonaws.com 127.0.0.1:8443, MAP *.windows.net 127.0.0.1:8443, MAP * ~NOTFOUND'] });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
  check('extension loads', !!worker);
  check('built files match src/', require('child_process').spawnSync(process.execPath, [path.join(ROOT, 'build.cjs'), '--check']).status === 0);
  const STUB = '<!doctype html><title>stub</title><body>stub</body>';
  // "twocopies": the page already holds the frame of another installed copy of the extension.
  await context.route('https://steamcommunity.com/**', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: route.request().url().includes('twocopies') ? STUB.replace('<body>', '<body><iframe id="artwork-profiles-uploader"></iframe>') : STUB,
    headers: route.request().url().includes('strict') ? { 'Content-Security-Policy': "default-src 'none'; frame-src 'none'; script-src 'none'" } : {} }));
  await context.route('https://evil.example/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: STUB }));
  // A cookie for the storage hosts, to prove it is not sent along with the upload.
  await context.addCookies([{ name: 'session', value: 'secret', domain: '.storage.googleapis.com', path: '/', secure: true, sameSite: 'None' }]);
  const failure = log => (log.split('FAILED: ')[1] || '').trim();
  const waitFor = async (fn, tries = 100) => { for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 100)); } return null; };

  // ---------- extension ----------
  const page = await context.newPage();
  await page.goto('https://steamcommunity.com/chat/'); await page.waitForTimeout(400);
  check('normal chat: no panel', !(await page.$('#artwork-profiles-uploader')));
  await page.goto('https://steamcommunity.com/chat/?swu&strict');
  check('panel loads even under a strict page content policy', !!(await waitFor(async () => { const f = page.frames().find(f => f.url().startsWith('chrome-extension://')); return f && await f.locator('button').count().catch(() => 0) >= 2; })));
  await page.goto('https://steamcommunity.com/chat/?swu');
  const ui = await waitFor(() => page.frames().find(f => f.url().startsWith('chrome-extension://') && f.url().endsWith('/panel.html')));
  await ui.locator('button', { hasText: 'Upload' }).waitFor();
  const logText = () => ui.locator('pre').textContent();
  // Picks files, clicks Upload with a real mouse click, and returns the new log text once the batch has ended.
  const run = async (files, expectDone) => {
    const before = (await logText()).length;
    await ui.locator('input[type=file]').setInputFiles(files.map(f => path.isAbsolute(f) ? f : tmp('files', f)));
    await ui.locator('button', { hasText: 'Upload' }).click();
    for (let i = 0; i < 400; i++) { const added = (await logText()).slice(before); if (/Stopped\.|Stopped while|Choose between|too long/.test(added) || (added.match(/DONE:/g) || []).length >= expectDone) return added; await page.waitForTimeout(100); }
    return (await logText()).slice(before);
  };
  await page.addScriptTag({ content: CODEC }); await page.evaluate(installFakeSteam);

  let log = await run(['10.gif', '2.gif', '1.gif'], 3);
  check('the log holds only the links (no step-by-step lines)', !/step \d of 4|\[1\/3\]/.test(log), log.slice(0, 200));
  check('three files are published', (log.match(/DONE: https:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/\?id=385000000[123]/g) || []).length === 3 && !/FAILED/.test(log), log);
  await ui.locator('input[type=file]').setInputFiles(['10.gif', '2.gif', '1.gif'].map(f => tmp('files', f)));
  check('files go in natural order 1, 2, 10', (await ui.locator('ul li b').allTextContents()).join() === '1.gif,2.gif,10.gif');
  await ui.locator('button.clear').click();
  check('titles are 1, 2 and 3 blank characters', JSON.stringify(await page.evaluate(() => fake.titles.map(t => [t.length, [...t].every(c => c === 'ㅤ')]))) === '[[1,true],[2,true],[3,true]]');
  const publish = await page.evaluate(() => fake.publish);
  check('publish request: stored under 767, published under 480 as type 0, public, own preview', publish.app_id === 767 && publish.consumer_app_id === 480 && publish.file_type === 0 && publish.visibility === 0 && publish.file_name === publish.preview_file_name && /^upload_[0-9a-f]{16}\.gif$/.test(publish.file_name), JSON.stringify(publish));
  check('storage got three files ending in 21, right type', received.length === 3 && received.every(r => r.body.length === GIF.length && r.body.at(-1) === 0x21 && r.type === 'image/gif'), received.map(r => r.host).join(' '));
  check('the cookie for the storage host was not sent, and no referrer', received.some(r => r.host.endsWith('.storage.googleapis.com')) && received.every(r => !r.cookie && !r.referer));
  check('per file: begin, commit, publish and nothing else', JSON.stringify(await page.evaluate(() => fake.sent.slice(0, 3))) === '["Cloud.BeginHTTPUpload#1","Cloud.CommitHTTPUpload#1",7311]' && (await page.evaluate(() => fake.sent.length)) === 9);
  const heights = [await page.evaluate(() => document.getElementById('artwork-profiles-uploader').offsetHeight)];
  await ui.locator('input[type=file]').setInputFiles(['1.gif', '2.gif', '10.gif'].map(f => tmp('files', f))); await page.waitForTimeout(200);
  heights.push(await page.evaluate(() => document.getElementById('artwork-profiles-uploader').offsetHeight)); await ui.locator('button.clear').click();
  check('the frame keeps one size whatever is chosen, so the page learns nothing from it', heights[0] === heights[1], heights.join(' '));
  check('controls are usable again afterwards', await ui.locator('button', { hasText: 'Upload' }).isEnabled());

  // --- what a hostile script in the Steam page can and cannot do ---
  const spy = await page.evaluate(async () => {
    const frame = document.getElementById('artwork-profiles-uploader'), out = {};
    try { out.document = frame.contentDocument === null ? 'null' : 'readable'; } catch (e) { out.document = 'blocked'; }
    try { out.inner = String(frame.contentWindow.document.body.textContent).length; } catch (e) { out.inner = 'blocked'; }
    out.findDone = window.find('DONE:'); out.findTitle = window.find('Artwork Profiles Uploader'); out.findId = window.find('3850000001');
    const s = getSelection(); s.selectAllChildren(document.documentElement); out.selected = s.toString();
    return out;
  });
  check('page scripts cannot read the panel or its log (document, page search, selection)', spy.document !== 'readable' && spy.inner === 'blocked' && !spy.findDone && !spy.findTitle && !spy.findId && !/DONE|Upload|385000/.test(spy.selected), JSON.stringify(spy));
  let count = received.length;
  const forged = await page.evaluate(async () => {
    const ask = message => new Promise(done => { const id = String(Math.random()); addEventListener('message', function on(e) { if (e.data?.from === 'artwork-profiles-uploader/steam' && e.data.id === id) { removeEventListener('message', on); done(e.data); } });
      postMessage({ to: 'artwork-profiles-uploader/steam', id, ...message }, location.origin); setTimeout(() => done({ timeout: true }), 3000); });
    fake.sent = [];
    const out = {};
    out.badVisibility = await ask({ op: 'publish', args: { name: 'upload_0123456789abcdef.gif', title: 'x', visibility: 2 ** 70, destination: 'workshop' } });
    out.badName = await ask({ op: 'begin', args: { size: 10, sha: 'a'.repeat(40), name: '../../evil.exe' } });
    out.badSize = await ask({ op: 'begin', args: { size: 2 ** 40, sha: 'a'.repeat(40), name: 'upload_0123456789abcdef.gif' } });
    out.badOp = await ask({ op: 'constructor', args: {} });
    out.badResize = await ask({ op: 'resize', args: { itemId: '0x1f' } });
    out.badResizeNumber = await ask({ op: 'resize', args: { itemId: 3850000001 } });
    out.badResizeOther = await ask({ op: 'resize', args: { itemId: '12345678901' } }); // well-formed, but published elsewhere
    out.badResizeHuge = await ask({ op: 'resize', args: { itemId: '99999999999999999999' } });
    out.sentAfterBad = fake.sent.length;
    postMessage({ to: 'artwork-profiles-uploader/frame', op: 'close' }, location.origin);
    const frameEl = document.getElementById('artwork-profiles-uploader');
    dispatchEvent(new MessageEvent('message', { data: { to: 'artwork-profiles-uploader/frame', op: 'close' }, origin: new URL(frameEl.src).origin, source: frameEl.contentWindow }));
    postMessage({ kind: 'put', url: 'https://steamcloud-evil.storage.googleapis.com/a', headers: [], body: 'AAAA' }, location.origin);
    await new Promise(r => setTimeout(r, 400));
    out.frameStillThere = !!document.getElementById('artwork-profiles-uploader');
    return out;
  });
  check('page.js refuses requests the uploader itself would never make', forged.badVisibility.ok === false && forged.badName.ok === false && forged.badSize.ok === false && forged.badOp.timeout === true && forged.badResize.ok === false && forged.badResizeNumber.ok === false && forged.badResizeOther.ok === false && forged.badResizeHuge.ok === false && forged.sentAfterBad === 0, JSON.stringify(forged).slice(0, 140));
  check('page scripts cannot close the panel (even with a made-up message event) or make the extension upload anything', forged.frameStillThere && received.length === count);
  const evil = await context.newPage(); await evil.goto('https://evil.example/');
  await page.evaluate(() => { fake.sent = []; });
  await evil.evaluate(async () => { const w = window.open('https://steamcommunity.com/chat/?swu'); await new Promise(r => setTimeout(r, 1500));
    for (const m of [{ to: 'artwork-profiles-uploader/steam', id: '1', op: 'commit', args: { sha: 'a'.repeat(40), name: 'upload_0123456789abcdef.gif', ok: true } }, { to: 'artwork-profiles-uploader/frame', op: 'close' }]) { w.postMessage(m, '*'); for (let i = 0; i < w.length; i++) w[i].postMessage(m, '*'); }
    await new Promise(r => setTimeout(r, 500)); });
  const opened = context.pages().find(p => p !== page && p.url().includes('steamcommunity.com/chat/?swu'));
  check('another website cannot drive the uploader in a window it opened', opened && !(await opened.evaluate(() => 'fake' in window)) && !!(await opened.$('#artwork-profiles-uploader')) && received.length === count);
  await evil.close(); if (opened) await opened.close();

  // --- destinations ---
  for (const host of ['steamcloud-paris.storage.googleapis.com', 'steamcloud-paris.s3.dualstack.eu-west-3.amazonaws.com', 'steamcloud-us-west1.storage.googleapis.com']) {
    await page.evaluate(h => { fake.host = h; }, host); log = await run(['1.gif'], 1);
    check('accepted: ' + host, /DONE:/.test(log) && !/FAILED/.test(log), log.slice(-70));
  }
  count = received.length;
  for (const host of ['evilsteamcloud-x.storage.googleapis.com', 'mybucket.storage.googleapis.com', 'storage.googleapis.com', 'steamcloud-x.storage.googleapis.com.evil.com', 'steamcloud-x.amazonaws.com',
    'steamcloud-a.s3.evil.amazonaws.com', 'ec2-1-2-3-4.eu-west-1.compute.amazonaws.com', 'steamcloud-x.blob.core.windows.net', 'evil.example.com', 'steamcloud-paris.storage.googleapis.com:8443', 'user@steamcloud-paris.storage.googleapis.com', 'steamcloud-paris.storage.googleapis.com.']) {
    await page.evaluate(h => { fake.host = h; fake.sent = []; }, host); log = await run(['1.gif'], 1);
    check('refused: ' + host, /FAILED/.test(log) && received.length === count && !(await page.evaluate(() => fake.sent.includes(7311))) && (await page.evaluate(() => fake.sent.filter(s => s === 'Cloud.CommitHTTPUpload#1').length)) === 1, failure(log));
  }
  await page.evaluate(() => { fake.host = 'steamcloud-paris.storage.googleapis.com'; fake.path = '/redirect?x=1'; fake.sent = []; }); log = await run(['1.gif'], 1);
  check('a redirect from storage is not followed', /upload failed/.test(log) && !received.some(r => r.url.includes('stolen')) && !(await page.evaluate(() => fake.sent.includes(7311))), failure(log));
  await page.evaluate(() => { fake.path = '/deny?x=1'; }); log = await run(['1.gif', '2.gif'], 2);
  check('a storage refusal shows the reason the server gave', /storage answered HTTP 403: <Error><Code>SignatureDoesNotMatch<\/Code> <Message>The signature does not match/.test(log), failure(log));
  check('after a failure the files stay chosen', (await ui.locator('ul li').count()) === 2);
  await page.evaluate(() => { fake.path = null; fake.titles = []; });
  drop = 2; await page.evaluate(() => { fake.host = ''; fake.path = ''; }); log = await run(['1.gif'], 1); drop = 0;
  check('a dropped connection to storage is retried on its own and the file is published', /DONE:/.test(log) && (log.match(/trying again \([23] of 6\)/g) || []).length === 2 && !/FAILED/.test(log), log.slice(0, 300));
  drop = 99; log = await run(['1.gif'], 1); drop = 0;
  check('after 6 dropped tries it stops, names the storage host and says nothing was published', /trying again \(6 of 6\)/.test(log) && /FAILED: 1\.gif: upload failed: .*\((steamcloud-[a-z0-9.-]+)\)/.test(log) && /This file was not published/.test(log) && !/DONE:|Stopped while publishing/.test(log), log.slice(-300));
  failAt = 2; seen = 0; log = await run(['1.gif', '2.gif', '10.gif'], 3); failAt = 0;
  check('after a failure halfway, the published file leaves the list', /DONE:/.test(log) && (await ui.locator('ul li').count()) === 2 && (await ui.locator('ul li b').first().textContent()) === '2.gif', log.slice(-160));
  await page.evaluate(() => { fake.titles = []; fake.sent = []; }); const before = (await logText()).length; await ui.locator('button', { hasText: 'Upload' }).click();
  await waitFor(async () => ((await logText()).slice(before).match(/DONE:/g) || []).length >= 2);
  check('trying again publishes only the rest, numbered 2 and 3', JSON.stringify(await page.evaluate(() => fake.titles.map(t => t.length))) === '[2,3]' && (await page.evaluate(() => fake.sent.filter(x => x === 7311).length)) === 2 && (await ui.locator('ul li').count()) === 0);
  failAt = 2; seen = 0; await page.evaluate(() => { fake.titles = []; }); log = await run(['1.gif', '2.gif', '10.gif'], 3); failAt = 0;
  await ui.locator('label', { hasText: 'Screenshot' }).click(); await ui.locator('button', { hasText: 'Upload' }).click(); await page.waitForTimeout(300);
  const lockLog = (await logText()).slice(-200);
  check('a stopped batch cannot be continued with other settings', /keep the same title, description, type and visibility/.test(lockLog));
  await ui.locator('label', { hasText: 'Workshop' }).click();
  await ui.locator('button.remove').first().click();
  check('removing a file that failed before publishing does not count it', !/counted as published/.test(await logText()) && /This file was not published/.test(await logText()) && (await ui.locator('ul li').count()) === 1);
  await page.evaluate(() => { fake.titles = []; }); let mark = (await logText()).length; await ui.locator('button', { hasText: 'Upload' }).click();
  await waitFor(async () => /DONE:/.test((await logText()).slice(mark)));
  check('the next file then takes the free part number 2', JSON.stringify(await page.evaluate(() => fake.titles.map(t => t.length))) === '[2]');
  await page.evaluate(() => { fake.titles = []; fake.closeOnPublish = true; }); log = await run(['1.gif', '2.gif', '10.gif'], 3); await page.waitForTimeout(200);
  check('a lost answer while publishing says the item may be on Steam', /Stopped while publishing: it is not known whether Steam made this item/.test(log), log.slice(-120));
  await page.evaluate(() => { window.g_FriendsUIApp.m_CMInterface.m_Socket.readyState = 1; });
  await ui.locator('button.remove').first().click();
  check('removing that file counts it as published', (await ui.locator('ul li').count()) === 2);
  await page.evaluate(() => { fake.titles = []; }); mark = (await logText()).length; await ui.locator('button', { hasText: 'Upload' }).click();
  await waitFor(async () => ((await logText()).slice(mark).match(/DONE:/g) || []).length >= 2);
  check('the rest are then numbered 2 and 3', JSON.stringify(await page.evaluate(() => fake.titles.map(t => t.length))) === '[2,3]');
  await page.evaluate(() => { fake.titles = []; fake.closeBeforePublish = true; }); log = await run(['1.gif', '2.gif'], 2); await page.waitForTimeout(200);
  check('a connection closed before publishing says the file was not published', /FAILED: 1\.gif: the Steam connection is closed/.test(log) && /This file was not published/.test(log) && !/Stopped while publishing/.test(log), log.slice(-160));
  await page.evaluate(() => { window.g_FriendsUIApp.m_CMInterface.m_Socket.readyState = 1; });
  await ui.locator('button.remove').first().click();
  await page.evaluate(() => { fake.titles = []; }); mark = (await logText()).length; await ui.locator('button', { hasText: 'Upload' }).click();
  await waitFor(async () => /DONE:/.test((await logText()).slice(mark)));
  check('removing that file does not count it, so the next file takes part 1', JSON.stringify(await page.evaluate(() => fake.titles.map(t => t.length))) === '[1]');
  await page.evaluate(() => { fake.titles = []; fake.publishResult = 16; }); log = await run(['1.gif', '2.gif'], 2); await page.waitForTimeout(200);
  check('a publish answer of 16 (timeout) says the item may be on Steam, in words and with the number', /FAILED: 1\.gif: unclear answer from Steam \(result 16: Steam timed out\)/.test(log) && /Stopped while publishing/.test(log), log.slice(-160));
  check('a failure line names the extension version', new RegExp('FAILED: .*\\(v' + JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version.replace(/\./g, '\\.') + '\\)').test(log), log.slice(-160));
  await ui.locator('label', { hasText: 'Friends only' }).click(); mark = (await logText()).length; await ui.locator('button', { hasText: 'Upload' }).click(); await page.waitForTimeout(300);
  check('after an unclear first part the settings stay locked too', /keep the same title, description, type and visibility/.test((await logText()).slice(mark)) && (await page.evaluate(() => fake.titles.length)) === 1);
  await ui.locator('label', { hasText: 'Public' }).click(); await ui.locator('button.clear').click();
  await page.evaluate(() => { fake.titles = []; fake.publishResult = 2; }); log = await run(['1.gif'], 1); await page.waitForTimeout(200);
  check('a publish answer of 2 (fail) says the file was not published', /FAILED: 1\.gif: Steam did not publish the item \(result 2: general failure\)/.test(log) && /This file was not published/.test(log), log.slice(-160));
  await ui.locator('button.remove').first().click();
  failAt = 2; seen = 0; await run(['1.gif', '2.gif'], 2); failAt = 0; await page.waitForTimeout(200);
  await ui.locator('input[type=file]').setInputFiles([tmp('files', '1.gif')]);
  await page.evaluate(() => { fake.titles = []; }); mark = (await logText()).length; await ui.locator('button', { hasText: 'Upload' }).click();
  await waitFor(async () => /DONE:/.test((await logText()).slice(mark)));
  check('choosing new files after a stop starts numbering again at part 1', JSON.stringify(await page.evaluate(() => fake.titles.map(t => t.length))) === '[1]');
  await page.evaluate(() => { fake.path = '/slow?x=1'; }); const started = Date.now(); log = await run(['1.gif'], 1);
  check('a storage server that never finishes its answer cannot stall the batch', /storage answered HTTP 403/.test(log) && Date.now() - started < 15000 && await ui.locator('button', { hasText: 'Upload' }).isEnabled(), (Date.now() - started) + ' ms');
  await page.evaluate(() => { fake.path = null; }); await page.waitForTimeout(300);

  // --- Cancel ---
  const cancelButton = ui.locator('button.cancel');
  check('Cancel is hidden while nothing runs', await cancelButton.isHidden());
  await page.evaluate(() => { fake.path = '/hang?x=1'; fake.sent = []; fake.titles = []; }); count = received.length; mark = (await logText()).length;
  await ui.locator('input[type=file]').setInputFiles(['1.gif', '2.gif'].map(f => tmp('files', f)));
  await ui.locator('button', { hasText: 'Upload' }).click();
  await waitFor(async () => received.length > count);
  check('while uploading, Cancel shows and Close stays off', await cancelButton.isVisible() && await ui.locator('header button').isDisabled());
  const cancelStarted = Date.now(); await cancelButton.click();
  await waitFor(async () => /This file was not published/.test((await logText()).slice(mark)));
  log = (await logText()).slice(mark);
  check('Cancel during the upload stops at once and says the file was not published', /Cancelled while sending 1\.gif\./.test(log) && /This file was not published\. Press Upload to go on/.test(log) && !/FAILED/.test(log) && Date.now() - cancelStarted < 5000, (Date.now() - cancelStarted) + ' ms ' + log.slice(-160));
  await waitFor(async () => (await page.evaluate(() => fake.sent.includes('Cloud.CommitHTTPUpload#1'))));
  check('after that Cancel, Steam is told the upload was abandoned, nothing is published, the files stay and the controls come back', (await page.evaluate(() => fake.sent.includes('Cloud.CommitHTTPUpload#1') && !fake.sent.includes(7311))) && (await ui.locator('ul li').count()) === 2 && await ui.locator('button', { hasText: 'Upload' }).isEnabled() && await cancelButton.isHidden());
  await page.evaluate(() => { fake.path = null; fake.holdPublish = true; fake.sent = []; }); mark = (await logText()).length;
  await ui.locator('button', { hasText: 'Upload' }).click();
  await waitFor(async () => page.evaluate(() => fake.sent.includes(7311)));
  await cancelButton.click();
  await waitFor(async () => /Stopped while publishing/.test((await logText()).slice(mark)));
  log = (await logText()).slice(mark);
  check('Cancel while waiting for the publish answer says the item may be on Steam', /Cancelled while sending 1\.gif\./.test(log) && /Stopped while publishing: it is not known whether Steam made this item/.test(log), log.slice(-200));
  await page.evaluate(() => { fake.holdPublish = false; fake.holdBegin = true; fake.sent = []; }); await ui.locator('button.clear').click(); mark = (await logText()).length;
  await ui.locator('input[type=file]').setInputFiles(['1.gif', '2.gif'].map(f => tmp('files', f))); await ui.locator('button', { hasText: 'Upload' }).click();
  await waitFor(async () => page.evaluate(() => fake.sent.includes('Cloud.BeginHTTPUpload#1')));
  await cancelButton.click();
  await waitFor(async () => page.evaluate(() => fake.sent.includes('Cloud.CommitHTTPUpload#1')));
  check('Cancel while waiting for Steam to open the upload says not published and tells Steam the upload was abandoned',
    /This file was not published/.test((await logText()).slice(mark)) && JSON.stringify(await page.evaluate(() => fake.sent)) === '["Cloud.BeginHTTPUpload#1","Cloud.CommitHTTPUpload#1"]', JSON.stringify(await page.evaluate(() => fake.sent)));
  await page.evaluate(() => { fake.holdBegin = false; });
  await page.evaluate(() => { fake.holdPublish = false; }); await ui.locator('button.clear').click(); await page.waitForTimeout(200);

  // --- version and Azure headers ---
  check('the panel header shows the version from the manifest', (await ui.locator('h1 .version').textContent()) === 'v' + JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version);
  // passed as data, not as a path: Chromium will not pick a file whose name on disk has these characters
  await ui.locator('input[type=file]').setInputFiles({ name: 'a\u202egpj\u200b\ufeff\u061c.gif', mimeType: 'image/gif', buffer: GIF });
  await page.waitForTimeout(300);
  check('direction-changing and invisible characters in names are shown as ?', (await ui.locator('ul li b').last().textContent()) === 'a?gpj???.gif', JSON.stringify(await ui.locator('ul li b').allTextContents()) + ' ' + (await logText()).slice(-160));
  await ui.locator('button.remove').first().click();
  await page.evaluate(() => { fake.titles = []; });
  log = await run(['1.gif', '2.gif'], 2);
  check('after a full success the chosen files are cleared', (await ui.locator('ul li').count()) === 0);
  await page.evaluate(() => { fake.sent = []; }); await ui.locator('button', { hasText: 'Upload' }).click(); await page.waitForTimeout(300);
  check('a second click on Upload then sends nothing', (await page.evaluate(() => fake.sent.length)) === 0);
  await page.evaluate(() => { fake.extraHeader = 'x-goog-meta-oracle'; }); log = await run(['1.gif'], 1);
  check('a harmless label header such as x-goog-meta-oracle is accepted', /DONE:/.test(log) && !/FAILED/.test(log), failure(log));
  await page.evaluate(() => { fake.saved = g_FriendsUIApp.m_CMInterface.m_Session; delete g_FriendsUIApp.m_CMInterface.m_Session; }); log = await run(['1.gif'], 1);
  check('if Steam renames its page parts the error says so', /Steam changed its page; this extension needs an update/.test(log), failure(log));
  await page.evaluate(() => { g_FriendsUIApp.m_CMInterface.m_Session = fake.saved; });
  await page.evaluate(() => { fake.path = null; }); count = received.length;
  for (const name of ['X-Evil', 'x-amz-copy-source', 'x-ms-blob-public-access', 'x-amz-acl', 'x-ms-tags', 'x-ms-immutability-policy-mode', 'x-ms-access-tier', 'Authorization']) {
    await page.evaluate(h => { fake.extraHeader = h; }, name); log = await run(['1.gif'], 1);
    check('header refused for Google storage: ' + name, log.includes('header refused: ' + name) && received.length === count, failure(log));
  }
  await page.evaluate(() => { fake.host = 'steamcloudfrankfurt.blob.core.windows.net'; }); log = await run(['1.gif'], 1);
  check('Authorization header reaches Azure storage, and only then', /DONE:/.test(log) && received.length === count + 1 && received.at(-1).auth === 'b', log.slice(-60));
  await page.evaluate(() => { fake.host = 'steamcloudsyd2.blob.core.windows.net'; fake.extraHeader = 'x-ms-blob-type'; }); log = await run(['1.gif'], 1);
  check('the real Sydney Azure address with a header Steam was seen to send is accepted', /DONE:/.test(log) && !/FAILED/.test(log), failure(log));
  count = received.length;
  for (const name of ['x-ms-copy-source', 'x-ms-blob-public-access', 'x-goog-meta-test', 'cache-control']) {
    await page.evaluate(h => { fake.extraHeader = h; }, name); log = await run(['1.gif'], 1);
    check('header refused for Azure storage (only the captured ones pass): ' + name, log.includes('header refused: ' + name) && received.length === count, failure(log));
  }
  await page.evaluate(() => { fake.host = null; fake.extraHeader = 'x-goog-meta-test'; });

  // --- two copies of the extension installed in one browser ---
  check('the panel cannot send data to other addresses (its content policy)', await ui.evaluate(() => fetch('https://evil.example/x', { mode: 'no-cors' }).then(() => 'sent', () => 'blocked')) === 'blocked');
  await page.addScriptTag({ content: pageSource }); // a second copy of page.js, as another installed copy would add
  await page.evaluate(() => { fake.sent = []; }); log = await run(['1.gif'], 1);
  check('with page.js twice in the page, each request is still sent to Steam once', /DONE:/.test(log) && JSON.stringify(await page.evaluate(() => fake.sent)) === '["Cloud.BeginHTTPUpload#1","Cloud.CommitHTTPUpload#1",7311]', JSON.stringify(await page.evaluate(() => fake.sent)));
  const twin = await context.newPage(); await twin.goto('https://steamcommunity.com/chat/?swu&twocopies');
  const twinUi = await waitFor(() => twin.frames().find(f => f.url().startsWith('chrome-extension://') && f.url().endsWith('/panel.html#another-copy')));
  if (twinUi) await twinUi.locator('button', { hasText: 'Upload' }).waitFor();
  check('another copy\'s frame in the page is noticed: Upload is off and the log says why', !!twinUi && /Two copies of this extension are installed/.test(await twinUi.locator('pre').textContent()) && await twinUi.locator('button', { hasText: 'Upload' }).isDisabled());
  await twin.close();
  const lone = await context.newPage(); await lone.goto('https://steamcommunity.com/chat/?swu');
  await waitFor(() => lone.frames().find(f => f.url().endsWith('/panel.html')));
  const probe = () => lone.evaluate(() => new Promise(done => {
    const id = String(Math.random()); setTimeout(() => done('silent'), 1500);
    addEventListener('message', event => { if (event.data?.from === 'artwork-profiles-uploader/steam' && event.data.id === id) done('answered'); });
    postMessage({ to: 'artwork-profiles-uploader/steam', id, op: 'commit', args: {} }, location.origin);
  }));
  const answeredBefore = await probe();
  await lone.evaluate(() => document.getElementById('artwork-profiles-uploader').remove()); await lone.waitForTimeout(200);
  check('when another copy takes the panel\'s place, this copy\'s page.js stops answering', answeredBefore === 'answered' && await probe() === 'silent', answeredBefore);
  await lone.close();

  // --- other options and limits ---
  await page.evaluate(() => { fake.updates = []; fake.sent = []; });
  await ui.locator('label', { hasText: 'Screenshot' }).click(); log = await run(['1.gif'], 1);
  const shot = await page.evaluate(() => fake.publish);
  check('screenshot option: published under 767 as file type 5', /DONE:/.test(log) && shot.consumer_app_id === 767 && shot.file_type === 5 && shot.app_id === 767, JSON.stringify(shot));
  const shotId = (/filedetails\/\?id=([0-9]+)/.exec(log) || [])[1], updates = await page.evaluate(() => fake.updates);
  check('screenshot option: afterwards the size is set to 1000 by 1 for that item, and nothing else is sent',
    updates.length === 1 && updates[0].publishedfileid === shotId && updates[0].image_width === 1000 && updates[0].image_height === 1 && updates[0].appid === 767
    && JSON.stringify(await page.evaluate(() => fake.sent)) === '["Cloud.BeginHTTPUpload#1","Cloud.CommitHTTPUpload#1",7311,"PublishedFile.Update#1"]', JSON.stringify(updates));
  await page.evaluate(() => { fake.updateResult = 15; fake.titles = []; }); log = await run(['1.gif', '2.gif'], 2);
  check('a refused size change is noted but the screenshot counts as published and the batch goes on',
    /note: item [0-9]+ was published, but Steam did not set the long screenshot size: \(result 15: access denied\)/.test(log) && (log.match(/DONE:/g) || []).length === 2 && !/FAILED|Stopped/.test(log)
    && JSON.stringify(await page.evaluate(() => fake.titles.map(t => t.length))) === '[1,2]', log.slice(-300));
  await page.evaluate(() => { fake.updates = []; });
  await ui.locator('label', { hasText: 'Guide' }).click(); log = await run(['1.gif'], 1);
  const guide = await page.evaluate(() => fake.publish);
  check('guide option: published under 480 as file type 9', /DONE:/.test(log) && guide.consumer_app_id === 480 && guide.file_type === 9 && guide.app_id === 767, JSON.stringify(guide));
  await ui.locator('label', { hasText: 'Video' }).click(); log = await run(['1.gif'], 1);
  const video = await page.evaluate(() => fake.publish);
  check('video option: published under 480 as file type 4', /DONE:/.test(log) && video.consumer_app_id === 480 && video.file_type === 4 && video.app_id === 767, JSON.stringify(video));
  check('only screenshots get the size change (not guides, videos or Workshop items)', (await page.evaluate(() => fake.updates.length)) === 0);
  count = received.length; log = await run(['1.png'], 1);
  check('a PNG is sent ending in 21 instead of 82, otherwise unchanged', /DONE:/.test(log) && received.length === count + 1 && received.at(-1).body.length === PNG.length && received.at(-1).body.at(-1) === 0x21 && received.at(-1).body.subarray(0, -1).equals(PNG.subarray(0, -1)), log.slice(-80));
  const count0 = received.length;
  const artPage = await context.newPage();
  await artPage.route('https://steamcommunity.com/sharedfiles/edititem/767/3/**', route => route.fulfill({ status: 200, contentType: 'text/html', body:
    '<!doctype html><input type="file" id="other"><form id="f"><input type="file" id="file" name="file"><input type="hidden" id="image_width" name="image_width" value="0"><input type="hidden" id="image_height" name="image_height" value="0"></form><a id="save" href="#">Save</a>' +
    '<script>file.onchange = () => { const w = document.getElementById("image_width"); if (w) { w.value = 640; document.getElementById("image_height").value = 3000; } }; save.onclick = () => { window.sent = Object.fromEntries(new FormData(f)); document.getElementById("file").files[0].arrayBuffer().then(b => { window.lastByte = new Uint8Array(b).at(-1); }); return false; };</script>' }));
  await artPage.goto('https://steamcommunity.com/sharedfiles/edititem/767/3/');
  await artPage.getByText('Long artwork mode is on').waitFor();
  await artPage.locator('#file').setInputFiles(tmp('files', '1.gif')); await artPage.getByText('was changed to 21').waitFor(); await artPage.locator('#save').click(); await artPage.waitForFunction(() => 'lastByte' in window);
  const sentSize = await artPage.evaluate(() => [window.sent.image_width, window.sent.image_height]);
  check('artwork page: the Steam form is sent with width 1000, height 1 and a GIF ending in 21', sentSize[0] === '1000' && sentSize[1] === '1' && received.length === count0 && (await artPage.evaluate(() => window.lastByte)) === 0x21 && fs.readFileSync(tmp('files', '1.gif')).at(-1) === 0x3b, JSON.stringify(sentSize));
  fs.writeFileSync(tmp('files', 'art.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 0xae, 0x42, 0x60, 0x82]));
  await artPage.evaluate(() => { delete window.lastByte; });
  await artPage.locator('#file').setInputFiles(tmp('files', 'art.png')); await artPage.getByText('art.png was changed to 21').waitFor(); await artPage.locator('#save').click(); await artPage.waitForFunction(() => 'lastByte' in window);
  check('artwork page: a PNG is sent ending in 21 too', (await artPage.evaluate(() => window.lastByte)) === 0x21 && fs.readFileSync(tmp('files', 'art.png')).at(-1) === 0x82);
  await artPage.locator('#other').setInputFiles(tmp('files', '1.gif')); await artPage.waitForTimeout(400);
  check('artwork page: a file field outside the artwork form is left alone', (await artPage.evaluate(async () => new Uint8Array(await document.getElementById('other').files[0].arrayBuffer()).at(-1))) === 0x3b);
  await artPage.close();
  const loose = await context.newPage();
  await loose.route('https://steamcommunity.com/sharedfiles/edititem/767/3?loose', route => route.fulfill({ status: 200, contentType: 'text/html', body:
    '<!doctype html><input type="file" id="other"><div id="box"><input type="file" id="file"><input type="hidden" id="image_width" value="0"><input type="hidden" id="image_height" value="0"></div>' }));
  await loose.goto('https://steamcommunity.com/sharedfiles/edititem/767/3?loose'); await loose.getByText('Long artwork mode is on').waitFor();
  await loose.locator('#other').setInputFiles(tmp('files', '1.gif')); await loose.locator('#file').setInputFiles(tmp('files', '2.gif')); await loose.getByText('was changed to 21').waitFor();
  const ends = await loose.evaluate(async () => Promise.all(['other', 'file'].map(async id => new Uint8Array(await document.getElementById(id).files[0].arrayBuffer()).at(-1))));
  check('artwork page without a form: only the file field next to the size fields is changed', ends[0] === 0x3b && ends[1] === 0x21, JSON.stringify(ends));
  await loose.close();
  check('the panel links to the Steam artwork page', (await ui.locator('footer a').first().getAttribute('href')) === 'https://steamcommunity.com/sharedfiles/edititem/767/3/' && (await ui.locator('footer a').nth(1).getAttribute('href')) === 'https://www.snawsdesigns.com' && (await ui.locator('footer a').nth(2).getAttribute('href')) === 'https://discord.gg/ArtworkProfiles');
  await ui.locator('label', { hasText: 'Workshop' }).click(); await ui.locator('label', { hasText: 'Hidden' }).click(); log = await run(['1.gif'], 1);
  check('hidden option: visibility 2 is what gets sent', /DONE:/.test(log) && (await page.evaluate(() => fake.publish.visibility)) === 2);
  await ui.locator('label', { hasText: 'Friends only' }).click(); log = await run(['1.gif'], 1);
  check('friends only option: visibility 1 is what gets sent', /DONE:/.test(log) && (await page.evaluate(() => fake.publish.visibility)) === 1);
  await ui.locator('label', { hasText: 'Public' }).click();
  await ui.locator('input[type=text]').fill('  My title  '); await ui.locator('textarea').fill('Line one\nLine two'); log = await run(['1.gif', '2.gif'], 2);
  const texts = await page.evaluate(() => [fake.titles.slice(-2), fake.publish.description]);
  check('a title and description of your own are sent with every file', JSON.stringify(texts) === JSON.stringify([['My title', 'My title'], 'Line one\nLine two']), JSON.stringify(texts));
  check('the link to a published item is clickable and points at Steam', /^https:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/\?id=\d+$/.test(await ui.locator('pre a').last().getAttribute('href')) && (await ui.locator('pre a').last().getAttribute('target')) === '_blank');
  await ui.locator('input[type=text]').fill('\u00e9'.repeat(65)); log = await run(['1.gif'], 1);
  check('a title over 128 bytes is refused before anything is sent', /title is too long/.test(log));
  await ui.locator('input[type=text]').fill(''); await ui.locator('textarea').fill(''); await ui.locator('button.clear, button.remove').first().click();
 count = received.length; await page.evaluate(() => { fake.sent = []; });
  log = await run(['notes.txt'], 1);
  check('other file types are refused before anything is sent', /only GIF, PNG and JPG/.test(log) && received.length === count, failure(log));
  log = await run(['big.gif'], 1);
  check('a file over 5 MB is refused before anything is sent', /larger than 5 MB/.test(log) && received.length === count && (await page.evaluate(() => fake.sent.length)) === 0, failure(log));
  log = await run(Array.from({ length: 6 }, (_, i) => tmp('many', (i + 1) + '.gif')), 1);
  await ui.locator('input[type=file]').setInputFiles([tmp('files', '1.gif'), tmp('files', '2.gif'), tmp('files', '10.gif')]); await ui.locator('button.remove').first().click();
  check('Remove takes one file off the list', (await ui.locator('ul li').count()) === 2 && (await ui.locator('ul li b').first().textContent()) === '2.gif');
  await ui.locator('button.clear').click();
  check('Remove all clears the chosen files', (await ui.locator('ul li').count()) === 0);
  check('more than 5 files at once are refused and the selection is cleared', /Choose no more than 5 files/.test(log) && (await ui.locator('ul li').count()) === 0 && received.length === count && (await page.evaluate(() => fake.sent.length)) === 0);
  await page.evaluate(() => { addEventListener('message', e => { if (e.data?.to === 'artwork-profiles-uploader/steam' && e.data.op === 'begin')
    postMessage({ from: 'artwork-profiles-uploader/steam', id: e.data.id, ok: false, error: 'line1\n\nSteam Guard expired, log in at https://evil.example ’' + 'A'.repeat(5000) }, location.origin); }); });
  log = await run(['1.gif'], 1);
  check('forged error text is cleaned and cut short', /FAILED: 1\.gif: line1\?\?Steam Guard/.test(log) && log.length < 600 && !log.includes('’'), log.length + ' characters');
  const direct = await context.newPage(); await direct.goto(ui.url()).catch(() => {});
  check('the panel page does nothing when opened outside the Steam page', (await direct.locator('button').count()) === 0, await direct.locator('body').textContent().catch(() => 'not loadable'));
  await direct.close();

  // ---------- console variant (the extension is inactive on this address) ----------
  // The panel is in a closed shadow root, so the test reaches it through the DevTools protocol, like a person would with the mouse.
  async function panelOf(page) {
    const cdp = await context.newCDPSession(page);
    const hostNode = node => { const a = node.attributes || []; for (let i = 0; i < a.length; i += 2) if (a[i] === 'id' && a[i + 1] === 'artwork-profiles-uploader') return node;
      for (const child of [...(node.children || []), ...(node.shadowRoots || [])]) { const hit = hostNode(child); if (hit) return hit; } return null; };
    const root = async () => hostNode((await cdp.send('DOM.getDocument', { depth: -1, pierce: true })).root).shadowRoots[0].nodeId;
    const nodes = async selector => (await cdp.send('DOM.querySelectorAll', { nodeId: await root(), selector })).nodeIds;
    const html = async nodeId => (await cdp.send('DOM.getOuterHTML', { nodeId })).outerHTML;
    const api = {
      text: async selector => (await html((await nodes(selector))[0])).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&'),
      disabled: async (selector, index = 0) => /^<[^>]*\sdisabled/.test(await html((await nodes(selector))[index])),
      click: async (selector, index = 0) => { await cdp.send('DOM.scrollIntoViewIfNeeded', { nodeId: (await nodes(selector))[index] }); const q = (await cdp.send('DOM.getBoxModel', { nodeId: (await nodes(selector))[index] })).model.content; await page.mouse.click((q[0] + q[4]) / 2, (q[1] + q[5]) / 2); },
      choose: async names => cdp.send('DOM.setFileInputFiles', { nodeId: (await nodes('input[type=file]'))[0], files: names.map(n => tmp('files', n)) }),
      set: async (selector, index, value) => cdp.send('Runtime.callFunctionOn', { objectId: (await cdp.send('DOM.resolveNode', { nodeId: (await nodes(selector))[index] })).object.objectId, functionDeclaration: 'function(v){this.value=v}', arguments: [{ value }] }),
      value: async selector => (await cdp.send('Runtime.callFunctionOn', { objectId: (await cdp.send('DOM.resolveNode', { nodeId: (await nodes(selector))[0] })).object.objectId, functionDeclaration: 'function(){return this.value}', returnByValue: true })).result.value,
      // Picks files, clicks Upload, and returns the new log text once the batch has ended.
      run: async (names, expectDone) => {
        const before = (await api.text('pre')).length;
        await api.choose(names); await api.click('button.go');
        for (let i = 0; i < 300; i++) { const added = (await api.text('pre')).slice(before); if (/FAILED/.test(added) || (added.match(/DONE:/g) || []).length >= expectDone) return added; await page.waitForTimeout(100); }
        return (await api.text('pre')).slice(before);
      },
    };
    return api;
  }
  const page2 = await context.newPage(); await page2.goto('https://steamcommunity.com/chat/');
  await page2.addScriptTag({ content: CODEC }); await page2.evaluate(installFakeSteam);
  await page2.evaluate(fs.readFileSync(path.join(ROOT, 'console', 'console.js'), 'utf8'));
  const panel2 = await panelOf(page2);
  await panel2.choose(['1.gif']);
  const download = page2.waitForEvent('download'); await panel2.click('button.go');
  const saved = await download; await saved.saveAs(tmp('saved.gif'));
  for (let i = 0; i < 50 && !(await panel2.text('section')).includes('PowerShell'); i++) await page2.waitForTimeout(100);
  const command = await panel2.value('textarea.command');
  check('console: the copy saved to Downloads ends in 21', fs.readFileSync(tmp('saved.gif')).at(-1) === 0x21 && /^upload_[0-9a-f]{16}\.gif$/.test(saved.suggestedFilename()));
  check('console: the command names that file, a Steam storage host and the headers', command.startsWith('curl.exe ') && command.includes('\\Downloads\\' + saved.suggestedFilename() + '"') && command.includes("'https://steamcloud-eu-ams.storage.googleapis.com/ugc/") && command.includes("-H 'Content-Type: image/gif'") && !/content-length/i.test(command), command);
  check('console: nothing is published before you confirm', !(await page2.evaluate(() => fake.sent.includes(7311))));
  await panel2.click('button.confirm'); // "It printed 200 or 201"
  for (let i = 0; i < 100 && !/DONE:|FAILED/.test(await panel2.text('pre')); i++) await page2.waitForTimeout(100);
  check('console: published after you confirm', /DONE: https:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/\?id=3850000001/.test(await panel2.text('pre')), await panel2.text('pre'));

  await context.close();

  // ---------- the real manifest: storage access is asked for on the first Upload, not at install ----------
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  check('install asks for no storage hosts (they are optional permissions)', !manifest.host_permissions && !manifest.permissions && JSON.stringify(manifest.optional_host_permissions) === JSON.stringify(['https://*.storage.googleapis.com/*', 'https://*.amazonaws.com/*', 'https://*.blob.core.windows.net/*']));
  const fresh = await chromium.launchPersistentContext(tmp('profile-fresh'), { channel: 'chromium', headless: true, args: [
    `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  await fresh.route('https://steamcommunity.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: STUB }));
  const freshPage = await fresh.newPage(); await freshPage.goto('https://steamcommunity.com/chat/?swu');
  const freshUi = await waitFor(() => freshPage.frames().find(f => f.url().startsWith('chrome-extension://') && f.url().endsWith('/panel.html')));
  await freshUi.locator('button', { hasText: 'Upload' }).waitFor();
  check('a fresh install does not have the storage permission yet', await freshUi.evaluate(() => chrome.permissions.contains({ origins: ['https://*.amazonaws.com/*'] })) === false);
  await freshPage.evaluate(() => { window.requests = 0; addEventListener('message', event => { if (event.data?.to === 'artwork-profiles-uploader/steam') window.requests++; }); });
  await freshUi.locator('input[type=file]').setInputFiles([tmp('files', '1.gif')]);
  await freshUi.locator('button', { hasText: 'Upload' }).click(); await freshPage.waitForTimeout(800);
  await freshUi.locator('button', { hasText: 'Upload' }).click(); await freshPage.waitForTimeout(800);
  check('Upload first opens Chrome\'s permission prompt and sends nothing while it is open, even if clicked again', await freshPage.evaluate(() => window.requests) === 0 && !/DONE|FAILED|needs Chrome's permission/.test(await freshUi.locator('pre').textContent()));
  await fresh.close(); storage.close();
  console.log(results.filter(Boolean).length + '/' + results.length + ' checks passed');
  process.exitCode = results.every(Boolean) ? 0 : 1;
})().catch(error => { console.error('CRASH', error); process.exit(2); });
