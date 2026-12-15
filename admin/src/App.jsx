import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Users, UserCheck, CreditCard, RefreshCw, LogOut, Search } from 'lucide-react';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

export default function App() {
  const [token,setToken]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState('');
  const [overview,setOverview]=useState(null),[users,setUsers]=useState([]),[page,setPage]=useState(1),[pagination,setPagination]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[search,setSearch]=useState('');
  const request=useCallback(async(path,options={})=>{
    const response=await fetch(API_BASE+path,{...options,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})}});
    const body=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(body.message||'Request failed ('+response.status+')');
    return body;
  },[token]);
  const load=useCallback(async(nextPage=page)=>{
    if(!token)return;setBusy(true);setError('');
    try{const [summary,listing]=await Promise.all([request('/admin/overview'),request('/admin/users?page='+nextPage+'&limit=20')]);setOverview(summary.overview);setUsers(listing.users||[]);setPagination(listing.pagination||null);setPage(nextPage);}
    catch(err){setError(err.message);if(/401|403|expired|forbidden/i.test(err.message)){setToken('');setOverview(null);setUsers([]);}}
    finally{setBusy(false);}
  },[token,page,request]);
  useEffect(()=>{if(token)load(1);},[token]); // eslint-disable-line react-hooks/exhaustive-deps
  async function signIn(event){
    event.preventDefault();setBusy(true);setError('');
    try{const response=await fetch(API_BASE+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});const body=await response.json().catch(()=>({}));
      if(!response.ok||!body.accessToken)throw new Error(body.message||'Sign in failed');
      if(!['owner_admin','admin'].includes(body.user?.role))throw new Error('This account does not have administrator access.');
      setToken(body.accessToken);setPassword('');
    }catch(err){setError(err.message);}finally{setBusy(false);}
  }
  const filtered=users.filter(user=>[user.name,user.email,user.role,user.status].join(' ').toLowerCase().includes(search.toLowerCase()));
  if(!token)return <main className="admin-auth"><form className="login-card" onSubmit={signIn}><div className="admin-brand"><ShieldCheck/> Creator Saathi <span>Admin</span></div><p className="eyebrow">SECURE ADMINISTRATION</p><h1>Administrator sign in</h1><p className="muted">Use an account provisioned by the platform owner.</p><label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>{error&&<p className="error" role="alert">{error}</p>}<button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in securely'}</button></form></main>;
  return <main className="admin-shell"><header className="admin-header"><div className="admin-brand"><ShieldCheck/> Creator Saathi <span>Admin</span></div><div className="header-actions"><button className="secondary" onClick={()=>load(page)} disabled={busy}><RefreshCw size={16}/> Refresh</button><button className="secondary" onClick={()=>{setToken('');setOverview(null);setUsers([]);}}><LogOut size={16}/> Sign out</button></div></header>
    <section className="admin-content"><div className="heading"><div><p className="eyebrow">PLATFORM CONTROL CENTER</p><h1>Overview</h1><p className="muted">Live read-only platform summary.</p></div></div>{error&&<p className="error" role="alert">{error}</p>}
      <div className="metrics"><Metric icon={<Users/>} label="Total users" value={overview?.users}/><Metric icon={<UserCheck/>} label="Active users" value={overview?.activeUsers}/><Metric icon={<ShieldCheck/>} label="Creator accounts" value={overview?.creators}/><Metric icon={<CreditCard/>} label="Pending payments" value={overview?.pendingPayments}/></div>
      <section className="users-panel"><div className="users-heading"><div><h2>User management</h2><p className="muted">Read-only directory. Password hashes are never returned.</p></div><label className="search-box"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Filter this page"/></label></div>
      {busy?<p className="muted">Loading platform data…</p>:<div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead><tbody>{filtered.map(user=><tr key={user.id}><td>{user.name}</td><td>{user.email}</td><td><span className="role">{user.role}</span></td><td>{user.status}</td><td>{user.created_at?new Date(user.created_at).toLocaleDateString():'—'}</td></tr>)}</tbody></table>{filtered.length===0&&<p className="muted empty">No users found on this page.</p>}</div>}
      <div className="pagination"><span className="muted">{pagination?pagination.total+' users · page '+pagination.page+' of '+Math.max(pagination.pages,1):''}</span><div><button className="secondary" disabled={busy||page<=1} onClick={()=>load(page-1)}>Previous</button><button className="secondary" disabled={busy||!pagination||page>=pagination.pages} onClick={()=>load(page+1)}>Next</button></div></div></section>
      <p className="footnote">Access is role-gated by the server. This console does not create admins or change permissions.</p></section></main>;
}
function Metric({icon,label,value}){return <article className="metric">{icon}<p>{label}</p><strong>{value===undefined?'—':Number(value).toLocaleString()}</strong></article>;}
