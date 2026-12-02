const { randomUUID } = require('node:crypto');
const db = require('./connection');

try {
    const existingUser = db.prepare(
        'SELECT id, display_name FROM users WHERE deleted_at IS NULL LIMIT 1'
    ).get();

    if (existingUser) {
        console.log('An initial user already exists.');
        console.log('Display name:', existingUser.display_name);
    } else {
        const user = {
            id: randomUUID(),
            display_name: 'Tanmoy',
            timezone: 'Asia/Kolkata',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        };

        db.prepare(`
            INSERT INTO users (
                id,
                display_name,
                timezone,
                created_at,
                updated_at
            )
            VALUES (?, ?, ?, ?, ?)
        `).run(
            user.id,
            user.display_name,
            user.timezone,
            user.created_at,
            user.updated_at
        );

        console.log('Initial user created successfully!');
        console.log('User ID:', user.id);
        console.log('Display name:', user.display_name);
        console.log('Timezone:', user.timezone);
    }

} catch (error) {
    console.error('User creation failed:', error.message);
    process.exitCode = 1;

} finally {
    db.close();
}
