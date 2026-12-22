'use strict';
// The proposed edits, as find / replace on template/index.html, template/sw.js and sw.js.
const T = 'template/index.html', SW = 'template/sw.js', HUBSW = 'sw.js';
module.exports = {
  T, SW, HUBSW,
  '#118': [[T, "    try { localStorage.removeItem(liveNameKey_()); } catch (e) { /* non-fatal */ }\n",
    "    // The location's other side too: the switch copied the name there\n    // (goSide_; audit #118).\n" +
    "    try {\n      localStorage.removeItem(liveNameKey_());\n      const sib = siblingSide_();\n" +
    "      if (sib) localStorage.removeItem('mog_name_' + sib.slug);\n    } catch (e) { /* non-fatal */ }\n"]],
  '#120': [[T, "    try { localStorage.removeItem('mog_hub_last_slug'); }\n    catch (e) { /* non-fatal */ }\n    window.location.href = '../?force_picker=1';\n  }\n\n  // Bounce back",
    "    // The Manage session goes too, as Sign out drops it (audits #47, #120).\n" +
    "    try {\n      localStorage.removeItem('mog_hub_last_slug');\n      localStorage.removeItem('mog_edit_token');\n      localStorage.removeItem('mog_edit_lang');\n    }\n" +
    "    catch (e) { /* non-fatal */ }\n    window.location.href = '../?force_picker=1';\n  }\n\n  // Bounce back"]],
  '#121': [[SW, "keys.filter(k => k.indexOf('mog-') === 0 && !allow.has(k))",
    "keys.filter(k => k.indexOf('mog-') === 0 && k.indexOf('mog-hub-') !== 0 && !allow.has(k))"]],
  '#122': [
    [SW, "    const resp = await fetch(req);\n    if (resp && (resp.ok || resp.type === 'opaque')) {\n" +
         "      // CDN responses are often opaque (no-cors: the CSS <link> has no\n      // crossorigin), and an opaque answer's ok is always false. Cache\n" +
         "      // them anyway (audit #51); they render correctly even though we\n      // can't read their contents in JS.\n",
         "    // By address, so it's a CORS request: the CSS <link> has no crossorigin,\n    // and its own answer would be opaque, a failed one looking like a good\n" +
         "    // one (audits #51, #122). jsdelivr allows every origin.\n    const resp = await fetch(req.url);\n    if (resp && resp.ok) {\n"],
    [HUBSW, "      return fetch(req).then(resp => {\n        if (resp && (resp.ok || resp.type === 'opaque')) {\n",
            "      // By address (CORS), so a failed file is told from a good one (audit #122).\n      return fetch(req.url).then(resp => {\n        if (resp && resp.ok) {\n"]
  ],
  '#123': [[T, "    const btn = $('pin-submit');\n    if (!pin) return;\n",
    "    const btn = $('pin-submit');\n    if (!pin || btn.disabled) return;   // Enter again while a try is out (audit #123)\n"]]
};
