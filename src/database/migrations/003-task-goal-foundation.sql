
-- Migration 003: Task and Goal foundation

-- 1. Extend tasks.
ALTER TABLE tasks ADD COLUMN task_type TEXT NOT NULL DEFAULT 'productive'
    CHECK (task_type IN ('productive', 'supporting'));

ALTER TABLE tasks ADD COLUMN scheduled_at TEXT;

ALTER TABLE tasks ADD COLUMN parent_task_id TEXT
    REFERENCES tasks(id) ON DELETE SET NULL;

-- 2. Extend goals to support parent goals and subgoals.
ALTER TABLE goals ADD COLUMN parent_goal_id TEXT
    REFERENCES goals(id) ON DELETE SET NULL;

-- 3. Add indexes for task queries.
CREATE INDEX IF NOT EXISTS idx_tasks_user_type
    ON tasks(user_id, task_type);

CREATE INDEX IF NOT EXISTS idx_tasks_scheduled
    ON tasks(user_id, scheduled_at);

CREATE INDEX IF NOT EXISTS idx_tasks_parent
    ON tasks(parent_task_id);

-- 4. Add indexes for goal hierarchy.
CREATE INDEX IF NOT EXISTS idx_goals_parent
    ON goals(parent_goal_id);

-- 5. Many-to-many relationship between tasks and subgoals.
CREATE TABLE IF NOT EXISTS task_goal_links (
    task_id TEXT NOT NULL,
    goal_id TEXT NOT NULL,
    created_at TEXT NOT NULL,

    PRIMARY KEY (task_id, goal_id),

    FOREIGN KEY (task_id)
        REFERENCES tasks(id) ON DELETE CASCADE,

    FOREIGN KEY (goal_id)
        REFERENCES goals(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_task_goal_links_goal
    ON task_goal_links(goal_id);
