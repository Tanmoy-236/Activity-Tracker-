const express = require('express');
const router = express.Router();

const activityService = require('../services/activity-service');

// GET /api/activities
// Get all activities belonging to the current user
router.get('/', (req, res) => {
    try {
        const activities = activityService.getAll(req.user.id);

        res.status(200).json({
            success: true,
            count: activities.length,
            data: activities
        });

    } catch (error) {
        console.error('Get activities error:', error.message);

        res.status(500).json({
            success: false,
            message: 'Unable to retrieve activities'
        });
    }
});

// GET /api/activities/:id
// Get one activity
router.get('/:id', (req, res) => {
    try {
        const activity = activityService.getById(
            req.user.id,
            req.params.id
        );

        if (!activity) {
            return res.status(404).json({
                success: false,
                message: 'Activity not found'
            });
        }

        res.status(200).json({
            success: true,
            data: activity
        });

    } catch (error) {
        console.error('Get activity error:', error.message);

        res.status(500).json({
            success: false,
            message: 'Unable to retrieve activity'
        });
    }
});

// POST /api/activities
// Create a new activity
router.post('/', (req, res) => {
    try {
        const activity = activityService.create(
            req.user.id,
            req.body
        );

        res.status(201).json({
            success: true,
            message: 'Activity created successfully',
            data: activity
        });

    } catch (error) {
        if (
            error.message === 'Activity title is required' ||
            error.message === 'Invalid category'
        ) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        console.error('Create activity error:', error.message);

        res.status(500).json({
            success: false,
            message: 'Unable to create activity'
        });
    }
});

// PUT /api/activities/:id
// Update an existing activity
router.put('/:id', (req, res) => {
    try {
        const activity = activityService.update(
            req.user.id,
            req.params.id,
            req.body
        );

        if (!activity) {
            return res.status(404).json({
                success: false,
                message: 'Activity not found'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Activity updated successfully',
            data: activity
        });

    } catch (error) {
        if (
            error.message === 'Activity title is required' ||
            error.message === 'Invalid category'
        ) {
            return res.status(400).json({
                success: false,
                message: error.message
            });
        }

        console.error('Update activity error:', error.message);

        res.status(500).json({
            success: false,
            message: 'Unable to update activity'
        });
    }
});

// DELETE /api/activities/:id
// Soft-delete an activity
router.delete('/:id', (req, res) => {
    try {
        const deleted = activityService.delete(
            req.user.id,
            req.params.id
        );

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Activity not found'
            });
        }

        res.status(200).json({
            success: true,
            message: 'Activity deleted successfully'
        });

    } catch (error) {
        console.error('Delete activity error:', error.message);

        res.status(500).json({
            success: false,
            message: 'Unable to delete activity'
        });
    }
});

module.exports = router;
