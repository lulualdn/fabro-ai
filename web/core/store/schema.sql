-- Fabro 0.3: one SQLite file per account (<account>/fabro3.sqlite). Same tables as 0.2's db.js, plus settings and
-- secrets (were settings.json / secrets.json). Only CREATE … IF NOT EXISTS here: column additions live in db.js.
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, title TEXT, created INTEGER, updated INTEGER,
  pinned INTEGER DEFAULT 0, agent INTEGER DEFAULT 0, project TEXT, has_artifact INTEGER DEFAULT 0,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS conv_updated ON conversations(updated DESC);
CREATE VIRTUAL TABLE IF NOT EXISTS conv_fts USING fts5(conv_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY, text TEXT NOT NULL, created INTEGER, updated INTEGER, source TEXT, kind TEXT DEFAULT 'fact'
);
CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY, conv_id TEXT, type TEXT, title TEXT, created INTEGER, updated INTEGER, data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS art_updated ON artifacts(updated DESC);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT, created INTEGER, updated INTEGER, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS project_files (id TEXT PRIMARY KEY, project_id TEXT, name TEXT, path TEXT, size INTEGER, added INTEGER, status TEXT, chunks INTEGER DEFAULT 0, error TEXT);
CREATE TABLE IF NOT EXISTS chunks (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, file_id TEXT, idx INTEGER, text TEXT, vec BLOB, model TEXT);
CREATE INDEX IF NOT EXISTS chunks_project ON chunks(project_id);
CREATE VIRTUAL TABLE IF NOT EXISTS chunk_fts USING fts5(text, content='chunks', content_rowid='id', tokenize = 'unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS secrets (k TEXT PRIMARY KEY, v TEXT);
