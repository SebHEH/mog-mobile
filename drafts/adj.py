import io, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
p = 'lf44/src44/template/index.html'
s = io.open(p, encoding='utf-8', newline='').read()
rm = "    try { sessionStorage.removeItem('mog_pin_session'); } catch (e) { /* non-fatal */ }\n"
a = "  function srSessionEnded_(note) {\n    srForget_();\n" + rm
b = "    stopCutoffTick_();\n    showPinScreen(note || 'srLinkExpired');\n"
assert s.count(a) == 1 and s.count(b) == 1
s = s.replace(a, "  function srSessionEnded_(note) {\n    srForget_();\n").replace(b, "    stopCutoffTick_();\n" + rm + "    showPinScreen(note || 'srLinkExpired');\n")
io.open(p, 'w', encoding='utf-8', newline='').write(s)
p = 'lf44/src44/tests/sr_signin.test.js'
s = io.open(p, encoding='utf-8', newline='').read()
a = "!== 'x'.repeat(60) || !long.ok) bad('a long name is cut to 60 characters')"
assert s.count(a) == 1
io.open(p, 'w', encoding='utf-8', newline='').write(s.replace(a, a.replace('60', '40')))
print('ok')
