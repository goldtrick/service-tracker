import express from 'express';
import { requireAuth } from './auth.js';
import { categories, priorities, states, stateTransitions } from './request-rules.js';
import { requestSelect } from './request-query.js';

export function createRequestRouter(database) {
  const router = express.Router();
  const requireUser = requireAuth(database);

  router.get('/', requireUser, async (req, res) => {
    const filters = [];
    const values = [];
    if (req.user.role === 'requester') {
      values.push(req.user.id);
      filters.push(`r.requester_id = $${values.length}`);
    }
    if (req.query.state !== undefined) {
      if (req.user.role !== 'agent' || !states.includes(req.query.state)) {
        return res.status(400).json({ error: 'Choose a valid state filter.' });
      }
      values.push(req.query.state);
      filters.push(`r.state = $${values.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const result = await database.query(
      `${requestSelect} ${where} ORDER BY r.created_at DESC, r.id DESC`,
      values,
    );
    res.json({ requests: result.rows });
  });

  router.get('/:id', requireUser, async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Request not found.' });
    const values = [req.params.id];
    let where = 'WHERE r.id = $1';
    if (req.user.role === 'requester') {
      values.push(req.user.id);
      where += ` AND r.requester_id = $${values.length}`;
    }
    const result = await database.query(`${requestSelect} ${where}`, values);
    if (!result.rows[0]) return res.status(404).json({ error: 'Request not found.' });
    const historyResult = await database.query(
      `SELECT h.id, h.previous_state, h.new_state, h.note, h.created_at,
              u.display_name AS changed_by_name, u.role AS changed_by_role
       FROM request_history h
       JOIN users u ON u.id = h.changed_by_user_id
       WHERE h.request_id = $1
       ORDER BY h.created_at, h.id`,
      [req.params.id],
    );
    res.json({ request: result.rows[0], history: historyResult.rows });
  });

  router.patch('/:id/state', requireUser, async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Request not found.' });
    const newState = req.body?.state;
    const noteValue = req.body?.note;
    if (!states.includes(newState)) {
      return res.status(400).json({ error: 'Choose a valid request state.' });
    }
    if (noteValue !== undefined && typeof noteValue !== 'string') {
      return res.status(400).json({ error: 'The note must be text.' });
    }
    const note = typeof noteValue === 'string' ? noteValue.trim() : '';
    if (note.length > 1000) {
      return res.status(400).json({ error: 'The note must be 1000 characters or fewer.' });
    }

    const client = await database.connect();
    let transactionStarted = false;
    try {
      await client.query('BEGIN');
      transactionStarted = true;
      const values = [req.params.id];
      let where = 'WHERE id = $1';
      if (req.user.role === 'requester') {
        values.push(req.user.id);
        where += ` AND requester_id = $${values.length}`;
      }
      const requestResult = await client.query(
        `SELECT id, state, assigned_agent_id FROM requests ${where} FOR UPDATE`,
        values,
      );
      const currentRequest = requestResult.rows[0];
      if (!currentRequest) {
        await client.query('ROLLBACK');
        transactionStarted = false;
        return res.status(404).json({ error: 'Request not found.' });
      }
      if (currentRequest.state === 'Closed') {
        await client.query('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: 'Closed requests cannot be changed.' });
      }

      const allowedStates = stateTransitions[req.user.role]?.[currentRequest.state];
      if (!allowedStates) {
        await client.query('ROLLBACK');
        transactionStarted = false;
        return res.status(403).json({ error: 'Your role cannot change this request.' });
      }
      if (!allowedStates.includes(newState)) {
        await client.query('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ error: `A request cannot move from ${currentRequest.state} to ${newState}.` });
      }

      const noteRequired =
        (req.user.role === 'agent' && ['On Hold', 'Resolved'].includes(newState)) ||
        (req.user.role === 'requester' && currentRequest.state === 'Resolved' && newState === 'In Progress');
      if (noteRequired && !note) {
        await client.query('ROLLBACK');
        transactionStarted = false;
        return res.status(400).json({ error: 'Add a note explaining this state change.' });
      }

      const assignedAgentId =
        req.user.role === 'agent' && currentRequest.state === 'New' && newState === 'In Progress'
          ? req.user.id
          : null;
      await client.query(
        `UPDATE requests
         SET state = $1, updated_at = now(), assigned_agent_id = COALESCE(assigned_agent_id, $2)
         WHERE id = $3`,
        [newState, assignedAgentId, req.params.id],
      );
      await client.query(
        `INSERT INTO request_history (request_id, changed_by_user_id, previous_state, new_state, note)
         VALUES ($1, $2, $3, $4, $5)`,
        [req.params.id, req.user.id, currentRequest.state, newState, note || null],
      );
      const updatedRequest = await client.query(`${requestSelect} WHERE r.id = $1`, [req.params.id]);
      await client.query('COMMIT');
      transactionStarted = false;
      res.json({ request: updatedRequest.rows[0] });
    } catch (error) {
      if (transactionStarted) await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  router.post('/', requireUser, async (req, res) => {
    if (req.user.role !== 'requester') {
      return res.status(403).json({ error: 'Only requesters can submit requests.' });
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const category = req.body?.category;
    const priority = req.body?.priority;
    const errors = [];
    if (!title || title.length > 120) errors.push('Title must be between 1 and 120 characters.');
    if (!description || description.length > 5000) errors.push('Description must be between 1 and 5000 characters.');
    if (!categories.includes(category)) errors.push('Choose a valid category.');
    if (!priorities.includes(priority)) errors.push('Choose a valid priority.');
    if (errors.length) return res.status(400).json({ error: errors.join(' ') });

    const client = await database.connect();
    let transactionStarted = false;
    try {
      await client.query('BEGIN');
      transactionStarted = true;
      const requestResult = await client.query(
        `INSERT INTO requests (title, description, category, priority, requester_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, title, description, category, priority, state, created_at, updated_at`,
        [title, description, category, priority, req.user.id],
      );
      const request = requestResult.rows[0];
      await client.query(
        `INSERT INTO request_history (request_id, changed_by_user_id, previous_state, new_state, note)
         VALUES ($1, $2, NULL, 'New', 'Request submitted')`,
        [request.id, req.user.id],
      );
      await client.query('COMMIT');
      transactionStarted = false;
      res.status(201).json({ request });
    } catch (error) {
      if (transactionStarted) await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  return router;
}
