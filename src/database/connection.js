const { DatabaseSync } = require('node:sqlite');
const path = require('path');

// Database file location
const databasePath = path.join(
    __dirname,
    '../../data/activity-tracker.sqlite'
);

// Create or connect to the database
const db = new DatabaseSync(databasePath);

// Configure SQLite
db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
`);

module.exports = db;
