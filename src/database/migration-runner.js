const fs = require('node:fs');
const path = require('node:path');

function runMigrations(db) {
    const schemaPath = path.join(__dirname, 'schema.sql');
    const migrationsDirectory = path.join(__dirname, 'migrations');

    // Apply the original schema.
    db.exec(fs.readFileSync(schemaPath, 'utf8'));

    // Record the original schema as version 1.
    db.prepare(`
        INSERT OR IGNORE INTO schema_migrations (version, applied_at)
        VALUES (1, ?)
    `).run(new Date().toISOString());

    const files = fs.readdirSync(migrationsDirectory)
        .filter(file => /^\d{3,}-.*\.sql$/.test(file))
        .sort();

    const rows = db.prepare(
        'SELECT version FROM schema_migrations'
    ).all();

    const applied = new Set(rows.map(row => row.version));
    let currentVersion = Math.max(1, ...applied);

    for (const file of files) {
        const version = Number(file.match(/^(\d+)-/)[1]);

        if (applied.has(version)) {
            continue;
        }

        if (version !== currentVersion + 1) {
            throw new Error(
                `Migration sequence error: expected ${currentVersion + 1}, found ${version}`
            );
        }

        const sql = fs.readFileSync(
            path.join(migrationsDirectory, file),
            'utf8'
        );

        db.exec('BEGIN IMMEDIATE');

        try {
            db.exec(sql);

            db.prepare(`
                INSERT INTO schema_migrations (version, applied_at)
                VALUES (?, ?)
            `).run(version, new Date().toISOString());

            db.exec('COMMIT');

            applied.add(version);
            currentVersion = version;

            console.log(`Applied migration ${version}: ${file}`);
        } catch (error) {
            try {
                db.exec('ROLLBACK');
            } catch (_) {
                // Preserve the original migration error.
            }

            throw new Error(
                `Migration ${version} failed: ${error.message}`
            );
        }
    }

    return currentVersion;
}

module.exports = runMigrations;
