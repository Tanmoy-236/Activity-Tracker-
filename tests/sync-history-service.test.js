
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/database/connection');
const userService = require('../src/services/user-service');
const historyService = require('../src/services/sync-history-service');

const user = userService.getCurrentUser();
const createdHistoryIds = [];

after(() => {
    for (const id of createdHistoryIds) {
        db.prepare(`
            DELETE FROM sync_history
            WHERE id = ?
        `).run(id);
    }

    db.close();
});

test('Should start a synchronization history record', () => {
    const history = historyService.startSync({
        userId: user.id,
        direction: 'bidirectional'
    });

    createdHistoryIds.push(history.id);

    assert.ok(history.id);
    assert.equal(history.user_id, user.id);
    assert.equal(history.device_id, null);
    assert.equal(history.direction, 'bidirectional');
    assert.equal(history.status, 'running');
    assert.equal(history.uploaded_count, 0);
    assert.equal(history.downloaded_count, 0);
    assert.equal(history.completed_at, null);
});

test('Should complete a synchronization successfully', () => {
    const history = historyService.startSync({
        userId: user.id,
        direction: 'upload'
    });

    createdHistoryIds.push(history.id);

    const result = historyService.completeSync({
        userId: user.id,
        historyId: history.id,
        uploadedCount: 5,
        downloadedCount: 0
    });

    assert.equal(result, true);

    const updatedHistory = db.prepare(`
        SELECT * FROM sync_history
        WHERE id = ?
    `).get(history.id);

    assert.equal(updatedHistory.status, 'success');
    assert.equal(updatedHistory.uploaded_count, 5);
    assert.equal(updatedHistory.downloaded_count, 0);
    assert.ok(updatedHistory.completed_at);
});

test('Should record a partially successful synchronization', () => {
    const history = historyService.startSync({
        userId: user.id,
        direction: 'bidirectional'
    });

    createdHistoryIds.push(history.id);

    const result = historyService.markPartial({
        userId: user.id,
        historyId: history.id,
        uploadedCount: 3,
        downloadedCount: 2,
        errorMessage: 'Some records could not be synchronized'
    });

    assert.equal(result, true);

    const updatedHistory = db.prepare(`
        SELECT * FROM sync_history
        WHERE id = ?
    `).get(history.id);

    assert.equal(updatedHistory.status, 'partial');
    assert.equal(updatedHistory.uploaded_count, 3);
    assert.equal(updatedHistory.downloaded_count, 2);
    assert.equal(
        updatedHistory.error_message,
        'Some records could not be synchronized'
    );
    assert.ok(updatedHistory.completed_at);
});

test('Should record a failed synchronization', () => {
    const history = historyService.startSync({
        userId: user.id,
        direction: 'download'
    });

    createdHistoryIds.push(history.id);

    const result = historyService.markFailed(
        user.id,
        history.id,
        'Server connection failed'
    );

    assert.equal(result, true);

    const updatedHistory = db.prepare(`
        SELECT * FROM sync_history
        WHERE id = ?
    `).get(history.id);

    assert.equal(updatedHistory.status, 'failed');
    assert.equal(updatedHistory.error_message, 'Server connection failed');
    assert.ok(updatedHistory.completed_at);
});

test('Should retrieve synchronization history for the user', () => {
    const history = historyService.startSync({
        userId: user.id,
        direction: 'upload'
    });

    createdHistoryIds.push(history.id);

    const records = historyService.getHistory(user.id);

    assert.ok(records.length > 0);
    assert.ok(records.some(record => record.id === history.id));

    for (const record of records) {
        assert.equal(record.user_id, user.id);
    }
});

test('Should reject invalid synchronization direction', () => {
    assert.throws(() => {
        historyService.startSync({
            userId: user.id,
            direction: 'invalid'
        });
    }, /Invalid synchronization direction/);
});

test('Should reject invalid synchronization counts', () => {
    const history = historyService.startSync({
        userId: user.id
    });

    createdHistoryIds.push(history.id);

    assert.throws(() => {
        historyService.completeSync({
            userId: user.id,
            historyId: history.id,
            uploadedCount: -1,
            downloadedCount: 0
        });
    }, /Synchronization counts must be non-negative integers/);
});

test('Should not complete an already completed synchronization twice', () => {
    const history = historyService.startSync({
        userId: user.id
    });

    createdHistoryIds.push(history.id);

    const firstResult = historyService.completeSync({
        userId: user.id,
        historyId: history.id,
        uploadedCount: 2,
        downloadedCount: 1
    });

    const secondResult = historyService.completeSync({
        userId: user.id,
        historyId: history.id,
        uploadedCount: 5,
        downloadedCount: 5
    });

    assert.equal(firstResult, true);
    assert.equal(secondResult, false);
});

test('Should not allow another user to modify synchronization history', () => {
    const history = historyService.startSync({
        userId: user.id
    });

    createdHistoryIds.push(history.id);

    const result = historyService.completeSync({
        userId: 'unknown-user-id',
        historyId: history.id,
        uploadedCount: 1,
        downloadedCount: 0
    });

    assert.equal(result, false);
});

test('Should reject invalid synchronization history limits', () => {
    assert.throws(() => {
        historyService.getHistory(user.id, 0);
    }, /Invalid history limit/);

    assert.throws(() => {
        historyService.getHistory(user.id, 101);
    }, /Invalid history limit/);
});

test('Should reject an empty synchronization error message', () => {
    const history = historyService.startSync({
        userId: user.id
    });

    createdHistoryIds.push(history.id);

    assert.throws(() => {
        historyService.markFailed(
            user.id,
            history.id,
            '   '
        );
    }, /A valid error message is required/);
});
