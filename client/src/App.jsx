import { useEffect, useState } from 'react';

const demoAccounts = [
  { email: 'alex.requester@example.test', label: 'Requester · Alex Rivera' },
  { email: 'jamie.requester@example.test', label: 'Requester · Jamie Chen' },
  { email: 'morgan.agent@example.test', label: 'Agent · Morgan Lee' },
];

const categories = ['Hardware', 'Software', 'Account & Access', 'Network', 'Other'];
const priorities = ['Low', 'Medium', 'High'];
const states = ['New', 'In Progress', 'On Hold', 'Resolved', 'Closed'];

async function api(path, options = {}) {
  const headers = { ...options.headers };
  if (options.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  const result = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(result?.error || 'The request could not be completed.');
  return result;
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function getAvailableTransitions(state, isAgent) {
  const transitions = isAgent
    ? {
      New: ['In Progress'],
      'In Progress': ['On Hold', 'Resolved'],
      'On Hold': ['In Progress'],
      Resolved: ['Closed'],
    }
    : { Resolved: ['In Progress', 'Closed'] };
  return transitions[state] || [];
}

function RequestCard({ request, isAgent, onUpdated }) {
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

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [databaseStatus, setDatabaseStatus] = useState('checking');
  const [requests, setRequests] = useState([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [stateFilter, setStateFilter] = useState('');
  const [email, setEmail] = useState(demoAccounts[0].email);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [pageError, setPageError] = useState('');
  const [formError, setFormError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [form, setForm] = useState({
    title: '',
    description: '',
    category: categories[0],
    priority: 'Medium',
  });

  useEffect(() => {
    let active = true;
    api('/api/health')
      .then(result => { if (active) setDatabaseStatus(result.database); })
      .catch(() => { if (active) setDatabaseStatus('unavailable'); });
    api('/api/auth/me')
      .then(result => { if (active) setUser(result.user); })
      .catch(error => { if (active) setPageError(error.message); })
      .finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user) {
      setRequests([]);
      return undefined;
    }
    let active = true;
    const query = user.role === 'agent' && stateFilter ? `?state=${encodeURIComponent(stateFilter)}` : '';
    setRequestsLoading(true);
    setPageError('');
    api(`/api/requests${query}`)
      .then(result => { if (active) setRequests(result.requests); })
      .catch(error => { if (active) setPageError(error.message); })
      .finally(() => { if (active) setRequestsLoading(false); });
    return () => { active = false; };
  }, [user, stateFilter, refreshCount]);

  async function handleLogin(event) {
    event.preventDefault();
    setLoginError('');
    try {
      const result = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setPassword('');
      setUser(result.user);
    } catch (error) {
      setLoginError(error.message);
    }
  }

  async function handleLogout() {
    setPageError('');
    try {
      await api('/api/auth/logout', { method: 'POST' });
      setUser(null);
      setStateFilter('');
      setSuccessMessage('');
    } catch (error) {
      setPageError(error.message);
    }
  }

  async function handleCreateRequest(event) {
    event.preventDefault();
    setFormError('');
    setSuccessMessage('');
    try {
      const result = await api('/api/requests', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setForm({ title: '', description: '', category: categories[0], priority: 'Medium' });
      setSuccessMessage(`Request #${result.request.id} was submitted.`);
      setRefreshCount(count => count + 1);
    } catch (error) {
      setFormError(error.message);
    }
  }

  const isAgent = user?.role === 'agent';
  const databaseLabels = {
    checking: 'Checking database…',
    connected: 'Database connected',
    not_configured: 'Database not configured',
    unavailable: 'Database unavailable',
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Campus IT home">
          <span className="brand-icon" aria-hidden="true">IT</span>
          <span>Campus IT <small>Service Tracker</small></span>
        </a>
        <div className="topbar-actions">
          <span className={`connection-badge connection-${databaseStatus}`} aria-live="polite">
            <span className="connection-dot" aria-hidden="true" />
            {databaseLabels[databaseStatus]}
          </span>
          {user && (
            <div className="signed-in">
              <span>{user.displayName} <small>{isAgent ? 'Agent' : 'Requester'}</small></span>
              <button className="button-secondary" type="button" onClick={handleLogout}>Sign out</button>
            </div>
          )}
        </div>
      </header>

      <main>
        {!user ? (
          <section className="sign-in-layout">
            <div className="intro">
              <p className="eyebrow">SUPPORT, FROM START TO FINISH</p>
              <h1>A clear path to<br />getting things fixed.</h1>
              <p className="lead">Sign in to submit an IT request or help a campus user get back on track.</p>
              <div className="workflow-note">
                <span aria-hidden="true">01</span>
                <p>Requesters can create requests and follow their own progress. Agents can review every request.</p>
              </div>
            </div>
            <form className="panel login-panel" onSubmit={handleLogin}>
              <p className="eyebrow">DEMO ACCOUNT</p>
              <h2>Welcome back</h2>
              <p className="panel-description">Use one of the fictional accounts listed in the README.</p>
              <label htmlFor="login-email">Account</label>
              <select id="login-email" value={email} onChange={event => setEmail(event.target.value)}>
                {demoAccounts.map(account => (
                  <option key={account.email} value={account.email}>{account.label}</option>
                ))}
              </select>
              <label htmlFor="login-password">Password</label>
              <input
                autoComplete="current-password"
                id="login-password"
                onChange={event => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
              {loginError && <p className="error" role="alert">{loginError}</p>}
              <button className="button-primary button-wide" disabled={checkingSession} type="submit">
                {checkingSession ? 'Checking session…' : 'Sign in'}
              </button>
              <p className="form-footnote">Passwords are for fictional demo accounts only.</p>
            </form>
          </section>
        ) : (
          <>
            <section className="dashboard-heading">
              <div>
                <p className="eyebrow">{isAgent ? 'AGENT WORKSPACE' : 'REQUESTER WORKSPACE'}</p>
                <h1>{isAgent ? 'Requests that need attention.' : 'How can we help today?'}</h1>
                <p className="lead">
                  {isAgent
                    ? 'Review requests submitted by campus users.'
                    : 'Tell us what happened and keep track of your requests.'}
                </p>
              </div>
              {isAgent && (
                <label className="filter-control">
                  <span>Filter by state</span>
                  <select value={stateFilter} onChange={event => setStateFilter(event.target.value)}>
                    <option value="">All states</option>
                    {states.map(state => <option key={state} value={state}>{state}</option>)}
                  </select>
                </label>
              )}
            </section>

            {pageError && <p className="error page-alert" role="alert">{pageError}</p>}
            <section className={`workspace ${isAgent ? 'workspace-agent' : ''}`}>
              {!isAgent && (
                <form className="panel request-form" onSubmit={handleCreateRequest}>
                  <p className="eyebrow">NEW REQUEST</p>
                  <h2>Tell us what happened</h2>
                  <label htmlFor="request-title">Title</label>
                  <input
                    id="request-title"
                    maxLength={120}
                    onChange={event => setForm({ ...form, title: event.target.value })}
                    required
                    value={form.title}
                  />
                  <label htmlFor="request-description">Description</label>
                  <textarea
                    id="request-description"
                    maxLength={5000}
                    onChange={event => setForm({ ...form, description: event.target.value })}
                    required
                    rows={5}
                    value={form.description}
                  />
                  <div className="form-row">
                    <div>
                      <label htmlFor="request-category">Category</label>
                      <select id="request-category" onChange={event => setForm({ ...form, category: event.target.value })} value={form.category}>
                        {categories.map(category => <option key={category}>{category}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="request-priority">Priority</label>
                      <select id="request-priority" onChange={event => setForm({ ...form, priority: event.target.value })} value={form.priority}>
                        {priorities.map(priority => <option key={priority}>{priority}</option>)}
                      </select>
                    </div>
                  </div>
                  {formError && <p className="error" role="alert">{formError}</p>}
                  {successMessage && <p className="success-message" role="status">{successMessage}</p>}
                  <button className="button-primary button-wide" type="submit">Submit request</button>
                  <p className="form-footnote">Title and description are checked on the server too.</p>
                </form>
              )}

              <section className="request-list" aria-labelledby="request-list-title">
                <div className="list-heading">
                  <div>
                    <p className="eyebrow">{isAgent ? 'CAMPUS QUEUE' : 'YOUR REQUESTS'}</p>
                    <h2 id="request-list-title">{isAgent ? 'All requests' : 'Your requests'}</h2>
                  </div>
                  <button className="button-secondary" onClick={() => setRefreshCount(count => count + 1)} type="button">
                    Refresh
                  </button>
                </div>
                {requestsLoading ? (
                  <p className="empty-state">Loading requests…</p>
                ) : requests.length ? (
                  <div className="request-cards">
                    {requests.map(request => (
                      <RequestCard
                        isAgent={isAgent}
                        key={request.id}
                        onUpdated={() => setRefreshCount(count => count + 1)}
                        request={request}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    <span className="empty-icon" aria-hidden="true">＋</span>
                    <h3>{isAgent ? 'Nothing in the queue yet' : 'No requests yet'}</h3>
                    <p>{isAgent ? 'New campus requests will appear here.' : 'Submit your first request using the form.'}</p>
                  </div>
                )}
              </section>
            </section>
          </>
        )}
      </main>
      <footer>Campus IT Service Tracker · Fictional demo data only</footer>
    </div>
  );
}
