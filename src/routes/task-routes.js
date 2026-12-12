
const express = require('express');
const router = express.Router();

const taskService = require('../services/task-service');

// Errors caused by invalid task input
const validationErrors = [
    'Task title is required',
    'Task description must be a string',
    'Invalid task type',
    'Invalid task status',
    'Invalid task priority',
    'Invalid category',
    'Supporting tasks cannot have a parent task',
    'A task cannot be its own parent',
    'Invalid parent task',
    'A supporting task cannot be a parent task',
    'Circular task hierarchy is not allowed',
    'A task with subtasks cannot become a supporting task'
];

function handleError(res, error, action) {
    if (error.message === 'Task not found') {
        return res.status(404).json({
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

// GET /api/tasks
router.get('/', (req, res) => {
    try {
        const tasks = taskService.getAll(req.user.id);

        res.status(200).json({
            success: true,
            count: tasks.length,
            data: tasks
        });
    } catch (error) {
        return handleError(res, error, 'Retrieve tasks');
    }
});

// GET /api/tasks/:id
router.get('/:id', (req, res) => {
    try {
        const task = taskService.getById(
            req.user.id,
            req.params.id
        );

        if (!task) {
            return res.status(404).json({
                success: false,
                message: 'Task not found'
            });
        }

        res.status(200).json({
            success: true,
            data: task
        });
    } catch (error) {
        return handleError(res, error, 'Retrieve task');
    }
});

// POST /api/tasks
router.post('/', (req, res) => {
    try {
        const task = taskService.create(
            req.user.id,
            req.body
        );

        res.status(201).json({
            success: true,
            message: 'Task created successfully',
            data: task
        });
    } catch (error) {
        return handleError(res, error, 'Create task');
    }
});

// PUT /api/tasks/:id
router.put('/:id', (req, res) => {
    try {
        const task = taskService.update(
            req.user.id,
            req.params.id,
            req.body
        );

        res.status(200).json({
            success: true,
            message: 'Task updated successfully',
            data: task
        });
    } catch (error) {
        return handleError(res, error, 'Update task');
    }
});

// DELETE /api/tasks/:id
router.delete('/:id', (req, res) => {
    try {
        taskService.delete(
            req.user.id,
            req.params.id
        );

        res.status(200).json({
            success: true,
            message: 'Task deleted successfully'
        });
    } catch (error) {
        return handleError(res, error, 'Delete task');
    }
});

module.exports = router;
