import { useEffect, useState } from 'react';
import { api } from './api.js';
import LoginForm from './LoginForm.jsx';
import RequestCard from './RequestCard.jsx';
import RequestForm from './RequestForm.jsx';
import { states } from './request-options.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [databaseStatus, setDatabaseStatus] = useState('checking');
  const [requests, setRequests] = useState([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [stateFilter, setStateFilter] = useState('');
  const [pageError, setPageError] = useState('');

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

  async function handleLogout() {
    setPageError('');
    try {
      await api('/api/auth/logout', { method: 'POST' });
      setUser(null);
      setStateFilter('');
    } catch (error) {
      setPageError(error.message);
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
            <LoginForm checkingSession={checkingSession} onLogin={setUser} />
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
                <RequestForm onCreated={() => setRefreshCount(count => count + 1)} />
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
