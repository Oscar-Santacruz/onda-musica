import {sqliteTable, text, integer, real, primaryKey, index, uniqueIndex} from 'drizzle-orm/sqlite-core';

export const music = sqliteTable('music', {
  owner:text('owner').notNull(),
  id:text('id').notNull(),
  objectKey:text('object_key').notNull(),
  title:text('title').notNull(),
  artist:text('artist').notNull(),
  album:text('album').notNull(),
  genre:text('genre').notNull().default(''),
  duration:real('duration').notNull(),
  size:integer('size').notNull(),
  added:integer('added').notNull(),
  artwork:text('artwork'),
  listenCode:text('listen_code'),
  shareId:text('share_id'),
  sharedAt:integer('shared_at'),
  revision:text('revision').notNull()
}, t=>[primaryKey({columns:[t.owner,t.id]}),index('music_recent').on(t.owner,t.added),
  uniqueIndex('music_listen_code').on(t.listenCode),uniqueIndex('music_share').on(t.shareId),index('music_feed').on(t.sharedAt,t.shareId)]);

export const collection = sqliteTable('collection', {
  owner:text('owner').primaryKey().notNull(),
  revision:text('revision').notNull(),
  data:text('data').notNull().default('{"favs":[],"lists":[]}')
});

// At most one paired importer and one active batch per account. No raw tokens.
export const importer = sqliteTable('music_import', {
  owner:text('owner').primaryKey().notNull(),
  digest:text('digest'),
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

// A tab opts in for this session. Commands do not contain files or URLs.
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
  listId:text('list_id').notNull(),
  code:text('code').notNull()
},t=>[primaryKey({columns:[t.owner,t.listId]}),uniqueIndex('playlist_links_code').on(t.code)])
