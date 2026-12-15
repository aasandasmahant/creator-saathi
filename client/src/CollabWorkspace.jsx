import React, { useCallback, useEffect, useState } from 'react';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

export default function CollabWorkspace({ token, user }) {
  const [profile, setProfile] = useState({ displayName: user?.name || '', bio: '', avatarUrl: '' });
  const [profileReady, setProfileReady] = useState(false);
  const [creators, setCreators] = useState([]);
  const [requests, setRequests] = useState([]);
  const [box, setBox] = useState('inbox');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const api = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers || {})
      }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || 'Request failed. Please try again.');
    return body;
  }, [token]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [profileResult, creatorResult, requestResult] = await Promise.all([
        api('/creators/me'),
        api('/creators?limit=24'),
        api(`/collabs/requests?box=${box}&limit=30`)
      ]);
      if (profileResult.profile) setProfile(profileResult.profile);
      setProfileReady(Boolean(profileResult.profile));
      setCreators(creatorResult.creators || []);
      setRequests(requestResult.requests || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [api, box]);

  useEffect(() => { load(); }, [load]);

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await api('/creators/me', {
        method: 'PUT',
        body: JSON.stringify(profile)
      });
      setProfile(result.profile);
      setProfileReady(true);
      setNotice('Creator profile saved. You can now discover and contact creators.');
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const searchCreators = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const result = await api(`/creators?q=${encodeURIComponent(search)}&limit=24`);
      setCreators(result.creators || []);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const sendRequest = async (event) => {
    event.preventDefault();
    if (!target) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/collabs/requests', {
        method: 'POST',
        body: JSON.stringify({ receiverId: target.userId, message })
      });
      setNotice(`Collaboration request sent to ${target.displayName}.`);
      setTarget(null); setMessage('');
      if (box === 'sent') await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const respond = async (request, decision) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/collabs/requests/${request.id}/respond`, {
        method: 'PATCH',
        body: JSON.stringify({ decision })
      });
      setNotice(`Request ${decision}.`);
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const cancel = async (request) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/collabs/requests/${request.id}/cancel`, { method: 'PATCH' });
      setNotice('Request cancelled.');
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return (
    <section className="panel collab-workspace">
      <div className="collab-heading">
        <div><span className="eyebrow">CREATOR NETWORK</span><h1>Collab-Match</h1>
          <p>Find creators, send collaboration proposals and manage incoming requests.</p></div>
        <button className="secondary collab-refresh" onClick={load} disabled={loading || busy}>Refresh</button>
      </div>

      {notice && <div className="collab-notice" role="status">{notice}</div>}
      {error && <div className="collab-error" role="alert">{error}</div>}

      <form className="collab-profile" onSubmit={saveProfile}>
        <div><h2>{profileReady ? 'Your creator profile' : 'Set up your creator profile'}</h2>
          <p>Only your display name, bio and avatar are shown publicly. Your email stays private.</p></div>
        <label>Display name<input required minLength="2" maxLength="60" value={profile.displayName || ''} onChange={e => setProfile({...profile, displayName:e.target.value})} /></label>
        <label>Short bio<textarea maxLength="500" rows="3" value={profile.bio || ''} onChange={e => setProfile({...profile, bio:e.target.value})} placeholder="What do you create, and what kind of collaboration are you looking for?" /></label>
        <label>Avatar URL (optional)<input type="url" maxLength="500" value={profile.avatarUrl || ''} onChange={e => setProfile({...profile, avatarUrl:e.target.value})} placeholder="https://example.com/your-photo.jpg" /></label>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save creator profile'}</button>
      </form>

      <div className="collab-section-head"><div><h2>Discover creators</h2><p>Browse active creators who have completed their profile.</p></div></div>
      <form className="collab-search" onSubmit={searchCreators}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by creator name or bio" aria-label="Search creators" />
        <button className="primary" disabled={busy}>Search</button>
      </form>
      {loading ? <p>Loading creator network…</p> : creators.length ? (
        <div className="creator-grid">
          {creators.filter(creator => creator.userId !== user?.id).map(creator => (
            <article className="creator-card" key={creator.userId}>
              {creator.avatarUrl ? <img src={creator.avatarUrl} alt="" loading="lazy" /> : <div className="creator-avatar">{(creator.displayName || 'C').slice(0,1).toUpperCase()}</div>}
              <h3>{creator.displayName}</h3><p>{creator.bio || 'Creator on Creator Saathi'}</p>
              <small>{creator.followersCount} followers · {creator.collaborationsCount} collaborations</small>
              <button className="primary" disabled={busy || !profileReady} onClick={() => {setTarget(creator);setMessage('');}}>Invite to collaborate</button>
            </article>
          ))}
        </div>
      ) : <p>No creators found yet. Complete your profile and invite others to join.</p>}

      <div className="collab-section-head request-heading"><div><h2>Collaboration requests</h2><p>Keep track of proposals and decisions.</p></div></div>
      <div className="collab-tabs">
        <button className={box === 'inbox' ? 'active' : ''} onClick={() => setBox('inbox')}>Received</button>
        <button className={box === 'sent' ? 'active' : ''} onClick={() => setBox('sent')}>Sent</button>
      </div>
      {requests.length ? <div className="request-list">{requests.map(request => (
        <article className="request-card" key={request.id}>
          <div><strong>{request.otherDisplayName || request.otherAccountName}</strong><span className={`request-status ${request.status}`}>{request.status}</span>
            <p>{request.message}</p>{request.responseMessage && <small>Response: {request.responseMessage}</small>}
            <small>{new Date(request.createdAt).toLocaleDateString()}</small></div>
          {request.status === 'pending' && (box === 'inbox' ?
            <div className="request-actions"><button className="primary" disabled={busy} onClick={() => respond(request,'accepted')}>Accept</button><button className="secondary" disabled={busy} onClick={() => respond(request,'rejected')}>Decline</button></div> :
            <button className="secondary" disabled={busy} onClick={() => cancel(request)}>Cancel</button>)}
        </article>
      ))}</div> : <p>No {box === 'inbox' ? 'received' : 'sent'} requests yet.</p>}

      {target && <div className="collab-modal-backdrop" role="presentation" onClick={() => setTarget(null)}>
        <form className="collab-modal" onSubmit={sendRequest} onClick={e => e.stopPropagation()}>
          <h2>Invite {target.displayName}</h2>
          <p>Share a clear proposal, idea or campaign. Keep it between 10 and 1,000 characters.</p>
          <textarea required minLength="10" maxLength="1000" rows="5" value={message} onChange={e => setMessage(e.target.value)} placeholder="Hi! I would like to collaborate on…" />
          <div className="request-actions"><button type="button" className="secondary" onClick={() => setTarget(null)}>Close</button><button className="primary" disabled={busy}>Send request</button></div>
        </form>
      </div>}
    </section>
  );
}
