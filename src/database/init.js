const fs = require('fs');
const path = require('path');
const db = require('./connection');

// Read the database schema
const schemaPath = path.join(__dirname, 'schema.sql');
const schema = fs.readFileSync(schemaPath, 'utf8');

try {
    // Apply the schema
    db.exec(schema);

    // Record the initial schema version
    const migration = db.prepare(`
        INSERT OR IGNORE INTO schema_migrations (
            version,
            applied_at
        )
        VALUES (?, ?)
    `);

    migration.run(
        1,
        new Date().toISOString()
    );

    console.log('================================');
    console.log('Activity Tracker Database');
    console.log('Database initialized successfully');
    console.log('Schema version: 1');
    console.log('================================');

} catch (error) {
    console.error('Database initialization failed:');
    console.error(error.message);
    process.exitCode = 1;

} finally {
    db.close();
}
