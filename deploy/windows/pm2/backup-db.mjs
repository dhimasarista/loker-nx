// Consistent snapshot of the live SQLite database: node backup-db.mjs <db> <out>
// VACUUM INTO is safe while the app is writing.
import { DatabaseSync } from "node:sqlite";

const [dbPath, outPath] = process.argv.slice(2);
if (!dbPath || !outPath) {
  console.error("usage: node backup-db.mjs <db> <out>");
  process.exit(2);
}
const db = new DatabaseSync(dbPath);
try {
  db.exec(`VACUUM INTO '${outPath.replace(/'/g, "''")}'`);
} finally {
  db.close();
}
