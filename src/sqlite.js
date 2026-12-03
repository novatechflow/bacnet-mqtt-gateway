const path = require('node:path');
const { Worker } = require('node:worker_threads');

// Keep SQLite's synchronous API off the gateway's polling and HTTP event loop.
class Database {
    constructor(filename, callback) {
        this.pending = new Map();
        this.nextId = 0;
        this.closed = false;
        this.worker = new Worker(path.join(__dirname, 'sqlite_worker.js'));
        this.worker.on('message', ({ id, result, error }) => {
            const pending = this.pending.get(id);
            if (!pending) return;
            this.pending.delete(id);
            if (!this.pending.size) this.worker.unref();
            pending.callback.call(result, error ? new Error(error) : null, result);
        });
        this.worker.on('error', (err) => this._fail(err));
        this.worker.on('exit', () => {
            this._fail(new Error('SQLite worker exited'));
        });
        this._request('open', filename, [], callback);
    }

    _fail(err) {
        this.closed = true;
        const pending = [...this.pending.values()];
        this.pending.clear();
        for (const request of pending) request.callback(err);
    }

    _request(method, sql, params, callback = () => {}) {
        if (this.closed) {
            queueMicrotask(() => callback(new Error('Database is closed')));
            return this;
        }
        const id = this.nextId++;
        this.pending.set(id, { callback });
        this.worker.ref();
        this.worker.postMessage({ id, method, sql, params });
        return this;
    }

    exec(sql, callback) {
        return this._request('exec', sql, [], callback);
    }

    run(sql, params, callback) {
        if (typeof params === 'function') [params, callback] = [[], params];
        return this._request('run', sql, params || [], callback);
    }

    get(sql, params, callback) {
        if (typeof params === 'function') [params, callback] = [[], params];
        return this._request('get', sql, params || [], callback);
    }

    all(sql, params, callback) {
        if (typeof params === 'function') [params, callback] = [[], params];
        return this._request('all', sql, params || [], callback);
    }

    close(callback) {
        this._request('close', null, [], callback);
        this.closed = true;
        return this;
    }
}

module.exports = { Database };
