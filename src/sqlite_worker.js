const { parentPort } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');

let db;

parentPort.on('message', ({ id, method, sql, params }) => {
    try {
        let result;
        if (method === 'open') {
            // Match sqlite3 defaults so existing databases keep their behavior.
            db = new DatabaseSync(sql, { enableForeignKeyConstraints: false, timeout: 1000 });
        } else if (method === 'exec') {
            db.exec(sql);
        } else if (method === 'close') {
            db.close();
        } else {
            const statement = db.prepare(sql);
            result = statement[method](...params);
            if (method === 'run') {
                result = { lastID: result.lastInsertRowid, changes: result.changes };
            }
        }
        parentPort.postMessage({ id, result });
    } catch (err) {
        parentPort.postMessage({ id, error: err.message });
    } finally {
        if (method === 'close' || (method === 'open' && !db)) parentPort.close();
    }
});
