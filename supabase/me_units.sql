-- MOG: which stores each MarginEdge location covers (schema_v28.sql's mog.me_units).
--
-- WHO RUNS IT: a maintainer, once, after schema_v28.sql: pasted in the Supabase SQL Editor, or
-- through Sebastian's connector on his go. Re-running it changes nothing, and a store that
-- doesn't exist yet is skipped.
--
-- MarginEdge keeps one location ("restaurant unit") for both stores at a place, BOH and FOH,
-- so each location below covers two stores. The ids are MarginEdge's restaurantUnitId, read
-- from its API on 2026-12-01; each intake call refreshes the name as MarginEdge shows it.
--   Roll Play - Rosslyn        rpr, rprfo
--   Roll Play - Tysons         rpt, rptfo
--   Roll Play - Falls Church   rpfr, rpfrf   (the Founders stores)
--   Teas'n You                 tnyt, tnytf   (the Tysons stores)
--   Teas'n You - Rockville     tnyr, tnyrf
-- Not linked: Lei'd Poke Tysons FOH (leidtysonsf: no invoice of its MarginEdge location has come in,
-- read 2026-12-23; link it here and in mog.sr_stores once it orders), ăn and Nue/Chasin' Tails (no MOG store).
-- A wrong pair is fixed with an update on mog.me_units.

insert into mog.me_units (me_unit_id, slug, me_unit_name)
select v.unit, v.slug, v.name
  from (values
    (816797027::bigint,  'rpr',   'Roll Play - Rosslyn'),
    (816797027::bigint,  'rprfo', 'Roll Play - Rosslyn'),
    (816794595::bigint,  'rpt',   'Roll Play - Tysons'),
    (816794595::bigint,  'rptfo', 'Roll Play - Tysons'),
    (377809630::bigint,  'rpfr',  'Roll Play - Falls Church'),
    (377809630::bigint,  'rpfrf', 'Roll Play - Falls Church'),
    (816796374::bigint,  'tnyt',  'Teas''n You'),
    (816796374::bigint,  'tnytf', 'Teas''n You'),
    (1294808633::bigint, 'tnyr',  'Teas''n You - Rockville'),
    (1294808633::bigint, 'tnyrf', 'Teas''n You - Rockville')
  ) as v(unit, slug, name)
 where exists (select 1 from mog.stores s where s.slug = v.slug)
on conflict (me_unit_id, slug) do nothing;

-- What's linked now.
select u.me_unit_id, u.me_unit_name, string_agg(u.slug, ', ' order by u.slug) as stores
  from mog.me_units u
 group by u.me_unit_id, u.me_unit_name
 order by u.me_unit_name;
