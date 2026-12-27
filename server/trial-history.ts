import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { ProviderTimelineItem } from '@getpaseo/plugin/server/provider';

const receipt = '司南试用端已收到消息。可以在另一台设备打开原任务继续追问。本次未调用 Codex，也未修改文件。';
export interface Turn {
  timestamp: string;
  items: ProviderTimelineItem[];
}

// 仅属于模拟执行端。每轮输入与回执一起写入，调度器不读取此库。
export function trialHistory(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS turns (
      workspace TEXT NOT NULL, session TEXT NOT NULL, message TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY(workspace, session, message)
    ) STRICT;`);
  const select = db.prepare('SELECT payload FROM turns WHERE workspace=? AND session=? ORDER BY rowid');
  const insert = db.prepare(`INSERT INTO turns VALUES(?,?,?,?)
    ON CONFLICT(workspace,session,message) DO NOTHING`);
  return {
    read(cwd: string, id: string): Turn[] {
      return select.all(cwd, id).map(row => JSON.parse(String(row.payload)));
    },
    append(cwd: string, id: string, clientMessageId: string, text: string) {
      const turn: Turn = {
        timestamp: new Date().toISOString(),
        items: [
          { type: 'user_message', id: clientMessageId, clientMessageId, text },
          { type: 'assistant_message', id: randomUUID(), text: receipt },
        ],
      };
      const result = insert.run(cwd, id, clientMessageId, JSON.stringify(turn));
      return result.changes ? turn : null;
    },
    close: () => db.close(),
  };
}
