CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  rating INTEGER NOT NULL,          -- -1 bad answer, 0 general, 1 good
  comment TEXT,
  model TEXT,
  version TEXT,
  conversation TEXT                 -- anonymised JSON, only when the user chose « Avis + conversation »
);
CREATE INDEX IF NOT EXISTS feedback_at ON feedback(at);
