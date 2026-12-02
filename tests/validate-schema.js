const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const db = new DatabaseSync(':memory:');

try {
    const schemaPath = path.join(
        __dirname,
        '../src/database/schema.sql'
    );

    const schema = fs.readFileSync(schemaPath, 'utf8');

    db.exec(schema);

    const tables = db.prepare(`
        SELECT name
        FROM sqlite_master
        WHERE type = 'table'
        AND name NOT LIKE 'sqlite_%'
        ORDER BY name
    `).all();

    const indexes = db.prepare(`
        SELECT name
        FROM sqlite_master
        WHERE type = 'index'
        AND name NOT LIKE 'sqlite_%'
        ORDER BY name
    `).all();

    console.log('Schema validation successful!');
    console.log('Tables created:', tables.length);
    console.log('Indexes created:', indexes.length);

    console.log('\nTables:');

    for (const table of tables) {
        console.log('-', table.name);
    }

    console.log('\nIndexes:', indexes.length);

} catch (error) {
    console.error('Schema validation failed!');
    console.error(error.message);
    process.exitCode = 1;

} finally {
    db.close();
}
