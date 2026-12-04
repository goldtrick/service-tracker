import { useState } from 'react';
import { api } from './api.js';
import { demoAccounts } from './request-options.js';

export default function LoginForm({ checkingSession, onLogin }) {
  const [email, setEmail] = useState(demoAccounts[0].email);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  async function handleLogin(event) {
    event.preventDefault();
    setLoginError('');
    try {
      const result = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setPassword('');
      onLogin(result.user);
    } catch (error) {
      setLoginError(error.message);
    }
  }

  return (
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
  );
}
