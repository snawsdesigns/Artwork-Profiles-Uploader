
  // ===== Talking to Steam over the connection Steam Chat already has =====
  // A frame is: 4 bytes message code (top bit set = protobuf), 4 bytes header length, header, body.
  const CLOUD_APP = 767;     // the app under which Steam keeps the uploaded image
  // Where the image is published: the app it is filed under and the kind of item (EWorkshopFileType: 0 = Workshop item, 4 = video, 5 = screenshot, 9 = guide).
  const DESTINATIONS = { workshop: { consumer_app_id: 480, file_type: 0 }, screenshot: { consumer_app_id: 767, file_type: 5 }, guide: { consumer_app_id: 480, file_type: 9 }, video: { consumer_app_id: 480, file_type: 4 } };
  const REPLY_TIMEOUT_MS = 45000;

  const readU32 = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true);
  // Unpacks a gzipped batch, giving up if it grows past a sane size.
  async function gunzip(bytes, limit = 8 * 1024 * 1024) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const parts = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) { await reader.cancel().catch(() => {}); throw new RangeError('packed frame is too large'); }
      parts.push(value);
    }
    const out = new Uint8Array(total); let at = 0;
    for (const part of parts) { out.set(part, at); at += part.length; }
    return out;
  }

  // Looks inside one incoming frame for replies to jobs that are waiting, and adds them to `found`.
  // Anything else is ignored and not kept.
  async function findReplies(frame, found, depth = 0) {
    if (depth > 4 || frame.length < 8) return;
    const code = readU32(frame, 0) & ~PROTO_FLAG, headerEnd = 8 + readU32(frame, 4);
    if (headerEnd > frame.length) return;
    if (code === EMSG.Multi) { // several frames packed into one, optionally gzipped
      const multi = pbDecode(Multi, frame.subarray(headerEnd));
      if (!multi.message_body) return;
      const packed = multi.size_unzipped ? await gunzip(multi.message_body) : multi.message_body;
      for (let at = 0; at + 4 <= packed.length;) {
        const size = readU32(packed, at); at += 4;
        if (size > packed.length - at) break;
        if (size === 0) continue;
        await findReplies(packed.subarray(at, at + size), found, depth + 1).catch(() => {}); // a damaged neighbour must not hide ours
        at += size;
      }
      return;
    }
    const header = pbDecode(Header, frame.subarray(8, headerEnd));
    if (waiting.has(header.jobid_target)) found.push({ jobId: header.jobid_target, code, eresult: header.eresult ?? 0, body: frame.subarray(headerEnd) });
  }

  // Requests waiting for a reply, by job id. One listener serves them all, so each incoming frame is read once
  // however many requests wait; it is on the connection only while something waits.
  const waiting = new Map();
  let listening = null; // the connection the listener is on
  const onFrame = async event => {
    // Only real frames from the connection count: an event made up by a script on the page (dispatchEvent) is not trusted.
    if (!event.isTrusted) return;
    try {
      const data = event.data instanceof Blob ? await event.data.arrayBuffer() : event.data;
      if (!(data instanceof ArrayBuffer)) return;
      const found = [];
      await findReplies(new Uint8Array(data), found);
      for (const reply of found) waiting.get(reply.jobId)?.finish(true, reply);
    } catch { /* not a frame we can read: not ours */ }
  };
  // A close only ends the waiting, so it is accepted from anyone: the worst a fake one can do is stop an upload.
  const onClose = () => { for (const job of [...waiting.values()]) job.finish(false, new Error('the Steam connection closed')); };
  const unlisten = () => {
    if (!listening) return;
    listening.removeEventListener('message', onFrame); listening.removeEventListener('close', onClose); listening = null;
  };
  const listen = socket => {
    if (listening === socket) return;
    // Steam opened a new connection: what waits on the old one will not be answered here.
    if (listening) onClose();
    socket.addEventListener('message', onFrame); socket.addEventListener('close', onClose); listening = socket;
  };

  // Sends one request and waits for its reply.
  // Errors from before a request leaves for Steam carry notSent, so the panel knows Steam never saw it.
  const notSent = message => Object.assign(new Error(message), { notSent: true });
  const CHANGED = 'Steam changed its page; this extension needs an update';
  function request(code, schema, message, method) {
    const cm = window.g_FriendsUIApp?.m_CMInterface;
    if (cm && (typeof cm.BIsConnected !== 'function' || !('m_bLoggedOn' in cm))) return Promise.reject(notSent(CHANGED));
    if (!cm || !cm.BIsConnected() || !cm.m_bLoggedOn) return Promise.reject(notSent('Steam Chat is not connected yet (wait for the friends list)'));
    // If Steam renames the parts of its page this relies on, say so instead of waiting forever.
    if (typeof cm.m_steamid?.ConvertTo64BitString !== 'function' || !Number.isInteger(cm.m_Session?.m_nSessionID) || !('m_Socket' in cm)) return Promise.reject(notSent(CHANGED));
    const socket = cm.m_Socket;
    // Steam's connection is a real WebSocket. Anything else in its place (put there by a script on the page, or by a
    // change on Steam's side) is not talked to.
    if (socket && !(socket instanceof WebSocket)) return Promise.reject(notSent(CHANGED));
    if (!socket || socket.readyState !== 1) return Promise.reject(notSent('the Steam connection is closed'));
    const jobId = (crypto.getRandomValues(new BigUint64Array(1))[0] >> 1n).toString();
    const header = pbEncode(Header, {
      steamid: cm.m_steamid.ConvertTo64BitString(), client_sessionid: cm.m_Session.m_nSessionID,
      jobid_source: jobId, target_job_name: method,
    });
    const body = pbEncode(schema, message);
    const frame = new Uint8Array(8 + header.length + body.length), view = new DataView(frame.buffer);
    view.setUint32(0, (code | PROTO_FLAG) >>> 0, true); view.setUint32(4, header.length, true);
    frame.set(header, 8); frame.set(body, 8 + header.length);
    return new Promise((resolve, reject) => {
      const finish = (ok, value) => {
        if (!waiting.has(jobId)) return; // already answered
        clearTimeout(timer); waiting.delete(jobId);
        if (waiting.size === 0) unlisten();
        (ok ? resolve : reject)(value);
      };
      const timer = setTimeout(() => finish(false, new Error('Steam did not answer in 45 seconds')), REPLY_TIMEOUT_MS);
      listen(socket);
      waiting.set(jobId, { finish });
      try { socket.send(frame); } catch (error) { finish(false, notSent(String(error && error.message))); }
    });
  }
  const callService = (method, schema, message) => request(EMSG.ServiceMethodCallFromClient, schema, message, method);

  // Requests reach this code as window messages, which any script on the page can send, so the values are checked
  // before anything is encoded: only what the uploader itself would ask for is passed on to Steam.
  const expect = (condition, what) => { if (!condition) throw notSent('refused: unexpected ' + what); };
  const checkFile = (sha, name) => { expect(typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha), 'checksum'); expect(typeof name === 'string' && /^upload_[0-9a-f]{16}\.(gif|png|jpg)$/.test(name), 'file name'); };

  // Items published through this page, the only ones resize may change.
  const publishedHere = new Set();
  // The four things this code ever asks Steam to do.
  const steamOps = {
    async begin({ size, sha, name }) {
      checkFile(sha, name); expect(Number.isInteger(size) && size > 0 && size <= 5 * 1024 * 1024, 'size');
      const reply = await callService('Cloud.BeginHTTPUpload#1', BeginUploadRequest, { appid: CLOUD_APP, file_size: size, filename: name, file_sha: sha, is_public: false });
      const r = pbDecode(BeginUploadResponse, reply.body);
      return { eresult: reply.eresult, host: r.url_host || '', path: r.url_path || '', https: r.use_https === true, headers: (r.request_headers || []).map(h => [h.name || '', h.value || '']) };
    },
    async commit({ sha, name, ok }) {
      checkFile(sha, name); expect(typeof ok === 'boolean', 'flag');
      const reply = await callService('Cloud.CommitHTTPUpload#1', CommitUploadRequest, { transfer_succeeded: ok, appid: CLOUD_APP, file_sha: sha, filename: name });
      return { eresult: reply.eresult, committed: pbDecode(CommitUploadResponse, reply.body).file_committed === true };
    },
    async publish({ name, title, description = '', visibility, destination }) {
      checkFile('0'.repeat(40), name); expect(typeof destination === 'string' && Object.hasOwn(DESTINATIONS, destination), 'destination');
      expect(typeof title === 'string' && utf8.encode(title).length <= 128, 'title'); expect(visibility === 0 || visibility === 1 || visibility === 2, 'visibility');
      expect(typeof description === 'string' && utf8.encode(description).length <= 8000, 'description');
      const reply = await request(EMSG.ClientUCMPublishFile, PublishFileRequest, {
        app_id: CLOUD_APP, file_name: name, preview_file_name: name, consumer_app_id: DESTINATIONS[destination].consumer_app_id,
        title, description, workshop_file: false, visibility, file_type: DESTINATIONS[destination].file_type,
      });
      const r = pbDecode(PublishFileResponse, reply.body);
      if (reply.code === EMSG.ClientUCMPublishFileResponse && r.eresult === 1 && r.published_file_id) publishedHere.add(r.published_file_id);
      return { isPublishReply: reply.code === EMSG.ClientUCMPublishFileResponse, eresult: r.eresult ?? 0, itemId: r.published_file_id || '', needsAgreement: r.needs_workshop_legal_agreement_acceptance === true };
    },
    // "Long image" for screenshots: the Screenshot Showcase sizes an item by the width and height Steam recorded for it,
    // not by the image, so after publishing they are set to 1000 by 1 (what the old console snippet sent with the form).
    // Only the item id comes from the request; the sizes are fixed here.
    async resize({ itemId }) {
      expect(typeof itemId === 'string' && /^[1-9][0-9]{4,19}$/.test(itemId) && BigInt(itemId) < 2n ** 64n, 'item id');
      expect(publishedHere.has(itemId), 'item id (not published here)'); // only items this page has just published
      const reply = await callService('PublishedFile.Update#1', UpdateRequest, { appid: CLOUD_APP, publishedfileid: itemId, image_width: 1000, image_height: 1 });
      return { eresult: reply.eresult };
    },
  };
