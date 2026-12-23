-- كل حفظ نسخة جديدة؛ آخر نسخة هي المنيو الحالي، والقديمة للترجيع
CREATE TABLE versions (id INTEGER PRIMARY KEY, data TEXT NOT NULL, note TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE images (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, at INTEGER NOT NULL);
CREATE TABLE auth (id INTEGER PRIMARY KEY CHECK (id = 1), salt TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE attempts (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX attempts_at ON attempts (at);
