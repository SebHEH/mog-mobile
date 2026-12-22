import io, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
def rep(p, pairs):
    s = io.open(p, encoding='utf-8', newline='').read()
    for a, b in pairs:
        assert s.count(a) == 1, (p, s.count(a), a[:60])
        s = s.replace(a, b)
    io.open(p, 'w', encoding='utf-8', newline='').write(s)
T = 'lf44/src44/supabase/tests/'
rep(T + 'smoke_v32.sql', [(
"""    perform pg_temp.chk('counts: on hand above 100000 or below 0 is stored blank',
      pg_temp.has32('ITEM-0001', c0) and pg_temp.count32('ITEM-0001', c0) is null
        and pg_temp.has32('ITEM-0002', c0) and pg_temp.count32('ITEM-0002', c0) is null, r);
""",
"""    perform pg_temp.chk('counts: on hand above 100000 or below 0 is skipped (v44): the count before stays',
      (r -> 'data' ->> 'saved')::int = 0 and pg_temp.count32('ITEM-0001', c0) = 3
        and not pg_temp.has32('ITEM-0002', c0), r);
""")])
rep(T + 'smoke_v38.sql', [
("'code: a long name is cut to 60 characters, with no space left at the end'", "'code: a long name is cut to 40 characters (v44), with no space left at the end'"),
("= repeat('x', 60)", "= repeat('x', 40)"),
("length(pg_temp.code38(code3) ->> 'name') <= 60", "length(pg_temp.code38(code3) ->> 'name') <= 40"),
])
print('ok')
