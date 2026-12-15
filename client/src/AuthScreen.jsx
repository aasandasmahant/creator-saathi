import React, { useState } from 'react';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload = mode === 'login' ? { email, password } : { name, email, password };
      const response = await fetch(API_BASE + endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.accessToken) {
        throw new Error(result.message || 'Unable to sign in. Please try again.');
      }
      onAuthenticated(result.user, result.accessToken);
    } catch (err) {
      setError(err.message || 'Network error. Please check your connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand auth-brand">Creator <span>Saathi</span></div>
        <span className="eyebrow">CREATOR WORKSPACE</span>
        <h1>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p>{mode === 'login' ? 'Sign in to continue to your creator workspace.' : 'Join Creator Saathi and build your creator journey.'}</p>
        {mode === 'register' && <label className="auth-field">Full name
          <input autoComplete="name" value={name} onChange={e => setName(e.target.value)} minLength={2} maxLength={80} required />
        </label>}
        <label className="auth-field">Email address
          <input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={254} required />
        </label>
        <label className="auth-field">Password
          <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} minLength={mode === 'register' ? 12 : 1} maxLength={128} required />
          {mode === 'register' && <small>Use at least 12 characters.</small>}
        </label>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button className="primary auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <p className="auth-switch">
          {mode === 'login' ? 'New to Creator Saathi? ' : 'Already registered? '}
          <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>
            {mode === 'login' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
      </form>
    </main>
  );
}
