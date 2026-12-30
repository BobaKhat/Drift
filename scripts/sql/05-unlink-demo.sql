-- scripts/sql/05-unlink-demo.sql
-- Unlink 27 dead-preview demo tracks from the DEMO playlists only (playlists.user_id = 'demo',
-- i.e. Demo 1 / Demo 2). public.tracks is a SHARED cache: these exact track rows are also linked by
-- import playlists under other user_ids, so the track rows must survive. We delete only the
-- playlist_tracks rows that join a demo playlist to one of these 27 tracks. Left fully intact:
-- the tracks rows themselves, set_tracks, set_connections, and every non-demo (import) playlist.
--
-- Atomic (begin/commit) with two self-guards; if either raises, the whole transaction rolls back
-- and nothing changes:
--   G1  aborts unless exactly 27 source='demo' track rows match the (name, artist) list below.
--   G2  aborts unless EVERY playlist_tracks row about to be deleted belongs to a user_id='demo' playlist.
-- Run in the Supabase SQL Editor (service role bypasses RLS, so DELETE is permitted there).

begin;

-- 1) Resolve the 27 demo track rows, matched by (name, artist) with source='demo'.
create temporary table _unlink_tracks on commit drop as
select t.id
from public.tracks t
join (values
    ('TESLA', 'Mau P'),
    ('TOXIC', 'Roddy Lima, ATIANA'),
    ('miserable all the time', 'rad cat'),
    ('LIGHTS GO OUT', 'John Summit'),
    ('palm of my hands - Odd Mob Remix', 'John Summit, Odd Mob, venbee'),
    ('No Broke Boys', 'Disco Lines, Tinashe'),
    ('Tennis Court - Flume Remix', 'Lorde, Flume'),
    ('Sex Sells - Extended Mix', 'SIDEPIECE'),
    ('The Rhythm of the Night', 'Alesso'),
    ('Stay', 'FISHER'),
    ('Say My Name - Sub Focus Remix', 'Morgan Seatree, Sub Focus'),
    ('Angel', 'Dimension, Sub Focus, NGHTMRE, Mougleta'),
    ('The Less I Know The Better', 'Mau P'),
    ('My Love - Rework', 'it''s murph'),
    ('On & On', 'Chris Lake, Yael Watchman'),
    ('Psycho', 'Chris Lake'),
    ('Jungle', 'Chris Lake, Black Lotus'),
    ('Heavy', 'Armin van Buuren, JOA'),
    ('Breathe Deeper', 'Tame Impala'),
    ('Yes I''m Changing', 'Tame Impala'),
    ('A Moment Apart', 'ODESZA'),
    ('Sun Models', 'ODESZA, Madelyn Grant'),
    ('Bloom', 'ODESZA'),
    ('Line Of Sight', 'ODESZA, WYNNE, Mansionair'),
    ('See You Again (feat. Kali Uchis)', 'Tyler, The Creator, Kali Uchis'),
    ('Snap My Finger (feat. PinkPantheress)', 'KAYTRANADA, PinkPantheress'),
    ('disco tits', 'Tove Lo')
) as removed(name, artist)
  on t.name = removed.name and t.artist = removed.artist
where t.source = 'demo';

do $$
begin
  if (select count(*) from _unlink_tracks) <> 27 then
    raise exception 'G1 safety stop: expected 27 source=demo tracks, found %. Nothing changed.',
      (select count(*) from _unlink_tracks);
  end if;
end $$;

-- 2) The exact playlist_tracks rows to remove: these tracks, but ONLY where the owning playlist is a
--    demo playlist (user_id='demo'). Import playlists are excluded here by construction.
create temporary table _unlink_links on commit drop as
select pt.id, pt.playlist_id
from public.playlist_tracks pt
join _unlink_tracks ut on ut.id = pt.track_id
join public.playlists p on p.id = pt.playlist_id
where p.user_id = 'demo';

-- G2: re-verify every row we're about to delete resolves to a user_id='demo' playlist. Can only fire
-- if step 2 were widened by a later edit; it protects the import links no matter what.
do $$
begin
  if exists (
    select 1 from _unlink_links l
    join public.playlists p on p.id = l.playlist_id
    where p.user_id is distinct from 'demo'
  ) then
    raise exception 'G2 safety stop: a target link is not in a user_id=demo playlist. Nothing changed.';
  end if;
end $$;

-- 3) Remove only those demo links (by primary key).
delete from public.playlist_tracks pt
using _unlink_links l
where pt.id = l.id;

-- 4) Report (SQL Editor 'Messages' tab): links removed, and proof the same 27 tracks are still
--    linked by import playlists so those imports keep these songs.
do $$
declare removed_links int; surviving_import_links int;
begin
  select count(*) into removed_links from _unlink_links;
  select count(*) into surviving_import_links
  from public.playlist_tracks pt
  join _unlink_tracks ut on ut.id = pt.track_id
  join public.playlists p on p.id = pt.playlist_id
  where p.user_id <> 'demo';
  raise notice 'Removed % demo link(s). % import link(s) to these 27 tracks remain intact.',
    removed_links, surviving_import_links;
end $$;

commit;
