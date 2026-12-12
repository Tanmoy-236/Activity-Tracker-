require('dotenv').config();

const express = require('express');
const path = require('path');
const db = require('./database/connection');
const userMiddleware = require('./middleware/user-middleware');
const userRoutes = require('./routes/user-routes');
const activityRoutes = require('./routes/activity-routes');
const taskRoutes = require('./routes/task-routes');
const goalRoutes = require('./routes/goal-routes');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve frontend files
app.use(express.static(path.join(__dirname, '../public')));

// Health-check API
app.get('/api/health', (req, res) => {
    try {
        const database = db.prepare(
            'SELECT sqlite_version() AS version'
        ).get();

        res.status(200).json({
            success: true,
            message: 'Activity Tracker API is running',
            environment: process.env.NODE_ENV,
            database: {
                connected: true,
                version: database.version
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Database connection failed'
        });
    }
});

// Identify the current user for application APIs
app.use('/api', userMiddleware);

// User API
app.use('/api/user', userRoutes);

// Activity API
app.use('/api/activities', activityRoutes);

// Task API
app.use('/api/tasks', taskRoutes);

// Goal API
app.use('/api/goals', goalRoutes);

// Handle unknown API routes
app.use('/api', (req, res) => {
    res.status(404).json({
        success: false,
        message: 'API endpoint not found'
    });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('Server error:', err.message);

    res.status(500).json({
        success: false,
        message: 'Internal server error'
    });
});

// Start server
const server = app.listen(PORT, '0.0.0.0', () => {
    console.log('================================');
    console.log('Activity Tracker API');
    console.log(`Environment: ${process.env.NODE_ENV}`);
    console.log(`Port: ${PORT}`);
    console.log('Server started successfully');
    console.log('================================');
});

// Graceful shutdown
function shutdown() {
    console.log('\nShutting down server...');

    server.close(() => {
        db.close();
        console.log('Database connection closed');
        process.exit(0);
    });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
