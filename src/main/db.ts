import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type { Op } from '../shared/types.ts';
import { SCHEMA } from './schema.ts';

export class Store {
  db: DatabaseSync;
  constructor(public dir: string) {
    fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
    this.db = new DatabaseSync(path.join(dir, 'ideas.db'));
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=4000;');
    this.db.exec(SCHEMA);
  }
  load() {
    return this.db.prepare('SELECT kind, json FROM records').all() as { kind: any; json: string }[];
  }
  commit(ops: Op[]) {
    const put = this.db.prepare('INSERT INTO records (kind,id,json) VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET json=excluded.json');
    const del = this.db.prepare('DELETE FROM records WHERE kind=? AND id=?');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const o of ops) o.json === null ? del.run(o.kind, o.id) : put.run(o.kind, o.id, o.json);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  snapshot(pageId: string, json: string) {
    const last = this.db.prepare('SELECT json FROM history WHERE page_id=? ORDER BY time DESC LIMIT 1').get(pageId) as any;
    if (last?.json === json) return;
    this.db.prepare('INSERT INTO history (page_id,time,json) VALUES (?,?,?)').run(pageId, Date.now(), json);
    this.db.prepare('DELETE FROM history WHERE page_id=? AND id NOT IN (SELECT id FROM history WHERE page_id=? ORDER BY time DESC LIMIT 100)').run(pageId, pageId);
  }
  listHistory(pageId: string) { return this.db.prepare('SELECT id,time FROM history WHERE page_id=? ORDER BY time DESC').all(pageId) as any[]; }
  getHistory(id: number) { return (this.db.prepare('SELECT json FROM history WHERE id=?').get(id) as any)?.json ?? null; }
  async backupTo(file: string) { await backup(this.db, file); }
  /** One database backup per day, newest 14 kept. */
  async dailyBackup() {
    const dir = path.join(this.dir, 'backups'); fs.mkdirSync(dir, { recursive: true });
    const name = `ideas-${new Date().toISOString().slice(0, 10)}.db`;
    if (!fs.existsSync(path.join(dir, name))) await this.backupTo(path.join(dir, name));
    const old = fs.readdirSync(dir).filter(f => /^ideas-\d{4}-\d\d-\d\d\.db$/.test(f)).sort().slice(0, -14);
    for (const f of old) fs.unlinkSync(path.join(dir, f));
  }
  close() { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); this.db.close(); }
}
