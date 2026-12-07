const db = require('./connection');
const runMigrations = require('./migration-runner');

try {
    const currentVersion = runMigrations(db);

    console.log('================================');
    console.log('Activity Tracker Database');
    console.log('Database initialized successfully');
    console.log(`Schema version: ${currentVersion}`);
    console.log('================================');

} catch (error) {
    console.error('Database initialization failed:');
    console.error(error.message);
    process.exitCode = 1;

} finally {
    db.close();
}
