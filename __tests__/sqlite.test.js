const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Database } = require('../src/sqlite');

describe('SQLite worker database', () => {
    let dir;
    let db;

    const call = (method, ...args) => new Promise((resolve, reject) => {
        db[method](...args, function(err, result) {
            if (err) reject(err);
            else resolve(method === 'run' ? this : result);
        });
    });

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlite-worker-'));
    });

    afterEach(async () => {
        if (db && !db.closed) await call('close');
        fs.rmSync(dir, { recursive: true, force: true });
    });

    const open = (filename) => new Promise((resolve, reject) => {
        db = new Database(filename, (err) => err ? reject(err) : resolve());
    });

    test('reads and updates an existing SQLite file without conversion', async () => {
        const filename = path.join(dir, 'existing.db');
        const existing = new DatabaseSync(filename);
        existing.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE); INSERT INTO users VALUES (7, 'alice');");
        existing.close();

        await open(filename);
        expect(await call('get', 'SELECT * FROM users WHERE id = ?', [7]))
            .toEqual({ id: 7, username: 'alice' });
        expect(await call('run', 'INSERT INTO users (username) VALUES (?)', ['bob']))
            .toEqual({ lastID: 8, changes: 1 });
        expect(await call('all', 'SELECT username FROM users ORDER BY id'))
            .toEqual([{ username: 'alice' }, { username: 'bob' }]);
        expect(await call('get', 'SELECT * FROM users WHERE id = ?', [99])).toBeUndefined();
        await call('close');

        const reopened = new DatabaseSync(filename);
        expect(reopened.prepare('SELECT username FROM users WHERE id = 8').get().username).toBe('bob');
        reopened.close();
    });

    test('queues operations and recovers after a constraint or SQL error', async () => {
        await open(path.join(dir, 'queue.db'));
        // Submit without awaiting to exercise ordering on the worker connection.
        const created = call('exec', 'CREATE TABLE values_test (value TEXT UNIQUE)');
        const inserted = call('run', 'INSERT INTO values_test VALUES (?)', ['first']);
        const read = call('get', 'SELECT value FROM values_test');
        await Promise.all([created, inserted]);
        expect(await read).toEqual({ value: 'first' });
        await expect(call('run', 'INSERT INTO values_test VALUES (?)', ['first'])).rejects.toThrow('UNIQUE');
        await expect(call('all', 'invalid SQL')).rejects.toThrow();
        expect(await call('get', 'SELECT COUNT(*) AS count FROM values_test')).toEqual({ count: 1 });
        await call('close');
        await expect(call('get', 'SELECT 1')).rejects.toThrow('Database is closed');
    });

    test('reports a database open failure through the callback', async () => {
        await expect(open(path.join(dir, 'missing', 'db.sqlite'))).rejects.toThrow();
        await db.worker.terminate();
    });

    test('rejects operations after the worker exits', async () => {
        await open(path.join(dir, 'exit.db'));
        await db.worker.terminate();
        await expect(call('get', 'SELECT 1')).rejects.toThrow('Database is closed');
    });
});
