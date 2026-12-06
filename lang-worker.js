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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const hostname = url.hostname.toLowerCase();
    const labels = hostname.split(".");

    // Match leading subdomain label on hosts such as <lang>.example.com
    const candidateLang = labels.length >= 3 ? labels[0] : "";
    const lang = LANG_CODES.has(candidateLang) ? candidateLang : null;

    if (!lang) {
      return fetch(request);
    }

    const headers = new Headers(request.headers);

    // Replace with the exact header names specified by Leadstart Translate
    headers.set("X-Leadstart-Lang", lang);
    headers.set("X-Leadstart-Token", env.LEADSTART_TOKEN);
    headers.set("X-Forwarded-Host", hostname);

    const upstreamRequest = new Request(url.toString(), {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
    });

    return fetch(upstreamRequest);
  },
};