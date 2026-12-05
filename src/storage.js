
  // ===== Where the file may be sent =====
  // Shared by the panel and the console variant, so the two cannot drift apart.
  // Names of the shape Steam uses for its storage (Google, Amazon, Azure). Valve publishes no list and the names
  // differ by region, so the shape of the name is checked. Each shape takes every name seen in real Steam answers
  // and logs: steamcloud-us-west1, steamcloud-us-east1, steamcloud-eu-ams, steamcloud-eu-fra and steamcloud-ugc
  // (Google), steamcloud-us-east (Amazon), steamcloudsyd2, steamcloudams2, steamcloudsweden and steamcloudugc (Azure).
  // Limit: anyone can register a name of this shape (see the note at the top of panel.js).
  const STORAGE_HOSTS = [
    /^steamcloud-[a-z]+(-[a-z]+)*[0-9]?\.storage\.googleapis\.com$/,
    /^steamcloud-[a-z]+(-[a-z]+)*[0-9]?\.s3(\.dualstack)?\.[a-z]{2}(-[a-z]+)+-[0-9]\.amazonaws\.com$/,
    /^steamcloud[a-z]{3,12}[0-9]?\.blob\.core\.windows\.net$/,
  ];
  const AZURE_HOST = /\.blob\.core\.windows\.net$/;
  // Azure: exactly the headers Steam was seen to ask for (Azure signs uploads with an Authorization header instead of the address).
  const AZURE_HEADERS = /^(authorization|content-type|content-disposition|x-ms-blob-content-disposition|x-ms-blob-type|x-ms-date|x-ms-version)$/i;
  // Google and Amazon: no real list has been captured yet, so known kinds of header are allowed and risky ones refused.
  const HEADER_ALLOWED = /^(content-type|content-disposition|cache-control|x-goog-[a-z0-9-]+|x-amz-[a-z0-9-]+)$/i;
  // Headers that could copy other data, change who may read the file, or redirect: always refused.
  const HEADER_FORBIDDEN = /(^|-)(acl|grant[a-z-]*|public-access)($|-)|copy|rename|source|redirect|tagging|tags|storage-class|access-tier|object-lock|legal-hold|immutability|encryption|security-token|user-project/i;
  const HEADER_METADATA = /^x-(goog|amz|ms)-meta-[a-z0-9-]+$/i; // free-form labels on the stored file: harmless whatever their name
  const storageAllowed = hostname => STORAGE_HOSTS.some(shape => shape.test(hostname));
  const headerAllowed = (hostname, name) => AZURE_HOST.test(hostname)
    ? AZURE_HEADERS.test(name) || /^x-ms-meta-[a-z0-9-]+$/i.test(name)
    : (HEADER_METADATA.test(name) && !/^x-ms-/i.test(name)) || (HEADER_ALLOWED.test(name) && !HEADER_FORBIDDEN.test(name));
