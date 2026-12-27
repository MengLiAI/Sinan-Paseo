import { DatabaseSync } from 'node:sqlite';
import { task, type Task } from '../shared/contracts.ts';
import type { Target } from './policy.ts';

export interface Entry {
  task: Task;
  binding: string | null;
  serverId: string | null;
  workspaceId: string | null;
  locks: string[];
}

export function binding(target: Target) {
  const { serverId, workspaceId, directory, bindingId } = target;
  return JSON.stringify([serverId, workspaceId, directory, bindingId]);
}

export function lockKeys(target: Target) {
  const keys = ['dir:' + target.directory, 'ws:' + JSON.stringify([target.serverId, target.workspaceId])];
  if (target.writeTarget) keys.push('write:' + target.writeTarget);
  return keys;
}

function decode(row: Record<string, unknown>): Entry {
  const record: Entry = JSON.parse(String(row.payload));
  record.task = task.parse(record.task);
  return record;
}

// 每个调度实例独占一个数据库。事务内不做远程调用。
export function taskStore(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK(json_valid(payload))
    ) STRICT;`);
  const read = db.prepare('SELECT payload FROM tasks WHERE id=?');
  const all = db.prepare('SELECT payload FROM tasks ORDER BY rowid');
  const write = db.prepare('INSERT INTO tasks(id,payload) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload');
  function transaction<T>(work: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = work();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function get(id: string) {
    const row = read.get(id);
    return row && decode(row);
  }
  function save(value: Task, target?: Target) {
    const record: Entry = {
      task: task.parse(value), binding: target ? binding(target) : null,
      serverId: target?.serverId ?? null, workspaceId: target?.workspaceId ?? null,
      locks: target ? lockKeys(target) : [],
    };
    write.run(value.requestId, JSON.stringify(record));
    return record.task;
  }
  function entries() { return all.all().map(decode); }
  // 进程可能在对端完成创建但写入地址之前退出。重启只允许核查。
  transaction(() => {
    for (const record of entries()) {
      if (record.task.status !== 'creating') continue;
      record.task = { ...record.task, status: 'uncertain', reason: 'uncertain', updatedAt: new Date().toISOString() };
      write.run(record.task.requestId, JSON.stringify(record));
    }
  });
  return { get, save, entries, transaction, close: () => db.close() };
}
export type Store = ReturnType<typeof taskStore>;
