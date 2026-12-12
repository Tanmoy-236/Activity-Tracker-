
const express = require('express');
const router = express.Router();

const goalService = require('../services/goal-service');

const validationErrors = [
    'Invalid goal status',
    'Dates must be valid YYYY-MM-DD dates',
    'Target date cannot be before start date',
    'A goal cannot be its own parent',
    'Invalid parent goal',
    'Subgoals cannot have child goals',
    'A goal with subgoals cannot become a subgoal',
    'Circular goal hierarchy is not allowed',
    'Only productive tasks can be linked to goals',
    'Tasks can only be linked to subgoals',
    'Goal title is required',
    'Target value must be a positive number',
    'Invalid current value',
    'Goal unit is required',
    'Goal description must be a string'
];

function handleError(res, error, action) {
    if (['Goal not found', 'Task not found'].includes(error.message)) {
        return res.status(404).json({
            success: false,
            message: error.message
        });
    }

    if ([
        'Task is already linked to this goal',
        'Task is not linked to this goal'
    ].includes(error.message)) {
        return res.status(409).json({
            success: false,
            message: error.message
        });
    }

    if (validationErrors.includes(error.message)) {
        return res.status(400).json({
            success: false,
            message: error.message
        });
    }

    console.error(`${action} error:`, error.message);

    return res.status(500).json({
        success: false,
        message: `Unable to ${action.toLowerCase()}`
    });
}

// GET /api/goals
router.get('/', (req, res) => {
    try {
        const goals = goalService.getAll(req.user.id);

        res.status(200).json({
            success: true,
            count: goals.length,
            data: goals
        });
    } catch (error) {
        return handleError(res, error, 'Retrieve goals');
    }
});

// GET /api/goals/:id
router.get('/:id', (req, res) => {
    try {
        const goal = goalService.getById(req.user.id, req.params.id);

        if (!goal) {
            return res.status(404).json({
                success: false,
                message: 'Goal not found'
            });
        }

        res.status(200).json({
            success: true,
            data: goal
        });
    } catch (error) {
        return handleError(res, error, 'Retrieve goal');
    }
});

// POST /api/goals
router.post('/', (req, res) => {
    try {
        const goal = goalService.create(req.user.id, req.body);

        res.status(201).json({
            success: true,
            message: 'Goal created successfully',
            data: goal
        });
    } catch (error) {
        return handleError(res, error, 'Create goal');
    }
});

// PUT /api/goals/:id
router.put('/:id', (req, res) => {
    try {
        const goal = goalService.update(
            req.user.id,
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: 'Goal updated successfully',
            data: goal
        });
    } catch (error) {
        return handleError(res, error, 'Update goal');
    }
});

// DELETE /api/goals/:id
router.delete('/:id', (req, res) => {
    try {
        goalService.delete(req.user.id, req.params.id);

        res.status(200).json({
            success: true,
            message: 'Goal deleted successfully'
        });
    } catch (error) {
        return handleError(res, error, 'Delete goal');
    }
});

// POST /api/goals/:id/tasks/:taskId
router.post('/:id/tasks/:taskId', (req, res) => {
    try {
        const task = goalService.linkTask(
            req.user.id,
            req.params.taskId,
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: 'Task linked to subgoal successfully',
            data: task
        });
    } catch (error) {
        return handleError(res, error, 'Link task');
    }
});

// DELETE /api/goals/:id/tasks/:taskId
router.delete('/:id/tasks/:taskId', (req, res) => {
    try {
        const task = goalService.unlinkTask(
            req.user.id,
            req.params.taskId,
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: 'Task unlinked from subgoal successfully',
            data: task
        });
    } catch (error) {
        return handleError(res, error, 'Unlink task');
    }
});

module.exports = router;
