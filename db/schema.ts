import {sql} from 'drizzle-orm';
import {sqliteTable, text, integer, real, primaryKey, index, uniqueIndex} from 'drizzle-orm/sqlite-core';

export const music = sqliteTable('music', {
  owner:text('owner').notNull(),
  id:text('id').notNull(),
  objectKey:text('object_key').notNull(),
  title:text('title').notNull(),
  artist:text('artist').notNull(),
  album:text('album').notNull(),
  genre:text('genre').notNull().default(''),
  year:integer('year'),
  bpm:integer('bpm'),
  acoustic:text('acoustic'),
  duration:real('duration').notNull(),
  size:integer('size').notNull(),
  added:integer('added').notNull(),
  artwork:text('artwork'),
  catalogCode:text('catalog_code'),
  listenCode:text('listen_code'),
  shareId:text('share_id'),
  sharedAt:integer('shared_at'),
  revision:text('revision').notNull()
}, t=>[primaryKey({columns:[t.owner,t.id]}),index('music_recent').on(t.owner,t.added),
  index('music_catalog').on(t.owner,t.catalogCode),
  uniqueIndex('music_public_code').on(t.catalogCode).where(sql`${t.catalogCode} <> ''`),
  index('music_public_recent').on(t.added,t.id,t.catalogCode).where(sql`${t.catalogCode} <> ''`),
  uniqueIndex('music_listen_code').on(t.listenCode),uniqueIndex('music_share').on(t.shareId),index('music_feed').on(t.sharedAt,t.shareId)]);

export const collection = sqliteTable('collection', {
  owner:text('owner').primaryKey().notNull(),
  revision:text('revision').notNull(),
  playlistsIndexed:integer('playlists_indexed').notNull().default(0),
  data:text('data').notNull().default('{"favs":[],"lists":[]}')
});

// At most one paired importer and one active batch per account. No raw tokens.
export const importer = sqliteTable('music_import', {
  owner:text('owner').primaryKey().notNull(),
  digest:text('digest'),
  communityDigest:text('community_digest'),
  communityExpires:integer('community_expires'),
  expires:integer('expires').notNull().default(0),
  lease:text('lease'),
  leaseUntil:integer('lease_until').notNull().default(0)
}, t=>[uniqueIndex('music_import_grant').on(t.digest)]);

export const reports = sqliteTable('music_reports', {
  shareId:text('share_id').notNull(),
  reporter:text('reporter').notNull(),
  reason:text('reason').notNull(),
  reported:integer('reported').notNull()
}, t=>[primaryKey({columns:[t.shareId,t.reporter]})]);

// An active output has a tab-scoped heartbeat. Commands never contain audio or URLs.
export const playerDevices = sqliteTable('player_devices', {
  owner:text('owner').notNull(),
  id:text('id').notNull(),
  secret:text('secret').notNull(),
  label:text('label').notNull(),
  updated:integer('updated').notNull(),
  state:text('state').notNull(),
  pending:text('pending'),
  sent:integer('sent').notNull().default(0),
  watched:integer('watched').notNull().default(0),
  commandId:text('command_id'),
  ack:text('ack'),
  result:text('result')
}, t=>[primaryKey({columns:[t.owner,t.id]}),index('player_online').on(t.owner,t.updated)]);

export const songRequests=sqliteTable('song_requests',{
  key:text('song_key').notNull(),
  voter:text('voter').notNull(),
  title:text('title').notNull(),
  artist:text('artist').notNull(),
  created:integer('created').notNull()
},t=>[primaryKey({columns:[t.key,t.voter]}),index('requests_voter').on(t.voter,t.created)])

// One time-limited event per host. Optimistic writes prevent lost votes.
export const liveJams=sqliteTable('live_jams',{
  owner:text('owner').primaryKey().notNull(),
  code:text('code').notNull(),
  expires:integer('expires').notNull(),
  version:integer('version').notNull(),
  catalog:text('catalog').notNull(),
  session:text('session').notNull()
},t=>[uniqueIndex('jam_invite').on(t.code),index('jam_expiry').on(t.expires)])

// Public playlist grants point to a single owner's existing collection.
// No audio, individual track links, or duplicated list of members is stored.
export const playlistLinks = sqliteTable('playlist_links',{
  owner:text('owner').notNull(),
  listed:integer('listed').notNull().default(0),
  listId:text('list_id').notNull(),
  code:text('code').notNull()
},t=>[primaryKey({columns:[t.owner,t.listId]}),uniqueIndex('playlist_links_code').on(t.code)])

// One rolling quota counter per account. Never persists prompts or the API credential.
export const radioUsage = sqliteTable('radio_usage', {
  owner:text('owner').primaryKey().notNull(),
  day:text('day').notNull(),
  attempts:integer('attempts').notNull(),
  lastRequest:integer('last_request').notNull()
});

// Daily caps on voice synthesis and voice discovery are independent of the radio.
export const voiceUsage = sqliteTable('voice_usage', {
  owner:text('owner').notNull(),
  action:text('action').notNull(),
  day:text('day').notNull(),
  attempts:integer('attempts').notNull(),
  lastRequest:integer('last_request').notNull()
},t=>[primaryKey({columns:[t.owner,t.action]})])

// A playback has one mutable row, even if the browser retries the final report.
// Only public catalogue keys and pseudonymous listeners enter this table.
export const playback = sqliteTable('playback', {
  listener:text('listener').notNull(),
  play:text('play').notNull(),
  code:text('code').notNull(),
  started:integer('started').notNull(),
  day:text('day').notNull(),
  hour:integer('hour').notNull(),
  member:integer('member').notNull(),
  context:text('context').notNull(),
  device:text('device').notNull(),
  via:text('via').notNull(),
  chosen:integer('chosen').notNull().default(0),
  seconds:integer('seconds').notNull(),
  qualified:integer('qualified').notNull(),
  complete:integer('complete').notNull(),
  closed:integer('closed').notNull(),
  errors:integer('errors').notNull(),
  stalls:integer('stalls').notNull(),
  seeks:integer('seeks').notNull(),
  pauses:integer('pauses').notNull(),
  delay:integer('delay').notNull()
},t=>[primaryKey({columns:[t.listener,t.play]}),index('play_day').on(t.day),
  index('play_audience').on(t.listener,t.started),index('play_track').on(t.code,t.day)])

// Preferences persist across devices. Listening signals expire with playback.
export const tastes=sqliteTable('music_tastes',{
  owner:text('owner').primaryKey().notNull(),
  genres:text('genres').notNull().default('[]'),
  learning:integer('learning').notNull().default(1),
  since:integer('since').notNull().default(0),
  updated:integer('updated').notNull()
})

// Historical totals are independent of the rolling detailed window.
export const playbackTotals = sqliteTable('playback_totals',{
  code:text('code').primaryKey().notNull(),
  plays:integer('plays').notNull(),
  seconds:integer('seconds').notNull()
})
