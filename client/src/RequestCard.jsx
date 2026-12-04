import { useEffect, useState } from 'react';
import { api } from './api.js';
import { getAvailableTransitions } from './request-options.js';

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export default function RequestCard({ request, isAgent, onUpdated }) {
  const [nextState, setNextState] = useState('');
  const [note, setNote] = useState('');
  const [updateError, setUpdateError] = useState('');
  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const availableTransitions = getAvailableTransitions(request.state, isAgent);
  const noteRequired =
    (isAgent && ['On Hold', 'Resolved'].includes(nextState)) ||
    (!isAgent && request.state === 'Resolved' && nextState === 'In Progress');

  useEffect(() => {
    setNextState(getAvailableTransitions(request.state, isAgent)[0] || '');
    setNote('');
    setUpdateError('');
  }, [request.state, isAgent]);

  async function handleStateChange(event) {
    event.preventDefault();
    setUpdateError('');
    setUpdating(true);
    try {
      await api(`/api/requests/${request.id}/state`, {
        method: 'PATCH',
        body: JSON.stringify({ state: nextState, note }),
      });
      setHistory(null);
      setHistoryOpen(false);
      onUpdated();
    } catch (error) {
      setUpdateError(error.message);
    } finally {
      setUpdating(false);
    }
  }

  async function toggleHistory() {
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(true);
    if (history !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const result = await api(`/api/requests/${request.id}`);
      setHistory(result.history);
    } catch (error) {
      setHistoryError(error.message);
    } finally {
      setHistoryLoading(false);
    }
  }

  return (
    <article className="request-card">
      <div className="request-heading">
        <div>
          <p className="request-number">REQUEST #{request.id}</p>
          <h3>{request.title}</h3>
        </div>
        <span className={`state-pill state-${request.state.toLowerCase().replaceAll(' ', '-')}`}>{request.state}</span>
      </div>
      <p className="request-description">{request.description}</p>
      <div className="request-tags">
        <span>{request.category}</span>
        <span className={`priority-${request.priority.toLowerCase()}`}>{request.priority} priority</span>
      </div>
      <dl className="request-meta">
        <div><dt>Requester</dt><dd>{request.requester_name}</dd></div>
        <div><dt>Assigned agent</dt><dd>{request.assigned_agent_name || 'Unassigned'}</dd></div>
        <div><dt>Created</dt><dd>{formatDate(request.created_at)}</dd></div>
        <div><dt>Updated</dt><dd>{formatDate(request.updated_at)}</dd></div>
      </dl>
      <div className="request-actions">
        {availableTransitions.length > 0 && (
          <form className="state-change-form" onSubmit={handleStateChange}>
            <label htmlFor={`next-state-${request.id}`}>Change state</label>
            <div className="state-change-controls">
              <select
                id={`next-state-${request.id}`}
                onChange={event => setNextState(event.target.value)}
                value={nextState}
              >
                {availableTransitions.map(state => <option key={state} value={state}>{state}</option>)}
              </select>
              <button className="button-primary" disabled={updating} type="submit">
                {updating ? 'Saving…' : 'Update'}
              </button>
            </div>
            <label htmlFor={`state-note-${request.id}`}>
              Note {noteRequired ? '(required)' : '(optional)'}
            </label>
            <textarea
              id={`state-note-${request.id}`}
              maxLength={1000}
              onChange={event => setNote(event.target.value)}
              rows={2}
              value={note}
            />
            {updateError && <p className="error" role="alert">{updateError}</p>}
          </form>
        )}
        <button className="button-secondary history-toggle" onClick={toggleHistory} type="button">
          {historyOpen ? 'Hide history' : 'View history'}
        </button>
      </div>
      {historyOpen && (
        <section className="request-history" aria-label={`History for request ${request.id}`}>
          {historyLoading && <p>Loading history…</p>}
          {historyError && <p className="error" role="alert">{historyError}</p>}
          {history && (
            history.length ? (
              <ol>
                {history.map(entry => (
                  <li key={entry.id}>
                    <p>
                      <strong>{entry.previous_state || 'Submitted'} → {entry.new_state}</strong>
                      <span>{entry.changed_by_name} · {formatDate(entry.created_at)}</span>
                    </p>
                    {entry.note && <p className="history-note">{entry.note}</p>}
                  </li>
                ))}
              </ol>
            ) : <p>No history available.</p>
          )}
        </section>
      )}
    </article>
  );
}
