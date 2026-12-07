const LANG_CODES = new Set([
  "ab", "ace", "ach", "af", "sq", "alz", "am", "ar", "hy", "as", "awa", "ay",
  "az", "ban", "bm", "ba", "eu", "btx", "bts", "bbc", "be", "bem", "bn", "bew",
  "bho", "bik", "bs", "br", "bg", "bua", "yue", "ca", "ceb", "ny", "zh-cn",
  "zh-tw", "cv", "co", "crh", "hr", "cs", "da", "din", "dv", "doi", "dov",
  "nl", "dz", "eo", "et", "ee", "fj", "tl", "fi", "fr", "fr-fr", "fr-ca",
  "fy", "ff", "gaa", "gl", "lg", "ka", "de", "el", "gn", "gu", "ht", "cnh",
  "ha", "haw", "he", "hil", "hi", "hmn", "hu", "hrx", "is", "ig", "ilo", "id",
  "ga", "it", "ja", "jv", "kn", "pam", "kk", "km", "cgg", "rw", "ktu", "gom",
  "ko", "kri", "ku", "ckb", "ky", "lo", "ltg", "la", "lv", "lij", "li", "ln",
  "lt", "lmo", "luo", "lb", "mk", "mai", "mak", "mg", "ms", "ms-arab", "ml",
  "mt", "mi", "mr", "chm", "mni-mtei", "min", "lus", "mn", "my", "nr", "new",
  "ne", "nso", "no", "nus", "oc", "or", "om", "pag", "pap", "ps", "fa", "pl",
  "pt", "pt-pt", "pt-br", "pa", "pa-arab", "qu", "rom", "ro", "rn", "ru", "sm",
  "sg", "sa", "gd", "sr", "st", "crs", "shn", "sn", "scn", "szl", "sd", "si",
  "sk", "sl", "so", "es", "su", "sw", "ss", "sv", "tg", "ta", "tt", "te",
  "tet", "th", "ti", "ts", "tn", "tr", "tk", "ak", "uk", "ur", "ug", "uz",
  "vi", "cy", "xh", "yi", "yo", "yua", "zu"
]);

const TLD_TOKEN_BINDINGS = {
  org: "LEADSTART_TOKEN_ORG",
  media: "LEADSTART_TOKEN_MEDIA",
  studio: "LEADSTART_TOKEN_STUDIO",
  shop: "LEADSTART_TOKEN_SHOP",
  network: "LEADSTART_TOKEN_NETWORK",
  business: "LEADSTART_TOKEN_BUSINESS",
};

// === WP STATELESS / GCS CONFIGURATION (.media ONLY) ===
const GCS_BUCKET = "assets.leadstart.org";
const CDN_DOMAIN = "cdn.leadstart.media";
const MEDIA_HOSTS = new Set([CDN_DOMAIN]);
const ASSET_EXT_RE = /\.(jpe?g|png|gif|webp|svg|ico|mp3|ogg|mp4|webm|mov|avi|wmv|mpe?g|mpg|woff2?|ttf|otf|eot|pdf|docx?|rtf|txt|css|js|json|xml)$/i;

// === WORDPRESS COOKIE CACHE CONFIGURATION ===
const CACHE_SECONDS = 604800; // 7 days

class ImgSrcRewriter {
  element(el) {
    const src = el.getAttribute("src");
    const dataSrc = el.getAttribute("data-src");
    const attrs = ["src", "srcset", "data-src", "data-srcset"];

    for (const attr of attrs) {
      const val = el.getAttribute(attr);
      if (val && val.includes(GCS_BUCKET)) {
        el.setAttribute(attr, val.replaceAll(GCS_BUCKET, CDN_DOMAIN));
      }
    }

    if (src && !dataSrc && src.includes(CDN_DOMAIN)) {
      el.setAttribute("data-src", src);
    }
  }
}

function isMediaOnlyHost(hostname) {
  return hostname.endsWith(".media") && MEDIA_HOSTS.has(hostname);
}

function getTokenForHost(hostname, env) {
  const match = hostname.match(/\.(org|media|studio|shop|network|business)$/);
  if (!match) return null;

  const bindingName = TLD_TOKEN_BINDINGS[match[1]];
  return bindingName ? env[bindingName] : null;
}

function hasBypassCookie(request) {
  const cookie = request.headers.get("Cookie");
  if (!cookie) return false;
  return (
    cookie.includes("wordpress_logged") ||
    cookie.includes("comment_") ||
    cookie.includes("wordpress_sec")
  );
}

async function handleMediaOffload(request, url) {
  const path = url.pathname + url.search;
  const isAdminRequest = path.includes("/wp-admin/") || path.includes("/wp-login.php");
  const isAsset = ASSET_EXT_RE.test(path);

  const gcsUrl = `https://storage.googleapis.com/${GCS_BUCKET}${path}`;
  const gcsResponse = await fetch(gcsUrl, {
    method: request.method,
    headers: request.headers,
    redirect: "follow",
  });

  if (isAdminRequest) {
    return gcsResponse;
  }

  const contentType = gcsResponse.headers.get("Content-Type") || "";
  if (!contentType.includes("text/html") || isAsset) {
    const headers = new Headers(gcsResponse.headers);
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Access-Control-Allow-Methods", "GET,HEAD,OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Cache-Control", "public, max-age=31536000, immutable");

    return new Response(gcsResponse.body, {
      status: gcsResponse.status,
      headers,
    });
  }

  return new HTMLRewriter()
    .on("img", new ImgSrcRewriter())
    .on("source", new ImgSrcRewriter())
    .transform(gcsResponse);
}

async function handleWordPressWithCookieCache(request) {
  if (hasBypassCookie(request)) {
    const bustedRequest = new Request(request, { cf: { cacheTtl: -1 } });
    const response = await fetch(bustedRequest);
    const newHeaders = new Headers(response.headers);
    newHeaders.append("wp-cache-busted", "true");

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: newHeaders,
    });
  }

  return fetch(new Request(request, { cf: { cacheTtl: CACHE_SECONDS } }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const hostname = url.hostname.toLowerCase();

    // 1. WP Stateless / GCS media offload strictly for .media hosts
    if (isMediaOnlyHost(hostname)) {
      return handleMediaOffload(request, url);
    }

    // 2. Language subdomain token injection across the six TLDs
    const labels = hostname.split(".");
    const candidateLang = labels.length >= 3 ? labels[0] : "";
    const lang = LANG_CODES.has(candidateLang) ? candidateLang : null;
    const token = getTokenForHost(hostname, env);

    if (lang && token) {
      const headers = new Headers(request.headers);
      headers.set("X-Leadstart-Lang", lang);
      headers.set("X-Leadstart-Token", token);
      headers.set("X-Forwarded-Host", hostname);

      const upstreamRequest = new Request(url.toString(), {
        method: request.method,
        headers,
        body: request.body,
        redirect: "manual",
      });

      return fetch(upstreamRequest);
    }

    // 3. WordPress cookie-aware edge caching across all other matched routes
    return handleWordPressWithCookieCache(request);
  },
};
