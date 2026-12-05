  // ===== Steam messages =====
  // Field numbers and message codes are taken from the public protocol definitions
  // (SteamDatabase/Protobufs: steammessages_base.proto, steammessages_cloud.steamclient.proto,
  // steammessages_clientserver_ucm.proto, enums_clientserver.proto).
  // A schema maps a field name to [field number, type, repeated?]. A type is a scalar name or a nested schema.
  const Header = {
    steamid: [1, 'fixed64'], client_sessionid: [2, 'int'],
    jobid_source: [10, 'fixed64'], jobid_target: [11, 'fixed64'], target_job_name: [12, 'string'], eresult: [13, 'int'],
  };
  const Multi = { size_unzipped: [1, 'uint'], message_body: [2, 'bytes'] };
  const BeginUploadRequest = { appid: [1, 'uint'], file_size: [2, 'uint'], filename: [3, 'string'], file_sha: [4, 'string'], is_public: [5, 'bool'] };
  const BeginUploadResponse = {
    url_host: [3, 'string'], url_path: [4, 'string'], use_https: [5, 'bool'],
    request_headers: [6, { name: [1, 'string'], value: [2, 'string'] }, true],
  };
  const CommitUploadRequest = { transfer_succeeded: [1, 'bool'], appid: [2, 'uint'], file_sha: [3, 'string'], filename: [4, 'string'] };
  const CommitUploadResponse = { file_committed: [1, 'bool'] };
  const PublishFileRequest = {
    app_id: [1, 'uint'], file_name: [2, 'string'], preview_file_name: [3, 'string'], consumer_app_id: [4, 'uint'],
    title: [5, 'string'], description: [6, 'string'], workshop_file: [9, 'bool'], visibility: [10, 'int'], file_type: [11, 'uint'],
  };
  const PublishFileResponse = { eresult: [1, 'int'], published_file_id: [2, 'fixed64'], needs_workshop_legal_agreement_acceptance: [3, 'bool'] };
  // Changes the size Steam records for a published item (steammessages_publishedfile.steamclient.proto). Only the fields used here;
  // fields left out are not sent, so Steam keeps their current values.
  const UpdateRequest = { appid: [1, 'uint'], publishedfileid: [2, 'fixed64'], image_width: [15, 'uint'], image_height: [16, 'uint'] };
  const EMSG = { Multi: 1, ServiceMethodCallFromClient: 151, ClientUCMPublishFile: 7311, ClientUCMPublishFileResponse: 7312 };
  const PROTO_FLAG = 0x80000000;

  // ----- protobuf wire format (varint = 0, 64-bit = 1, length-delimited = 2, 32-bit = 5) -----
  const utf8 = new TextEncoder(), utf8Strict = new TextDecoder('utf-8', { fatal: true });
  const wireTypeOf = type => (type === 'fixed64' ? 1 : type === 'fixed32' ? 5 : type === 'string' || type === 'bytes' || typeof type === 'object' ? 2 : 0);
  function pushVarint(out, value) {
    let n = BigInt.asUintN(64, BigInt(value));
    while (n > 127n) { out.push(Number(n & 127n) | 128); n >>= 7n; }
    out.push(Number(n));
  }
  function pbEncode(schema, message) {
    const out = [];
    for (const [name, [number, type, repeated]] of Object.entries(schema)) {
      if (message[name] === undefined) continue;
      for (const value of repeated ? message[name] : [message[name]]) {
        const wire = wireTypeOf(type);
        pushVarint(out, number * 8 + wire);
        if (wire === 0) pushVarint(out, type === 'bool' ? (value ? 1 : 0) : value);
        else if (wire === 1) { const n = BigInt.asUintN(64, BigInt(value)); for (let i = 0n; i < 64n; i += 8n) out.push(Number((n >> i) & 255n)); }
        else if (wire === 5) { for (let i = 0; i < 32; i += 8) out.push((value >>> i) & 255); }
        else {
          const bytes = type === 'string' ? utf8.encode(value) : type === 'bytes' ? value : pbEncode(type, value);
          pushVarint(out, bytes.length);
          for (const b of bytes) out.push(b);
        }
      }
    }
    return Uint8Array.from(out);
  }
  function pbDecode(schema, buf) {
    const byNumber = new Map(Object.entries(schema).map(([name, [number, type, repeated]]) => [number, { name, type, repeated }]));
    const message = {};
    let pos = 0;
    const take = count => { if (count < 0 || count > buf.length - pos) throw new RangeError('message is cut short'); pos += count; return buf.subarray(pos - count, pos); };
    const varint = () => {
      let n = 0n;
      for (let shift = 0n; shift < 70n; shift += 7n) { const b = take(1)[0]; n |= BigInt(b & 127) << shift; if (b < 128) return n; }
      throw new RangeError('number is too long');
    };
    const littleEndian = bytes => bytes.reduceRight((n, b) => (n << 8n) | BigInt(b), 0n);
    while (pos < buf.length) {
      const tag = varint();
      if (tag > 0xffffffffn || tag >> 3n === 0n) throw new RangeError('bad field number');
      const key = Number(tag), wire = key & 7, field = byNumber.get(key >>> 3);
      let raw;
      if (wire === 0) raw = varint();
      else if (wire === 1) raw = littleEndian(take(8));
      else if (wire === 5) raw = littleEndian(take(4));
      else if (wire === 2) raw = take(Number(varint()));
      else throw new RangeError('unsupported wire type ' + wire);
      if (!field) continue; // a field this code does not use
      const { name, type, repeated } = field;
      let value;
      if (wire === 2) {
        if (type === 'string') value = utf8Strict.decode(raw);
        else if (type === 'bytes') value = raw;
        else if (typeof type === 'object') value = pbDecode(type, raw);
        else continue;
      } else if (type === 'bool') value = raw !== 0n;
      else if (type === 'fixed64') value = raw.toString(); // 64-bit ids are kept as decimal text
      else if (type === 'int') value = Number(BigInt.asIntN(64, raw));
      else if (type === 'uint' || type === 'fixed32') value = Number(raw);
      else continue;
      if (repeated) (message[name] ||= []).push(value); else message[name] = value;
    }
    return message;
  }
