// node_modules/hono/dist/http-exception.js
var HTTPException = class extends Error {
  res;
  status;
  /**
  * Creates an instance of `HTTPException`.
  * @param status - HTTP status code for the exception. Defaults to 500.
  * @param options - Additional options for the exception.
  */
  constructor(status = 500, options) {
    super(options?.message, { cause: options?.cause });
    this.res = options?.res;
    this.status = status;
  }
  /**
  * Returns the response object associated with the exception.
  * If a response object is not provided, a new response is created with the error message and status code.
  * @returns The response object.
  */
  getResponse() {
    if (this.res) return new Response(this.res.body, {
      status: this.status,
      headers: this.res.headers
    });
    return new Response(this.message, { status: this.status });
  }
};

// node_modules/hono/dist/request/constants.js
var GET_MATCH_RESULT = Symbol();

// node_modules/hono/dist/utils/buffer.js
var bufferToFormData = (arrayBuffer, contentType) => {
  return new Response(arrayBuffer, { headers: { "Content-Type": contentType.replace(/^[^;]+/, (mediaType) => mediaType.toLowerCase()) } }).formData();
};

// node_modules/hono/dist/utils/body.js
var MAX_NESTED_OBJECTS = 1e4;
var isRawRequest = (request) => "headers" in request;
var parseBody = async (request, options = /* @__PURE__ */ Object.create(null)) => {
  const { all = false, dot = false } = options;
  const mediaType = (isRawRequest(request) ? request.headers : request.raw.headers).get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (mediaType === "multipart/form-data" || mediaType === "application/x-www-form-urlencoded") return parseFormData(request, {
    all,
    dot
  });
  return {};
};
async function parseFormData(request, options) {
  if (!isRawRequest(request) && request.bodyCache.formData) return convertFormDataToBodyData(await request.bodyCache.formData, options);
  const headers = isRawRequest(request) ? request.headers : request.raw.headers;
  const arrayBuffer = await request.arrayBuffer();
  const formDataPromise = bufferToFormData(arrayBuffer, headers.get("Content-Type") || "");
  if (!isRawRequest(request)) request.bodyCache.formData = formDataPromise;
  const formData = await formDataPromise;
  if (formData) return convertFormDataToBodyData(formData, options);
  return {};
}
function convertFormDataToBodyData(formData, options) {
  const form = /* @__PURE__ */ Object.create(null);
  const nestingState = { count: 0 };
  formData.forEach((value, key) => {
    if (!(options.all || key.endsWith("[]"))) form[key] = value;
    else handleParsingAllValues(form, key, value);
  });
  if (options.dot) Object.entries(form).forEach(([key, value]) => {
    if (key.includes(".")) {
      handleParsingNestedValues(form, key, value, nestingState);
      delete form[key];
    }
  });
  return form;
}
var handleParsingAllValues = (form, key, value) => {
  if (form[key] !== void 0) {
    if (Array.isArray(form[key])) form[key].push(value);
    else form[key] = [form[key], value];
  } else if (!key.endsWith("[]")) form[key] = value;
  else form[key] = [value];
};
var handleParsingNestedValues = (form, key, value, state) => {
  if (/(?:^|\.)(?:__proto__|constructor\.prototype)\./.test(key)) return;
  let nestedForm = form;
  const keys = key.split(".", 34);
  if (keys.length > 33) throwNestingLimitExceeded();
  keys.forEach((key2, index) => {
    if (index === keys.length - 1) nestedForm[key2] = value;
    else {
      if (!nestedForm[key2] || typeof nestedForm[key2] !== "object" || Array.isArray(nestedForm[key2]) || nestedForm[key2] instanceof File) {
        if (state.count++ >= MAX_NESTED_OBJECTS) throwNestingLimitExceeded();
        nestedForm[key2] = /* @__PURE__ */ Object.create(null);
      }
      nestedForm = nestedForm[key2];
    }
  });
};
var throwNestingLimitExceeded = () => {
  throw new Error("Nesting limit exceeded");
};

// node_modules/hono/dist/utils/url.js
var splitPath = (path) => {
  const paths = path.split("/");
  if (paths[0] === "") paths.shift();
  return paths;
};
var splitRoutingPath = (routePath2) => {
  const { groups, path } = extractGroupsFromPath(routePath2);
  const paths = splitPath(path);
  return replaceGroupMarks(paths, groups);
};
var extractGroupsFromPath = (path) => {
  const groups = [];
  path = path.replace(/\{[^}]+\}/g, (match2, index) => {
    const mark = `@${index}`;
    groups.push([mark, match2]);
    return mark;
  });
  return {
    groups,
    path
  };
};
var replaceGroupMarks = (paths, groups) => {
  for (let i = groups.length - 1; i >= 0; i--) {
    const [mark] = groups[i];
    for (let j = paths.length - 1; j >= 0; j--) if (paths[j].includes(mark)) {
      paths[j] = paths[j].replace(mark, groups[i][1]);
      break;
    }
  }
  return paths;
};
var patternCache = {};
var getPattern = (label, next) => {
  if (label === "*") return "*";
  const match2 = label.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
  if (match2) {
    const cacheKey = `${label}#${next}`;
    if (!patternCache[cacheKey]) {
      if (match2[2]) patternCache[cacheKey] = next && next[0] !== ":" && next[0] !== "*" ? [
        cacheKey,
        match2[1],
        new RegExp(`^${match2[2]}(?=/${next})`)
      ] : [
        label,
        match2[1],
        new RegExp(`^${match2[2]}$`)
      ];
      else patternCache[cacheKey] = [
        label,
        match2[1],
        true
      ];
    }
    return patternCache[cacheKey];
  }
  return null;
};
var tryDecode = (str, decoder) => {
  try {
    return decoder(str);
  } catch {
    return str.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match2) => {
      try {
        return decoder(match2);
      } catch {
        return match2;
      }
    });
  }
};
var decodeURIWithPreservedPercent = (value) => decodeURI(value.includes("%25") ? value.replace(/%25/g, "%2525") : value);
var getPath = (request) => {
  const url = request.url;
  const start = url.indexOf("/", url.indexOf(":") + 4);
  let i = start;
  for (; i < url.length; i++) {
    const charCode = url.charCodeAt(i);
    if (charCode === 37) {
      const queryIndex = url.indexOf("?", i);
      const hashIndex = url.indexOf("#", i);
      const end = queryIndex === -1 ? hashIndex === -1 ? void 0 : hashIndex : hashIndex === -1 ? queryIndex : Math.min(queryIndex, hashIndex);
      const path = url.slice(start, end);
      const decoded = tryDecode(path, decodeURIWithPreservedPercent);
      if (/%(?![0-9A-Fa-f]{2})/.test(path)) {
        const rewritten = new URL("http://localhost");
        rewritten.pathname = decoded.replace(/[\\\t\n\r]/g, encodeURIComponent);
        if (tryDecode(rewritten.pathname, decodeURIWithPreservedPercent) !== decoded) return tryDecode(path.replace(/%(?![0-9A-Fa-f]{2})/g, "%25"), decodeURIWithPreservedPercent);
      }
      return decoded;
    } else if (charCode === 63 || charCode === 35) break;
  }
  return url.slice(start, i);
};
var getPathNoStrict = (request) => {
  const result = getPath(request);
  return result.length > 1 && result.at(-1) === "/" ? result.slice(0, -1) : result;
};
var mergePath = (base, sub, ...rest) => {
  if (rest.length) sub = mergePath(sub, ...rest);
  return `${base?.[0] === "/" ? "" : "/"}${base}${sub === "/" ? "" : `${base?.at(-1) === "/" ? "" : "/"}${sub?.[0] === "/" ? sub.slice(1) : sub}`}`;
};
var checkOptionalParameter = (path) => {
  if (path.charCodeAt(path.length - 1) !== 63 || !path.includes(":")) return null;
  const segments = path.split("/");
  const results = [];
  let basePath = "";
  segments.forEach((segment) => {
    if (segment !== "" && !/\:/.test(segment)) basePath += "/" + segment;
    else if (/\:/.test(segment)) {
      if (segment.charCodeAt(segment.length - 1) === 63) {
        if (results.length === 0 && basePath === "") results.push("/");
        else results.push(basePath);
        const optionalSegment = segment.slice(0, -1);
        basePath += "/" + optionalSegment;
        results.push(basePath);
      } else basePath += "/" + segment;
    }
  });
  return results.filter((v, i, a) => a.indexOf(v) === i);
};
var tryDecodeURIComponent = (str) => str.indexOf("%") !== -1 ? tryDecode(str, decodeURIComponent_) : str;
var _decodeURI = (value) => {
  if (value.indexOf("+") !== -1) value = value.replace(/\+/g, " ");
  return tryDecodeURIComponent(value);
};
var _getQueryParam = (url, key, multiple) => {
  const hashIndex = url.indexOf("#", 8);
  if (hashIndex !== -1) url = url.slice(0, hashIndex);
  let encoded;
  if (!multiple && key && !/[%+&=]/.test(key)) {
    const queryIndex = url.indexOf("?", 8);
    let keyIndex2 = queryIndex;
    if (keyIndex2 === -1) return;
    if (!url.startsWith(key, keyIndex2 + 1)) keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    while (keyIndex2 !== -1) {
      const trailingKeyCode = url.charCodeAt(keyIndex2 + key.length + 1);
      if (trailingKeyCode === 61 || trailingKeyCode === 38 || isNaN(trailingKeyCode)) {
        if (keyIndex2 > queryIndex && /(?:^|&)[^=&]*[%+]/.test(url.slice(queryIndex + 1, keyIndex2))) break;
        if (trailingKeyCode === 61) {
          const valueIndex = keyIndex2 + key.length + 2;
          const endIndex = url.indexOf("&", valueIndex);
          return _decodeURI(url.slice(valueIndex, endIndex === -1 ? void 0 : endIndex));
        }
        return "";
      }
      keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    }
    encoded = /[%+]/.test(url);
    if (!encoded) return;
  }
  const results = /* @__PURE__ */ Object.create(null);
  encoded ??= /[%+]/.test(url);
  let keyIndex = url.indexOf("?", 8);
  while (keyIndex !== -1) {
    const nextKeyIndex = url.indexOf("&", keyIndex + 1);
    let valueIndex = url.indexOf("=", keyIndex);
    if (valueIndex > nextKeyIndex && nextKeyIndex !== -1) valueIndex = -1;
    let name = url.slice(keyIndex + 1, valueIndex === -1 ? nextKeyIndex === -1 ? void 0 : nextKeyIndex : valueIndex);
    if (encoded) name = _decodeURI(name);
    keyIndex = nextKeyIndex;
    if (name === "") continue;
    let value;
    if (valueIndex === -1) value = "";
    else {
      value = url.slice(valueIndex + 1, nextKeyIndex === -1 ? void 0 : nextKeyIndex);
      if (encoded) value = _decodeURI(value);
    }
    if (multiple) {
      if (!(results[name] && Array.isArray(results[name]))) results[name] = [];
      results[name].push(value);
    } else results[name] ??= value;
  }
  return key ? results[key] : results;
};
var getQueryParam = _getQueryParam;
var getQueryParams = (url, key) => {
  return _getQueryParam(url, key, true);
};
var decodeURIComponent_ = decodeURIComponent;

// node_modules/hono/dist/request.js
var HonoRequest = class {
  /**
  * `.raw` can get the raw Request object.
  *
  * @see {@link https://hono.dev/docs/api/request#raw}
  *
  * @example
  * ```ts
  * // For Cloudflare Workers
  * app.post('/', async (c) => {
  *   const metadata = c.req.raw.cf?.hostMetadata?
  *   ...
  * })
  * ```
  */
  raw;
  #validatedData;
  #matchResult;
  routeIndex = 0;
  /**
  * `.path` can get the pathname of the request.
  *
  * @see {@link https://hono.dev/docs/api/request#path}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const pathname = c.req.path // `/about/me`
  * })
  * ```
  */
  path;
  bodyCache = {};
  constructor(request, path = "/", matchResult = [[]]) {
    this.raw = request;
    this.path = path;
    this.#matchResult = matchResult;
  }
  param(key) {
    return key ? this.#getDecodedParam(key) : this.#getAllDecodedParams();
  }
  #getDecodedParam(key) {
    const paramKey = this.#matchResult[0][this.routeIndex]?.[1][key];
    const param = this.#getParamValue(paramKey);
    return param && tryDecodeURIComponent(param);
  }
  #getAllDecodedParams() {
    const decoded = {};
    const keys = Object.keys(this.#matchResult[0][this.routeIndex]?.[1] ?? {});
    for (const key of keys) {
      const value = this.#getParamValue(this.#matchResult[0][this.routeIndex][1][key]);
      if (value !== void 0) decoded[key] = tryDecodeURIComponent(value);
    }
    return decoded;
  }
  #getParamValue(paramKey) {
    return this.#matchResult[1] ? this.#matchResult[1][paramKey] : paramKey;
  }
  query(key) {
    return getQueryParam(this.url, key);
  }
  queries(key) {
    return getQueryParams(this.url, key);
  }
  header(name) {
    if (name) return this.raw.headers.get(name) ?? void 0;
    const headerData = /* @__PURE__ */ Object.create(null);
    this.raw.headers.forEach((value, key) => {
      headerData[key] = value;
    });
    return headerData;
  }
  async parseBody(options) {
    return parseBody(this, options);
  }
  #cachedBody = (key) => {
    const { bodyCache, raw: raw2 } = this;
    const cachedBody = bodyCache[key];
    if (cachedBody) return cachedBody;
    for (const anyCachedKey in bodyCache) return bodyCache[anyCachedKey].then((body) => {
      if (anyCachedKey === "json") body = JSON.stringify(body);
      const contentType = anyCachedKey === "formData" ? void 0 : raw2.headers.get("content-type");
      return new Response(body, { headers: contentType ? { "Content-Type": contentType } : void 0 })[key]();
    });
    return bodyCache[key] = raw2[key]();
  };
  /**
  * `.json()` can parse Request body of type `application/json`
  *
  * @see {@link https://hono.dev/docs/api/request#json}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.json()
  * })
  * ```
  */
  json() {
    return this.#cachedBody("text").then((text) => JSON.parse(text));
  }
  /**
  * `.text()` can parse Request body of type `text/plain`
  *
  * @see {@link https://hono.dev/docs/api/request#text}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.text()
  * })
  * ```
  */
  text() {
    return this.#cachedBody("text");
  }
  /**
  * `.arrayBuffer()` parse Request body as an `ArrayBuffer`
  *
  * @see {@link https://hono.dev/docs/api/request#arraybuffer}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.arrayBuffer()
  * })
  * ```
  */
  arrayBuffer() {
    return this.#cachedBody("arrayBuffer");
  }
  /**
  * `.bytes()` parses the request body as a `Uint8Array`.
  *
  * @see {@link https://hono.dev/docs/api/request#bytes}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.bytes()
  * })
  * ```
  */
  bytes() {
    return this.#cachedBody("arrayBuffer").then((buffer) => new Uint8Array(buffer));
  }
  /**
  * Parses the request body as a `Blob`.
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.blob();
  * });
  * ```
  * @see https://hono.dev/docs/api/request#blob
  */
  blob() {
    return this.#cachedBody("blob");
  }
  /**
  * Parses the request body as `FormData`.
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.formData();
  * });
  * ```
  * @see https://hono.dev/docs/api/request#formdata
  */
  formData() {
    return this.#cachedBody("formData");
  }
  /**
  * Adds validated data to the request.
  *
  * @param target - The target of the validation.
  * @param data - The validated data to add.
  */
  addValidatedData(target, data) {
    (this.#validatedData ??= {})[target] = data;
  }
  valid(target) {
    return this.#validatedData?.[target];
  }
  /**
  * `.url` can get the request url strings.
  *
  * @see {@link https://hono.dev/docs/api/request#url}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const url = c.req.url // `http://localhost:8787/about/me`
  *   ...
  * })
  * ```
  */
  get url() {
    return this.raw.url;
  }
  /**
  * `.method` can get the method name of the request.
  *
  * @see {@link https://hono.dev/docs/api/request#method}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const method = c.req.method // `GET`
  * })
  * ```
  */
  get method() {
    return this.raw.method;
  }
  get [GET_MATCH_RESULT]() {
    return this.#matchResult;
  }
  /**
  * `.matchedRoutes` can return a matched route in the handler
  *
  * @deprecated
  *
  * Use matchedRoutes helper defined in "hono/route" instead.
  *
  * @see {@link https://hono.dev/docs/api/request#matchedroutes}
  *
  * @example
  * ```ts
  * app.use('*', async function logger(c, next) {
  *   await next()
  *   c.req.matchedRoutes.forEach(({ handler, method, path }, i) => {
  *     const name = handler.name || (handler.length < 2 ? '[handler]' : '[middleware]')
  *     console.log(
  *       method,
  *       ' ',
  *       path,
  *       ' '.repeat(Math.max(10 - path.length, 0)),
  *       name,
  *       i === c.req.routeIndex ? '<- respond from here' : ''
  *     )
  *   })
  * })
  * ```
  */
  get matchedRoutes() {
    return this.#matchResult[0].map(([[, route]]) => route);
  }
  /**
  * `.routePath` can retrieve the path registered within the handler
  *
  * @deprecated
  *
  * Use routePath helper defined in "hono/route" instead.
  *
  * @see {@link https://hono.dev/docs/api/request#routepath}
  *
  * @example
  * ```ts
  * app.get('/posts/:id', (c) => {
  *   return c.json({ path: c.req.routePath })
  * })
  * ```
  */
  get routePath() {
    return this.#matchResult[0].map(([[, route]]) => route)[this.routeIndex].path;
  }
};

// node_modules/hono/dist/utils/html.js
var HtmlEscapedCallbackPhase = {
  Stringify: 1,
  BeforeStream: 2,
  Stream: 3
};
var raw = (value, callbacks) => {
  const escapedString = new String(value);
  escapedString.isEscaped = true;
  escapedString.callbacks = callbacks;
  return escapedString;
};
var resolveCallback = async (str, phase, preserveCallbacks, context, buffer) => {
  if (typeof str === "object" && !(str instanceof String)) {
    if (!(str instanceof Promise)) str = str.toString();
    if (str instanceof Promise) str = await str;
  }
  const callbacks = str.callbacks;
  if (!callbacks?.length) return Promise.resolve(str);
  if (buffer) buffer[0] += str;
  else buffer = [str];
  const resStr = Promise.all(callbacks.map((c) => c({
    phase,
    buffer,
    context
  }))).then((res) => Promise.all(res.filter(Boolean).map((str2) => resolveCallback(str2, phase, false, context, buffer))).then(() => buffer[0]));
  if (preserveCallbacks) return raw(await resStr, callbacks);
  else return resStr;
};

// node_modules/hono/dist/context.js
var TEXT_PLAIN = "text/plain; charset=UTF-8";
var setDefaultContentType = (contentType, headers) => {
  return {
    "Content-Type": contentType,
    ...headers
  };
};
var createResponseInstance = (body, init) => new Response(body, init);
var Context = class {
  #rawRequest;
  #req;
  /**
  * `.env` can get bindings (environment variables, secrets, KV namespaces, D1 database, R2 bucket etc.) in Cloudflare Workers.
  *
  * @see {@link https://hono.dev/docs/api/context#env}
  *
  * @example
  * ```ts
  * // Environment object for Cloudflare Workers
  * app.get('*', async c => {
  *   const counter = c.env.COUNTER
  * })
  * ```
  */
  env = {};
  #var;
  finalized = false;
  /**
  * `.error` can get the error object from the middleware if the Handler throws an error.
  *
  * @see {@link https://hono.dev/docs/api/context#error}
  *
  * @example
  * ```ts
  * app.use('*', async (c, next) => {
  *   await next()
  *   if (c.error) {
  *     // do something...
  *   }
  * })
  * ```
  */
  error;
  #status;
  #executionCtx;
  #res;
  #layout;
  #renderer;
  #notFoundHandler;
  #preparedHeaders;
  #matchResult;
  #path;
  /**
  * Creates an instance of the Context class.
  *
  * @param req - The Request object.
  * @param options - Optional configuration options for the context.
  */
  constructor(req, options) {
    this.#rawRequest = req;
    if (options) {
      this.#executionCtx = options.executionCtx;
      this.env = options.env;
      this.#notFoundHandler = options.notFoundHandler;
      this.#path = options.path;
      this.#matchResult = options.matchResult;
    }
  }
  /**
  * `.req` is the instance of {@link HonoRequest}.
  */
  get req() {
    this.#req ??= new HonoRequest(this.#rawRequest, this.#path, this.#matchResult);
    return this.#req;
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#event}
  * The FetchEvent associated with the current request.
  *
  * @throws Will throw an error if the context does not have a FetchEvent.
  */
  get event() {
    if (this.#executionCtx && "respondWith" in this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no FetchEvent");
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#executionctx}
  * The ExecutionContext associated with the current request.
  *
  * @throws Will throw an error if the context does not have an ExecutionContext.
  */
  get executionCtx() {
    if (this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no ExecutionContext");
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#res}
  * The Response object for the current request.
  */
  get res() {
    return this.#res ||= createResponseInstance(null, { headers: this.#preparedHeaders ??= new Headers() });
  }
  /**
  * Sets the Response object for the current request.
  *
  * @param _res - The Response object to set.
  */
  set res(_res) {
    if (this.#res && _res) {
      _res = createResponseInstance(_res.body, _res);
      for (const [k, v] of this.#res.headers.entries()) {
        if (k === "content-type") continue;
        if (k === "set-cookie") {
          const cookies = this.#res.headers.getSetCookie();
          _res.headers.delete("set-cookie");
          for (const cookie of cookies) _res.headers.append("set-cookie", cookie);
        } else _res.headers.set(k, v);
      }
    }
    this.#res = _res;
    this.finalized = true;
  }
  /**
  * `.render()` can create a response within a layout.
  *
  * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
  *
  * @example
  * ```ts
  * app.get('/', (c) => {
  *   return c.render('Hello!')
  * })
  * ```
  */
  render = (...args) => {
    this.#renderer ??= (content) => this.html(content);
    return this.#renderer(...args);
  };
  /**
  * Sets the layout for the response.
  *
  * @param layout - The layout to set.
  * @returns The layout function.
  */
  setLayout = (layout2) => this.#layout = layout2;
  /**
  * Gets the current layout for the response.
  *
  * @returns The current layout function.
  */
  getLayout = () => this.#layout;
  /**
  * `.setRenderer()` can set the layout in the custom middleware.
  *
  * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
  *
  * @example
  * ```tsx
  * app.use('*', async (c, next) => {
  *   c.setRenderer((content) => {
  *     return c.html(
  *       <html>
  *         <body>
  *           <p>{content}</p>
  *         </body>
  *       </html>
  *     )
  *   })
  *   await next()
  * })
  * ```
  */
  setRenderer = (renderer) => {
    this.#renderer = renderer;
  };
  /**
  * `.header()` can set headers.
  *
  * @see {@link https://hono.dev/docs/api/context#header}
  *
  * @example
  * ```ts
  * app.get('/welcome', (c) => {
  *   // Set headers
  *   c.header('X-Message', 'Hello!')
  *   c.header('Content-Type', 'text/plain')
  *
  *   // Append multiple headers using the append option (e.g. Vary)
  *   c.header('Vary', 'Accept-Encoding', { append: true })
  *   c.header('Vary', 'User-Agent', { append: true })
  *
  *   return c.body('Thank you for coming')
  * })
  * ```
  */
  header = (name, value, options) => {
    if (this.finalized && !this.#res.bodyUsed) this.#res = createResponseInstance(this.#res.body, this.#res);
    const headers = this.#res ? this.#res.headers : this.#preparedHeaders ??= new Headers();
    if (value === void 0) headers.delete(name);
    else if (options?.append) headers.append(name, value);
    else headers.set(name, value);
  };
  status = (status) => {
    this.#status = status;
  };
  /**
  * `.set()` can set the value specified by the key.
  *
  * @see {@link https://hono.dev/docs/api/context#set-get}
  *
  * @example
  * ```ts
  * app.use('*', async (c, next) => {
  *   c.set('message', 'Hono is hot!!')
  *   await next()
  * })
  * ```
  */
  set = (key, value) => {
    this.#var ??= /* @__PURE__ */ new Map();
    this.#var.set(key, value);
  };
  /**
  * `.get()` can use the value specified by the key.
  *
  * @see {@link https://hono.dev/docs/api/context#set-get}
  *
  * @example
  * ```ts
  * app.get('/', (c) => {
  *   const message = c.get('message')
  *   return c.text(`The message is "${message}"`)
  * })
  * ```
  */
  get = (key) => {
    return this.#var ? this.#var.get(key) : void 0;
  };
  /**
  * `.var` can access the value of a variable.
  *
  * @see {@link https://hono.dev/docs/api/context#var}
  *
  * @example
  * ```ts
  * const result = c.var.client.oneMethod()
  * ```
  */
  get var() {
    if (!this.#var) return {};
    return Object.fromEntries(this.#var);
  }
  #newResponse(data, arg, headers) {
    let responseHeaders = this.#res ? new Headers(this.#res.headers) : this.#preparedHeaders;
    if (typeof arg === "object" && arg.headers) {
      responseHeaders ??= new Headers();
      for (const [key, value] of new Headers(arg.headers)) if (key === "set-cookie") responseHeaders.append(key, value);
      else responseHeaders.set(key, value);
    }
    if (headers) {
      if (!responseHeaders) {
        let count = 0;
        for (const k in headers) if (++count > 1 || typeof headers[k] !== "string") {
          responseHeaders = new Headers();
          break;
        }
      }
      if (responseHeaders) for (const k in headers) {
        const v = headers[k];
        if (typeof v === "string") responseHeaders.set(k, v);
        else {
          responseHeaders.delete(k);
          for (const v2 of v) responseHeaders.append(k, v2);
        }
      }
    }
    const status = typeof arg === "number" ? arg : arg?.status ?? this.#status;
    return createResponseInstance(data, {
      status,
      headers: responseHeaders ?? headers
    });
  }
  newResponse = (...args) => this.#newResponse(...args);
  /**
  * `.body()` can return the HTTP response.
  * You can set headers with `.header()` and set HTTP status code with `.status`.
  * This can also be set in `.text()`, `.json()` and so on.
  *
  * @see {@link https://hono.dev/docs/api/context#body}
  *
  * @example
  * ```ts
  * app.get('/welcome', (c) => {
  *   // Set headers
  *   c.header('X-Message', 'Hello!')
  *   c.header('Content-Type', 'text/plain')
  *   // Set HTTP status code
  *   c.status(201)
  *
  *   // Return the response body
  *   return c.body('Thank you for coming')
  * })
  * ```
  */
  body = (data, arg, headers) => this.#newResponse(data, arg, headers);
  /**
  * `.text()` can render text as `Content-Type:text/plain`.
  *
  * @see {@link https://hono.dev/docs/api/context#text}
  *
  * @example
  * ```ts
  * app.get('/say', (c) => {
  *   return c.text('Hello!')
  * })
  * ```
  */
  text = (text, arg, headers) => {
    return !this.#preparedHeaders && !this.#status && !arg && !headers && !this.finalized ? new Response(text) : this.#newResponse(text, arg, setDefaultContentType(TEXT_PLAIN, headers));
  };
  /**
  * `.json()` can render JSON as `Content-Type:application/json`.
  *
  * @see {@link https://hono.dev/docs/api/context#json}
  *
  * @example
  * ```ts
  * app.get('/api', (c) => {
  *   return c.json({ message: 'Hello!' })
  * })
  * ```
  */
  json = (object, arg, headers) => {
    return this.#newResponse(JSON.stringify(object), arg, setDefaultContentType("application/json", headers));
  };
  html = (html, arg, headers) => {
    const res = (html2) => this.#newResponse(html2, arg, setDefaultContentType("text/html; charset=UTF-8", headers));
    return typeof html === "object" ? resolveCallback(html, HtmlEscapedCallbackPhase.Stringify, false, {}).then(res) : res(html);
  };
  /**
  * `.redirect()` can Redirect, default status code is 302.
  *
  * @see {@link https://hono.dev/docs/api/context#redirect}
  *
  * @example
  * ```ts
  * app.get('/redirect', (c) => {
  *   return c.redirect('/')
  * })
  * app.get('/redirect-permanently', (c) => {
  *   return c.redirect('/', 301)
  * })
  * ```
  */
  redirect = (location, status) => {
    const locationString = String(location);
    this.header("Location", !/[^\x00-\xFF]/.test(locationString) ? locationString : encodeURI(locationString));
    return this.newResponse(null, status ?? 302);
  };
  /**
  * `.notFound()` can return the Not Found Response.
  *
  * @see {@link https://hono.dev/docs/api/context#notfound}
  *
  * @example
  * ```ts
  * app.get('/notfound', (c) => {
  *   return c.notFound()
  * })
  * ```
  */
  notFound = () => {
    this.#notFoundHandler ??= () => createResponseInstance();
    return this.#notFoundHandler(this);
  };
};

// node_modules/hono/dist/compose.js
var compose = (middleware, onError, onNotFound) => {
  return (context, next) => {
    let index = -1;
    return dispatch(0);
    async function dispatch(i) {
      if (i <= index) throw new Error("next() called multiple times");
      index = i;
      let res;
      let isError = false;
      let handler;
      if (middleware[i]) {
        handler = middleware[i][0][0];
        context.req.routeIndex = i;
      } else handler = i === middleware.length && next || void 0;
      if (handler) try {
        res = await handler(context, () => dispatch(i + 1));
      } catch (err) {
        if (err instanceof Error && onError) {
          context.error = err;
          res = await onError(err, context);
          isError = true;
        } else throw err;
      }
      else if (context.finalized === false && onNotFound) res = await onNotFound(context);
      if (res && (context.finalized === false || isError)) context.res = res;
      return context;
    }
  };
};

// node_modules/hono/dist/helper/route/index.js
var matchedRoutes = (c) => c.req[GET_MATCH_RESULT][0].map(([[, route]]) => route);
var routePath = (c, index) => matchedRoutes(c).at(index ?? c.req.routeIndex)?.path ?? "";

// node_modules/hono/dist/router.js
var METHODS = [
  "get",
  "post",
  "put",
  "delete",
  "options",
  "patch",
  "query"
];
var MESSAGE_MATCHER_IS_ALREADY_BUILT = "Can not add a route since the matcher is already built.";
var UnsupportedPathError = class extends Error {
};

// node_modules/hono/dist/utils/constants.js
var COMPOSED_HANDLER = "__COMPOSED_HANDLER";

// node_modules/hono/dist/utils/mount.js
var countTrailingSlashes = (path) => {
  let index = path.length;
  while (index > 0 && path.charCodeAt(index - 1) === 47) index--;
  return path.length - index;
};
var getPathPrefixLength = (c, pathPrefix, routePath2) => {
  if (!/[:*]/.test(pathPrefix)) return pathPrefix.length;
  const path = c.req.path;
  const matchResult = c.req[GET_MATCH_RESULT];
  const paramNames = /* @__PURE__ */ new Set();
  let length = 0;
  for (const part of splitRoutingPath(pathPrefix)) {
    if (part[0] === ":" && part.endsWith("}?")) throw new Error(`mount(): Optional regular expression parameters are not supported in "${routePath2}".`);
    const pattern = getPattern(part);
    if (pattern && pattern !== "*") {
      const name = pattern[1];
      if (paramNames.has(name)) throw new Error(`mount(): Duplicate path parameter "${name}" in "${routePath2}".`);
      paramNames.add(name);
    }
    if (pattern && pattern !== "*" && pattern[2] !== true) {
      const value = matchResult.length === 2 ? matchResult[1][matchResult[0][c.req.routeIndex][1][pattern[1]]] : matchResult[0][c.req.routeIndex][1][pattern[1]];
      length += value.length + 1;
    } else if (pattern || part.endsWith("*")) {
      const end = path.indexOf("/", length + 1);
      length = end === -1 ? path.length : end;
    } else length += part.length + 1;
  }
  return length;
};
var createMountedRequest = (c, pathPrefix, routePath2) => {
  if (/[^/]\*$/.test(routePath2)) throw new Error(`mount(): Wildcard must follow "/" in "${routePath2}".`);
  const prefixLength = getPathPrefixLength(c, pathPrefix, routePath2);
  const path = c.req.path.slice(prefixLength) || "/";
  if (prefixLength > c.req.path.length || path[0] !== "/" || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(path)) throw new HTTPException(400, { message: "Invalid mounted path" });
  const rawUrl = c.req.raw.url;
  if (/^[^/?#]*\/\/[^/?#\\]*[?#\\]/.test(rawUrl)) throw new HTTPException(400, { message: "Invalid mounted path" });
  const rawPathEnd = rawUrl.search(/[?#]/);
  const rawTrailingSlashes = countTrailingSlashes(rawPathEnd === -1 ? rawUrl : rawUrl.slice(0, rawPathEnd));
  if (rawTrailingSlashes > 1 && countTrailingSlashes(c.req.path) === rawTrailingSlashes - 1) throw new HTTPException(400, { message: "Invalid mounted path" });
  const url = new URL(rawUrl);
  url.pathname = path.replace(/[\\\t\n\r]/g, encodeURIComponent);
  if (path.includes("%")) {
    let decoded;
    try {
      decoded = decodeURI(path);
    } catch {
    }
    if (decoded === void 0) {
      if (tryDecode(url.pathname, (value) => decodeURI(value.replace(/%25/g, "%2525"))) !== path) throw new HTTPException(400, { message: "Invalid mounted path" });
    }
  }
  return new Request(url, c.req.raw);
};

// node_modules/hono/dist/hono-base.js
var notFoundHandler = (c) => {
  return c.text("404 Not Found", 404);
};
var errorHandler = (err, c) => {
  if ("getResponse" in err) {
    const res = err.getResponse();
    return c.newResponse(res.body, res);
  }
  console.error(err);
  return c.text("Internal Server Error", 500);
};
var Hono = class Hono2 {
  get;
  post;
  put;
  delete;
  options;
  patch;
  query;
  all;
  on;
  use;
  router;
  getPath;
  _basePath = "/";
  #path = "/";
  routes = [];
  constructor(options = {}) {
    [...METHODS, "all"].forEach((method) => {
      this[method] = (args1, ...args) => {
        const methodName = method.toUpperCase();
        if (typeof args1 === "string") this.#path = args1;
        else this.#addRoute(methodName, this.#path, args1);
        args.forEach((handler) => {
          this.#addRoute(methodName, this.#path, handler);
        });
        return this;
      };
    });
    this.on = (method, path, ...handlers) => {
      for (const p of [path].flat()) {
        this.#path = p;
        for (const m of [method].flat()) {
          const methodName = m.toUpperCase();
          for (const handler of handlers) this.#addRoute(methodName, this.#path, handler);
        }
      }
      return this;
    };
    this.use = (arg1, ...handlers) => {
      if (typeof arg1 === "string") this.#path = arg1;
      else {
        this.#path = "*";
        handlers.unshift(arg1);
      }
      handlers.forEach((handler) => {
        this.#addRoute("ALL", this.#path, handler);
      });
      return this;
    };
    const { strict, ...optionsWithoutStrict } = options;
    Object.assign(this, optionsWithoutStrict);
    this.getPath = strict ?? true ? options.getPath ?? getPath : getPathNoStrict;
  }
  #clone() {
    const clone = new Hono2({
      router: this.router,
      getPath: this.getPath
    });
    clone.errorHandler = this.errorHandler;
    clone.#notFoundHandler = this.#notFoundHandler;
    clone.routes = this.routes;
    return clone;
  }
  #notFoundHandler = notFoundHandler;
  errorHandler = errorHandler;
  /**
  * `.route()` allows grouping other Hono instance in routes.
  *
  * @see {@link https://hono.dev/docs/api/routing#grouping}
  *
  * @param {string} path - base Path
  * @param {Hono} app - other Hono instance
  * @returns {Hono} routed Hono instance
  *
  * @example
  * ```ts
  * const app = new Hono()
  * const app2 = new Hono()
  *
  * app2.get("/user", (c) => c.text("user"))
  * app.route("/api", app2) // GET /api/user
  * ```
  */
  route(path, app2) {
    const subApp = this.basePath(path);
    app2.routes.map((r) => {
      let handler;
      if (app2.errorHandler === errorHandler) handler = r.handler;
      else {
        handler = async (c, next) => (await compose([], app2.errorHandler)(c, () => r.handler(c, next))).res;
        handler[COMPOSED_HANDLER] = r.handler;
      }
      subApp.#addRoute(r.method, r.path, handler, r.basePath);
    });
    return this;
  }
  /**
  * `.basePath()` allows base paths to be specified.
  *
  * @see {@link https://hono.dev/docs/api/routing#base-path}
  *
  * @param {string} path - base Path
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * const api = new Hono().basePath('/api')
  * ```
  */
  basePath(path) {
    const subApp = this.#clone();
    subApp._basePath = mergePath(this._basePath, path);
    return subApp;
  }
  /**
  * `.onError()` handles an error and returns a customized Response.
  *
  * @see {@link https://hono.dev/docs/api/hono#error-handling}
  *
  * @param {ErrorHandler} handler - request Handler for error
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * app.onError((err, c) => {
  *   console.error(`${err}`)
  *   return c.text('Custom Error Message', 500)
  * })
  * ```
  */
  onError = (handler) => {
    this.errorHandler = handler;
    return this;
  };
  /**
  * `.notFound()` allows you to customize a Not Found Response.
  *
  * @see {@link https://hono.dev/docs/api/hono#not-found}
  *
  * @param {NotFoundHandler} handler - request handler for not-found
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * app.notFound((c) => {
  *   return c.text('Custom 404 Message', 404)
  * })
  * ```
  */
  notFound = (handler) => {
    this.#notFoundHandler = handler;
    return this;
  };
  /**
  * `.mount()` allows you to mount applications built with other frameworks into your Hono application.
  *
  * @deprecated Use `mount()` from `hono/mount` instead. `.mount()` will be removed in v5.
  *
  * @see {@link https://hono.dev/docs/api/hono#mount}
  *
  * @param {string} path - base Path
  * @param {Function} applicationHandler - other Request Handler
  * @param {MountOptions} [options] - options of `.mount()`
  * @returns {Hono} mounted Hono instance
  * @throws {Error} If automatic request rewriting encounters duplicate path parameter names or an optional regular expression parameter.
  * @throws {HTTPException} With status 400 if automatic request rewriting cannot safely preserve the routed path.
  *
  * @example
  * ```ts
  * import { Router as IttyRouter } from 'itty-router'
  * import { Hono } from 'hono'
  * // Create itty-router application
  * const ittyRouter = IttyRouter()
  * // GET /itty-router/hello
  * ittyRouter.get('/hello', () => new Response('Hello from itty-router'))
  *
  * const app = new Hono()
  * app.mount('/itty-router', ittyRouter.handle)
  * ```
  *
  * @example
  * ```ts
  * const app = new Hono()
  * // Send the request to another application without modification.
  * app.mount('/app', anotherApp, {
  *   replaceRequest: (req) => req,
  * })
  * ```
  */
  mount(path, applicationHandler, options) {
    let replaceRequest;
    let optionHandler;
    if (options) {
      if (typeof options === "function") optionHandler = options;
      else {
        optionHandler = options.optionHandler;
        if (options.replaceRequest === false) replaceRequest = (request) => request;
        else replaceRequest = options.replaceRequest;
      }
    }
    const getOptions = optionHandler ? (c) => {
      const options2 = optionHandler(c);
      return Array.isArray(options2) ? options2 : [options2];
    } : (c) => {
      let executionContext = void 0;
      try {
        executionContext = c.executionCtx;
      } catch {
      }
      return [c.env, executionContext];
    };
    const defaultReplaceRequest = (c) => {
      const mountedRoutePath = routePath(c);
      return createMountedRequest(c, mountedRoutePath.replace(/\/?\*$/, ""), mountedRoutePath);
    };
    const handler = async (c, next) => {
      const res = await applicationHandler(replaceRequest ? replaceRequest(c.req.raw) : defaultReplaceRequest(c), ...getOptions(c));
      if (res) return res;
      await next();
    };
    this.#addRoute("ALL", mergePath(path, "*"), handler);
    return this;
  }
  #addRoute(method, path, handler, baseRoutePath) {
    path = mergePath(this._basePath, path);
    const r = {
      basePath: baseRoutePath !== void 0 ? mergePath(this._basePath, baseRoutePath) : this._basePath,
      path,
      method,
      handler
    };
    this.router.add(method, path, [handler, r]);
    this.routes.push(r);
  }
  #handleError(err, c) {
    if (err instanceof Error) return this.errorHandler(err, c);
    throw err;
  }
  #dispatch(request, executionCtx, env, method) {
    if (method === "HEAD") return (async () => new Response(null, await this.#dispatch(request, executionCtx, env, "GET")))();
    const path = this.getPath(request, { env });
    const matchResult = this.router.match(method, path);
    const c = new Context(request, {
      path,
      matchResult,
      env,
      executionCtx,
      notFoundHandler: this.#notFoundHandler
    });
    if (matchResult[0].length === 1) {
      let res;
      try {
        res = matchResult[0][0][0][0](c, async () => {
          c.res = await this.#notFoundHandler(c);
        });
      } catch (err) {
        return this.#handleError(err, c);
      }
      return res instanceof Promise ? res.then((resolved) => resolved || (c.finalized ? c.res : this.#notFoundHandler(c))).catch((err) => this.#handleError(err, c)) : res ?? this.#notFoundHandler(c);
    }
    const composed = compose(matchResult[0], this.errorHandler, this.#notFoundHandler);
    return (async () => {
      try {
        const context = await composed(c);
        if (!context.finalized) throw new Error("Context is not finalized. Did you forget to return a Response object or `await next()`?");
        return context.res;
      } catch (err) {
        return this.#handleError(err, c);
      }
    })();
  }
  /**
  * `.fetch()` will be entry point of your app.
  *
  * @see {@link https://hono.dev/docs/api/hono#fetch}
  *
  * @param {Request} request - request Object of request
  * @param {Env} env - env Object
  * @param {ExecutionContext} executionCtx - context of execution
  * @returns {Response | Promise<Response>} response of request
  *
  */
  fetch = (request, ...rest) => {
    return this.#dispatch(request, rest[1], rest[0], request.method);
  };
  /**
  * `.request()` is a useful method for testing.
  * You can pass a URL or pathname to send a GET request.
  * app will return a Response object.
  * ```ts
  * test('GET /hello is ok', async () => {
  *   const res = await app.request('/hello')
  *   expect(res.status).toBe(200)
  * })
  * ```
  * @see https://hono.dev/docs/api/hono#request
  */
  request = (input, requestInit, Env, executionCtx) => {
    if (input instanceof Request) return this.fetch(requestInit ? new Request(input, requestInit) : input, Env, executionCtx);
    input = input.toString();
    return this.fetch(new Request(/^https?:\/\//.test(input) ? input : `http://localhost${mergePath("/", input)}`, requestInit), Env, executionCtx);
  };
  /**
  * `.fire()` automatically adds a global fetch event listener.
  * This can be useful for environments that adhere to the Service Worker API, such as non-ES module Cloudflare Workers.
  * @deprecated
  * Use `fire` from `hono/service-worker` instead.
  * ```ts
  * import { Hono } from 'hono'
  * import { fire } from 'hono/service-worker'
  *
  * const app = new Hono()
  * // ...
  * fire(app)
  * ```
  * @see https://hono.dev/docs/api/hono#fire
  * @see https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
  * @see https://developers.cloudflare.com/workers/reference/migrate-to-module-workers/
  */
  fire = () => {
    addEventListener("fetch", (event) => {
      event.respondWith(this.#dispatch(event.request, event, void 0, event.request.method));
    });
  };
};

// node_modules/hono/dist/router/utils.js
var createNullObject = () => /* @__PURE__ */ Object.create(null);

// node_modules/hono/dist/router/reg-exp-router/matcher.js
var emptyParam = [];
function match(method, path) {
  const matchers = this.buildAllMatchers();
  const match2 = ((method2, path2) => {
    const matcher = matchers[method2] || matchers["ALL"];
    const staticMatch = matcher[2][path2];
    if (staticMatch) return staticMatch;
    const match3 = path2.match(matcher[0]);
    if (!match3) return [[], emptyParam];
    const index = match3.indexOf("", 1);
    return [matcher[1][index], match3];
  });
  this.match = match2;
  return match2(method, path);
}

// node_modules/hono/dist/router/reg-exp-router/node.js
var LABEL_REG_EXP_STR = "[^/]+";
var ONLY_WILDCARD_REG_EXP_STR = "[^]*";
var TAIL_WILDCARD_REG_EXP_STR = "(?:|/[^]*)";
var PATH_ERROR = Symbol();
var regExpMetaChars = /* @__PURE__ */ new Set(".\\+*[^]$()");
function compareKey(a, b) {
  if (a.length === 1) return b.length === 1 ? a < b ? -1 : 1 : -1;
  if (b.length === 1) return 1;
  if (a === "[^]*" || a === "(?:|/[^]*)") return b === "[^]*" ? -1 : 1;
  else if (b === "[^]*" || b === "(?:|/[^]*)") return -1;
  if (a === "[^/]+") return 1;
  else if (b === "[^/]+") return -1;
  return a.length === b.length ? a < b ? -1 : 1 : b.length - a.length;
}
var Node = class Node2 {
  #index;
  #varIndex;
  #children = createNullObject();
  insert(tokens, index, paramMap, context, keys) {
    let node = this;
    for (let i = 0, len = tokens.length; i < len; i++) {
      const token = tokens[i];
      const pattern = token.length === 1 ? token === "*" ? i === len - 1 ? [
        "",
        "",
        ONLY_WILDCARD_REG_EXP_STR
      ] : [
        "",
        "",
        LABEL_REG_EXP_STR
      ] : null : token === "/*" ? [
        "",
        "",
        TAIL_WILDCARD_REG_EXP_STR
      ] : token.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
      let nextNode;
      if (pattern) {
        const name = pattern[1];
        let regexpStr = pattern[2] || "[^/]+";
        if (name && pattern[2]) {
          if (new RegExp(regexpStr).test("")) throw PATH_ERROR;
          regexpStr = regexpStr.replace(/^\((?!\?:)(?=[^)]+\)$)/, "(?:");
          if (/\((?!\?:)/.test(regexpStr)) throw PATH_ERROR;
          if (regexpStr.length === 1 && regExpMetaChars.has(regexpStr)) throw PATH_ERROR;
        }
        keys.push(regexpStr);
        nextNode = node.#children[regexpStr];
        if (!nextNode) {
          if (regexpStr !== "[^]*" && regexpStr !== "(?:|/[^]*)") {
            for (const k in node.#children) if ((regexpStr.length > 1 || k.length > 1) && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          }
          nextNode = node.#children[regexpStr] = new Node2();
        }
        if (name !== "") {
          nextNode.#varIndex ??= context.varIndex++;
          paramMap.push([name, nextNode.#varIndex]);
        }
      } else {
        keys.push(token);
        nextNode = node.#children[token];
        if (!nextNode) {
          for (const k in node.#children) if (k.length > 1 && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          nextNode = node.#children[token] = new Node2();
        }
      }
      node = nextNode;
    }
    if (node.#index !== void 0) throw PATH_ERROR;
    node.#index = index;
  }
  buildRegExpStr() {
    const strList = Object.keys(this.#children).sort(compareKey).map((k) => {
      const c = this.#children[k];
      const childStr = c.buildRegExpStr();
      return childStr === "" ? "" : (typeof c.#varIndex === "number" ? `(${k})@${c.#varIndex}` : regExpMetaChars.has(k) ? `\\${k}` : k) + childStr;
    }).filter(Boolean);
    if (typeof this.#index === "number" && this.#index !== -1) strList.unshift(`#${this.#index}`);
    if (strList.length === 0) return "";
    if (strList.length === 1) return strList[0];
    return "(?:" + strList.join("|") + ")";
  }
};

// node_modules/hono/dist/router/reg-exp-router/trie.js
var Trie = class {
  #context = { varIndex: 0 };
  #root = new Node();
  #index = 0;
  paths = createNullObject();
  insert(path, isStatic) {
    const keys = [];
    if (isStatic) {
      this.#root.insert(path.split(""), -1, [], this.#context, keys);
      this.paths[path] = [
        -1,
        [],
        keys
      ];
      return;
    }
    const paramAssoc = [];
    const groups = [];
    let markedPath = path;
    for (let i = 0; ; ) {
      let replaced = false;
      markedPath = markedPath.replace(/\{(?:\{[\d,]+\}|[^}])+\}/g, (m) => {
        const mark = `@\\${i}`;
        groups[i] = [mark, m];
        i++;
        replaced = true;
        return mark;
      });
      if (!replaced) break;
    }
    const tokens = markedPath.match(/(?::[^\/]+)|(?:\/\*$)|./gs) || [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const [mark] = groups[i];
      for (let j = tokens.length - 1; j >= 0; j--) if (tokens[j].indexOf(mark) !== -1) {
        tokens[j] = tokens[j].replace(mark, groups[i][1]);
        break;
      }
    }
    this.#root.insert(tokens, this.#index, paramAssoc, this.#context, keys);
    this.paths[path] = [
      this.#index++,
      paramAssoc,
      keys
    ];
  }
  buildRegExp() {
    let regexp = this.#root.buildRegExpStr();
    if (regexp === "") return [
      /^$/,
      [],
      []
    ];
    let captureIndex = 0;
    const indexReplacementMap = [];
    const paramReplacementMap = [];
    regexp = regexp.replace(/#(\d+)|@(\d+)|\.\*\$/g, (_, handlerIndex, paramIndex) => {
      if (handlerIndex !== void 0) {
        indexReplacementMap[++captureIndex] = Number(handlerIndex);
        return "$()";
      }
      if (paramIndex !== void 0) {
        paramReplacementMap[Number(paramIndex)] = ++captureIndex;
        return "";
      }
      return "";
    });
    return [
      new RegExp(`^${regexp}`),
      indexReplacementMap,
      paramReplacementMap
    ];
  }
};

// node_modules/hono/dist/router/reg-exp-router/router.js
function endsWithWildcard(keys) {
  const tail = keys[keys.length - 1];
  return tail === "[^]*" || tail === "(?:|/[^]*)";
}
function covers(wildcard, target) {
  const last = wildcard.length - 1;
  for (let i = 0; i < last; i++) if (wildcard[i] !== target[i]) return false;
  return wildcard[last] === "[^]*" || target.length === last || target[last] === "/";
}
var RegExpRouter = class {
  name = "RegExpRouter";
  #handlers;
  #tries;
  constructor() {
    this.#handlers = { ["ALL"]: [] };
    this.#tries = { ["ALL"]: new Trie() };
  }
  #insertPath(method, path) {
    try {
      this.#tries[method].insert(path, !/\*|\/:/.test(path));
    } catch (e) {
      throw e === PATH_ERROR ? new UnsupportedPathError(path) : e;
    }
  }
  add(method, path, handler) {
    const handlers = this.#handlers;
    if (!handlers) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    const tries = this.#tries;
    if (!handlers[method]) {
      tries[method] = new Trie();
      handlers[method] = [...handlers["ALL"]];
      for (const p in tries["ALL"].paths) this.#insertPath(method, p);
    }
    if (path === "/*") path = "*";
    const methods = method === "ALL" ? Object.keys(handlers) : [method];
    const paths = checkOptionalParameter(path) || [path];
    for (const path2 of paths) for (const m of methods) {
      if (!tries[m].paths[path2]) this.#insertPath(m, path2);
      handlers[m].push([handler, path2]);
    }
  }
  match = match;
  buildAllMatchers() {
    const matchers = createNullObject();
    for (const method of Object.keys(this.#handlers)) matchers[method] = this.#buildMatcher(method);
    this.#handlers = this.#tries = void 0;
    return matchers;
  }
  #buildMatcher(method) {
    const handlers = this.#handlers[method];
    const trie = this.#tries[method];
    const staticMap = createNullObject();
    const handlerData = [];
    const [regexp, indexReplacementMap, paramReplacementMap] = trie.buildRegExp();
    const own = createNullObject();
    const entries = handlers.map(([h, p], i) => {
      (own[p] ??= []).push(i);
      return [h, trie.paths[p][1].reduceRight((map, [key, varIndex]) => {
        map[key] = paramReplacementMap[varIndex];
        return map;
      }, createNullObject())];
    });
    const wildcards = Object.keys(own).filter((p) => endsWithWildcard(trie.paths[p][2]));
    for (const path in trie.paths) {
      const [index, , keys] = trie.paths[path];
      const indexes = [...own[path]];
      for (const p of wildcards) if (p !== path && covers(trie.paths[p][2], keys)) indexes.push(...own[p]);
      const data = indexes.sort((a, b) => a - b).map((i) => entries[i]);
      if (index === -1) {
        const last = Math.max(-1, ...data.flatMap(([, map]) => Object.values(map)));
        staticMap[path] = [data, last === -1 ? emptyParam : path.match(regexp).slice(0, last + 1)];
      } else handlerData[index] = data;
    }
    return [
      regexp,
      indexReplacementMap.map((i) => handlerData[i]),
      staticMap
    ];
  }
};

// node_modules/hono/dist/router/smart-router/router.js
var SmartRouter = class {
  name = "SmartRouter";
  #routers = [];
  #routes = [];
  constructor(init) {
    this.#routers = init.routers;
  }
  add(method, path, handler) {
    if (!this.#routes) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    this.#routes.push([
      method,
      path,
      handler
    ]);
  }
  match(method, path) {
    if (!this.#routes) throw new Error("Fatal error");
    const routers = this.#routers;
    const routes = this.#routes;
    const len = routers.length;
    let i = 0;
    let res;
    for (; i < len; i++) {
      const router = routers[i];
      try {
        for (let i2 = 0, len2 = routes.length; i2 < len2; i2++) router.add(...routes[i2]);
        res = router.match(method, path);
      } catch (e) {
        if (e instanceof UnsupportedPathError) continue;
        throw e;
      }
      this.match = router.match.bind(router);
      this.#routers = [router];
      this.#routes = void 0;
      break;
    }
    if (i === len) throw new Error("Fatal error");
    this.name = `SmartRouter + ${this.activeRouter.name}`;
    return res;
  }
  get activeRouter() {
    if (this.#routes || this.#routers.length !== 1) throw new Error("No active router has been determined yet.");
    return this.#routers[0];
  }
};

// node_modules/hono/dist/router/trie-router/node.js
var emptyParams = createNullObject();
var order = 0;
var Node3 = class Node4 {
  #methods = [];
  #children = createNullObject();
  #patterns = [];
  #pattern;
  #params = emptyParams;
  insert(method, path, handler) {
    let curNode = this;
    const parts = splitRoutingPath(path);
    const possibleKeys = /* @__PURE__ */ new Set();
    let i = 0;
    for (const p of parts) {
      const nextP = parts[++i];
      const pattern = getPattern(p, nextP) || (nextP === void 0 && p && p.indexOf("*") === p.length - 1 ? p : null);
      const isParam = Array.isArray(pattern);
      const key = isParam ? pattern[0] : pattern || p;
      const child = curNode.#children[key] ||= new Node4();
      if (pattern && !child.#pattern) {
        child.#pattern = pattern;
        curNode.#patterns.push(child);
      }
      curNode = child;
      if (isParam) possibleKeys.add(pattern[1]);
    }
    curNode.#methods.push({ [method]: {
      handler,
      possibleKeys: [...possibleKeys],
      score: ++order
    } });
  }
  #pushHandlerSets(handlerSets, node, method, nodeParams, params) {
    for (let i = 0, len = node.#methods.length; i < len; i++) {
      const m = node.#methods[i];
      const handlerSet = m[method] || m["ALL"];
      if (handlerSet) {
        handlerSet.params = createNullObject();
        handlerSets.push(handlerSet);
        for (let i2 = 0, len2 = handlerSet.possibleKeys.length; i2 < len2; i2++) {
          const key = handlerSet.possibleKeys[i2];
          handlerSet.params[key] = params?.[key] && !i2 ? params[key] : nodeParams[key] ?? params?.[key];
        }
      }
    }
  }
  search(method, path) {
    const handlerSets = [];
    this.#params = emptyParams;
    let curNodes = [this];
    const parts = splitPath(path);
    const curNodesQueue = [];
    const len = parts.length;
    let partOffsets = null;
    for (let i = 0; i < len; i++) {
      const part = parts[i];
      const isLast = i === len - 1;
      const tempNodes = [];
      for (let j = 0, len2 = curNodes.length; j < len2; j++) {
        const node = curNodes[j];
        const nextNode = node.#children[part];
        if (nextNode) {
          nextNode.#params = node.#params;
          if (isLast) {
            if (nextNode.#children["*"]) this.#pushHandlerSets(handlerSets, nextNode.#children["*"], method, node.#params);
            this.#pushHandlerSets(handlerSets, nextNode, method, node.#params);
          } else tempNodes.push(nextNode);
        }
        for (const child of node.#patterns) {
          const pattern = child.#pattern;
          const params = node.#params === emptyParams ? {} : { ...node.#params };
          if (typeof pattern === "string") {
            if (pattern === "*" || part.startsWith(pattern.slice(0, -1))) {
              this.#pushHandlerSets(handlerSets, child, method, node.#params);
              if (pattern === "*") {
                child.#params = params;
                tempNodes.push(child);
              }
            }
            continue;
          }
          const [, name, matcher] = pattern;
          if (!part && matcher === true) continue;
          if (matcher !== true) {
            if (!partOffsets) {
              partOffsets = [];
              let offset = path[0] === "/" ? 1 : 0;
              for (let p = 0; p < len; p++) {
                partOffsets[p] = offset;
                offset += parts[p].length + 1;
              }
            }
            const restPathString = path.slice(partOffsets[i]);
            const m = matcher.exec(restPathString);
            if (m) {
              if (!Object.hasOwn(params, name)) params[name] = m[0];
              this.#pushHandlerSets(handlerSets, child, method, node.#params, params);
              if (m[0].length === restPathString.length && child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, node.#params, params);
              for (const _ in child.#children) {
                child.#params = params;
                const componentCount = m[0].match(/\//g)?.length ?? 0;
                (curNodesQueue[componentCount] ||= []).push(child);
                break;
              }
              continue;
            }
          }
          if (matcher === true || matcher.test(part)) {
            if (!Object.hasOwn(params, name)) params[name] = part;
            if (isLast) {
              this.#pushHandlerSets(handlerSets, child, method, params, node.#params);
              if (child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, params, node.#params);
            } else {
              child.#params = params;
              tempNodes.push(child);
            }
          }
        }
      }
      const shifted = curNodesQueue.shift();
      curNodes = shifted ? tempNodes.concat(shifted) : tempNodes;
    }
    if (handlerSets[1]) handlerSets.sort((a, b) => {
      return a.score - b.score;
    });
    return [handlerSets.map(({ handler, params }) => [handler, params])];
  }
};

// node_modules/hono/dist/router/trie-router/router.js
var TrieRouter = class {
  name = "TrieRouter";
  #node = new Node3();
  add(method, path, handler) {
    for (const result of checkOptionalParameter(path) || [path]) this.#node.insert(method, result, handler);
  }
  match(method, path) {
    return this.#node.search(method, path);
  }
};

// node_modules/hono/dist/hono.js
var Hono3 = class extends Hono {
  /**
  * Creates an instance of the Hono class.
  *
  * @param options - Optional configuration options for the Hono instance.
  */
  constructor(options = {}) {
    super(options);
    this.router = options.router ?? new SmartRouter({ routers: [new RegExpRouter(), new TrieRouter()] });
  }
};

// node_modules/hono/dist/utils/cookie.js
var validCookieNameRegEx = /^[\w!#$%&'*.^`|~+-]+$/;
var relaxedCookieNameRegEx = /^[!#-:<>-[\]-~]+$/;
var validCookieValueRegEx = /^[ !#-:<-[\]-~]*$/;
var trimCookieWhitespace = (value) => {
  let start = 0;
  let end = value.length;
  while (start < end) {
    const charCode = value.charCodeAt(start);
    if (charCode !== 32 && charCode !== 9) break;
    start++;
  }
  while (end > start) {
    const charCode = value.charCodeAt(end - 1);
    if (charCode !== 32 && charCode !== 9) break;
    end--;
  }
  return start === 0 && end === value.length ? value : value.slice(start, end);
};
var parse = (cookie, name) => {
  if (name && cookie.indexOf(name) === -1) return {};
  const pairs = cookie.split(";");
  const parsedCookie = /* @__PURE__ */ Object.create(null);
  for (const pairStr of pairs) {
    const valueStartPos = pairStr.indexOf("=");
    if (valueStartPos === -1) continue;
    const cookieName = trimCookieWhitespace(pairStr.substring(0, valueStartPos));
    if (name && name !== cookieName || !relaxedCookieNameRegEx.test(cookieName) || cookieName in parsedCookie) continue;
    let cookieValue = trimCookieWhitespace(pairStr.substring(valueStartPos + 1));
    if (cookieValue.length >= 2 && cookieValue.startsWith('"') && cookieValue.endsWith('"')) cookieValue = cookieValue.slice(1, -1);
    if (validCookieValueRegEx.test(cookieValue)) {
      parsedCookie[cookieName] = tryDecodeURIComponent(cookieValue);
      if (name) break;
    }
  }
  return parsedCookie;
};
var _serialize = (name, value, opt = {}) => {
  if (!validCookieNameRegEx.test(name)) throw new Error("Invalid cookie name");
  let cookie = `${name}=${value}`;
  if (/^__secure-/i.test(name) && !opt.secure) throw new Error("__Secure- Cookie must have Secure attributes");
  if (/^__host-/i.test(name)) {
    if (!opt.secure) throw new Error("__Host- Cookie must have Secure attributes");
    if (opt.path !== "/") throw new Error('__Host- Cookie must have Path attributes with "/"');
    if (opt.domain) throw new Error("__Host- Cookie must not have Domain attributes");
  }
  for (const key of [
    "domain",
    "path",
    "sameSite",
    "priority"
  ]) if (opt[key] && /[;\r\n]/.test(opt[key])) throw new Error(`${key} must not contain ";", "\\r", or "\\n"`);
  if (opt && typeof opt.maxAge === "number" && opt.maxAge >= 0) {
    if (opt.maxAge > 3456e4) throw new Error("Cookies Max-Age SHOULD NOT be greater than 400 days (34560000 seconds) in duration.");
    cookie += `; Max-Age=${opt.maxAge | 0}`;
  }
  if (opt.domain && opt.prefix !== "host") cookie += `; Domain=${opt.domain}`;
  if (opt.path) cookie += `; Path=${opt.path}`;
  if (opt.expires) {
    if (opt.expires.getTime() - Date.now() > 3456e7) throw new Error("Cookies Expires SHOULD NOT be greater than 400 days (34560000 seconds) in the future.");
    cookie += `; Expires=${opt.expires.toUTCString()}`;
  }
  if (opt.httpOnly) cookie += "; HttpOnly";
  if (opt.secure) cookie += "; Secure";
  if (opt.sameSite) cookie += `; SameSite=${opt.sameSite.charAt(0).toUpperCase() + opt.sameSite.slice(1)}`;
  if (opt.priority) cookie += `; Priority=${opt.priority.charAt(0).toUpperCase() + opt.priority.slice(1)}`;
  if (opt.partitioned) {
    if (!opt.secure) throw new Error("Partitioned Cookie must have Secure attributes");
    cookie += "; Partitioned";
  }
  return cookie;
};
var serialize = (name, value, opt) => {
  value = encodeURIComponent(value);
  return _serialize(name, value, opt);
};

// node_modules/hono/dist/helper/cookie/index.js
var getCookie = (c, key, prefix) => {
  const cookie = c.req.raw.headers.get("Cookie");
  if (typeof key === "string") {
    if (!cookie) return;
    let finalKey = key;
    if (prefix === "secure") finalKey = "__Secure-" + key;
    else if (prefix === "host") finalKey = "__Host-" + key;
    return parse(cookie, finalKey)[finalKey];
  }
  if (!cookie) return {};
  return parse(cookie);
};
var generateCookie = (name, value, opt) => {
  let cookie;
  if (opt?.prefix === "secure") cookie = serialize("__Secure-" + name, value, {
    path: "/",
    ...opt,
    secure: true
  });
  else if (opt?.prefix === "host") cookie = serialize("__Host-" + name, value, {
    ...opt,
    path: "/",
    secure: true,
    domain: void 0
  });
  else cookie = serialize(name, value, {
    path: "/",
    ...opt
  });
  return cookie;
};
var setCookie = (c, name, value, opt) => {
  const cookie = generateCookie(name, value, opt);
  c.header("Set-Cookie", cookie, { append: true });
};
var deleteCookie = (c, name, opt) => {
  const deletedCookie = getCookie(c, name, opt?.prefix);
  setCookie(c, name, "", {
    ...opt,
    maxAge: 0
  });
  return deletedCookie;
};

// src/seed.js
var SEED = [
  `DELETE FROM sessions`,
  `DELETE FROM users`,
  `DELETE FROM groups`,
  `DELETE FROM members`,
  `DELETE FROM animals`,
  `DELETE FROM qasai`,
  `DELETE FROM slots`,
  `DELETE FROM meat`,
  `DELETE FROM meat_collection`,
  `DELETE FROM charity`,
  `DELETE FROM payments`,
  `DELETE FROM costs`,
  `DELETE FROM expenses`,
  `DELETE FROM donations`,
  `DELETE FROM madrasa`,
  `DELETE FROM madrasa_donors`,
  `DELETE FROM idempotency_keys`,
  `DELETE FROM settings`,
  // Users (demo logins; password hashes are SHA-256 of the demo passwords)
  `INSERT INTO users (id, username, password_hash, role, display_name, member_id) VALUES (1, 'organiser', 'cc4fb29c2f7ed83376ca8e748b9b78a2a3569fa6b203c66e2c4f42004562db4c', 'organiser', 'Qurbani Organiser', NULL)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, member_id) VALUES (2, 'manager', '866485796cfa8d7c0cf7111640205b83076433547577511d81f8030ae99ecea5', 'manager', 'Group Manager', NULL)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, member_id) VALUES (3, 'member', '5600376e863d2f57a053518f324ad3840b0bc2348b573af281a7b7cbe7a228c6', 'member', 'Ahmed Iqbal', 1)`,
  // Groups: 4 animals, 22 shares, total dues 983,000
  `INSERT INTO groups (id, name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (1, 'Al-Rehman Family Cow', 'Cow', 7, 45000, 315000, 'Full', 'Family group', '2027-06-17', '2026-11-24')`,
  `INSERT INTO groups (id, name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (2, 'Green Town Neighbours', 'Cow', 7, 44000, 308000, 'Full', 'Neighbourhood group', '2027-06-17', '2026-11-24')`,
  `INSERT INTO groups (id, name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (3, 'Iqbal Street Collective', 'Cow', 7, 46000, 322000, 'Distributed', 'Meat distribution completed', '2027-06-17', '2026-11-24')`,
  `INSERT INTO groups (id, name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (4, 'Individual Goat', 'Goat', 1, 38000, 38000, 'Full', 'One complete animal', '2027-06-18', '2026-11-24')`,
  // Members: 13 — paid sums to 874,000; dues outstanding 109,000 (g1 65,000 + g2 44,000)
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (1, 1, 'Ahmed Iqbal', '03001234567', '3520212345671', 1, 45000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (2, 1, 'Usman Ali', '03011234567', '3520223456782', 2, 45000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (3, 1, 'Bilal Ahmed', '03021234567', '3520234567893', 1, 25000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (4, 1, 'Hamza Khan', '03031234567', '3520245678904', 1, 45000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (5, 1, 'Saad Raza', '03041234567', '3520256789015', 2, 90000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (6, 2, 'Ali Hassan', '03051234567', '3520267890126', 2, 88000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (7, 2, 'Fahad Malik', '03061234567', '3520278901237', 1, 44000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (8, 2, 'Danish Shah', '03071234567', '3520289012348', 2, 44000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (9, 2, 'Zain Abbas', '03081234567', '3520290123459', 2, 88000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (10, 3, 'Umar Farooq', '03091234567', '3520201234561', 2, 92000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (11, 3, 'Tariq Mehmood', '03101234567', '3520211234562', 2, 92000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (12, 3, 'Nadeem Akhtar', '03111234567', '3520221234563', 3, 138000, '2026-11-24')`,
  `INSERT INTO members (id, group_id, name, phone, cnic, shares, paid, created_at) VALUES (13, 4, 'Haji Abdul Rehman', '03121234567', '3520231234564', 1, 38000, '2026-11-24')`,
  // Payments: 13 rows, one per member, total 874,000
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (1, 1, 1, 45000, 'Cash', '2026-11-10', 'Full share', 'R-001')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (2, 2, 1, 45000, 'JazzCash', '2026-11-11', 'Part payment \u2014 1 of 2 shares', 'R-002')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (3, 3, 1, 25000, 'Cash', '2026-11-12', 'Part payment', 'R-003')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (4, 4, 1, 45000, 'Bank transfer', '2026-11-12', 'Full share', 'R-004')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (5, 5, 1, 90000, 'Cash', '2026-11-13', 'Full \u2014 2 shares', 'R-005')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (6, 6, 2, 88000, 'Cash', '2026-11-13', 'Full \u2014 2 shares', 'R-006')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (7, 7, 2, 44000, 'JazzCash', '2026-11-14', 'Full share', 'R-007')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (8, 8, 2, 44000, 'Cash', '2026-11-14', 'Part payment \u2014 1 of 2 shares', 'R-008')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (9, 9, 2, 88000, 'Bank transfer', '2026-11-15', 'Full \u2014 2 shares', 'R-009')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (10, 10, 3, 92000, 'Cash', '2026-11-15', 'Full \u2014 2 shares', 'R-010')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (11, 11, 3, 92000, 'JazzCash', '2026-11-16', 'Full \u2014 2 shares', 'R-011')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (12, 12, 3, 138000, 'Cash', '2026-11-16', 'Full \u2014 3 shares', 'R-012')`,
  `INSERT INTO payments (id, member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (13, 13, 4, 38000, 'Cash', '2026-11-17', 'Full \u2014 goat', 'R-013')`,
  // Animals: purchase 905,000; transport 13,000; feed 15,000
  `INSERT INTO animals (id, group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (1, 1, 'Multan Mandi', 'Ch. Barkat Ali', 290000, 420, 'Sahiwal', '2.5 years', 1, 5000, 5000, 'Healthy, vet checked')`,
  `INSERT INTO animals (id, group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (2, 2, 'Multan Mandi', 'Malik Ashfaq', 285000, 400, 'Cholistani', '3 years', 1, 4000, 5000, 'Healthy, vet checked')`,
  `INSERT INTO animals (id, group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (3, 3, 'Multan Mandi', 'Haji Kareem', 295000, 450, 'Sahiwal', '3 years', 1, 4000, 5000, 'Healthy, vet checked \u2014 slaughtered')`,
  `INSERT INTO animals (id, group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (4, 4, 'Multan Mandi', 'Sardar Nawaz', 35000, 45, 'Beetal', '1 year', 1, 0, 0, 'Healthy, vet checked')`,
  // Qasai: 2 — Ramzan (g1+g3, 15,000/cow = 30,000), Bashir (g2 cow 12,000 + goat 8,000 = 20,000)
  `INSERT INTO qasai (id, name, phone, rate_cow, rate_goat, skill_note, past_jobs) VALUES (1, 'Ustad Ramzan', '03011223344', 15000, 8000, '25 years \u2014 cows, clean cuts', 340)`,
  `INSERT INTO qasai (id, name, phone, rate_cow, rate_goat, skill_note, past_jobs) VALUES (2, 'Ustad Bashir', '03022334455', 12000, 8000, '18 years \u2014 cows and goats', 210)`,
  // Costs: total 983,000, all unpaid (payable) in the demo
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (1, 1, 'Animal purchase', 290000, 0, 'Cow \u2014 Ch. Barkat Ali')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (2, 1, 'Qasai fee', 15000, 0, 'Ustad Ramzan')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (3, 1, 'Transport', 5000, 0, 'Mandi to home')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (4, 1, 'Feed', 5000, 0, 'Feed until Eid')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (5, 2, 'Animal purchase', 285000, 0, 'Cow \u2014 Malik Ashfaq')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (6, 2, 'Qasai fee', 12000, 0, 'Ustad Bashir')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (7, 2, 'Transport', 4000, 0, 'Mandi to home')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (8, 2, 'Feed', 5000, 0, 'Feed until Eid')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (9, 3, 'Animal purchase', 295000, 0, 'Cow \u2014 Haji Kareem')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (10, 3, 'Qasai fee', 15000, 0, 'Ustad Ramzan')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (11, 3, 'Transport', 4000, 0, 'Mandi to home')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (12, 3, 'Feed', 5000, 0, 'Feed until Eid')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (13, 4, 'Animal purchase', 35000, 0, 'Goat \u2014 Sardar Nawaz')`,
  `INSERT INTO costs (id, group_id, category, amount, paid, note) VALUES (14, 4, 'Qasai fee', 8000, 0, 'Ustad Bashir')`,
  // Slaughter slots: Day 1 = 2027-06-17, Day 2 = 2027-06-18
  `INSERT INTO slots (id, group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (1, 1, 1, '2027-06-17', 'Day 1', '07:00', 'Al-Rehman house, Multan', 'Scheduled')`,
  `INSERT INTO slots (id, group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (2, 2, 2, '2027-06-17', 'Day 1', '09:30', 'Green Town ground, Multan', 'Scheduled')`,
  `INSERT INTO slots (id, group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (3, 3, 1, '2027-06-17', 'Day 1', '11:00', 'Iqbal Street, Multan', 'Done')`,
  `INSERT INTO slots (id, group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (4, 4, 2, '2027-06-18', 'Day 2', '07:00', 'Haji Abdul Rehman house, Multan', 'Scheduled')`,
  // Meat: g3 — total 168 kg; members 147 kg (21 kg/share); charity 21 kg
  `INSERT INTO meat (id, group_id, total_weight_kg, member_kg, charity_kg, note) VALUES (1, 3, 168, 147, 21, 'Weighed after slaughter, 21 kg per share')`,
  // Meat collection: g3 members collected + signed off
  `INSERT INTO meat_collection (id, group_id, member_id, weight_kg, collected, receiver_name, signed_off, collected_date) VALUES (1, 3, 10, 42, 1, 'Umar Farooq', 1, '2027-06-17')`,
  `INSERT INTO meat_collection (id, group_id, member_id, weight_kg, collected, receiver_name, signed_off, collected_date) VALUES (2, 3, 11, 42, 1, 'Tariq Mehmood', 1, '2027-06-17')`,
  `INSERT INTO meat_collection (id, group_id, member_id, weight_kg, collected, receiver_name, signed_off, collected_date) VALUES (3, 3, 12, 63, 1, 'Nadeem Akhtar', 1, '2027-06-17')`,
  // Charity (third-share): 21 kg to 3 recipients
  `INSERT INTO charity (id, group_id, recipient, weight_kg, kind, dist_date, note) VALUES (1, 3, 'Fatima Bibi (widow, Iqbal Street)', 7, 'Family', '2027-06-17', 'Delivered at home')`,
  `INSERT INTO charity (id, group_id, recipient, weight_kg, kind, dist_date, note) VALUES (2, 3, 'Rashid family (Iqbal Street)', 7, 'Family', '2027-06-17', 'Delivered at home')`,
  `INSERT INTO charity (id, group_id, recipient, weight_kg, kind, dist_date, note) VALUES (3, 3, 'Madrasa Jamia Ashrafia kitchen', 7, 'Madrasa', '2027-06-17', 'Given to the madrasa kitchen')`,
  // Donations (charity ledger): 36,000
  `INSERT INTO donations (id, donor_name, phone, amount, method, donation_date, purpose, note) VALUES (1, 'Haji Abdul Rehman', '03121234567', 15000, 'Cash', '2026-11-18', 'Charity meat for the poor', 'For third-share distribution')`,
  `INSERT INTO donations (id, donor_name, phone, amount, method, donation_date, purpose, note) VALUES (2, 'Anonymous', '', 12000, 'JazzCash', '2026-11-19', 'Charity meat for the poor', '')`,
  `INSERT INTO donations (id, donor_name, phone, amount, method, donation_date, purpose, note) VALUES (3, 'Ahmed Raza', '03051234567', 9000, 'Cash', '2026-11-20', 'Madrasa kitchen meat', 'For Jamia Ashrafia kitchen')`,
  // Madrasa collective (own account): Jamia Ashrafia — 12 donors x 25,000 = 300,000; 2 pooled cows
  `INSERT INTO madrasa (id, name, contact, animals_pooled, meat_kitchen_kg, meat_poor_kg, note) VALUES (1, 'Madrasa Jamia Ashrafia', '0300-9876543', 2, 90, 60, 'Collective qurbani \u2014 2 cows pooled across 12 donors')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (1, 1, 'Haji Muhammad Aslam', '03011111111', 25000, 'M-001', '2026-11-10')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (2, 1, 'Ch. Muhammad Rafiq', '03022222222', 25000, 'M-002', '2026-11-10')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (3, 1, 'Malik Abdul Sattar', '03033333333', 25000, 'M-003', '2026-11-11')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (4, 1, 'Haji Muhammad Yousuf', '03044444444', 25000, 'M-004', '2026-11-11')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (5, 1, 'Seth Muhammad Iqbal', '03055555555', 25000, 'M-005', '2026-11-12')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (6, 1, 'Mian Muhammad Akram', '03066666666', 25000, 'M-006', '2026-11-12')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (7, 1, 'Haji Abdul Ghaffar', '03077777777', 25000, 'M-007', '2026-11-13')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (8, 1, 'Ch. Ghulam Rasool', '03088888888', 25000, 'M-008', '2026-11-13')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (9, 1, 'Muhammad Sharif', '03099999999', 25000, 'M-009', '2026-11-14')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (10, 1, 'Haji Muhammad Boota', '03100000000', 25000, 'M-010', '2026-11-14')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (11, 1, 'Malik Muhammad Nawaz', '03111111111', 25000, 'M-011', '2026-11-15')`,
  `INSERT INTO madrasa_donors (id, madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (12, 1, 'Ch. Muhammad Hanif', '03122222222', 25000, 'M-012', '2026-11-15')`,
  // Settings
  `INSERT INTO settings (key, value) VALUES ('organiser_name', 'Qurbani Organiser')`,
  `INSERT INTO settings (key, value) VALUES ('organiser_phone', '0300-1234567')`,
  `INSERT INTO settings (key, value) VALUES ('season', 'Eid-ul-Adha 2027')`,
  `INSERT INTO settings (key, value) VALUES ('cow_shares', '7')`,
  `INSERT INTO settings (key, value) VALUES ('goat_shares', '1')`,
  `INSERT INTO settings (key, value) VALUES ('camel_shares', '7')`,
  `INSERT INTO settings (key, value) VALUES ('member_share_ratio', '2/3')`,
  `INSERT INTO settings (key, value) VALUES ('charity_share_ratio', '1/3')`,
  `INSERT INTO settings (key, value) VALUES ('default_qasai_rate_cow', '15000')`,
  `INSERT INTO settings (key, value) VALUES ('default_qasai_rate_goat', '8000')`,
  `INSERT INTO settings (key, value) VALUES ('payment_methods', 'Cash, Bank transfer, JazzCash')`,
  `INSERT INTO settings (key, value) VALUES ('groq_api_key', '')`,
  `INSERT INTO settings (key, value) VALUES ('groq_model', 'openai/gpt-oss-120b')`
];

// src/index.js
var app = new Hono3();
var SESSION_COOKIE = "session";
var SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
var GROQ_API = "https://api.groq.com/openai/v1/chat/completions";
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}
function money(n) {
  return "Rs " + Number(n || 0).toLocaleString("en-PK");
}
function todayISO() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
function waNumber(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("92") && digits.length >= 12) return digits;
  if (digits.startsWith("0")) return "92" + digits.slice(1);
  return digits;
}
function waLink(phone, text) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}
function waBtn(phone, text, label) {
  const link = waLink(phone, text);
  return link ? `<a class="btn-small wa" href="${link}" target="_blank" rel="noopener">${esc(label)}</a>` : "";
}
async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function normCnic(raw2) {
  const digits = String(raw2 || "").replace(/\D/g, "");
  return digits.length === 13 ? digits : null;
}
function fmtCnic(digits) {
  const d = String(digits || "");
  return d.length === 13 ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}` : d;
}
function payStatus(shares, rate, paid) {
  const due = shares * rate - paid;
  if (due <= 0) return "Paid";
  if (paid > 0) return "Partial";
  return "Pending";
}
var MODULES = [
  { slug: "dashboard", label: "Dashboard", path: "/dashboard", roles: ["organiser", "manager", "member"] },
  { slug: "groups", label: "Groups", path: "/groups", roles: ["organiser", "manager", "member"] },
  { slug: "members", label: "Members", path: "/members", roles: ["organiser", "manager", "member"] },
  { slug: "animals", label: "Animals", path: "/animals", roles: ["organiser", "manager"] },
  { slug: "qasai", label: "Qasai", path: "/qasai", roles: ["organiser", "manager"] },
  { slug: "slaughter", label: "Slaughter", path: "/slaughter", roles: ["organiser", "manager"] },
  { slug: "meat", label: "Meat Distribution", path: "/meat", roles: ["organiser", "manager", "member"] },
  { slug: "money", label: "Money & P&L", path: "/money", roles: ["organiser", "manager"] },
  { slug: "donations", label: "Donations", path: "/donations", roles: ["organiser", "manager"] },
  { slug: "madaris", label: "Madaris", path: "/madaris", roles: ["organiser", "manager"] },
  { slug: "reminders", label: "Reminders", path: "/reminders", roles: ["organiser", "manager", "member"] },
  { slug: "reports", label: "Reports & Exports", path: "/reports", roles: ["organiser", "manager"] },
  { slug: "settings", label: "Settings", path: "/settings", roles: ["organiser"] },
  { slug: "roles", label: "Roles", path: "/roles", roles: ["organiser"] }
];
function layout(user, active, title, body) {
  const links = MODULES.filter((m) => m.roles.includes(user.role)).map((m) => `<a href="${m.path}" class="${m.slug === active ? "active" : ""}">${m.label}</a>`).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - Qurbani Hissa Manager</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,system-ui,-apple-system,Arial,sans-serif;background:#faf6ef;color:#2b2b26}
a{color:#1b5e3b}.wrap{display:flex;min-height:100vh}
.sidebar{width:230px;background:#fffdf8;border-right:1px solid #e3dcc9;padding:18px 12px;flex-shrink:0}
.sidebar h1{font-size:17px;color:#1b5e3b;margin:4px 8px 4px}.sidebar .sub{font-size:11px;color:#8a8371;margin:0 8px 16px}
.sidebar a{display:block;padding:9px 10px;border-radius:6px;color:#4a463c;text-decoration:none;font-size:14px;margin:1px 0}
.sidebar a:hover{background:#f0e9d8}.sidebar a.active{background:#1b5e3b;color:#fff;font-weight:600}
.sidebar .who{margin-top:18px;padding:10px 8px;border-top:1px solid #e3dcc9;font-size:12px;color:#8a8371}
.sidebar .who b{color:#2b2b26}
.main{flex:1;padding:22px 26px;min-width:0}
h2{margin:0 0 14px;font-size:21px;color:#1b5e3b}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:18px}
.card{background:#fffdf8;border:1px solid #e3dcc9;border-radius:10px;padding:16px;box-shadow:0 2px 8px rgba(60,50,20,.08)}
.card .k{font-size:12px;color:#8a8371;text-transform:uppercase;letter-spacing:.5px}
.card .v{font-size:22px;font-weight:700;color:#2b2b26;margin-top:4px}
.card .v.green{color:#1b5e3b}.card .v.red{color:#b3261e}
table{width:100%;border-collapse:collapse;background:#fffdf8;border-radius:8px;overflow:hidden;font-size:14px}
th{text-align:left;padding:10px 12px;background:#eef3ec;color:#1b5e3b;font-size:12px;text-transform:uppercase;letter-spacing:.5px}
td{padding:9px 12px;border-top:1px solid #ece5d3;vertical-align:top}
tr:hover td{background:#f6f1e4}
.badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600}
.b-Forming{background:#eef3ec;color:#1b5e3b}.b-Full{background:#1b5e3b;color:#fff}
.b-Slaughtered{background:#fdf0d5;color:#8a5a00}.b-Distributed{background:#d5ead9;color:#1b5e3b}
.b-Closed{background:#e8e2d2;color:#6b6555}.b-Cancelled{background:#f3d9d7;color:#b3261e;text-decoration:line-through}
.b-Paid{background:#d5ead9;color:#1b5e3b}.b-Partial{background:#fdf0d5;color:#8a5a00}.b-Pending{background:#f3d9d7;color:#b3261e}
.b-Scheduled{background:#eef3ec;color:#1b5e3b}.b-Done{background:#d5ead9;color:#1b5e3b}.b-Inprogress{background:#fdf0d5;color:#8a5a00}
.red{color:#b3261e;font-weight:600}.green{color:#1b5e3b;font-weight:600}
input,select,textarea{background:#fffdf8;border:1px solid #cfc7ae;color:#2b2b26;border-radius:6px;padding:8px 10px;font-size:14px}
button{background:#1b5e3b;color:#fff;border:0;border-radius:6px;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer}
button:hover{background:#247a4d}
.search{margin-bottom:12px;width:280px;max-width:100%}
.form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:14px}
.form-grid label{display:block;font-size:12px;color:#8a8371;margin-bottom:4px}
.form-grid input,.form-grid select{width:100%}
.panel{background:#fffdf8;border:1px solid #e3dcc9;border-radius:10px;padding:18px;margin-bottom:18px;box-shadow:0 2px 8px rgba(60,50,20,.06)}
.empty{padding:22px;text-align:center;color:#8a8371;font-size:14px}
.status-select{border:1px solid #1b5e3b;background:#eef3ec;font-weight:600;cursor:pointer}
.print-header{display:none}
.panel h3{margin:0 0 10px;font-size:15px;color:#1b5e3b}
.bar{height:10px;background:#e8e2d2;border-radius:5px;overflow:hidden}
.bar > div{height:100%;background:#1b5e3b}
footer{margin-top:28px;padding-top:12px;border-top:1px solid #e3dcc9;color:#8a8371;font-size:12px}
.alert{background:#fdf0d5;border:1px solid #d9a441;border-radius:8px;padding:12px 14px;margin-bottom:16px;font-size:14px}
.alert.red{background:#fbe9e7;border-color:#b3261e}
.alert.green{background:#e6f2e8;border-color:#1b5e3b}
.btn-small{display:inline-block;background:#fffdf8;color:#2b2b26;border:1px solid #cfc7ae;border-radius:6px;padding:4px 10px;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;margin:1px 2px;white-space:nowrap}
.btn-small:hover{background:#f0e9d8}
.btn-small.wa{background:#d5ead9;border-color:#1b5e3b;color:#1b5e3b}
.btn-small.wa:hover{background:#c2e0c9}
.btn-small.danger{background:#fbe9e7;border-color:#b3261e;color:#b3261e}
.btn-small.danger:hover{background:#f6d5d2}
.btn-small.green{background:#1b5e3b;border-color:#1b5e3b;color:#fff}
.btn-small.green:hover{background:#247a4d}
.inline-form{display:inline}
.topbar{display:none}.overlay{display:none}
#chat-widget{position:fixed;right:16px;bottom:16px;z-index:200}
#chat-widget .chat-btn{background:#1b5e3b;color:#fff;border:0;border-radius:24px;padding:11px 18px;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25)}
#chat-widget .chat-panel{display:none;position:fixed;right:16px;bottom:76px;width:340px;max-width:calc(100vw - 32px);height:420px;max-height:70vh;background:#fffdf8;border:1px solid #cfc7ae;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.25);flex-direction:column;overflow:hidden}
#chat-widget.open .chat-panel{display:flex}
#chat-widget .chat-head{background:#1b5e3b;padding:12px 14px;font-weight:700;color:#fff;font-size:14px;display:flex;justify-content:space-between;align-items:center}
#chat-widget .chat-head button{background:none;border:0;color:#fff;font-size:18px;cursor:pointer;padding:0 4px}
#chat-widget .chat-log{flex:1;overflow-y:auto;padding:12px;font-size:14px;line-height:1.5;color:#2b2b26}
#chat-widget .chat-log .msg{margin-bottom:10px;padding:8px 10px;border-radius:8px;white-space:pre-wrap}
#chat-widget .chat-log .msg.me{background:#eef3ec;margin-left:32px}
#chat-widget .chat-log .msg.bot{background:#fff;border:1px solid #e3dcc9}
#chat-widget .chat-log .msg.sys{color:#8a8371;font-size:13px}
#chat-widget .chat-form{display:flex;gap:8px;padding:10px;border-top:1px solid #e3dcc9}
#chat-widget .chat-form input{flex:1}
#chat-widget .chat-form button{padding:8px 14px}
@media print{
  body{background:#fff;color:#111}
  .topbar,.sidebar,.overlay,footer,.search,button,a,.no-print,.menu-btn,#chat-widget{display:none!important}
  .wrap{display:block}.main{padding:0}
  .panel,.card{border:1px solid #ccc;box-shadow:none;color:#111}
  .card .v{color:#111}
  .print-header{display:block;font-size:14px;margin-bottom:12px;color:#111}
  table{font-size:12px}
}
@media(max-width:760px){.topbar{display:flex;align-items:center;gap:10px;background:#fffdf8;border-bottom:1px solid #e3dcc9;padding:10px 14px;position:sticky;top:0;z-index:50}.topbar .menu-btn{background:none;border:0;color:#1b5e3b;font-size:24px;cursor:pointer;padding:2px 8px;line-height:1}.topbar .brand{font-size:16px;font-weight:700;color:#1b5e3b}.sidebar{position:fixed;top:0;left:0;height:100vh;height:100dvh;z-index:100;transform:translateX(-105%);transition:transform .25s ease;overflow-y:auto;width:260px;box-shadow:4px 0 24px rgba(0,0,0,.2)}.sidebar.open{transform:translateX(0)}.overlay.show{display:block;position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:90}.main{padding:16px}table{display:block;overflow-x:auto;white-space:nowrap}.cards{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}
</style></head><body>
<div class="print-header"><b>Qurbani Hissa Manager</b> \xB7 Qurbani report \xB7 <span class="print-date"></span></div>
<div class="topbar"><button class="menu-btn" aria-label="Menu" onclick="document.querySelector('.sidebar').classList.toggle('open');document.querySelector('.overlay').classList.toggle('show')">\u2630</button><span class="brand">Qurbani Hissa Manager</span></div>
<div class="overlay" onclick="document.querySelector('.sidebar').classList.remove('open');this.classList.remove('show')"></div>
<div class="wrap">
<nav class="sidebar"><h1>Qurbani Hissa Manager</h1><p class="sub">Saat hissay, ek hisaab</p>${links}
<div class="who">Signed in as<br><b>${esc(user.display_name)}</b> (${esc(user.role)})<br>
<a href="/logout" style="margin-top:8px;color:#1b5e3b">Log out</a></div></nav>
<main class="main"><h2>${esc(title)}</h2>${body}
<footer>Qurbani ka hisaab, sab ke saamne.</footer></main></div>
<div id="chat-widget">
  <div class="chat-panel"><div class="chat-head"><span>Qurbani Chat</span><button type="button" onclick="document.getElementById('chat-widget').classList.remove('open')">\xD7</button></div>
  <div class="chat-log" id="chat-log"><div class="msg sys">Ask about groups, members, payments or meat \u2014 I answer from the live data.</div></div>
  <div class="chat-form"><input id="chat-input" placeholder="Ask something\u2026" maxlength="1000"><button type="button" id="chat-send">Send</button></div></div>
  <button type="button" class="chat-btn" onclick="document.getElementById('chat-widget').classList.toggle('open')">Qurbani Chat</button>
</div>
<script>
// Double-submit protection (client side): disable the submit button on every
// form as soon as it is submitted and show "Saving...". The server also
// enforces a single-use token per form (idempotency_keys), so even a fast
// double-click can never create a duplicate row.
document.querySelectorAll('form').forEach(function(f){
  f.addEventListener('submit',function(){
    f.querySelectorAll('button[type="submit"],input[type="submit"]').forEach(function(b){
      b.disabled=true; if(b.tagName==='BUTTON') b.textContent='Saving...';
    });
  });
});
document.querySelectorAll('.print-date').forEach(function(el){el.textContent=new Date().toLocaleDateString('en-GB');});
document.querySelectorAll('.sidebar a').forEach(function(a){a.addEventListener('click',function(){document.querySelector('.sidebar').classList.remove('open');var o=document.querySelector('.overlay');if(o)o.classList.remove('show');});});
document.querySelectorAll('input[data-search]').forEach(function(inp){
  inp.addEventListener('input',function(){
    var q=inp.value.toLowerCase();
    document.querySelectorAll(inp.getAttribute('data-search')+' tbody tr').forEach(function(r){
      r.style.display=r.textContent.toLowerCase().includes(q)?'':'none';
    });
  });
});
function copyText(btn, text){
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){btn.textContent='Copied!';setTimeout(function(){btn.textContent='Copy';},1500);});
  }
}
// Qurbani chatbot (Groq): answers from the live D1 data, scoped to the
// signed-in user's role. With no Groq key the server says so.
(function(){
  var input=document.getElementById('chat-input'), log=document.getElementById('chat-log');
  if(!input||!log) return;
  function addMsg(cls,text){var d=document.createElement('div');d.className='msg '+cls;d.textContent=text;log.appendChild(d);log.scrollTop=log.scrollHeight;}
  async function send(){
    var q=input.value.trim(); if(!q) return; input.value='';
    addMsg('me',q); var thinking=document.createElement('div');thinking.className='msg sys';thinking.textContent='Thinking\u2026';log.appendChild(thinking);log.scrollTop=log.scrollHeight;
    try{
      var res=await fetch('/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:q})});
      var data=await res.json();
      log.removeChild(thinking);
      addMsg('bot', data.reply || 'Sorry, no reply.');
      if(data.connected===false){ addMsg('sys','Chatbot not connected yet \u2014 ask the organiser to add the Groq API key in Settings.'); }
    }catch(e){ log.removeChild(thinking); addMsg('bot','Sorry, the chatbot is having trouble right now.'); }
  }
  document.getElementById('chat-send').addEventListener('click',send);
  input.addEventListener('keydown',function(e){if(e.key==='Enter')send();});
})();
<\/script></body></html>`;
}
function loginPage(error) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in - Qurbani Hissa Manager</title>
<style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#faf6ef;color:#2b2b26;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#fffdf8;border:1px solid #e3dcc9;border-radius:10px;padding:32px 30px;width:360px;max-width:92vw}
h1{color:#1b5e3b;font-size:20px;margin:0 0 4px}p{color:#8a8371;font-size:13px;margin:0 0 20px}
label{display:block;font-size:12px;color:#8a8371;margin:12px 0 4px}
input{width:100%;background:#fffdf8;border:1px solid #cfc7ae;color:#2b2b26;border-radius:6px;padding:10px;font-size:15px;box-sizing:border-box}
button{width:100%;margin-top:20px;background:#1b5e3b;color:#fff;border:0;border-radius:6px;padding:11px;font-size:15px;font-weight:700;cursor:pointer}
.err{background:#fbe9e7;border:1px solid #b3261e;color:#b3261e;border-radius:6px;padding:10px;font-size:14px;margin-bottom:6px}
.demo{margin-top:18px;font-size:12px;color:#8a8371;border-top:1px solid #e3dcc9;padding-top:12px;line-height:1.7}
footer{margin-top:18px;color:#8a8371;font-size:12px;text-align:center}
</style></head><body><div class="box"><h1>Qurbani Hissa Manager</h1>
<p>Sign in to the qurbani system.</p>
${error ? `<div class="err">${esc(error)}</div>` : ""}
<form method="POST" action="/login">
<label for="username">Username</label><input id="username" name="username" required autocomplete="username">
<label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">
<button type="submit">Sign in</button></form>
<div class="demo">Demo accounts<br>organiser / qurbani123 (full access)<br>manager / manager123 (no Settings/Roles)<br>member / member123 (Ahmed Iqbal \u2014 own share only)</div>
<footer>Qurbani ka hisaab, sab ke saamne.</footer></div></body></html>`;
}
async function currentUser(c) {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const row = await c.env.DB.prepare(
    "SELECT u.id, u.username, u.role, u.display_name, u.member_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?"
  ).bind(token, Date.now()).first();
  return row || null;
}
app.use(async (c, next) => {
  const path = c.req.path;
  if (path === "/" || path === "/login" || path === "/logout") {
    await next();
    return;
  }
  const user = await currentUser(c);
  if (!user) return c.redirect("/login", 302);
  c.set("user", user);
  await next();
});
function requireRole(...roles) {
  return async (c, next) => {
    const user = c.get("user");
    if (!user || !roles.includes(user.role)) {
      return c.html(layout(
        user || { display_name: "Guest", role: "none" },
        "",
        "Not allowed",
        '<div class="alert">You do not have access to this section.</div>'
      ), 403);
    }
    await next();
  };
}
async function dbAll(c, sql, ...params) {
  const r = await c.env.DB.prepare(sql).bind(...params).all();
  return r.results || [];
}
async function dbFirst(c, sql, ...params) {
  return c.env.DB.prepare(sql).bind(...params).first();
}
async function dbRun(c, sql, ...params) {
  return c.env.DB.prepare(sql).bind(...params).run();
}
async function getSetting(c, key, fallback) {
  const row = await dbFirst(c, "SELECT value FROM settings WHERE key = ?", key);
  return row ? row.value : fallback;
}
async function getSettings(c, keys) {
  const rows = await dbAll(c, `SELECT key, value FROM settings WHERE key IN (${keys.map(() => "?").join(",")})`, ...keys);
  const out = {};
  for (const k of keys) out[k] = "";
  for (const r of rows) out[r.key] = r.value;
  return out;
}
async function idemToken(c, action) {
  await dbRun(c, "DELETE FROM idempotency_keys WHERE created_at < ?", Date.now() - 864e5);
  const key = randomToken();
  await dbRun(c, "INSERT INTO idempotency_keys (key, action, created_at, used_at) VALUES (?, ?, ?, 0)", key, action, Date.now());
  return key;
}
async function consumeIdem(c, key, action) {
  if (!key) return { ok: false, reason: "missing" };
  const r = await dbRun(c, "UPDATE idempotency_keys SET used_at = ? WHERE key = ? AND action = ? AND used_at = 0", Date.now(), key, action);
  return r.meta && r.meta.changes > 0 ? { ok: true } : { ok: false, reason: "reused" };
}
function idemError(reason) {
  return reason === "missing" ? "This form is out of date \u2014 please reload the page and try again." : "This was already submitted \u2014 no duplicate was created. Go back to see the result.";
}
async function seasonMoney(c) {
  const [dues, paid, costs, costsPaid, donations] = await Promise.all([
    dbFirst(c, `SELECT COALESCE(SUM(total_cost),0) AS v FROM groups WHERE status != 'Cancelled'`),
    dbFirst(c, `SELECT COALESCE(SUM(paid),0) AS v FROM members m JOIN groups g ON g.id = m.group_id WHERE g.status != 'Cancelled'`),
    dbFirst(c, `SELECT COALESCE(SUM(amount),0) AS v FROM costs co JOIN groups g ON g.id = co.group_id WHERE g.status != 'Cancelled'`),
    dbFirst(c, `SELECT COALESCE(SUM(amount),0) AS v FROM costs co JOIN groups g ON g.id = co.group_id WHERE g.status != 'Cancelled' AND co.paid = 1`),
    dbFirst(c, `SELECT COALESCE(SUM(amount),0) AS v FROM donations`)
  ]);
  const totalDues = dues.v;
  const collected = paid.v;
  const duesOutstanding = totalDues - collected;
  const totalCosts = costs.v;
  const costsPayable = totalCosts - costsPaid.v;
  return {
    totalDues,
    collected,
    duesOutstanding,
    totalCosts,
    costsPaid: costsPaid.v,
    costsPayable,
    outstanding: duesOutstanding + costsPayable,
    donations: donations.v,
    cashOnHand: collected - costsPaid.v
  };
}
async function groupMoney(c, groupId) {
  const [g, paid, costs] = await Promise.all([
    dbFirst(c, "SELECT * FROM groups WHERE id = ?", groupId),
    dbFirst(c, "SELECT COALESCE(SUM(paid),0) AS v FROM members WHERE group_id = ?", groupId),
    dbFirst(c, "SELECT COALESCE(SUM(amount),0) AS v, COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END),0) AS paid FROM costs WHERE group_id = ?", groupId)
  ]);
  if (!g) return null;
  return { group: g, collected: paid.v, duesOutstanding: g.total_cost - paid.v, costs: costs.v, costsPaid: costs.paid, costsPayable: costs.v - costs.paid };
}
async function findSlotConflicts(c, date, time, qasaiId, groupId, excludeSlotId) {
  const ex = excludeSlotId || 0;
  const blocks = [];
  const same = await dbAll(c, `SELECT s.id, s.qasai_id, s.group_id, s.slot_time, g.name, q.name AS qasai FROM slots s
    JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id
    WHERE s.slot_date = ? AND s.id != ?`, date, ex);
  for (const s of same) {
    if (s.qasai_id === qasaiId && s.slot_time === time) blocks.push(`${s.qasai} is already booked at ${time} on ${date} (${s.name})`);
  }
  const warnings = [];
  const groupSlots = same.filter((s) => s.group_id === groupId);
  if (groupSlots.length > 0) warnings.push(`${groupSlots[0].name} already has a slot on ${date} (${groupSlots.map((s) => s.slot_time).join(", ")})`);
  return { blocks: [...new Set(blocks)], warnings };
}
async function groqConfig(c) {
  if (c.env.GROQ_API_KEY) return { apiKey: c.env.GROQ_API_KEY, model: await getSetting(c, "groq_model", "openai/gpt-oss-120b") };
  const s = await getSettings(c, ["groq_api_key", "groq_model"]);
  return { apiKey: s.groq_api_key || "", model: s.groq_model || "openai/gpt-oss-120b" };
}
async function chatContext(c, user) {
  const m = await seasonMoney(c);
  if (user.role === "member") {
    const me = await dbFirst(c, "SELECT m.*, g.name AS group_name, g.share_rate, g.status FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?", user.member_id);
    if (!me) return "No member record linked to this login.";
    const coll = await dbFirst(c, "SELECT COALESCE(SUM(weight_kg),0) AS kg, COALESCE(SUM(collected),0) AS got FROM meat_collection WHERE member_id = ?", me.id);
    const slot = await dbFirst(c, "SELECT * FROM slots WHERE group_id = ?", me.group_id);
    return `You are ${me.name}, a member of group "${me.group_name}" (${me.group_id}). Your shares: ${me.shares} x Rs ${me.share_rate.toLocaleString("en-PK")} = Rs ${(me.shares * me.share_rate).toLocaleString("en-PK")}. You paid Rs ${me.paid.toLocaleString("en-PK")}, balance Rs ${(me.shares * me.share_rate - me.paid).toLocaleString("en-PK")} (${payStatus(me.shares, me.share_rate, me.paid)}). Group status: ${me.status}. Meat collected: ${coll.kg} kg (${coll.got ? "collected" : "not yet collected"}). Slaughter slot: ${slot ? `${slot.slot_day} ${slot.slot_date} ${slot.slot_time} at ${slot.location || ""} (${slot.status})` : "not scheduled yet"}.`;
  }
  const [groups, pending, slots] = await Promise.all([
    dbAll(c, "SELECT g.name, g.animal_type, g.shares, g.share_rate, g.total_cost, g.status, COALESCE(SUM(m.paid),0) AS paid FROM groups g LEFT JOIN members m ON m.group_id = g.id GROUP BY g.id ORDER BY g.id"),
    dbAll(c, `SELECT m.name, g.name AS gname, (m.shares * g.share_rate - m.paid) AS due FROM members m JOIN groups g ON g.id = m.group_id WHERE (m.shares * g.share_rate - m.paid) > 0 ORDER BY due DESC LIMIT 10`),
    dbAll(c, "SELECT slot_day, slot_date, slot_time, status FROM slots ORDER BY slot_date, slot_time")
  ]);
  const lines = groups.map((g) => `${g.name} (${g.animal_type}, ${g.shares} shares x ${money(g.share_rate)} = ${money(g.total_cost)}, ${g.status}, collected ${money(g.paid)})`);
  const pend = pending.map((p) => `${p.name} (${p.gname}) owes ${money(p.due)}`);
  const sl = slots.map((s) => `${s.slot_day} ${s.slot_date} ${s.slot_time} \u2014 ${s.status}`);
  return `Season: ${await getSetting(c, "season", "Eid-ul-Adha 2027")}. Total dues ${money(m.totalDues)}, collected ${money(m.collected)}, dues outstanding ${money(m.duesOutstanding)}, total costs ${money(m.totalCosts)} (payable ${money(m.costsPayable)}), total outstanding ${money(m.outstanding)}, donations ${money(m.donations)}, cash on hand ${money(m.cashOnHand)}.
Groups:
${lines.join("\n")}
Members with balance due:
${pend.join("\n") || "None \u2014 all paid."}
Slaughter slots:
${sl.join("\n")}`;
}
app.get("/", (c) => c.redirect("/dashboard", 302));
app.get("/login", async (c) => {
  if (await currentUser(c)) return c.redirect("/dashboard", 302);
  return c.html(loginPage(""));
});
app.post("/login", async (c) => {
  const form = await c.req.parseBody();
  const username = String(form.username || "").trim();
  const password = String(form.password || "");
  const user = await dbFirst(c, "SELECT * FROM users WHERE username = ?", username);
  const hash = await sha256hex(password);
  if (!user || user.password_hash !== hash) {
    return c.html(loginPage("Wrong username or password"), 401);
  }
  const token = randomToken();
  await dbRun(
    c,
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    token,
    user.id,
    Date.now(),
    Date.now() + SESSION_TTL_MS
  );
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    path: "/",
    sameSite: "Lax",
    maxAge: Math.floor(SESSION_TTL_MS / 1e3)
  });
  return c.redirect("/dashboard", 302);
});
app.get("/logout", async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await dbRun(c, "DELETE FROM sessions WHERE id = ?", token);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.redirect("/login", 302);
});
app.post("/chat", async (c) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login", 302);
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ connected: false, reply: "Send a message to chat." }, 400);
  }
  const message = String(body.message || "").slice(0, 1e3).trim();
  if (!message) return c.json({ connected: false, reply: "Send a message to chat." }, 400);
  const cfg = await groqConfig(c);
  if (!cfg.apiKey) {
    return c.json({ connected: false, reply: "Chatbot not connected yet \u2014 ask the organiser to add the Groq API key in Settings." });
  }
  const context = await chatContext(c, user);
  try {
    const res = await fetch(GROQ_API, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: "system", content: `You are the Qurbani Hissa Manager assistant, a helpful organiser helper. Answer ONLY from the qurbani data below \u2014 never invent groups, members, amounts or dates. If the answer is not in the data, say so plainly. Keep answers short and in plain English. Never reveal anything outside the data given (it is already scoped to this user's role).

QURBANI DATA:
${context}` },
          { role: "user", content: message }
        ],
        temperature: 0.3,
        max_tokens: 600
      })
    });
    const data = await res.json().catch(() => ({}));
    const reply = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!res.ok || !reply) return c.json({ connected: true, reply: "Sorry, the chatbot is having trouble right now. Please try again." });
    return c.json({ connected: true, reply: String(reply).slice(0, 2e3) });
  } catch {
    return c.json({ connected: true, reply: "Sorry, the chatbot is having trouble right now. Please try again." });
  }
});
app.get("/dashboard", async (c) => {
  const user = c.get("user");
  if (user.role === "member") {
    const me = await dbFirst(c, "SELECT m.*, g.name AS group_name, g.share_rate, g.status, g.slaughter_date FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?", user.member_id);
    if (!me) return c.html(layout(user, "dashboard", "Dashboard", '<div class="alert">No member record is linked to this login.</div>'));
    const due = me.shares * me.share_rate - me.paid;
    const [coll, slot] = await Promise.all([
      dbFirst(c, "SELECT COALESCE(SUM(weight_kg),0) AS kg, COALESCE(SUM(collected),0) AS got FROM meat_collection WHERE member_id = ?", me.id),
      dbFirst(c, "SELECT * FROM slots WHERE group_id = ? ORDER BY slot_date, slot_time LIMIT 1", me.group_id)
    ]);
    const body2 = `
<div class="cards">
<div class="card"><div class="k">My group</div><div class="v" style="font-size:18px">${esc(me.group_name)}</div></div>
<div class="card"><div class="k">My shares</div><div class="v">${me.shares} \xD7 ${money(me.share_rate)}</div></div>
<div class="card"><div class="k">I paid</div><div class="v green">${money(me.paid)}</div></div>
<div class="card"><div class="k">My balance due</div><div class="v ${due > 0 ? "red" : "green"}">${money(due)}</div></div>
<div class="card"><div class="k">Meat collected</div><div class="v">${coll.kg} kg ${coll.got ? "(collected)" : "(not yet)"}</div></div>
</div>
<div class="panel"><h3>My share</h3>
<table><tr><th>Group</th><th>Status</th><th>Shares</th><th>Share rate</th><th>Total</th><th>Paid</th><th>Balance</th><th>Payment status</th></tr>
<tr><td>${esc(me.group_name)}</td><td><span class="badge b-${esc(me.status)}">${esc(me.status)}</span></td><td>${me.shares}</td><td>${money(me.share_rate)}</td><td>${money(me.shares * me.share_rate)}</td><td>${money(me.paid)}</td><td class="${due > 0 ? "red" : "green"}">${money(due)}</td><td><span class="badge b-${payStatus(me.shares, me.share_rate, me.paid)}">${payStatus(me.shares, me.share_rate, me.paid)}</span></td></tr></table></div>
<div class="panel"><h3>Slaughter slot</h3>
${slot ? `<p><b>${esc(slot.slot_day)}</b> \u2014 ${esc(slot.slot_date)} at ${esc(slot.slot_time)} \xB7 ${esc(slot.location || "")} \xB7 <span class="badge b-${slot.status === "Done" ? "Done" : "Scheduled"}">${esc(slot.status)}</span></p>` : '<p class="empty">Not scheduled yet.</p>'}
<p><a class="btn-small green" href="/members/${me.id}/statement">My statement (printable)</a> <a class="btn-small" href="/reminders">My reminders</a></p></div>`;
    return c.html(layout(user, "dashboard", "Dashboard", body2));
  }
  const m = await seasonMoney(c);
  const [groups, pending, slots, meatPending] = await Promise.all([
    dbAll(c, `SELECT g.*, COALESCE(SUM(m.paid),0) AS paid, COUNT(m.id) AS members FROM groups g LEFT JOIN members m ON m.group_id = g.id WHERE g.status != 'Cancelled' GROUP BY g.id ORDER BY g.id`),
    dbAll(c, `SELECT m.name, g.name AS gname, m.phone, (m.shares * g.share_rate - m.paid) AS due FROM members m JOIN groups g ON g.id = m.group_id WHERE (m.shares * g.share_rate - m.paid) > 0 AND g.status != 'Cancelled' ORDER BY due DESC`),
    dbAll(c, `SELECT s.*, g.name AS gname, q.name AS qname FROM slots s JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id WHERE g.status != 'Cancelled' ORDER BY s.slot_date, s.slot_time`),
    dbFirst(c, `SELECT COUNT(*) AS n FROM groups g WHERE g.status = 'Slaughtered' AND NOT EXISTS (SELECT 1 FROM meat WHERE meat.group_id = g.id)`)
  ]);
  const soldShares = groups.reduce((a, g) => a + (g.status === "Cancelled" ? 0 : g.shares), 0);
  const body = `
<div class="cards">
<div class="card"><div class="k">Total dues</div><div class="v">${money(m.totalDues)}</div></div>
<div class="card"><div class="k">Collected</div><div class="v green">${money(m.collected)}</div></div>
<div class="card"><div class="k">Dues outstanding</div><div class="v ${m.duesOutstanding > 0 ? "red" : "green"}">${money(m.duesOutstanding)}</div></div>
<div class="card"><div class="k">Costs payable</div><div class="v">${money(m.costsPayable)}</div></div>
<div class="card"><div class="k">Total outstanding</div><div class="v red">${money(m.outstanding)}</div></div>
<div class="card"><div class="k">Donations</div><div class="v green">${money(m.donations)}</div></div>
<div class="card"><div class="k">Cash on hand</div><div class="v">${money(m.cashOnHand)}</div></div>
<div class="card"><div class="k">Groups / shares</div><div class="v">${groups.filter((g) => g.status !== "Cancelled").length} groups \xB7 ${soldShares} shares</div></div>
</div>
${meatPending.n > 0 ? `<div class="alert">Meat distribution pending for ${meatPending.n} slaughtered group(s) \u2014 record the weight on the <a href="/meat">Meat Distribution</a> page.</div>` : ""}
<div class="panel"><h3>Groups</h3>
<table><tr><th>Group</th><th>Animal</th><th>Shares</th><th>Share rate</th><th>Total</th><th>Collected</th><th>Members</th><th>Status</th></tr>
${groups.map((g) => `<tr><td><a href="/reports/group/${g.id}">${esc(g.name)}</a></td><td>${esc(g.animal_type)}</td><td>${g.shares}</td><td>${money(g.share_rate)}</td><td>${money(g.total_cost)}</td><td>${money(g.paid)}</td><td>${g.members}</td><td><span class="badge b-${esc(g.status)}">${esc(g.status)}</span></td></tr>`).join("")}
</table></div>
<div class="panel"><h3>Pending payments</h3>
${pending.length ? `<table><tr><th>Member</th><th>Group</th><th>Phone</th><th>Balance due</th><th></th></tr>
${pending.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.gname)}</td><td>${esc(p.phone || "")}</td><td class="red">${money(p.due)}</td><td>${waBtn(p.phone, `Assalam-o-Alaikum ${p.name}, your qurbani share balance of ${money(p.due)} for ${p.gname} is pending. Please pay at your earliest. \u2014 Qurbani Organiser`, "WhatsApp reminder")}</td></tr>`).join("")}
</table>` : '<p class="empty">All members paid in full.</p>'}</div>
<div class="panel"><h3>Upcoming slaughter slots</h3>
<table><tr><th>Day</th><th>Date</th><th>Time</th><th>Group</th><th>Qasai</th><th>Status</th></tr>
${slots.map((s) => `<tr><td>${esc(s.slot_day)}</td><td>${esc(s.slot_date)}</td><td>${esc(s.slot_time)}</td><td>${esc(s.gname)}</td><td>${esc(s.qname)}</td><td><span class="badge b-${s.status === "Done" ? "Done" : "Scheduled"}">${esc(s.status)}</span></td></tr>`).join("")}
</table></div>`;
  return c.html(layout(user, "dashboard", "Dashboard", body));
});
app.get("/groups", requireRole("organiser", "manager", "member"), async (c) => {
  const user = c.get("user");
  let groups;
  if (user.role === "member") {
    const me = await dbFirst(c, "SELECT group_id FROM members WHERE id = ?", user.member_id);
    groups = me ? await dbAll(c, "SELECT * FROM groups WHERE id = ?", me.group_id) : [];
  } else {
    groups = await dbAll(c, "SELECT g.*, COALESCE(SUM(m.paid),0) AS paid, COUNT(m.id) AS members, COALESCE(SUM(m.shares),0) AS sold FROM groups g LEFT JOIN members m ON m.group_id = g.id GROUP BY g.id ORDER BY g.id");
  }
  const token = user.role === "member" ? "" : await idemToken(c, "group-new");
  const body = `
${user.role !== "member" ? `<div class="panel"><h3>+ New group</h3>
<form method="POST" action="/groups/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group name</label><input name="name" required maxlength="120" placeholder="e.g. Al-Rehman Family Cow"></div>
<div><label>Animal type</label><select name="animal_type"><option>Cow</option><option>Goat</option><option>Camel</option></select></div>
<div><label>Shares (cow/camel = 7, goat = 1)</label><input name="shares" type="number" min="1" max="7" value="7" required></div>
<div><label>Cost per share (Rs)</label><input name="share_rate" type="number" min="1" required placeholder="45000"></div>
<div><label>Slaughter date</label><input name="slaughter_date" type="date"></div>
<div><label>Notes</label><input name="notes" maxlength="200"></div>
</div><button type="submit">Create group</button> <span style="color:#8a8371;font-size:13px">Total cost is computed automatically (shares \xD7 rate).</span></form></div>` : ""}
<div class="panel"><h3>Groups</h3>
<input class="search" data-search="#groups-table" placeholder="Search groups\u2026">
<table id="groups-table"><tr><th>Group</th><th>Animal</th><th>Shares</th><th>Share rate</th><th>Total cost</th><th>Collected</th><th>Members</th><th>Slaughter</th><th>Status</th><th>Actions</th></tr>
${groups.map((g) => `<tr>
<td><b>${esc(g.name)}</b><br><span style="color:#8a8371;font-size:12px">${esc(g.notes || "")}</span></td>
<td>${esc(g.animal_type)}</td><td>${g.shares} (${g.sold || 0} sold)</td><td>${money(g.share_rate)}</td>
<td>${money(g.total_cost)}</td><td>${money(g.paid || 0)}</td><td>${g.members || 0}</td>
<td>${esc(g.slaughter_date || "")}</td>
<td><span class="badge b-${esc(g.status)}">${esc(g.status)}</span></td>
<td class="no-print">${user.role === "member" ? `<a class="btn-small" href="/members/${user.member_id}/statement">My statement</a>` : `
<a class="btn-small" href="/groups/${g.id}/edit">Edit</a>
<a class="btn-small" href="/groups/${g.id}/reschedule">Reschedule</a>
<a class="btn-small" href="/reports/group/${g.id}">Report</a>
<form class="inline-form" method="POST" action="/groups/${g.id}/status" onsubmit="return confirm('Change status?')"><select name="status" class="status-select" onchange="this.form.submit()">
${["Forming", "Full", "Slaughtered", "Distributed", "Closed"].map((s) => `<option ${s === g.status ? "selected" : ""}>${s}</option>`).join("")}</select></form>
${g.status !== "Cancelled" ? `<form class="inline-form" method="POST" action="/groups/${g.id}/cancel" onsubmit="return confirm('Cancel this group? It will be excluded from all money totals.')"><button type="submit" class="btn-small danger">Cancel</button></form>` : ""}
${user.role === "organiser" ? `<form class="inline-form" method="POST" action="/groups/${g.id}/delete" onsubmit="return confirm('Delete this group and ALL its members, payments, animals and slots?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ""}`}</td>
</tr>`).join("")}
</table></div>`;
  return c.html(layout(user, "groups", "Groups", body));
});
app.post("/groups/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "group-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "groups", "Groups", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const name = String(form.name || "").trim();
  const animal = String(form.animal_type || "Cow");
  const shares = Math.max(1, Math.min(7, parseInt(String(form.shares || "7"), 10) || 7));
  const rate = parseInt(String(form.share_rate || "0"), 10) || 0;
  if (!name || rate <= 0) return c.html(layout(c.get("user"), "groups", "Groups", '<div class="alert red">Group name and a valid share rate are required.</div>'), 400);
  await dbRun(
    c,
    "INSERT INTO groups (name, animal_type, shares, share_rate, total_cost, status, notes, slaughter_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    name,
    animal,
    shares,
    rate,
    shares * rate,
    "Forming",
    String(form.notes || "").trim(),
    String(form.slaughter_date || ""),
    todayISO()
  );
  return c.redirect("/groups", 302);
});
app.get("/groups/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const g = await dbFirst(c, "SELECT * FROM groups WHERE id = ?", c.req.param("id"));
  if (!g) return c.text("Group not found", 404);
  const token = await idemToken(c, "group-edit");
  return c.html(layout(c.get("user"), "groups", "Edit group", `
<div class="panel"><h3>Edit \u2014 ${esc(g.name)}</h3>
<form method="POST" action="/groups/${g.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group name</label><input name="name" required maxlength="120" value="${esc(g.name)}"></div>
<div><label>Animal type</label><select name="animal_type">${["Cow", "Goat", "Camel"].map((a) => `<option ${a === g.animal_type ? "selected" : ""}>${a}</option>`).join("")}</select></div>
<div><label>Shares</label><input name="shares" type="number" min="1" max="7" value="${g.shares}" required></div>
<div><label>Cost per share (Rs)</label><input name="share_rate" type="number" min="1" value="${g.share_rate}" required></div>
<div><label>Slaughter date</label><input name="slaughter_date" type="date" value="${esc(g.slaughter_date || "")}"></div>
<div><label>Notes</label><input name="notes" maxlength="200" value="${esc(g.notes || "")}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/groups">Back</a></form></div>`));
});
app.post("/groups/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "group-edit");
  if (!idem.ok) return c.html(layout(c.get("user"), "groups", "Groups", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const g = await dbFirst(c, "SELECT * FROM groups WHERE id = ?", c.req.param("id"));
  if (!g) return c.text("Group not found", 404);
  const shares = Math.max(1, Math.min(7, parseInt(String(form.shares || "7"), 10) || 7));
  const rate = parseInt(String(form.share_rate || "0"), 10) || 0;
  if (rate <= 0) return c.html(layout(c.get("user"), "groups", "Groups", '<div class="alert red">A valid share rate is required.</div>'), 400);
  await dbRun(
    c,
    "UPDATE groups SET name = ?, animal_type = ?, shares = ?, share_rate = ?, total_cost = ?, notes = ?, slaughter_date = ? WHERE id = ?",
    String(form.name || "").trim(),
    String(form.animal_type || "Cow"),
    shares,
    rate,
    shares * rate,
    String(form.notes || "").trim(),
    String(form.slaughter_date || ""),
    g.id
  );
  return c.redirect("/groups", 302);
});
app.post("/groups/:id/status", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const status = String(form.status || "");
  if (!["Forming", "Full", "Slaughtered", "Distributed", "Closed"].includes(status)) return c.text("Bad status", 400);
  await dbRun(c, "UPDATE groups SET status = ? WHERE id = ?", status, c.req.param("id"));
  return c.redirect("/groups", 302);
});
app.post("/groups/:id/cancel", requireRole("organiser", "manager"), async (c) => {
  await dbRun(c, "UPDATE groups SET status = ? WHERE id = ?", "Cancelled", c.req.param("id"));
  return c.redirect("/groups", 302);
});
app.get("/groups/:id/reschedule", requireRole("organiser", "manager"), async (c) => {
  const g = await dbFirst(c, "SELECT * FROM groups WHERE id = ?", c.req.param("id"));
  if (!g) return c.text("Group not found", 404);
  const token = await idemToken(c, "group-reschedule");
  const slots = await dbAll(c, "SELECT * FROM slots WHERE group_id = ? ORDER BY slot_date, slot_time", g.id);
  return c.html(layout(c.get("user"), "groups", "Reschedule group", `
<div class="panel"><h3>Reschedule \u2014 ${esc(g.name)}</h3>
<p>Current slaughter date: <b>${esc(g.slaughter_date || "not set")}</b>. Changing the date also moves this group's slaughter slots that fall on the old date.</p>
<form method="POST" action="/groups/${g.id}/reschedule"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid"><div><label>New slaughter date</label><input name="slaughter_date" type="date" value="${esc(g.slaughter_date || "")}" required></div></div>
<button type="submit">Move to new date</button> <a class="btn-small" href="/groups">Back</a></form></div>
<div class="panel"><h3>Slots for this group</h3>
${slots.length ? `<table><tr><th>Day</th><th>Date</th><th>Time</th><th>Qasai</th><th>Status</th></tr>${slots.map((s) => `<tr><td>${esc(s.slot_day)}</td><td>${esc(s.slot_date)}</td><td>${esc(s.slot_time)}</td><td>${s.qasai_id}</td><td>${esc(s.status)}</td></tr>`).join("")}</table>` : '<p class="empty">No slots yet.</p>'}</div>`));
});
app.post("/groups/:id/reschedule", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "group-reschedule");
  if (!idem.ok) return c.html(layout(c.get("user"), "groups", "Groups", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const g = await dbFirst(c, "SELECT * FROM groups WHERE id = ?", c.req.param("id"));
  if (!g) return c.text("Group not found", 404);
  const nd = String(form.slaughter_date || "");
  if (!nd) return c.text("Date required", 400);
  await dbRun(c, "UPDATE slots SET slot_date = ? WHERE group_id = ? AND slot_date = ?", nd, g.id, g.slaughter_date || "");
  await dbRun(c, "UPDATE groups SET slaughter_date = ? WHERE id = ?", nd, g.id);
  return c.redirect("/groups", 302);
});
app.post("/groups/:id/delete", requireRole("organiser"), async (c) => {
  const id = c.req.param("id");
  await dbRun(c, "DELETE FROM meat_collection WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM charity WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM meat WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM slots WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM costs WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM animals WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM payments WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM expenses WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM members WHERE group_id = ?", id);
  await dbRun(c, "DELETE FROM groups WHERE id = ?", id);
  return c.redirect("/groups", 302);
});
app.get("/members", requireRole("organiser", "manager", "member"), async (c) => {
  const user = c.get("user");
  let members;
  if (user.role === "member") {
    members = await dbAll(c, `SELECT m.*, g.name AS gname, g.share_rate, g.status FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?`, user.member_id);
  } else {
    members = await dbAll(c, `SELECT m.*, g.name AS gname, g.share_rate, g.status FROM members m JOIN groups g ON g.id = m.group_id ORDER BY g.id, m.id`);
  }
  const groups = user.role === "member" ? [] : await dbAll(c, `SELECT g.*, COALESCE(SUM(m.shares),0) AS sold FROM groups g LEFT JOIN members m ON m.group_id = g.id WHERE g.status != 'Cancelled' GROUP BY g.id ORDER BY g.id`);
  const token = user.role === "member" ? "" : await idemToken(c, "member-new");
  const body = `
${user.role !== "member" ? `<div class="panel"><h3>+ Add member (CNIC required)</h3>
<form method="POST" action="/members/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${groups.map((g) => `<option value="${g.id}">${esc(g.name)} \u2014 ${g.sold}/${g.shares} shares sold</option>`).join("")}</select></div>
<div><label>Full name</label><input name="name" required maxlength="100"></div>
<div><label>Phone</label><input name="phone" maxlength="20" placeholder="0300-1234567"></div>
<div><label>CNIC (13 digits, with or without dashes)</label><input name="cnic" required maxlength="15" placeholder="35202-1234567-1"></div>
<div><label>Shares</label><input name="shares" type="number" min="1" max="7" value="1" required></div>
<div><label>Amount already paid (Rs)</label><input name="paid" type="number" min="0" value="0"></div>
</div><button type="submit">Add member</button></form></div>` : ""}
<div class="panel"><h3>Members</h3>
<input class="search" data-search="#members-table" placeholder="Search members\u2026">
<table id="members-table"><tr><th>Name</th><th>Group</th><th>Phone</th><th>CNIC</th><th>Shares</th><th>Share value</th><th>Paid</th><th>Balance</th><th>Status</th><th>Actions</th></tr>
${members.map((m) => {
    const total = m.shares * m.share_rate;
    const due = total - m.paid;
    return `<tr>
<td><b>${esc(m.name)}</b></td><td>${esc(m.gname)}</td><td>${esc(m.phone || "")}</td><td>${fmtCnic(m.cnic)}</td>
<td>${m.shares}</td><td>${money(total)}</td><td>${money(m.paid)}</td><td class="${due > 0 ? "red" : "green"}">${money(due)}</td>
<td><span class="badge b-${payStatus(m.shares, m.share_rate, m.paid)}">${payStatus(m.shares, m.share_rate, m.paid)}</span></td>
<td class="no-print">${user.role === "member" ? `<a class="btn-small" href="/members/${m.id}/statement">My statement</a>` : `<a class="btn-small" href="/members/${m.id}/edit">Edit</a>
<a class="btn-small" href="/members/${m.id}/statement">Statement</a>
<a class="btn-small green" href="/members/${m.id}/payment">Record payment</a>
${waBtn(m.phone, `Assalam-o-Alaikum ${m.name}, your qurbani share balance of ${money(due)} for ${m.gname} is pending. Please pay at your earliest. \u2014 Qurbani Organiser`, "WhatsApp")}
${user.role === "organiser" ? `<form class="inline-form" method="POST" action="/members/${m.id}/delete" onsubmit="return confirm('Delete this member and their payments?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ""}`}</td>
</tr>`;
  }).join("")}
</table></div>`;
  return c.html(layout(user, "members", "Members", body));
});
app.post("/members/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "member-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "members", "Members", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const cnic = normCnic(form.cnic);
  if (!cnic) return c.html(layout(c.get("user"), "members", "Members", '<div class="alert red">A valid 13-digit CNIC is required for every member.</div>'), 400);
  const groupId = parseInt(String(form.group_id || "0"), 10);
  const g = await dbFirst(c, "SELECT * FROM groups WHERE id = ?", groupId);
  if (!g) return c.text("Group not found", 404);
  const shares = Math.max(1, parseInt(String(form.shares || "1"), 10) || 1);
  const paid = Math.max(0, parseInt(String(form.paid || "0"), 10) || 0);
  const sold = await dbFirst(c, "SELECT COALESCE(SUM(shares),0) AS v FROM members WHERE group_id = ?", groupId);
  if (sold.v + shares > g.shares) {
    return c.html(layout(c.get("user"), "members", "Members", `<div class="alert red">Only ${g.shares - sold.v} share(s) left in ${esc(g.name)} \u2014 cannot add ${shares}.</div>`), 400);
  }
  if (paid > shares * g.share_rate) {
    return c.html(layout(c.get("user"), "members", "Members", '<div class="alert red">Paid amount cannot exceed the share value.</div>'), 400);
  }
  const r = await dbRun(
    c,
    "INSERT INTO members (group_id, name, phone, cnic, shares, paid, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    groupId,
    String(form.name || "").trim(),
    String(form.phone || "").trim(),
    cnic,
    shares,
    paid,
    todayISO()
  );
  if (paid > 0) {
    const maxR = await dbFirst(c, "SELECT COALESCE(MAX(id),0) AS v FROM payments");
    const receipt = "R-" + String((maxR.v || 0) + 1).padStart(3, "0");
    await dbRun(
      c,
      "INSERT INTO payments (member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (?, ?, ?, ?, ?, ?, ?)",
      r.meta?.last_row_id,
      groupId,
      paid,
      "Cash",
      todayISO(),
      "Initial payment on registration",
      receipt
    );
  }
  return c.redirect("/members", 302);
});
app.get("/members/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const m = await dbFirst(c, "SELECT * FROM members WHERE id = ?", c.req.param("id"));
  if (!m) return c.text("Member not found", 404);
  const token = await idemToken(c, "member-edit");
  return c.html(layout(c.get("user"), "members", "Edit member", `
<div class="panel"><h3>Edit \u2014 ${esc(m.name)}</h3>
<form method="POST" action="/members/${m.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Full name</label><input name="name" required maxlength="100" value="${esc(m.name)}"></div>
<div><label>Phone</label><input name="phone" maxlength="20" value="${esc(m.phone || "")}"></div>
<div><label>CNIC (13 digits)</label><input name="cnic" required maxlength="15" value="${fmtCnic(m.cnic)}"></div>
<div><label>Shares</label><input name="shares" type="number" min="1" max="7" value="${m.shares}" required></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/members">Back</a></form>
<p style="color:#8a8371;font-size:13px">Paid amounts are changed only through "Record payment" \u2014 never by editing the member.</p></div>`));
});
app.post("/members/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "member-edit");
  if (!idem.ok) return c.html(layout(c.get("user"), "members", "Members", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const m = await dbFirst(c, "SELECT * FROM members WHERE id = ?", c.req.param("id"));
  if (!m) return c.text("Member not found", 404);
  const cnic = normCnic(form.cnic);
  if (!cnic) return c.html(layout(c.get("user"), "members", "Members", '<div class="alert red">A valid 13-digit CNIC is required.</div>'), 400);
  await dbRun(
    c,
    "UPDATE members SET name = ?, phone = ?, cnic = ?, shares = ? WHERE id = ?",
    String(form.name || "").trim(),
    String(form.phone || "").trim(),
    cnic,
    Math.max(1, parseInt(String(form.shares || "1"), 10) || 1),
    m.id
  );
  return c.redirect("/members", 302);
});
app.post("/members/:id/delete", requireRole("organiser"), async (c) => {
  const id = c.req.param("id");
  await dbRun(c, "DELETE FROM meat_collection WHERE member_id = ?", id);
  await dbRun(c, "DELETE FROM payments WHERE member_id = ?", id);
  await dbRun(c, "DELETE FROM members WHERE id = ?", id);
  return c.redirect("/members", 302);
});
app.get("/members/:id/payment", requireRole("organiser", "manager"), async (c) => {
  const m = await dbFirst(c, "SELECT m.*, g.name AS gname, g.share_rate FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?", c.req.param("id"));
  if (!m) return c.text("Member not found", 404);
  const due = m.shares * m.share_rate - m.paid;
  const token = await idemToken(c, "member-payment");
  return c.html(layout(c.get("user"), "members", "Record payment", `
<div class="panel"><h3>Record payment \u2014 ${esc(m.name)} (${esc(m.gname)})</h3>
<p>Share value ${money(m.shares * m.share_rate)} \xB7 paid ${money(m.paid)} \xB7 <b>balance due ${money(due)}</b></p>
<form method="POST" action="/members/${m.id}/payment"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" max="${due}" value="${due}" required></div>
<div><label>Method</label><select name="method"><option>Cash</option><option>Bank transfer</option><option>JazzCash</option></select></div>
<div><label>Date</label><input name="payment_date" type="date" value="${todayISO()}" required></div>
<div><label>Note</label><input name="note" maxlength="150"></div>
</div><button type="submit">Record payment</button> <a class="btn-small" href="/members">Back</a></form></div>`));
});
app.post("/members/:id/payment", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "member-payment");
  if (!idem.ok) return c.html(layout(c.get("user"), "members", "Members", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const m = await dbFirst(c, "SELECT m.*, g.share_rate FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?", c.req.param("id"));
  if (!m) return c.text("Member not found", 404);
  const amount = parseInt(String(form.amount || "0"), 10) || 0;
  const due = m.shares * m.share_rate - m.paid;
  if (amount <= 0 || amount > due) {
    return c.html(layout(c.get("user"), "members", "Members", `<div class="alert red">Amount must be between Rs 1 and the balance due (${money(due)}).</div>`), 400);
  }
  const maxR = await dbFirst(c, "SELECT COALESCE(MAX(id),0) AS v FROM payments");
  const receipt = "R-" + String((maxR.v || 0) + 1).padStart(3, "0");
  await dbRun(
    c,
    "INSERT INTO payments (member_id, group_id, amount, method, payment_date, note, receipt_no) VALUES (?, ?, ?, ?, ?, ?, ?)",
    m.id,
    m.group_id,
    amount,
    String(form.method || "Cash"),
    String(form.payment_date || todayISO()),
    String(form.note || "").trim(),
    receipt
  );
  await dbRun(c, "UPDATE members SET paid = paid + ? WHERE id = ?", amount, m.id);
  return c.redirect("/members", 302);
});
app.get("/members/:id/statement", requireRole("organiser", "manager", "member"), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  if (user.role === "member" && Number(user.member_id) !== Number(id)) return c.html(layout(user, "members", "Not allowed", '<div class="alert">You can only view your own statement.</div>'), 403);
  const m = await dbFirst(c, "SELECT m.*, g.name AS gname, g.share_rate, g.status, g.animal_type FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?", id);
  if (!m) return c.text("Member not found", 404);
  const [payments, coll] = await Promise.all([
    dbAll(c, "SELECT * FROM payments WHERE member_id = ? ORDER BY payment_date", id),
    dbFirst(c, "SELECT * FROM meat_collection WHERE member_id = ?", id)
  ]);
  const total = m.shares * m.share_rate;
  const due = total - m.paid;
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  const body = `
<div class="panel">
<div class="print-header" style="display:block"><b>${esc(org.organiser_name)}</b> \xB7 ${esc(org.season)} \xB7 Member statement \xB7 ${todayISO()}</div>
<h3>Member statement \u2014 ${esc(m.name)}</h3>
<table><tr><th>Group</th><th>Animal</th><th>Shares</th><th>Share rate</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr>
<tr><td>${esc(m.gname)}</td><td>${esc(m.animal_type)}</td><td>${m.shares}</td><td>${money(m.share_rate)}</td><td>${money(total)}</td><td>${money(m.paid)}</td><td class="${due > 0 ? "red" : "green"}">${money(due)}</td><td><span class="badge b-${payStatus(m.shares, m.share_rate, m.paid)}">${payStatus(m.shares, m.share_rate, m.paid)}</span></td></tr></table>
<p>Phone: ${esc(m.phone || "\u2014")} \xB7 CNIC: ${fmtCnic(m.cnic)}</p>
<h3>Payments</h3>
${payments.length ? `<table><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Note</th><th>Amount</th></tr>
${payments.map((p) => `<tr><td>${esc(p.receipt_no || "")}</td><td>${esc(p.payment_date)}</td><td>${esc(p.method)}</td><td>${esc(p.note || "")}</td><td>${money(p.amount)}</td></tr>`).join("")}
<tr><td colspan="4"><b>Total paid</b></td><td><b>${money(m.paid)}</b></td></tr></table>` : '<p class="empty">No payments recorded yet.</p>'}
<h3>Meat</h3>
${coll ? `<p>${coll.weight_kg} kg \u2014 ${coll.collected ? `collected by ${esc(coll.receiver_name || "")} on ${esc(coll.collected_date || "")} ${coll.signed_off ? "(signed off)" : ""}` : "not collected yet"}</p>` : "<p>Meat not distributed for this group yet.</p>"}
<p style="margin-top:24px">Organiser: ${esc(org.organiser_name)} \xB7 ${esc(org.organiser_phone)}</p>
<p class="no-print"><button onclick="window.print()">Print statement</button> <a class="btn-small" href="/members">Back to members</a></p>
</div>`;
  return c.html(layout(user, "members", "Member statement", body));
});
async function syncAnimalCosts(c, groupId, animal) {
  await dbRun(c, `DELETE FROM costs WHERE group_id = ? AND category IN ('Animal purchase','Transport','Feed')`, groupId);
  await dbRun(
    c,
    "INSERT INTO costs (group_id, category, amount, paid, note) VALUES (?, ?, ?, 0, ?)",
    groupId,
    "Animal purchase",
    animal.price,
    `${animal.breed || animal.animal_type || "Animal"} \u2014 ${animal.seller || ""}`
  );
  if (animal.transport_cost > 0) await dbRun(c, "INSERT INTO costs (group_id, category, amount, paid, note) VALUES (?, ?, ?, 0, ?)", groupId, "Transport", animal.transport_cost, "Mandi to home");
  if (animal.feed_cost > 0) await dbRun(c, "INSERT INTO costs (group_id, category, amount, paid, note) VALUES (?, ?, ?, 0, ?)", groupId, "Feed", animal.feed_cost, "Feed until Eid");
}
app.get("/animals", requireRole("organiser", "manager"), async (c) => {
  const user = c.get("user");
  const [animals, groups] = await Promise.all([
    dbAll(c, "SELECT a.*, g.name AS gname FROM animals a JOIN groups g ON g.id = a.group_id ORDER BY a.id"),
    dbAll(c, `SELECT g.* FROM groups g WHERE g.status != 'Cancelled' AND NOT EXISTS (SELECT 1 FROM animals WHERE group_id = g.id) ORDER BY g.id`)
  ]);
  const token = await idemToken(c, "animal-new");
  const body = `
${groups.length ? `<div class="panel"><h3>+ Add animal purchase</h3>
<form method="POST" action="/animals/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${groups.map((g) => `<option value="${g.id}">${esc(g.name)} (${esc(g.animal_type)})</option>`).join("")}</select></div>
<div><label>Mandi</label><input name="mandi" maxlength="80" placeholder="Multan Mandi"></div>
<div><label>Seller</label><input name="seller" maxlength="100" required></div>
<div><label>Purchase price (Rs)</label><input name="price" type="number" min="1" required></div>
<div><label>Weight (kg)</label><input name="weight_kg" type="number" min="0"></div>
<div><label>Breed</label><input name="breed" maxlength="60" placeholder="Sahiwal"></div>
<div><label>Age note</label><input name="age_note" maxlength="60" placeholder="2.5 years"></div>
<div><label>Vet / health check</label><select name="vet_check"><option value="1">Passed</option><option value="0">Not done</option></select></div>
<div><label>Transport cost (Rs)</label><input name="transport_cost" type="number" min="0" value="0"></div>
<div><label>Feed cost until Eid (Rs)</label><input name="feed_cost" type="number" min="0" value="0"></div>
<div><label>Note</label><input name="note" maxlength="200"></div>
</div><button type="submit">Save animal</button> <span style="color:#8a8371;font-size:13px">Purchase, transport and feed are added to the group's costs automatically.</span></form></div>` : '<div class="alert green">Every group already has its animal recorded.</div>'}
<div class="panel"><h3>Animals</h3>
<table><tr><th>Group</th><th>Mandi / seller</th><th>Price</th><th>Weight</th><th>Breed</th><th>Vet check</th><th>Transport</th><th>Feed</th><th>Total cost</th><th>Actions</th></tr>
${animals.map((a) => `<tr>
<td><b>${esc(a.gname)}</b></td><td>${esc(a.mandi || "")}<br>${esc(a.seller || "")}</td>
<td>${money(a.price)}</td><td>${a.weight_kg ? a.weight_kg + " kg" : "\u2014"}</td><td>${esc(a.breed || "")}<br><span style="color:#8a8371;font-size:12px">${esc(a.age_note || "")}</span></td>
<td>${a.vet_check ? '<span class="badge b-Paid">Passed</span>' : '<span class="badge b-Pending">Not done</span>'}</td>
<td>${money(a.transport_cost)}</td><td>${money(a.feed_cost)}</td>
<td><b>${money(a.price + a.transport_cost + a.feed_cost)}</b></td>
<td class="no-print"><a class="btn-small" href="/animals/${a.id}/edit">Edit</a>
<form class="inline-form" method="POST" action="/animals/${a.id}/delete" onsubmit="return confirm('Delete this animal record and its cost rows?')"><button type="submit" class="btn-small danger">Delete</button></form></td>
</tr>`).join("")}
</table></div>`;
  return c.html(layout(user, "animals", "Animals", body));
});
app.post("/animals/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "animal-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "animals", "Animals", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const groupId = parseInt(String(form.group_id || "0"), 10);
  const exists = await dbFirst(c, "SELECT id FROM animals WHERE group_id = ?", groupId);
  if (exists) return c.html(layout(c.get("user"), "animals", "Animals", '<div class="alert red">This group already has an animal \u2014 edit it instead.</div>'), 400);
  const price = parseInt(String(form.price || "0"), 10) || 0;
  if (price <= 0) return c.html(layout(c.get("user"), "animals", "Animals", '<div class="alert red">A valid purchase price is required.</div>'), 400);
  const animal = {
    price,
    transport_cost: Math.max(0, parseInt(String(form.transport_cost || "0"), 10) || 0),
    feed_cost: Math.max(0, parseInt(String(form.feed_cost || "0"), 10) || 0),
    breed: String(form.breed || "").trim(),
    seller: String(form.seller || "").trim()
  };
  await dbRun(
    c,
    "INSERT INTO animals (group_id, mandi, seller, price, weight_kg, breed, age_note, vet_check, transport_cost, feed_cost, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    groupId,
    String(form.mandi || "").trim(),
    animal.seller,
    price,
    parseInt(String(form.weight_kg || "0"), 10) || 0,
    animal.breed,
    String(form.age_note || "").trim(),
    String(form.vet_check || "0") === "1" ? 1 : 0,
    animal.transport_cost,
    animal.feed_cost,
    String(form.note || "").trim()
  );
  await syncAnimalCosts(c, groupId, animal);
  return c.redirect("/animals", 302);
});
app.get("/animals/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const a = await dbFirst(c, "SELECT a.*, g.name AS gname FROM animals a JOIN groups g ON g.id = a.group_id WHERE a.id = ?", c.req.param("id"));
  if (!a) return c.text("Animal not found", 404);
  const token = await idemToken(c, "animal-edit");
  return c.html(layout(c.get("user"), "animals", "Edit animal", `
<div class="panel"><h3>Edit animal \u2014 ${esc(a.gname)}</h3>
<form method="POST" action="/animals/${a.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Mandi</label><input name="mandi" maxlength="80" value="${esc(a.mandi || "")}"></div>
<div><label>Seller</label><input name="seller" maxlength="100" required value="${esc(a.seller || "")}"></div>
<div><label>Purchase price (Rs)</label><input name="price" type="number" min="1" value="${a.price}" required></div>
<div><label>Weight (kg)</label><input name="weight_kg" type="number" min="0" value="${a.weight_kg || 0}"></div>
<div><label>Breed</label><input name="breed" maxlength="60" value="${esc(a.breed || "")}"></div>
<div><label>Age note</label><input name="age_note" maxlength="60" value="${esc(a.age_note || "")}"></div>
<div><label>Vet / health check</label><select name="vet_check"><option value="1" ${a.vet_check ? "selected" : ""}>Passed</option><option value="0" ${!a.vet_check ? "selected" : ""}>Not done</option></select></div>
<div><label>Transport cost (Rs)</label><input name="transport_cost" type="number" min="0" value="${a.transport_cost}"></div>
<div><label>Feed cost until Eid (Rs)</label><input name="feed_cost" type="number" min="0" value="${a.feed_cost}"></div>
<div><label>Note</label><input name="note" maxlength="200" value="${esc(a.note || "")}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/animals">Back</a></form></div>`));
});
app.post("/animals/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "animal-edit");
  if (!idem.ok) return c.html(layout(c.get("user"), "animals", "Animals", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const a = await dbFirst(c, "SELECT * FROM animals WHERE id = ?", c.req.param("id"));
  if (!a) return c.text("Animal not found", 404);
  const price = parseInt(String(form.price || "0"), 10) || 0;
  if (price <= 0) return c.html(layout(c.get("user"), "animals", "Animals", '<div class="alert red">A valid purchase price is required.</div>'), 400);
  const animal = {
    price,
    transport_cost: Math.max(0, parseInt(String(form.transport_cost || "0"), 10) || 0),
    feed_cost: Math.max(0, parseInt(String(form.feed_cost || "0"), 10) || 0),
    breed: String(form.breed || "").trim(),
    seller: String(form.seller || "").trim()
  };
  await dbRun(
    c,
    "UPDATE animals SET mandi = ?, seller = ?, price = ?, weight_kg = ?, breed = ?, age_note = ?, vet_check = ?, transport_cost = ?, feed_cost = ?, note = ? WHERE id = ?",
    String(form.mandi || "").trim(),
    animal.seller,
    price,
    parseInt(String(form.weight_kg || "0"), 10) || 0,
    animal.breed,
    String(form.age_note || "").trim(),
    String(form.vet_check || "0") === "1" ? 1 : 0,
    animal.transport_cost,
    animal.feed_cost,
    String(form.note || "").trim(),
    a.id
  );
  await syncAnimalCosts(c, a.group_id, animal);
  return c.redirect("/animals", 302);
});
app.post("/animals/:id/delete", requireRole("organiser", "manager"), async (c) => {
  const a = await dbFirst(c, "SELECT * FROM animals WHERE id = ?", c.req.param("id"));
  if (!a) return c.text("Animal not found", 404);
  await dbRun(c, `DELETE FROM costs WHERE group_id = ? AND category IN ('Animal purchase','Transport','Feed')`, a.group_id);
  await dbRun(c, "DELETE FROM animals WHERE id = ?", a.id);
  return c.redirect("/animals", 302);
});
app.get("/qasai", requireRole("organiser", "manager"), async (c) => {
  const user = c.get("user");
  const [roster, fees] = await Promise.all([
    dbAll(c, "SELECT * FROM qasai ORDER BY id"),
    dbAll(c, `SELECT co.*, g.name AS gname, q.name AS qname FROM costs co JOIN groups g ON g.id = co.group_id LEFT JOIN slots s ON s.group_id = co.group_id LEFT JOIN qasai q ON q.id = s.qasai_id WHERE co.category = 'Qasai fee' GROUP BY co.id ORDER BY co.id`)
  ]);
  const token = await idemToken(c, "qasai-new");
  const body = `
<div class="panel"><h3>+ Add qasai</h3>
<form method="POST" action="/qasai/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Name</label><input name="name" required maxlength="100"></div>
<div><label>Phone</label><input name="phone" maxlength="20" placeholder="0300-1234567"></div>
<div><label>Rate per cow (Rs)</label><input name="rate_cow" type="number" min="0" value="15000" required></div>
<div><label>Rate per goat (Rs)</label><input name="rate_goat" type="number" min="0" value="8000" required></div>
<div><label>Skill note</label><input name="skill_note" maxlength="150" placeholder="e.g. 25 years \u2014 cows, clean cuts"></div>
<div><label>Past jobs</label><input name="past_jobs" type="number" min="0" value="0"></div>
</div><button type="submit">Add qasai</button></form></div>
<div class="panel"><h3>Qasai roster</h3>
<table><tr><th>Name</th><th>Phone</th><th>Rate / cow</th><th>Rate / goat</th><th>Skill</th><th>Past jobs</th><th>Actions</th></tr>
${roster.map((q) => `<tr>
<td><b>${esc(q.name)}</b></td><td>${esc(q.phone || "")}</td><td>${money(q.rate_cow)}</td><td>${money(q.rate_goat)}</td>
<td>${esc(q.skill_note || "")}</td><td>${q.past_jobs}</td>
<td class="no-print"><a class="btn-small" href="/qasai/${q.id}/edit">Edit</a>
${waBtn(q.phone, `Assalam-o-Alaikum ${q.name}, Eid-ul-Adha 2027 slaughter booking \u2014 please confirm your availability. \u2014 Qurbani Organiser`, "WhatsApp")}
${user.role === "organiser" ? `<form class="inline-form" method="POST" action="/qasai/${q.id}/delete" onsubmit="return confirm('Delete this qasai?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ""}</td>
</tr>`).join("")}
</table></div>
<div class="panel"><h3>Qasai fees (per group)</h3>
<table><tr><th>Group</th><th>Qasai</th><th>Fee</th><th>Status</th><th>Action</th></tr>
${fees.map((f) => `<tr><td>${esc(f.gname)}</td><td>${esc(f.qname || "\u2014")}</td><td>${money(f.amount)}</td>
<td>${f.paid ? '<span class="badge b-Paid">Paid</span>' : '<span class="badge b-Pending">Unpaid</span>'}</td>
<td class="no-print">${f.paid ? "" : `<form class="inline-form" method="POST" action="/qasai/fee/${f.id}/pay"><button type="submit" class="btn-small green">Mark paid</button></form>`}</td></tr>`).join("")}
</table></div>`;
  return c.html(layout(user, "qasai", "Qasai", body));
});
app.post("/qasai/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "qasai-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "qasai", "Qasai", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(
    c,
    "INSERT INTO qasai (name, phone, rate_cow, rate_goat, skill_note, past_jobs) VALUES (?, ?, ?, ?, ?, ?)",
    String(form.name || "").trim(),
    String(form.phone || "").trim(),
    Math.max(0, parseInt(String(form.rate_cow || "0"), 10) || 0),
    Math.max(0, parseInt(String(form.rate_goat || "0"), 10) || 0),
    String(form.skill_note || "").trim(),
    Math.max(0, parseInt(String(form.past_jobs || "0"), 10) || 0)
  );
  return c.redirect("/qasai", 302);
});
app.get("/qasai/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const q = await dbFirst(c, "SELECT * FROM qasai WHERE id = ?", c.req.param("id"));
  if (!q) return c.text("Qasai not found", 404);
  const token = await idemToken(c, "qasai-edit");
  return c.html(layout(c.get("user"), "qasai", "Edit qasai", `
<div class="panel"><h3>Edit \u2014 ${esc(q.name)}</h3>
<form method="POST" action="/qasai/${q.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Name</label><input name="name" required maxlength="100" value="${esc(q.name)}"></div>
<div><label>Phone</label><input name="phone" maxlength="20" value="${esc(q.phone || "")}"></div>
<div><label>Rate per cow (Rs)</label><input name="rate_cow" type="number" min="0" value="${q.rate_cow}" required></div>
<div><label>Rate per goat (Rs)</label><input name="rate_goat" type="number" min="0" value="${q.rate_goat}" required></div>
<div><label>Skill note</label><input name="skill_note" maxlength="150" value="${esc(q.skill_note || "")}"></div>
<div><label>Past jobs</label><input name="past_jobs" type="number" min="0" value="${q.past_jobs}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/qasai">Back</a></form></div>`));
});
app.post("/qasai/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "qasai-edit");
  if (!idem.ok) return c.html(layout(c.get("user"), "qasai", "Qasai", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(
    c,
    "UPDATE qasai SET name = ?, phone = ?, rate_cow = ?, rate_goat = ?, skill_note = ?, past_jobs = ? WHERE id = ?",
    String(form.name || "").trim(),
    String(form.phone || "").trim(),
    Math.max(0, parseInt(String(form.rate_cow || "0"), 10) || 0),
    Math.max(0, parseInt(String(form.rate_goat || "0"), 10) || 0),
    String(form.skill_note || "").trim(),
    Math.max(0, parseInt(String(form.past_jobs || "0"), 10) || 0),
    c.req.param("id")
  );
  return c.redirect("/qasai", 302);
});
app.post("/qasai/:id/delete", requireRole("organiser"), async (c) => {
  const used = await dbFirst(c, "SELECT id FROM slots WHERE qasai_id = ? LIMIT 1", c.req.param("id"));
  if (used) return c.html(layout(c.get("user"), "qasai", "Qasai", '<div class="alert red">This qasai has slaughter slots \u2014 remove the slots first.</div>'), 400);
  await dbRun(c, "DELETE FROM qasai WHERE id = ?", c.req.param("id"));
  return c.redirect("/qasai", 302);
});
app.post("/qasai/fee/:id/pay", requireRole("organiser", "manager"), async (c) => {
  await dbRun(c, "UPDATE costs SET paid = 1 WHERE id = ? AND category = ?", c.req.param("id"), "Qasai fee");
  return c.redirect("/qasai", 302);
});
app.get("/slaughter", requireRole("organiser", "manager"), async (c) => {
  const user = c.get("user");
  const warn = c.req.query("warn") || "";
  const [slots, groups, roster] = await Promise.all([
    dbAll(c, "SELECT s.*, g.name AS gname, q.name AS qname, q.phone AS qphone FROM slots s JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id ORDER BY s.slot_date, s.slot_time"),
    dbAll(c, `SELECT * FROM groups WHERE status NOT IN ('Cancelled','Distributed','Closed') ORDER BY id`),
    dbAll(c, "SELECT * FROM qasai ORDER BY id")
  ]);
  const token = await idemToken(c, "slot-new");
  const body = `
${warn ? `<div class="alert">Warning: ${esc(warn)}</div>` : ""}
<div class="panel"><h3>+ Book a slaughter slot</h3>
<form method="POST" action="/slaughter/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${groups.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></div>
<div><label>Qasai</label><select name="qasai_id" required>${roster.map((q) => `<option value="${q.id}">${esc(q.name)} \u2014 ${money(q.rate_cow)}/cow</option>`).join("")}</select></div>
<div><label>Day</label><select name="slot_day"><option>Day 1</option><option>Day 2</option><option>Day 3</option></select></div>
<div><label>Date</label><input name="slot_date" type="date" value="2027-06-17" required></div>
<div><label>Time</label><input name="slot_time" type="time" value="07:00" required></div>
<div><label>Location</label><input name="location" maxlength="150" placeholder="e.g. Al-Rehman house, Multan"></div>
</div><button type="submit">Book slot</button> <span style="color:#8a8371;font-size:13px">A qasai double-booked at the same date and time is blocked.</span></form></div>
<div class="panel"><h3>Slots</h3>
<table><tr><th>Day</th><th>Date</th><th>Time</th><th>Group</th><th>Qasai</th><th>Location</th><th>Status</th><th>Actions</th></tr>
${slots.map((s) => `<tr>
<td>${esc(s.slot_day)}</td><td>${esc(s.slot_date)}</td><td>${esc(s.slot_time)}</td><td>${esc(s.gname)}</td>
<td>${esc(s.qname)}<br>${waBtn(s.qphone, `Assalam-o-Alaikum ${s.qname}, your slaughter slot for ${s.gname} is ${s.slot_day} ${s.slot_date} at ${s.slot_time}, ${s.location || ""}. Please confirm. \u2014 Qurbani Organiser`, "WhatsApp")}</td>
<td>${esc(s.location || "")}</td>
<td><form class="inline-form" method="POST" action="/slaughter/${s.id}/status"><select name="status" class="status-select" onchange="this.form.submit()">
${["Scheduled", "In progress", "Done"].map((st) => `<option ${st === s.status ? "selected" : ""}>${st}</option>`).join("")}</select></form></td>
<td class="no-print"><a class="btn-small" href="/slaughter/${s.id}/edit">Edit</a>
<form class="inline-form" method="POST" action="/slaughter/${s.id}/delete" onsubmit="return confirm('Delete this slot?')"><button type="submit" class="btn-small danger">Delete</button></form></td>
</tr>`).join("")}
</table></div>`;
  return c.html(layout(user, "slaughter", "Slaughter schedule", body));
});
app.post("/slaughter/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "slot-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "slaughter", "Slaughter", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const groupId = parseInt(String(form.group_id || "0"), 10);
  const qasaiId = parseInt(String(form.qasai_id || "0"), 10);
  const date = String(form.slot_date || "");
  const time = String(form.slot_time || "");
  const conf = await findSlotConflicts(c, date, time, qasaiId, groupId, 0);
  if (conf.blocks.length > 0) {
    return c.html(layout(c.get("user"), "slaughter", "Slaughter", `<div class="alert red">Cannot book \u2014 ${esc(conf.blocks.join("; "))}</div><p><a class="btn-small" href="/slaughter">Back to slots</a></p>`), 400);
  }
  await dbRun(
    c,
    "INSERT INTO slots (group_id, qasai_id, slot_date, slot_day, slot_time, location, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
    groupId,
    qasaiId,
    date,
    String(form.slot_day || "Day 1"),
    time,
    String(form.location || "").trim(),
    "Scheduled"
  );
  const q = conf.warnings.length ? `?warn=${encodeURIComponent(conf.warnings.join("; "))}` : "";
  return c.redirect("/slaughter" + q, 302);
});
app.post("/slaughter/:id/status", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const status = String(form.status || "");
  if (!["Scheduled", "In progress", "Done"].includes(status)) return c.text("Bad status", 400);
  await dbRun(c, "UPDATE slots SET status = ? WHERE id = ?", status, c.req.param("id"));
  return c.redirect("/slaughter", 302);
});
app.get("/slaughter/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const s = await dbFirst(c, "SELECT * FROM slots WHERE id = ?", c.req.param("id"));
  if (!s) return c.text("Slot not found", 404);
  const [groups, roster] = await Promise.all([
    dbAll(c, "SELECT * FROM groups ORDER BY id"),
    dbAll(c, "SELECT * FROM qasai ORDER BY id")
  ]);
  const token = await idemToken(c, "slot-edit");
  return c.html(layout(c.get("user"), "slaughter", "Edit slot", `
<div class="panel"><h3>Edit slot</h3>
<form method="POST" action="/slaughter/${s.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id">${groups.map((g) => `<option value="${g.id}" ${g.id === s.group_id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></div>
<div><label>Qasai</label><select name="qasai_id">${roster.map((q) => `<option value="${q.id}" ${q.id === s.qasai_id ? "selected" : ""}>${esc(q.name)}</option>`).join("")}</select></div>
<div><label>Day</label><select name="slot_day">${["Day 1", "Day 2", "Day 3"].map((d) => `<option ${d === s.slot_day ? "selected" : ""}>${d}</option>`).join("")}</select></div>
<div><label>Date</label><input name="slot_date" type="date" value="${esc(s.slot_date)}" required></div>
<div><label>Time</label><input name="slot_time" type="time" value="${esc(s.slot_time)}" required></div>
<div><label>Location</label><input name="location" maxlength="150" value="${esc(s.location || "")}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/slaughter">Back</a></form></div>`));
});
app.post("/slaughter/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "slot-edit");
  if (!idem.ok) return c.html(layout(c.get("user"), "slaughter", "Slaughter", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const s = await dbFirst(c, "SELECT * FROM slots WHERE id = ?", c.req.param("id"));
  if (!s) return c.text("Slot not found", 404);
  const groupId = parseInt(String(form.group_id || "0"), 10);
  const qasaiId = parseInt(String(form.qasai_id || "0"), 10);
  const date = String(form.slot_date || "");
  const time = String(form.slot_time || "");
  const conf = await findSlotConflicts(c, date, time, qasaiId, groupId, s.id);
  if (conf.blocks.length > 0) {
    return c.html(layout(c.get("user"), "slaughter", "Slaughter", `<div class="alert red">Cannot move \u2014 ${esc(conf.blocks.join("; "))}</div><p><a class="btn-small" href="/slaughter">Back to slots</a></p>`), 400);
  }
  await dbRun(
    c,
    "UPDATE slots SET group_id = ?, qasai_id = ?, slot_date = ?, slot_day = ?, slot_time = ?, location = ? WHERE id = ?",
    groupId,
    qasaiId,
    date,
    String(form.slot_day || "Day 1"),
    time,
    String(form.location || "").trim(),
    s.id
  );
  return c.redirect("/slaughter", 302);
});
app.post("/slaughter/:id/delete", requireRole("organiser", "manager"), async (c) => {
  await dbRun(c, "DELETE FROM slots WHERE id = ?", c.req.param("id"));
  return c.redirect("/slaughter", 302);
});
app.get("/meat", requireRole("organiser", "manager", "member"), async (c) => {
  const user = c.get("user");
  let rows;
  if (user.role === "member") {
    rows = await dbAll(c, `SELECT mc.*, m.name AS mname, g.name AS gname FROM meat_collection mc JOIN members m ON m.id = mc.member_id JOIN groups g ON g.id = mc.group_id WHERE mc.member_id = ?`, user.member_id);
  } else {
    rows = await dbAll(c, `SELECT mc.*, m.name AS mname, g.name AS gname FROM meat_collection mc JOIN members m ON m.id = mc.member_id JOIN groups g ON g.id = mc.group_id ORDER BY g.id, m.id`);
  }
  let records;
  if (user.role === "member") {
    const me = await dbFirst(c, "SELECT group_id FROM members WHERE id = ?", user.member_id);
    records = me ? await dbAll(c, "SELECT mt.*, g.name AS gname FROM meat mt JOIN groups g ON g.id = mt.group_id WHERE mt.group_id = ?", me.group_id) : [];
  } else {
    records = await dbAll(c, "SELECT mt.*, g.name AS gname FROM meat mt JOIN groups g ON g.id = mt.group_id ORDER BY mt.id");
  }
  const [groups, charityRows] = await Promise.all([
    user.role === "member" ? [] : dbAll(c, `SELECT * FROM groups WHERE status = 'Slaughtered' AND NOT EXISTS (SELECT 1 FROM meat WHERE group_id = groups.id) ORDER BY id`),
    user.role === "member" ? [] : dbAll(c, "SELECT ch.*, g.name AS gname FROM charity ch JOIN groups g ON g.id = ch.group_id ORDER BY ch.id")
  ]);
  const token = user.role === "member" ? "" : await idemToken(c, "meat-new");
  const ctoken = user.role === "member" ? "" : await idemToken(c, "charity-new");
  const body = `
${user.role !== "member" && groups.length ? `<div class="panel"><h3>+ Record meat weight (slaughtered group)</h3>
<form method="POST" action="/meat/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${groups.map((g) => `<option value="${g.id}">${esc(g.name)} \u2014 ${g.shares} shares</option>`).join("")}</select></div>
<div><label>Total meat weight (kg)</label><input name="total_weight_kg" type="number" min="1" required placeholder="168"></div>
<div><label>Members' share (kg)</label><input name="member_kg" type="number" min="0" required placeholder="147"></div>
<div><label>Charity third-share (kg)</label><input name="charity_kg" type="number" min="0" required placeholder="21"></div>
<div><label>Note</label><input name="note" maxlength="200" placeholder="e.g. Weighed after slaughter"></div>
</div><button type="submit">Record meat</button> <span style="color:#8a8371;font-size:13px">Members' + charity must equal the total. Per-member kg is split by shares automatically.</span></form></div>` : ""}
<div class="panel"><h3>Meat records</h3>
${records.length ? `<table><tr><th>Group</th><th>Total</th><th>Members</th><th>Charity</th><th>Note</th><th>Actions</th></tr>
${records.map((r) => `<tr><td><b>${esc(r.gname)}</b></td><td>${r.total_weight_kg} kg</td><td>${r.member_kg} kg</td><td>${r.charity_kg} kg</td><td>${esc(r.note || "")}</td>
<td class="no-print">${user.role === "organiser" ? `<form class="inline-form" method="POST" action="/meat/${r.id}/delete" onsubmit="return confirm('Delete this meat record, collections and charity rows?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ""}</td></tr>`).join("")}</table>` : '<p class="empty">No meat recorded yet \u2014 record it once a group is slaughtered.</p>'}</div>
<div class="panel"><h3>Per-member collection</h3>
<table><tr><th>Member</th><th>Group</th><th>Weight</th><th>Collected</th><th>Receiver</th><th>Signed off</th><th>Action</th></tr>
${rows.map((r) => `<tr>
<td>${esc(r.mname)}</td><td>${esc(r.gname)}</td><td>${r.weight_kg} kg</td>
<td>${r.collected ? '<span class="badge b-Paid">Collected</span>' : '<span class="badge b-Pending">Pending</span>'}</td>
<td>${esc(r.receiver_name || "")}</td><td>${r.signed_off ? "Yes" : "No"}</td>
<td class="no-print">${r.collected ? r.collected_date || "" : user.role === "member" ? `<form class="inline-form" method="POST" action="/meat/collection/${r.id}/collect"><input type="hidden" name="receiver_name" value="${esc(r.mname)}"><button type="submit" class="btn-small green">I collected my meat</button></form>` : `<form class="inline-form" method="POST" action="/meat/collection/${r.id}/collect"><input name="receiver_name" placeholder="Receiver name" required style="width:130px"><button type="submit" class="btn-small green">Mark collected</button></form>`}</td>
</tr>`).join("")}
</table></div>
${user.role !== "member" ? `<div class="panel"><h3>Charity third-share</h3>
${charityRows.length ? `<table><tr><th>Group</th><th>Recipient</th><th>Weight</th><th>Kind</th><th>Date</th><th>Note</th></tr>
${charityRows.map((r) => `<tr><td>${esc(r.gname)}</td><td>${esc(r.recipient)}</td><td>${r.weight_kg} kg</td><td>${esc(r.kind)}</td><td>${esc(r.dist_date || "")}</td><td>${esc(r.note || "")}</td></tr>`).join("")}</table>` : '<p class="empty">No charity distribution recorded yet.</p>'}
<form method="POST" action="/meat/charity/new" style="margin-top:12px"><input type="hidden" name="_idem" value="${ctoken}">
<div class="form-grid">
<div><label>Group</label><select name="group_id" required>${await dbAll(c, "SELECT id, name FROM groups WHERE id IN (SELECT group_id FROM meat) ORDER BY id").then((gs) => gs.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join(""))}</select></div>
<div><label>Recipient</label><input name="recipient" required maxlength="120" placeholder="e.g. Fatima Bibi (widow)"></div>
<div><label>Weight (kg)</label><input name="weight_kg" type="number" min="1" required></div>
<div><label>Kind</label><select name="kind"><option>Family</option><option>Madrasa</option><option>Masjid</option></select></div>
<div><label>Date</label><input name="dist_date" type="date" value="${todayISO()}"></div>
<div><label>Note</label><input name="note" maxlength="150"></div>
</div><button type="submit">Add charity distribution</button></form></div>` : ""}`;
  return c.html(layout(user, "meat", "Meat distribution", body));
});
app.post("/meat/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "meat-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "meat", "Meat", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const groupId = parseInt(String(form.group_id || "0"), 10);
  const total = parseInt(String(form.total_weight_kg || "0"), 10) || 0;
  const memberKg = parseInt(String(form.member_kg || "0"), 10) || 0;
  const charityKg = parseInt(String(form.charity_kg || "0"), 10) || 0;
  if (total <= 0 || memberKg + charityKg !== total) {
    return c.html(layout(c.get("user"), "meat", "Meat", '<div class="alert red">Members\u2019 kg + charity kg must equal the total weight.</div>'), 400);
  }
  const g = await dbFirst(c, "SELECT * FROM groups WHERE id = ?", groupId);
  if (!g) return c.text("Group not found", 404);
  const r = await dbRun(
    c,
    "INSERT INTO meat (group_id, total_weight_kg, member_kg, charity_kg, note) VALUES (?, ?, ?, ?, ?)",
    groupId,
    total,
    memberKg,
    charityKg,
    String(form.note || "").trim()
  );
  const members = await dbAll(c, "SELECT * FROM members WHERE group_id = ?", groupId);
  for (const m of members) {
    const kg = Math.round(memberKg * m.shares / g.shares);
    await dbRun(
      c,
      "INSERT INTO meat_collection (group_id, member_id, weight_kg, collected, receiver_name, signed_off, collected_date) VALUES (?, ?, ?, 0, ?, 0, ?)",
      groupId,
      m.id,
      kg,
      "",
      ""
    );
  }
  return c.redirect("/meat", 302);
});
app.post("/meat/collection/:id/collect", requireRole("organiser", "manager", "member"), async (c) => {
  const form = await c.req.parseBody();
  const user = c.get("user");
  const row = await dbFirst(c, "SELECT * FROM meat_collection WHERE id = ?", c.req.param("id"));
  if (!row) return c.text("Collection not found", 404);
  if (user.role === "member" && Number(user.member_id) !== Number(row.member_id)) {
    return c.html(layout(user, "meat", "Not allowed", '<div class="alert">You can only mark your own meat collected.</div>'), 403);
  }
  await dbRun(
    c,
    "UPDATE meat_collection SET collected = 1, receiver_name = ?, signed_off = 1, collected_date = ? WHERE id = ?",
    String(form.receiver_name || "").trim() || (await dbFirst(c, "SELECT name FROM members WHERE id = ?", row.member_id))?.name || "",
    todayISO(),
    row.id
  );
  return c.redirect("/meat", 302);
});
app.post("/meat/charity/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "charity-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "meat", "Meat", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(
    c,
    "INSERT INTO charity (group_id, recipient, weight_kg, kind, dist_date, note) VALUES (?, ?, ?, ?, ?, ?)",
    parseInt(String(form.group_id || "0"), 10),
    String(form.recipient || "").trim(),
    Math.max(1, parseInt(String(form.weight_kg || "0"), 10) || 1),
    String(form.kind || "Family"),
    String(form.dist_date || todayISO()),
    String(form.note || "").trim()
  );
  return c.redirect("/meat", 302);
});
app.post("/meat/:id/delete", requireRole("organiser"), async (c) => {
  const r = await dbFirst(c, "SELECT * FROM meat WHERE id = ?", c.req.param("id"));
  if (!r) return c.text("Meat record not found", 404);
  await dbRun(c, "DELETE FROM meat_collection WHERE group_id = ?", r.group_id);
  await dbRun(c, "DELETE FROM charity WHERE group_id = ?", r.group_id);
  await dbRun(c, "DELETE FROM meat WHERE id = ?", r.id);
  return c.redirect("/meat", 302);
});
app.get("/money", requireRole("organiser", "manager"), async (c) => {
  const user = c.get("user");
  const m = await seasonMoney(c);
  const [perGroup, costsByCat, expenses] = await Promise.all([
    dbAll(c, `SELECT g.id, g.name, g.total_cost, g.status, COALESCE(SUM(m.paid),0) AS paid,
      (SELECT COALESCE(SUM(amount),0) FROM costs WHERE group_id = g.id) AS costs
      FROM groups g LEFT JOIN members m ON m.group_id = g.id GROUP BY g.id ORDER BY g.id`),
    dbAll(c, `SELECT category, COALESCE(SUM(amount),0) AS total, COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END),0) AS paid FROM costs GROUP BY category ORDER BY total DESC`),
    dbAll(c, "SELECT * FROM expenses ORDER BY expense_date DESC")
  ]);
  const expToken = await idemToken(c, "expense-new");
  const groupsForExpense = await dbAll(c, "SELECT id, name FROM groups ORDER BY id");
  const body = `
<div class="cards">
<div class="card"><div class="k">Total dues</div><div class="v">${money(m.totalDues)}</div></div>
<div class="card"><div class="k">Collected</div><div class="v green">${money(m.collected)}</div></div>
<div class="card"><div class="k">Dues outstanding</div><div class="v ${m.duesOutstanding > 0 ? "red" : "green"}">${money(m.duesOutstanding)}</div></div>
<div class="card"><div class="k">Total costs</div><div class="v">${money(m.totalCosts)}</div></div>
<div class="card"><div class="k">Costs paid</div><div class="v">${money(m.costsPaid)}</div></div>
<div class="card"><div class="k">Costs payable</div><div class="v">${money(m.costsPayable)}</div></div>
<div class="card"><div class="k">Total outstanding</div><div class="v red">${money(m.outstanding)}</div></div>
<div class="card"><div class="k">Donations</div><div class="v green">${money(m.donations)}</div></div>
<div class="card"><div class="k">Cash on hand</div><div class="v">${money(m.cashOnHand)}</div></div>
</div>
<div class="panel"><h3>How the outstanding is made up</h3>
<p>Member dues still to collect: <b>${money(m.duesOutstanding)}</b> + costs still to pay: <b>${money(m.costsPayable)}</b> = <b>${money(m.outstanding)}</b>.</p>
<p style="color:#8a8371;font-size:13px">The season balances exactly when all dues are collected: total dues ${money(m.totalDues)} = total costs ${money(m.totalCosts)}. Donations (${money(m.donations)}) are a separate charity ledger \u2014 see Donations.</p></div>
<div class="panel"><h3>Per-group P&L</h3>
<table><tr><th>Group</th><th>Status</th><th>Dues</th><th>Collected</th><th>Outstanding</th><th>Costs</th><th>Costs paid</th><th>Surplus / deficit</th></tr>
${perGroup.map((g) => {
    const out = g.total_cost - g.paid;
    const surplus = g.paid - g.costs;
    return `<tr><td>${esc(g.name)}</td><td><span class="badge b-${esc(g.status)}">${esc(g.status)}</span></td>
<td>${money(g.total_cost)}</td><td>${money(g.paid)}</td><td class="${out > 0 ? "red" : "green"}">${money(out)}</td>
<td>${money(g.costs)}</td><td>${money(g.costs_paid ?? 0)}</td><td class="${surplus >= 0 ? "green" : "red"}">${money(surplus)}</td></tr>`;
  }).join("")}
</table></div>
<div class="panel"><h3>Costs by category</h3>
<table><tr><th>Category</th><th>Total</th><th>Paid</th><th>Payable</th></tr>
${costsByCat.map((r) => `<tr><td>${esc(r.category)}</td><td>${money(r.total)}</td><td>${money(r.paid)}</td><td>${money(r.total - r.paid)}</td></tr>`).join("")}
</table></div>
<div class="panel"><h3>Extra expenses</h3>
<form method="POST" action="/expenses/new" style="margin-bottom:12px"><input type="hidden" name="_idem" value="${expToken}">
<div class="form-grid">
<div><label>Category</label><input name="category" required maxlength="80" placeholder="e.g. Mandi entry fee"></div>
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" required></div>
<div><label>Group (optional)</label><select name="group_id"><option value="">\u2014 Season \u2014</option>${groupsForExpense.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></div>
<div><label>Date</label><input name="expense_date" type="date" value="${todayISO()}" required></div>
<div><label>Note</label><input name="note" maxlength="150"></div>
</div><button type="submit">Add expense</button></form>
${expenses.length ? `<table><tr><th>Date</th><th>Category</th><th>Group</th><th>Amount</th><th>Note</th><th>Actions</th></tr>
${expenses.map((e) => `<tr><td>${esc(e.expense_date)}</td><td>${esc(e.category)}</td><td>${e.group_id || "\u2014"}</td><td>${money(e.amount)}</td><td>${esc(e.note || "")}</td><td class="no-print"><form class="inline-form" method="POST" action="/expenses/${e.id}/delete" onsubmit="return confirm('Delete this expense?')"><button type="submit" class="btn-small danger">Delete</button></form></td></tr>`).join("")}</table>` : '<p class="empty">No extra expenses recorded yet.</p>'}
<p class="no-print"><a class="btn-small green" href="/reports/pl">Season P&L report (printable)</a></p></div>`;
  return c.html(layout(user, "money", "Money & P&L", body));
});
app.post("/expenses/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "expense-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "money", "Money & P&L", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const amount = parseInt(String(form.amount || "0"), 10) || 0;
  if (amount <= 0) return c.html(layout(c.get("user"), "money", "Money & P&L", '<div class="alert red">A valid amount is required.</div>'), 400);
  const gid = parseInt(String(form.group_id || "0"), 10) || null;
  await dbRun(
    c,
    "INSERT INTO expenses (category, amount, group_id, expense_date, note) VALUES (?, ?, ?, ?, ?)",
    String(form.category || "").trim(),
    amount,
    gid,
    String(form.expense_date || todayISO()),
    String(form.note || "").trim()
  );
  return c.redirect("/money", 302);
});
app.post("/expenses/:id/delete", requireRole("organiser", "manager"), async (c) => {
  await dbRun(c, "DELETE FROM expenses WHERE id = ?", c.req.param("id"));
  return c.redirect("/money", 302);
});
app.get("/donations", requireRole("organiser", "manager"), async (c) => {
  const user = c.get("user");
  const [rows, total] = await Promise.all([
    dbAll(c, "SELECT * FROM donations ORDER BY donation_date DESC, id DESC"),
    dbFirst(c, "SELECT COALESCE(SUM(amount),0) AS v FROM donations")
  ]);
  const token = await idemToken(c, "donation-new");
  const body = `
<div class="cards"><div class="card"><div class="k">Total donations</div><div class="v green">${money(total.v)}</div></div>
<div class="card"><div class="k">Donors</div><div class="v">${rows.length}</div></div></div>
<div class="panel"><h3>+ Record a donation</h3>
<form method="POST" action="/donations/new"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Donor name</label><input name="donor_name" required maxlength="100"></div>
<div><label>Phone</label><input name="phone" maxlength="20"></div>
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" required></div>
<div><label>Method</label><select name="method"><option>Cash</option><option>Bank transfer</option><option>JazzCash</option></select></div>
<div><label>Date</label><input name="donation_date" type="date" value="${todayISO()}" required></div>
<div><label>Purpose</label><input name="purpose" maxlength="120" placeholder="e.g. Charity meat for the poor"></div>
</div><button type="submit">Record donation</button></form></div>
<div class="panel"><h3>Donations</h3>
<table><tr><th>Donor</th><th>Phone</th><th>Amount</th><th>Method</th><th>Date</th><th>Purpose</th><th>Actions</th></tr>
${rows.map((d) => `<tr><td>${esc(d.donor_name)}</td><td>${esc(d.phone || "")}</td><td>${money(d.amount)}</td><td>${esc(d.method)}</td><td>${esc(d.donation_date)}</td><td>${esc(d.purpose || "")}</td>
<td class="no-print"><a class="btn-small" href="/donations/${d.id}/edit">Edit</a>
${user.role === "organiser" ? `<form class="inline-form" method="POST" action="/donations/${d.id}/delete" onsubmit="return confirm('Delete this donation?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ""}</td></tr>`).join("")}
</table></div>`;
  return c.html(layout(user, "donations", "Donations", body));
});
app.post("/donations/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "donation-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "donations", "Donations", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(
    c,
    "INSERT INTO donations (donor_name, phone, amount, method, donation_date, purpose, note) VALUES (?, ?, ?, ?, ?, ?, ?)",
    String(form.donor_name || "").trim(),
    String(form.phone || "").trim(),
    Math.max(1, parseInt(String(form.amount || "0"), 10) || 1),
    String(form.method || "Cash"),
    String(form.donation_date || todayISO()),
    String(form.purpose || "").trim(),
    ""
  );
  return c.redirect("/donations", 302);
});
app.get("/donations/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const d = await dbFirst(c, "SELECT * FROM donations WHERE id = ?", c.req.param("id"));
  if (!d) return c.text("Donation not found", 404);
  const token = await idemToken(c, "donation-edit");
  return c.html(layout(c.get("user"), "donations", "Edit donation", `
<div class="panel"><h3>Edit donation \u2014 ${esc(d.donor_name)}</h3>
<form method="POST" action="/donations/${d.id}/edit"><input type="hidden" name="_idem" value="${token}">
<div class="form-grid">
<div><label>Donor name</label><input name="donor_name" required maxlength="100" value="${esc(d.donor_name)}"></div>
<div><label>Phone</label><input name="phone" maxlength="20" value="${esc(d.phone || "")}"></div>
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" value="${d.amount}" required></div>
<div><label>Method</label><select name="method">${["Cash", "Bank transfer", "JazzCash"].map((m) => `<option ${m === d.method ? "selected" : ""}>${m}</option>`).join("")}</select></div>
<div><label>Date</label><input name="donation_date" type="date" value="${esc(d.donation_date)}" required></div>
<div><label>Purpose</label><input name="purpose" maxlength="120" value="${esc(d.purpose || "")}"></div>
</div><button type="submit">Save changes</button> <a class="btn-small" href="/donations">Back</a></form></div>`));
});
app.post("/donations/:id/edit", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "donation-edit");
  if (!idem.ok) return c.html(layout(c.get("user"), "donations", "Donations", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  await dbRun(
    c,
    "UPDATE donations SET donor_name = ?, phone = ?, amount = ?, method = ?, donation_date = ?, purpose = ? WHERE id = ?",
    String(form.donor_name || "").trim(),
    String(form.phone || "").trim(),
    Math.max(1, parseInt(String(form.amount || "0"), 10) || 1),
    String(form.method || "Cash"),
    String(form.donation_date || todayISO()),
    String(form.purpose || "").trim(),
    c.req.param("id")
  );
  return c.redirect("/donations", 302);
});
app.post("/donations/:id/delete", requireRole("organiser"), async (c) => {
  await dbRun(c, "DELETE FROM donations WHERE id = ?", c.req.param("id"));
  return c.redirect("/donations", 302);
});
app.get("/madaris", requireRole("organiser", "manager"), async (c) => {
  const user = c.get("user");
  const [list, donors] = await Promise.all([
    dbAll(c, "SELECT * FROM madrasa ORDER BY id"),
    dbAll(c, "SELECT d.*, m.name AS mname FROM madrasa_donors d JOIN madrasa m ON m.id = d.madrasa_id ORDER BY d.id")
  ]);
  const token = await idemToken(c, "madrasa-donor-new");
  const body = `
${list.map((md) => {
    const ds = donors.filter((d) => d.madrasa_id === md.id);
    const total = ds.reduce((a, d) => a + d.amount, 0);
    return `<div class="panel"><h3>${esc(md.name)}</h3>
<p>Contact: ${esc(md.contact || "")} \xB7 Animals pooled: <b>${md.animals_pooled}</b> \xB7 Meat to kitchen: <b>${md.meat_kitchen_kg} kg</b> \xB7 Meat to the poor: <b>${md.meat_poor_kg} kg</b></p>
<p>${esc(md.note || "")}</p>
<div class="cards"><div class="card"><div class="k">Donors</div><div class="v">${ds.length}</div></div>
<div class="card"><div class="k">Total pledged</div><div class="v green">${money(total)}</div></div></div>
<table><tr><th>Receipt</th><th>Donor</th><th>Phone</th><th>Amount</th><th>Date</th><th>Actions</th></tr>
${ds.map((d) => `<tr><td>${esc(d.receipt_no)}</td><td>${esc(d.donor_name)}</td><td>${esc(d.phone || "")}</td><td>${money(d.amount)}</td><td>${esc(d.donation_date)}</td>
<td class="no-print"><a class="btn-small" href="/madaris/receipt/${d.id}">Receipt</a>
${user.role === "organiser" ? `<form class="inline-form" method="POST" action="/madaris/donor/${d.id}/delete" onsubmit="return confirm('Delete this donor?')"><button type="submit" class="btn-small danger">Delete</button></form>` : ""}</td></tr>`).join("")}
</table>
<form method="POST" action="/madaris/donor/new" style="margin-top:12px"><input type="hidden" name="_idem" value="${token}">
<input type="hidden" name="madrasa_id" value="${md.id}">
<div class="form-grid">
<div><label>Donor name</label><input name="donor_name" required maxlength="100"></div>
<div><label>Phone</label><input name="phone" maxlength="20"></div>
<div><label>Amount (Rs)</label><input name="amount" type="number" min="1" required></div>
<div><label>Date</label><input name="donation_date" type="date" value="${todayISO()}" required></div>
</div><button type="submit">Add donor</button></form>
<p style="color:#8a8371;font-size:13px">The madrasa collective runs its own account \u2014 its pledges are NOT mixed into the season money on the Money page.</p></div>`;
  }).join("")}`;
  return c.html(layout(user, "madaris", "Madaris", body));
});
app.post("/madaris/donor/new", requireRole("organiser", "manager"), async (c) => {
  const form = await c.req.parseBody();
  const idem = await consumeIdem(c, String(form._idem || ""), "madrasa-donor-new");
  if (!idem.ok) return c.html(layout(c.get("user"), "madaris", "Madaris", `<div class="alert red">${idemError(idem.reason)}</div>`), 409);
  const maxR = await dbFirst(c, "SELECT COALESCE(MAX(id),0) AS v FROM madrasa_donors");
  const receipt = "M-" + String((maxR.v || 0) + 1).padStart(3, "0");
  await dbRun(
    c,
    "INSERT INTO madrasa_donors (madrasa_id, donor_name, phone, amount, receipt_no, donation_date) VALUES (?, ?, ?, ?, ?, ?)",
    parseInt(String(form.madrasa_id || "0"), 10),
    String(form.donor_name || "").trim(),
    String(form.phone || "").trim(),
    Math.max(1, parseInt(String(form.amount || "0"), 10) || 1),
    receipt,
    String(form.donation_date || todayISO())
  );
  return c.redirect("/madaris", 302);
});
app.post("/madaris/donor/:id/delete", requireRole("organiser"), async (c) => {
  await dbRun(c, "DELETE FROM madrasa_donors WHERE id = ?", c.req.param("id"));
  return c.redirect("/madaris", 302);
});
app.get("/madaris/receipt/:id", requireRole("organiser", "manager"), async (c) => {
  const d = await dbFirst(c, "SELECT d.*, m.name AS mname FROM madrasa_donors d JOIN madrasa m ON m.id = d.madrasa_id WHERE d.id = ?", c.req.param("id"));
  if (!d) return c.text("Donor not found", 404);
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  return c.html(reportPage(`${esc(d.mname)} \u2014 Donor receipt ${esc(d.receipt_no)}`, org, `
<table><tr><th>Receipt no.</th><td>${esc(d.receipt_no)}</td></tr>
<tr><th>Madrasa</th><td>${esc(d.mname)}</td></tr>
<tr><th>Donor</th><td>${esc(d.donor_name)}</td></tr>
<tr><th>Phone</th><td>${esc(d.phone || "\u2014")}</td></tr>
<tr><th>Date</th><td>${esc(d.donation_date)}</td></tr>
<tr><th>Amount received</th><td><b>${money(d.amount)}</b></td></tr></table>
<p style="margin-top:28px">Received by: ______________________ &nbsp;&nbsp; Organiser: ${esc(org.organiser_name)} \xB7 ${esc(org.organiser_phone)}</p>`));
});
app.get("/reminders", requireRole("organiser", "manager", "member"), async (c) => {
  const user = c.get("user");
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  let pending, slots, meatReady;
  if (user.role === "member") {
    const me = await dbFirst(c, "SELECT m.*, g.name AS gname, g.share_rate FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?", user.member_id);
    pending = me && me.shares * me.share_rate - me.paid > 0 ? [{ ...me, due: me.shares * me.share_rate - me.paid }] : [];
    slots = await dbAll(c, "SELECT s.*, g.name AS gname, q.name AS qname FROM slots s JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id WHERE s.group_id = ? ORDER BY s.slot_date, s.slot_time", me ? me.group_id : 0);
    meatReady = await dbAll(c, "SELECT mc.*, g.name AS gname FROM meat_collection mc JOIN groups g ON g.id = mc.group_id WHERE mc.member_id = ? AND mc.collected = 0", user.member_id);
  } else {
    [pending, slots, meatReady] = await Promise.all([
      dbAll(c, `SELECT m.*, g.name AS gname, g.share_rate, (m.shares * g.share_rate - m.paid) AS due FROM members m JOIN groups g ON g.id = m.group_id WHERE (m.shares * g.share_rate - m.paid) > 0 AND g.status != 'Cancelled' ORDER BY due DESC`),
      dbAll(c, `SELECT s.*, g.name AS gname, q.name AS qname FROM slots s JOIN groups g ON g.id = s.group_id JOIN qasai q ON q.id = s.qasai_id WHERE s.status = 'Scheduled' ORDER BY s.slot_date, s.slot_time`),
      dbAll(c, `SELECT mc.*, m.name AS mname, g.name AS gname FROM meat_collection mc JOIN members m ON m.id = mc.member_id JOIN groups g ON g.id = mc.group_id WHERE mc.collected = 0`)
    ]);
  }
  const body = `
<div class="panel"><h3>Payment due (${pending.length})</h3>
${pending.length ? `<table><tr><th>Member</th><th>Group</th><th>Balance due</th><th>Message</th><th>Send</th></tr>
${pending.map((p) => {
    const msg = `Assalam-o-Alaikum ${p.name}, your qurbani share balance of ${money(p.due)} for ${p.gname} (${org.season}) is pending. Please pay at your earliest. \u2014 ${org.organiser_name}`;
    return `<tr><td>${esc(p.name)}</td><td>${esc(p.gname)}</td><td class="red">${money(p.due)}</td>
<td style="max-width:340px">${esc(msg)}</td>
<td class="no-print">${waBtn(p.phone, msg, "WhatsApp")} <button type="button" class="btn-small" onclick="copyText(this, ${JSON.stringify(msg)})">Copy</button></td></tr>`;
  }).join("")}</table>` : '<p class="empty">No pending payments.</p>'}</div>
<div class="panel"><h3>Slaughter slot confirmations (${slots.length})</h3>
${slots.length ? `<table><tr><th>Group</th><th>Day / date / time</th><th>Qasai</th><th>Message</th><th>Send</th></tr>
${slots.map((s) => {
    const msg = `Assalam-o-Alaikum, your qurbani slaughter for ${s.gname} is confirmed: ${s.slot_day}, ${s.slot_date} at ${s.slot_time}, ${s.location || ""}. Qasai: ${s.qname}. \u2014 ${org.organiser_name}`;
    return `<tr><td>${esc(s.gname)}</td><td>${esc(s.slot_day)} \xB7 ${esc(s.slot_date)} \xB7 ${esc(s.slot_time)}</td><td>${esc(s.qname)}</td>
<td style="max-width:340px">${esc(msg)}</td>
<td class="no-print"><button type="button" class="btn-small" onclick="copyText(this, ${JSON.stringify(msg)})">Copy</button></td></tr>`;
  }).join("")}</table>` : '<p class="empty">No upcoming slots.</p>'}</div>
<div class="panel"><h3>Meat collection ready (${meatReady.length})</h3>
${meatReady.length ? `<table><tr><th>Member</th><th>Group</th><th>Weight</th><th>Message</th><th>Send</th></tr>
${meatReady.map((r) => {
    const msg = `Assalam-o-Alaikum ${r.mname || r.name}, your qurbani meat (${r.weight_kg} kg) for ${r.gname} is ready for collection. Please collect it today. \u2014 ${org.organiser_name}`;
    return `<tr><td>${esc(r.mname || r.name)}</td><td>${esc(r.gname)}</td><td>${r.weight_kg} kg</td>
<td style="max-width:340px">${esc(msg)}</td>
<td class="no-print">${waBtn(r.phone, msg, "WhatsApp")} <button type="button" class="btn-small" onclick="copyText(this, ${JSON.stringify(msg)})">Copy</button></td></tr>`;
  }).join("")}</table>` : '<p class="empty">No meat waiting for collection.</p>'}</div>`;
  return c.html(layout(user, "reminders", "Reminders", body));
});
function reportPage(title, org, bodyHtml) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - Qurbani Hissa Manager</title>
<style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#faf6ef;color:#2b2b26;padding:28px}
.sheet{max-width:880px;margin:0 auto;background:#fffdf8;border:1px solid #e3dcc9;border-radius:10px;padding:32px 36px;box-shadow:0 2px 12px rgba(60,50,20,.08)}
h1{color:#1b5e3b;font-size:22px;margin:0 0 2px}h2{color:#1b5e3b;font-size:16px;margin:22px 0 8px}
.meta{color:#8a8371;font-size:13px;margin:0 0 18px}
table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0}
th{text-align:left;padding:9px 10px;background:#eef3ec;color:#1b5e3b;font-size:12px;text-transform:uppercase;letter-spacing:.5px;border-bottom:2px solid #1b5e3b}
td{padding:8px 10px;border-bottom:1px solid #ece5d3;vertical-align:top}
tr.total td{font-weight:700;border-top:2px solid #1b5e3b;border-bottom:2px solid #1b5e3b;background:#eef3ec}
.red{color:#b3261e;font-weight:600}.green{color:#1b5e3b;font-weight:600}
.sig{margin-top:36px;display:flex;justify-content:space-between;font-size:14px}
.sig div{border-top:1px solid #2b2b26;padding-top:6px;min-width:200px}
.actions{max-width:880px;margin:14px auto 0;display:flex;gap:8px}
button{background:#1b5e3b;color:#fff;border:0;border-radius:6px;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer}
a.btn{display:inline-block;background:#fffdf8;color:#2b2b26;border:1px solid #cfc7ae;border-radius:6px;padding:8px 14px;font-size:14px;font-weight:600;text-decoration:none}
.footer{margin-top:24px;color:#8a8371;font-size:12px;text-align:center}
@media screen and (max-width:760px){
  *,*::before,*::after{box-sizing:border-box}
  body{padding:12px}
  .sheet{padding:20px 16px}
  table:not(.kv){display:block;overflow-x:auto}
  table:not(.kv) th,table:not(.kv) td{padding:8px 6px;overflow-wrap:break-word}
  table.kv,table.kv tbody,table.kv tr{display:block}
  table.kv th,table.kv td{display:block;width:100%;padding-left:10px;padding-right:10px;overflow-wrap:break-word}
  table.kv th{padding-top:8px;padding-bottom:0;border-bottom:0;background:none;font-size:11px}
  table.kv td{padding-top:2px;padding-bottom:10px}
  .sig{flex-direction:column;gap:24px}
  .sig div{min-width:0;width:100%}
  .actions{flex-wrap:wrap}
}
@media print{body{background:#fff;padding:0}.sheet{border:0;box-shadow:none;border-radius:0;padding:0}.actions,.footer{display:none}}
</style></head><body>
<div class="sheet">
<h1>${esc(org.organiser_name)}</h1>
<p class="meta">${esc(org.season)} \xB7 ${esc(org.organiser_phone)} \xB7 ${todayISO()}</p>
<h1 style="font-size:18px">${esc(title)}</h1>
${bodyHtml}
<div class="footer">Qurbani ka hisaab, sab ke saamne.</div>
</div>
<div class="actions"><button onclick="window.print()">Print / Save as PDF</button><a class="btn" href="/reports">Back to reports</a></div>
</body></html>`;
}
app.get("/reports", requireRole("organiser", "manager"), async (c) => {
  const user = c.get("user");
  const [groups, members] = await Promise.all([
    dbAll(c, "SELECT id, name FROM groups ORDER BY id"),
    dbAll(c, "SELECT id, name FROM members ORDER BY id")
  ]);
  const body = `
<div class="panel"><h3>Reports \u2014 printable HTML tables</h3>
<p style="color:#8a8371;font-size:13px">Every report opens as a clean, print-ready page with proper tables and PKR formatting. Print it or save it as PDF to give to a customer. No raw JSON is ever offered as an export.</p></div>
<div class="panel"><h3>Per-group sheet</h3>
${groups.map((g) => `<p><a class="btn-small green" href="/reports/group/${g.id}">${esc(g.name)} \u2014 member + payment + meat sheet</a></p>`).join("")}</div>
<div class="panel"><h3>Season reports</h3>
<p><a class="btn-small green" href="/reports/pl">Season P&L</a>
<a class="btn-small green" href="/reports/qasai">Qasai payment sheet</a>
<a class="btn-small green" href="/reports/charity">Charity distribution list</a>
<a class="btn-small green" href="/reports/madrasa">Madrasa collective report</a></p></div>
<div class="panel"><h3>Member receipts</h3>
${members.map((m) => `<p><a class="btn-small" href="/reports/receipt/${m.id}">${esc(m.name)} \u2014 receipt</a></p>`).join("")}</div>`;
  return c.html(layout(user, "reports", "Reports & Exports", body));
});
app.get("/reports/group/:id", requireRole("organiser", "manager"), async (c) => {
  const gm = await groupMoney(c, c.req.param("id"));
  if (!gm) return c.text("Group not found", 404);
  const g = gm.group;
  const [members, payments, meatRec, coll, charityRows, slots] = await Promise.all([
    dbAll(c, "SELECT * FROM members WHERE group_id = ? ORDER BY id", g.id),
    dbAll(c, "SELECT p.*, m.name AS mname FROM payments p JOIN members m ON m.id = p.member_id WHERE p.group_id = ? ORDER BY p.payment_date", g.id),
    dbFirst(c, "SELECT * FROM meat WHERE group_id = ?", g.id),
    dbAll(c, "SELECT mc.*, m.name AS mname FROM meat_collection mc JOIN members m ON m.id = mc.member_id WHERE mc.group_id = ?", g.id),
    dbAll(c, "SELECT * FROM charity WHERE group_id = ?", g.id),
    dbAll(c, "SELECT s.*, q.name AS qname FROM slots s JOIN qasai q ON q.id = s.qasai_id WHERE s.group_id = ?", g.id)
  ]);
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  const bodyHtml = `
<table class="kv"><tr><th>Group</th><td>${esc(g.name)}</td><th>Animal</th><td>${esc(g.animal_type)}</td></tr>
<tr><th>Status</th><td>${esc(g.status)}</td><th>Slaughter date</th><td>${esc(g.slaughter_date || "\u2014")}</td></tr>
<tr><th>Shares</th><td>${g.shares} \xD7 ${money(g.share_rate)}</td><th>Total cost</th><td><b>${money(g.total_cost)}</b></td></tr></table>
<h2>Members &amp; payments</h2>
<table><tr><th>Member</th><th>Phone</th><th>CNIC</th><th>Shares</th><th>Share value</th><th>Paid</th><th>Balance</th><th>Status</th></tr>
${members.map((m) => {
    const t = m.shares * g.share_rate;
    const due = t - m.paid;
    return `<tr><td>${esc(m.name)}</td><td>${esc(m.phone || "")}</td><td>${fmtCnic(m.cnic)}</td><td>${m.shares}</td><td>${money(t)}</td><td>${money(m.paid)}</td><td class="${due > 0 ? "red" : "green"}">${money(due)}</td><td>${payStatus(m.shares, g.share_rate, m.paid)}</td></tr>`;
  }).join("")}
<tr class="total"><td colspan="5">Group total</td><td>${money(gm.collected)}</td><td>${money(gm.duesOutstanding)}</td><td></td></tr></table>
<h2>Payments received</h2>
<table><tr><th>Receipt</th><th>Date</th><th>Member</th><th>Method</th><th>Amount</th></tr>
${payments.map((p) => `<tr><td>${esc(p.receipt_no || "")}</td><td>${esc(p.payment_date)}</td><td>${esc(p.mname)}</td><td>${esc(p.method)}</td><td>${money(p.amount)}</td></tr>`).join("")}
<tr class="total"><td colspan="4">Total received</td><td>${money(gm.collected)}</td></tr></table>
<h2>Costs</h2>
<table><tr><th>Category</th><th>Note</th><th>Amount</th><th>Paid</th></tr>
${(await dbAll(c, "SELECT * FROM costs WHERE group_id = ?", g.id)).map((co) => `<tr><td>${esc(co.category)}</td><td>${esc(co.note || "")}</td><td>${money(co.amount)}</td><td>${co.paid ? "Yes" : "No"}</td></tr>`).join("")}
<tr class="total"><td colspan="2">Total costs</td><td>${money(gm.costs)}</td><td></td></tr></table>
<h2>Slaughter slots</h2>
${slots.length ? `<table><tr><th>Day</th><th>Date</th><th>Time</th><th>Qasai</th><th>Status</th></tr>${slots.map((s) => `<tr><td>${esc(s.slot_day)}</td><td>${esc(s.slot_date)}</td><td>${esc(s.slot_time)}</td><td>${esc(s.qname)}</td><td>${esc(s.status)}</td></tr>`).join("")}</table>` : "<p>Not scheduled yet.</p>"}
<h2>Meat distribution</h2>
${meatRec ? `<p>Total meat: <b>${meatRec.total_weight_kg} kg</b> \xB7 members: ${meatRec.member_kg} kg \xB7 charity: ${meatRec.charity_kg} kg</p>
<table><tr><th>Member</th><th>Weight</th><th>Collected</th><th>Receiver</th><th>Signed off</th></tr>
${coll.map((r) => `<tr><td>${esc(r.mname)}</td><td>${r.weight_kg} kg</td><td>${r.collected ? "Yes" : "No"}</td><td>${esc(r.receiver_name || "")}</td><td>${r.signed_off ? "Yes" : "No"}</td></tr>`).join("")}</table>` : "<p>Meat not distributed yet.</p>"}
${charityRows.length ? `<h2>Charity third-share</h2><table><tr><th>Recipient</th><th>Weight</th><th>Kind</th><th>Date</th></tr>${charityRows.map((r) => `<tr><td>${esc(r.recipient)}</td><td>${r.weight_kg} kg</td><td>${esc(r.kind)}</td><td>${esc(r.dist_date || "")}</td></tr>`).join("")}</table>` : ""}
<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Checked by<br>______________________</div></div>`;
  return c.html(reportPage(`${esc(g.name)} \u2014 Group sheet`, org, bodyHtml));
});
app.get("/reports/pl", requireRole("organiser", "manager"), async (c) => {
  const m = await seasonMoney(c);
  const [perGroup, costsByCat] = await Promise.all([
    dbAll(c, `SELECT g.name, g.total_cost, g.status, COALESCE(SUM(mm.paid),0) AS paid, (SELECT COALESCE(SUM(amount),0) FROM costs WHERE group_id = g.id) AS costs FROM groups g LEFT JOIN members mm ON mm.group_id = g.id GROUP BY g.id ORDER BY g.id`),
    dbAll(c, "SELECT category, COALESCE(SUM(amount),0) AS total, COALESCE(SUM(CASE WHEN paid = 1 THEN amount ELSE 0 END),0) AS paid FROM costs GROUP BY category ORDER BY total DESC")
  ]);
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  const bodyHtml = `
<h2>Income</h2>
<table><tr><th>Item</th><th>Expected</th><th>Received</th><th>Outstanding</th></tr>
<tr><td>Share dues (all groups)</td><td>${money(m.totalDues)}</td><td>${money(m.collected)}</td><td>${money(m.duesOutstanding)}</td></tr>
<tr><td>Donations (charity ledger)</td><td>\u2014</td><td>${money(m.donations)}</td><td>\u2014</td></tr>
<tr class="total"><td>Total</td><td>${money(m.totalDues)}</td><td>${money(m.collected + m.donations)}</td><td>${money(m.duesOutstanding)}</td></tr></table>
<h2>Costs</h2>
<table><tr><th>Category</th><th>Total</th><th>Paid</th><th>Payable</th></tr>
${costsByCat.map((r) => `<tr><td>${esc(r.category)}</td><td>${money(r.total)}</td><td>${money(r.paid)}</td><td>${money(r.total - r.paid)}</td></tr>`).join("")}
<tr class="total"><td>Total costs</td><td>${money(m.totalCosts)}</td><td>${money(m.costsPaid)}</td><td>${money(m.costsPayable)}</td></tr></table>
<h2>Per-group summary</h2>
<table><tr><th>Group</th><th>Status</th><th>Dues</th><th>Collected</th><th>Costs</th><th>Surplus / deficit</th></tr>
${perGroup.map((g) => `<tr><td>${esc(g.name)}</td><td>${esc(g.status)}</td><td>${money(g.total_cost)}</td><td>${money(g.paid)}</td><td>${money(g.costs)}</td><td class="${g.paid - g.costs >= 0 ? "green" : "red"}">${money(g.paid - g.costs)}</td></tr>`).join("")}
<tr class="total"><td colspan="2">Season total</td><td>${money(m.totalDues)}</td><td>${money(m.collected)}</td><td>${money(m.totalCosts)}</td><td>${money(m.collected - m.totalCosts)}</td></tr></table>
<h2>Bottom line</h2>
<table><tr><th>Item</th><th>Amount</th></tr>
<tr><td>Cash on hand (collected \u2212 costs paid)</td><td>${money(m.cashOnHand)}</td></tr>
<tr><td>Total outstanding (dues ${money(m.duesOutstanding)} + costs payable ${money(m.costsPayable)})</td><td><b>${money(m.outstanding)}</b></td></tr>
<tr><td>Season result when all dues are collected (dues ${money(m.totalDues)} \u2212 costs ${money(m.totalCosts)})</td><td><b>${money(m.totalDues - m.totalCosts)}</b></td></tr></table>
<p style="color:#8a8371;font-size:13px">Donations are a separate charity ledger and are not counted in the season P&amp;L above.</p>
<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Checked by<br>______________________</div></div>`;
  return c.html(reportPage("Season P&L", org, bodyHtml));
});
app.get("/reports/qasai", requireRole("organiser", "manager"), async (c) => {
  const fees = await dbAll(c, `SELECT co.*, g.name AS gname, q.name AS qname, q.phone AS qphone FROM costs co JOIN groups g ON g.id = co.group_id LEFT JOIN slots s ON s.group_id = co.group_id LEFT JOIN qasai q ON q.id = s.qasai_id WHERE co.category = 'Qasai fee' GROUP BY co.id ORDER BY co.id`);
  const total = fees.reduce((a, f) => a + f.amount, 0);
  const paidTotal = fees.filter((f) => f.paid).reduce((a, f) => a + f.amount, 0);
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  const bodyHtml = `
<table><tr><th>Group</th><th>Qasai</th><th>Phone</th><th>Fee</th><th>Status</th></tr>
${fees.map((f) => `<tr><td>${esc(f.gname)}</td><td>${esc(f.qname || "\u2014")}</td><td>${esc(f.qphone || "")}</td><td>${money(f.amount)}</td><td>${f.paid ? "Paid" : "Unpaid"}</td></tr>`).join("")}
<tr class="total"><td colspan="3">Total qasai fees</td><td>${money(total)}</td><td>Paid ${money(paidTotal)} \xB7 Unpaid ${money(total - paidTotal)}</td></tr></table>
<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Qasai signature<br>______________________</div></div>`;
  return c.html(reportPage("Qasai payment sheet", org, bodyHtml));
});
app.get("/reports/charity", requireRole("organiser", "manager"), async (c) => {
  const rows = await dbAll(c, "SELECT ch.*, g.name AS gname FROM charity ch JOIN groups g ON g.id = ch.group_id ORDER BY ch.dist_date, ch.id");
  const totalKg = rows.reduce((a, r) => a + r.weight_kg, 0);
  const donations = await dbFirst(c, "SELECT COALESCE(SUM(amount),0) AS v FROM donations");
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  const bodyHtml = `
<p>Donations received for charity meat: <b>${money(donations.v)}</b></p>
<table><tr><th>Group</th><th>Recipient</th><th>Weight</th><th>Kind</th><th>Date</th><th>Note</th></tr>
${rows.map((r) => `<tr><td>${esc(r.gname)}</td><td>${esc(r.recipient)}</td><td>${r.weight_kg} kg</td><td>${esc(r.kind)}</td><td>${esc(r.dist_date || "")}</td><td>${esc(r.note || "")}</td></tr>`).join("")}
<tr class="total"><td colspan="2">Total charity meat given</td><td>${totalKg} kg</td><td colspan="3"></td></tr></table>
<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Received by<br>______________________</div></div>`;
  return c.html(reportPage("Charity distribution list", org, bodyHtml));
});
app.get("/reports/receipt/:memberId", requireRole("organiser", "manager"), async (c) => {
  const m = await dbFirst(c, "SELECT m.*, g.name AS gname, g.share_rate, g.animal_type FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?", c.req.param("memberId"));
  if (!m) return c.text("Member not found", 404);
  const payments = await dbAll(c, "SELECT * FROM payments WHERE member_id = ? ORDER BY payment_date", m.id);
  const total = m.shares * m.share_rate;
  const due = total - m.paid;
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  const bodyHtml = `
<table class="kv"><tr><th>Member</th><td>${esc(m.name)}</td><th>Group</th><td>${esc(m.gname)} (${esc(m.animal_type)})</td></tr>
<tr><th>Phone</th><td>${esc(m.phone || "\u2014")}</td><th>CNIC</th><td>${fmtCnic(m.cnic)}</td></tr>
<tr><th>Shares</th><td>${m.shares} \xD7 ${money(m.share_rate)}</td><th>Share value</th><td><b>${money(total)}</b></td></tr></table>
<h2>Payments</h2>
<table><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Amount</th></tr>
${payments.map((p) => `<tr><td>${esc(p.receipt_no || "")}</td><td>${esc(p.payment_date)}</td><td>${esc(p.method)}</td><td>${money(p.amount)}</td></tr>`).join("")}
<tr class="total"><td colspan="3">Total paid</td><td>${money(m.paid)}</td></tr>
<tr><td colspan="3">Balance due</td><td class="${due > 0 ? "red" : "green"}"><b>${money(due)}</b></td></tr></table>
<div class="sig"><div>Received by<br>${esc(org.organiser_name)} \xB7 ${esc(org.organiser_phone)}</div><div>Member signature<br>______________________</div></div>`;
  return c.html(reportPage(`Receipt \u2014 ${esc(m.name)}`, org, bodyHtml));
});
app.get("/reports/madrasa", requireRole("organiser", "manager"), async (c) => {
  const [list, donors] = await Promise.all([
    dbAll(c, "SELECT * FROM madrasa ORDER BY id"),
    dbAll(c, "SELECT d.*, m.name AS mname FROM madrasa_donors d JOIN madrasa m ON m.id = d.madrasa_id ORDER BY d.id")
  ]);
  const org = await getSettings(c, ["organiser_name", "organiser_phone", "season"]);
  const bodyHtml = list.map((md) => {
    const ds = donors.filter((d) => d.madrasa_id === md.id);
    const total = ds.reduce((a, d) => a + d.amount, 0);
    return `<h2>${esc(md.name)}</h2>
<p>Contact: ${esc(md.contact || "")} \xB7 Animals pooled: <b>${md.animals_pooled}</b> \xB7 Meat to kitchen: <b>${md.meat_kitchen_kg} kg</b> \xB7 Meat to the poor: <b>${md.meat_poor_kg} kg</b></p>
<table><tr><th>Receipt</th><th>Donor</th><th>Phone</th><th>Amount</th><th>Date</th></tr>
${ds.map((d) => `<tr><td>${esc(d.receipt_no)}</td><td>${esc(d.donor_name)}</td><td>${esc(d.phone || "")}</td><td>${money(d.amount)}</td><td>${esc(d.donation_date)}</td></tr>`).join("")}
<tr class="total"><td colspan="3">Total pledged</td><td>${money(total)}</td><td></td></tr></table>`;
  }).join("") + `<div class="sig"><div>Organiser<br>${esc(org.organiser_name)}</div><div>Madrasa representative<br>______________________</div></div>`;
  return c.html(reportPage("Madrasa collective report", org, bodyHtml));
});
app.get("/settings", requireRole("organiser"), async (c) => {
  const user = c.get("user");
  const s = await getSettings(c, ["organiser_name", "organiser_phone", "season", "cow_shares", "goat_shares", "camel_shares", "member_share_ratio", "charity_share_ratio", "default_qasai_rate_cow", "default_qasai_rate_goat", "payment_methods", "groq_api_key", "groq_model"]);
  const groqSet = !!s.groq_api_key;
  const body = `
<div class="panel"><h3>Season &amp; organiser</h3>
<form method="POST" action="/settings">
<div class="form-grid">
<div><label>Organiser name</label><input name="organiser_name" value="${esc(s.organiser_name)}" required></div>
<div><label>Organiser phone</label><input name="organiser_phone" value="${esc(s.organiser_phone)}"></div>
<div><label>Season</label><input name="season" value="${esc(s.season)}" required></div>
<div><label>Cow shares</label><input name="cow_shares" type="number" min="1" max="7" value="${esc(s.cow_shares)}"></div>
<div><label>Goat shares</label><input name="goat_shares" type="number" min="1" max="7" value="${esc(s.goat_shares)}"></div>
<div><label>Camel shares</label><input name="camel_shares" type="number" min="1" max="7" value="${esc(s.camel_shares)}"></div>
<div><label>Members' meat share</label><input name="member_share_ratio" value="${esc(s.member_share_ratio)}"></div>
<div><label>Charity meat share</label><input name="charity_share_ratio" value="${esc(s.charity_share_ratio)}"></div>
<div><label>Default qasai rate / cow (Rs)</label><input name="default_qasai_rate_cow" type="number" min="0" value="${esc(s.default_qasai_rate_cow)}"></div>
<div><label>Default qasai rate / goat (Rs)</label><input name="default_qasai_rate_goat" type="number" min="0" value="${esc(s.default_qasai_rate_goat)}"></div>
<div><label>Payment methods (comma separated)</label><input name="payment_methods" value="${esc(s.payment_methods)}"></div>
</div><button type="submit">Save settings</button></form></div>
<div class="panel"><h3>Qurbani chatbot (Groq)</h3>
<p>${groqSet ? '<span class="badge b-Paid">Connected</span> A Groq API key is saved.' : '<span class="badge b-Pending">Not connected</span> The chat widget replies "Chatbot not connected yet" until a key is added.'}</p>
<form method="POST" action="/settings/groq">
<div class="form-grid">
<div><label>Groq API key (leave blank to keep the current one)</label><input name="groq_api_key" type="password" placeholder="${groqSet ? "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 (saved)" : "gsk_..."}"></div>
<div><label>Model</label><input name="groq_model" value="${esc(s.groq_model)}"></div>
</div><button type="submit">Save chatbot key</button></form>
<p style="color:#8a8371;font-size:13px">Get a free key at console.groq.com/keys. The key is never shown on this page once saved.</p></div>
<div class="panel"><h3>Data</h3>
<p><a class="btn-small" href="/settings/backup">Download backup (JSON)</a> <span style="color:#8a8371;font-size:13px">Owner-only backup of all data. This is NOT a customer export \u2014 customer exports are the printable HTML reports.</span></p>
<form method="POST" action="/settings/reset-demo" onsubmit="return confirm('Reset ALL data back to the demo dataset?')"><button type="submit" class="btn-small danger">Reset demo data</button></form></div>`;
  return c.html(layout(user, "settings", "Settings", body));
});
app.post("/settings", requireRole("organiser"), async (c) => {
  const form = await c.req.parseBody();
  const keys = ["organiser_name", "organiser_phone", "season", "cow_shares", "goat_shares", "camel_shares", "member_share_ratio", "charity_share_ratio", "default_qasai_rate_cow", "default_qasai_rate_goat", "payment_methods"];
  for (const k of keys) {
    await dbRun(c, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", k, String(form[k] ?? ""));
  }
  return c.redirect("/settings", 302);
});
app.post("/settings/groq", requireRole("organiser"), async (c) => {
  const form = await c.req.parseBody();
  const key = String(form.groq_api_key || "").trim();
  if (key) await dbRun(c, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", "groq_api_key", key);
  await dbRun(c, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", "groq_model", String(form.groq_model || "openai/gpt-oss-120b"));
  return c.redirect("/settings", 302);
});
app.get("/settings/backup", requireRole("organiser"), async (c) => {
  const tables = ["groups", "members", "animals", "qasai", "slots", "meat", "meat_collection", "charity", "payments", "costs", "expenses", "donations", "madrasa", "madrasa_donors", "settings"];
  const out = { app: "qurbani-hissa-manager", exported_at: (/* @__PURE__ */ new Date()).toISOString() };
  for (const t of tables) out[t] = await dbAll(c, `SELECT * FROM ${t}`);
  return c.json(out, 200, { "Content-Disposition": 'attachment; filename="qurbani-backup.json"' });
});
app.post("/settings/reset-demo", requireRole("organiser"), async (c) => {
  const user = c.get("user");
  const token = getCookie(c, SESSION_COOKIE);
  for (const stmt of SEED) {
    await c.env.DB.prepare(stmt).run();
  }
  if (token && user) {
    await dbRun(
      c,
      "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
      token,
      user.id,
      Date.now(),
      Date.now() + SESSION_TTL_MS
    );
  }
  return c.redirect("/dashboard", 302);
});
app.get("/roles", requireRole("organiser"), async (c) => {
  const body = `
<div class="panel"><h3>Role permissions (enforced server-side on every route)</h3>
<table><tr><th>Capability</th><th>Organiser</th><th>Manager</th><th>Member</th></tr>
${[
    ["Dashboard", "Everything", "Everything", "Own share only"],
    ["Groups", "Create / edit / cancel / delete", "Create / edit / cancel", "Own group, read-only"],
    ["Members", "Full CRUD + payments", "Add / edit + payments", "Own record only"],
    ["Animals", "Full CRUD", "Full CRUD", "No access"],
    ["Qasai", "Full CRUD + mark fee paid", "Full CRUD + mark fee paid", "No access"],
    ["Slaughter", "Book / edit / delete", "Book / edit / delete", "No access"],
    ["Meat distribution", "Record + mark collected", "Record + mark collected", "Mark own meat collected"],
    ["Money & P&L", "Full access", "Full access", "No access"],
    ["Donations", "Full CRUD", "Full CRUD", "No access"],
    ["Madaris", "Full access", "Full access", "No access"],
    ["Reminders", "All reminders", "All reminders", "Own reminders only"],
    ["Reports & Exports", "All reports", "All reports", "No access"],
    ["Settings / Roles / demo reset", "Yes", "No", "No"],
    ["Chatbot", "All data", "All data", "Own data only"]
  ].map(([cap, o, m, mb]) => `<tr><td>${cap}</td><td>${o}</td><td>${m}</td><td>${mb}</td></tr>`).join("")}
</table></div>
<div class="panel"><h3>Demo accounts</h3>
<table><tr><th>Username</th><th>Password</th><th>Role</th><th>Scope</th></tr>
<tr><td>organiser</td><td>qurbani123</td><td>Organiser</td><td>Everything</td></tr>
<tr><td>manager</td><td>manager123</td><td>Manager</td><td>Everything except Settings / Roles / demo reset / group &amp; member delete</td></tr>
<tr><td>member</td><td>member123</td><td>Member</td><td>Ahmed Iqbal (m1) \u2014 own group, own share, own payment &amp; meat status only</td></tr>
</table></div>`;
  return c.html(layout(c.get("user"), "roles", "Roles", body));
});
app.notFound((c) => c.html(layout(c.get("user") || { display_name: "Guest", role: "none" }, "", "Not found", '<div class="alert">That page does not exist.</div>'), 404));
var index_default = app;
export {
  index_default as default
};
