import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export const departments = [
  'Biology',
  'Engineering',
  'Education',
  'Medicine',
  'Economics',
  'Physics',
  'Psychology',
  'Public Health',
];
export const transitions = {
  Draft: ['Submitted'],
  Submitted: ['In review', 'Revision requested'],
  'In review': ['Revision requested', 'Approved', 'Declined'],
  'Revision requested': ['Submitted'],
  Approved: ['Closed'],
  Declined: [],
  Closed: [],
};
export const stages = Object.keys(transitions);
export const baseline = '2025-12-31';
const topics = [
  ['Pollinator diversity', 'Soil microbiomes', 'Wetland restoration'],
  ['Bridge fatigue', 'Grid storage', 'Sensor calibration'],
  ['Reading fluency', 'Peer mentoring', 'Classroom attendance'],
  ['Clinical handoffs', 'Rural screening', 'Telehealth access'],
  ['Labor mobility', 'Rental supply', 'Regional trade'],
  ['Photon transport', 'Thin film stability', 'Detector sensitivity'],
  ['Spatial recall', 'Sleep and memory', 'Visual attention'],
  ['Heat exposure', 'Food access', 'Water quality'],
];
const methods = [
  'pilot study',
  'longitudinal analysis',
  'field evaluation',
  'comparative study',
  'model validation',
];

function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
function date(s) {
  check(
    typeof s === 'string' &&
      /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s,
    'Enter a valid ISO date',
  );
  return s;
}
function text(s, field, min, max) {
  check(
    typeof s === 'string' && s.trim().length >= min && s.trim().length <= max,
    field + ' must have ' + min + '–' + max + ' characters',
  );
  return s.trim();
}
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function seed(db) {
  const insert = db.prepare(
    'INSERT INTO proposals(id,title,department,stage,due) VALUES(?,?,?,?,?)',
  );
  const event = db.prepare('INSERT INTO history VALUES(?,1,?,?,?,?,?)');
  // Shuffle a fixed stage mix so each refresh starts from the same case study.
  const counts = [268, 341, 517, 193, 395, 196, 490];
  const queue = stages.flatMap((stage, i) => Array(counts[i]).fill(stage));
  let seed = 20251231;
  for (let i = queue.length - 1; i > 0; i--) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    const j = Math.floor((seed / 2 ** 32) * (i + 1));
    [queue[i], queue[j]] = [queue[j], queue[i]];
  }
  let pending = 0;
  for (let id = 1; id <= 2400; id++) {
    const d = (id - 1) % 8;
    const index = Math.floor((id - 1) / 8);
    const stage = queue[id - 1];
    const title =
      topics[d][index % 3] +
      ' · ' +
      methods[Math.floor(index / 3) % 5] +
      ' ' +
      String(1 + Math.floor(index / 15)).padStart(2, '0');
    // Space overdue work across the active queue, including all eight departments.
    const overdue = transitions[stage].length && (++pending * 197) % 1714 < 171;
    const day = 1 + ((id * 13) % 28);
    const due =
      (!transitions[stage].length || overdue ? '2025-12-' : '2026-01-') +
      String(day).padStart(2, '0');
    insert.run(id, title, d + 1, stage, due);
    event.run(id, stage, due, 'Import', 'Initial synthetic register', '2025-11-30T12:00:00.000Z');
  }
}

export function openStore(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  transaction(db, () => {
    for (const [i, name] of departments.entries())
      db.prepare('INSERT OR IGNORE INTO departments VALUES(?,?)').run(i + 1, name);
    for (const stage of stages)
      db.prepare('INSERT OR IGNORE INTO stages VALUES(?,?)').run(
        stage,
        Number(transitions[stage].length > 0),
      );
    if (!db.prepare('SELECT count(*) AS n FROM proposals').get().n) seed(db);
  });

  function detail(id) {
    check(Number.isSafeInteger(id) && id > 0, 'Invalid proposal ID');
    const p = db.prepare('SELECT * FROM register WHERE id=?').get(id);
    check(p, 'Proposal not found', 404);
    p.history = db.prepare('SELECT * FROM history WHERE proposal=? ORDER BY version DESC').all(id);
    p.next = transitions[p.stage];
    return p;
  }
  function log(id, actor, note) {
    db.prepare(
      'INSERT INTO history SELECT id,version,stage,due,?,?,? FROM proposals WHERE id=?',
    ).run(text(actor, 'Reviewer', 1, 60), text(note, 'Note', 1, 400), new Date().toISOString(), id);
    return detail(id);
  }
  function create(input) {
    const dept = departments.indexOf(input.department) + 1;
    check(dept, 'Choose a department');
    return transaction(db, () => {
      const result = db
        .prepare("INSERT INTO proposals(title,department,stage,due) VALUES(?,?,'Draft',?)")
        .run(text(input.title, 'Title', 3, 140), dept, date(input.due));
      return log(result.lastInsertRowid, input.actor, 'Created proposal');
    });
  }
  function update(id, input) {
    return transaction(db, () => {
      const p = detail(id);
      check(p.version === input.version, 'This proposal changed. Reopen it and try again.', 409);
      check(p.next.includes(input.stage), 'Invalid stage transition');
      db.prepare('UPDATE proposals SET stage=?,due=?,version=version+1 WHERE id=?').run(
        input.stage,
        date(input.due),
        id,
      );
      return log(id, input.actor, input.note);
    });
  }
  function report({
    department = '',
    stage = '',
    asOf = baseline,
    follow = '',
    q = '',
    page = '1',
  } = {}) {
    check(!department || departments.includes(department), 'Unknown department');
    check(!stage || stages.includes(stage), 'Unknown stage');
    check(['', '1'].includes(follow), 'Invalid follow-up filter');
    check(typeof q === 'string' && q.length <= 140, 'Invalid search');
    check(/^[1-9]\d{0,5}$/.test(page), 'Invalid page');
    const args = [date(asOf)];
    let query =
      'WITH flagged AS (SELECT *, (active=1 AND due < ?) AS overdue FROM register) SELECT * FROM flagged WHERE 1=1';
    if (department) {
      query += ' AND department=?';
      args.push(department);
    }
    if (stage) {
      query += ' AND stage=?';
      args.push(stage);
    }
    if (follow) query += ' AND overdue=1';
    if (q.trim()) {
      query += ' AND (instr(lower(title),lower(?)) OR CAST(id AS TEXT)=?)';
      args.push(q.trim(), q.trim());
    }
    const totals = db
      .prepare(
        'SELECT stage,count(*) AS n,sum(overdue) AS overdue FROM (' + query + ') GROUP BY stage',
      )
      .all(...args);
    const byStage = stages.map((name) => ({
      stage: name,
      n: 0,
      overdue: 0,
      ...totals.find((t) => t.stage === name),
    }));
    const rows = db
      .prepare(query + ' ORDER BY overdue DESC,due,id LIMIT 20 OFFSET ?')
      .all(...args, (Number(page) - 1) * 20);
    return {
      rows,
      byStage,
      total: byStage.reduce((n, s) => n + s.n, 0),
      followUp: byStage.reduce((n, s) => n + s.overdue, 0),
      page: Number(page),
    };
  }
  return { detail, create, update, report, close: () => db.close() };
}
