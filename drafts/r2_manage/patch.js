'use strict';
// The fixes this review proposes, put into host.js on its way to the browser (no file is changed):  PATCH=1 node m1_review.js rprfo .
const fs = require('fs'), path = require('path');
const swap = (s, a, b) => { if (s.split(a).length !== 2) throw new Error('patch: not found once: ' + a.slice(0, 60)); return s.replace(a, () => b); };
const patched = src => {
  let s = src.replace(/\r\n/g, '\n');
  // 1. the note as the server has it now, not this page's copy of it
  s = swap(s, 'if (!(now.data.reviews || []).some(x => x.id === r.id)) {', 'const fresh = (now.data.reviews || []).find(x => x.id === r.id);\n        if (!fresh) {');
  s = swap(s, 'const plan = reviewOps(r, now.data.tables);', 'const plan = reviewOps(fresh, now.data.tables);');
  // 2. leaving waits for an Apply that is out
  s = swap(s, 'async function doReview(r, status) {\n    reviewBusy(true);', 'async function doReview(r, status) {\n    reviewBusy(true);\n    let next = null;\n    const wait = go => { next = go; }, free = () => { if (window.MGE_LEAVE_GUARD === wait) window.mgeSetLeaveGuard_(null); };\n    if (status === \'applied\' && !window.MGE_LEAVE_GUARD) window.mgeSetLeaveGuard_(wait);');
  s = swap(s, '    } catch (e) {\n      reviewBusy(false);\n      if (e.message === \'SESSION_EXPIRED\'', '    } catch (e) {\n      free();\n      reviewBusy(false);\n      if (e.message === \'SESSION_EXPIRED\'');
  // 3. "Stay" in the browser's own question: the buttons come back
  s = swap(s, "if (status === 'applied') { window.location.reload(); return; }", "if (status === 'applied') { free(); if (next) next(); else window.location.reload(); setTimeout(function () { reviewBusy(false); }, 1500); return; }");
  s = swap(s, "function () { window.location.reload(); });\n          return;", "function () { free(); window.location.reload(); setTimeout(function () { reviewBusy(false); }, 1500); });\n          return;");
  // 4. Dismiss of a note that no longer waits says so (no reload: typing on a page by itself stays)
  s = swap(s, "    H.reviews = H.reviews.filter(x => x.id !== r.id);\n    renderReviews();\n    if (typeof window.MOG_OVERVIEW_REFRESH === 'function') window.MOG_OVERVIEW_REFRESH();\n  }",
    "    H.reviews = H.reviews.filter(x => x.id !== r.id);\n    renderReviews();\n    if (typeof window.MOG_OVERVIEW_REFRESH === 'function') window.MOG_OVERVIEW_REFRESH();\n    if (gone) say('This one is no longer waiting for review: it was applied, dismissed or changed again on a phone.', 'Esto ya no está por revisar: se aplicó, se descartó o se cambió otra vez en un teléfono.', { en: 'Dismiss', es: 'Descartar' });\n  }");
  s = swap(s, "if (!m.ok && m.error !== 'Not waiting for review') throw refused(m);", "if (!m.ok && m.error !== 'Not waiting for review') throw refused(m);\n      gone = !m.ok;");
  s = swap(s, 'async function doReview(r, status) {\n    reviewBusy(true);', 'async function doReview(r, status) {\n    reviewBusy(true);\n    let gone = false;');
  return s;
};
const wrap = open => async o => {
  const T = await open(o);
  if (process.env.PATCH) await T.ctx.route(/\/editor\/host\.js/, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: patched(fs.readFileSync(path.join(process.cwd(), 'template/editor/host.js'), 'utf8')) }));
  return T;
};
module.exports = { wrap, patched };
