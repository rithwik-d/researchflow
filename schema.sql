PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS departments (
 id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS stages (
 name TEXT PRIMARY KEY, active INTEGER NOT NULL CHECK(active IN (0,1))
);
CREATE TABLE IF NOT EXISTS proposals (
 id INTEGER PRIMARY KEY, title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 140),
 department INTEGER NOT NULL REFERENCES departments,
 stage TEXT NOT NULL REFERENCES stages, due TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS proposals_filter ON proposals(department, stage, due);
CREATE TABLE IF NOT EXISTS history (
 proposal INTEGER NOT NULL REFERENCES proposals, version INTEGER NOT NULL,
 stage TEXT NOT NULL REFERENCES stages, due TEXT NOT NULL,
 actor TEXT NOT NULL, note TEXT NOT NULL, changed TEXT NOT NULL,
 PRIMARY KEY(proposal,version)
);
CREATE VIEW IF NOT EXISTS register AS
 SELECT p.id,p.title,d.name AS department,p.stage,p.due,p.version,s.active
 FROM proposals p JOIN departments d ON p.department=d.id JOIN stages s ON p.stage=s.name;
