import React,{useCallback,useEffect,useState} from 'react';
import {Search,RefreshCw,ChevronLeft,ChevronRight,FileText} from 'lucide-react';
const API=(import.meta.env.VITE_API_BASE_URL||'/api').replace(/\/$/,'');
const PAGE_SIZE=12;
export default function DiscoverFeed({token}){
 const[query,setQuery]=useState(''),[type,setType]=useState('all'),[activeQuery,setActiveQuery]=useState('');
 const[posts,setPosts]=useState([]),[creators,setCreators]=useState([]);
 const[postPage,setPostPage]=useState({page:1,limit:PAGE_SIZE,total:0,pages:0}),[creatorPage,setCreatorPage]=useState({page:1,limit:PAGE_SIZE,total:0,pages:0});
 const[page,setPage]=useState(1),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const api=useCallback(async(path)=>{const r=await fetch(API+path,{headers:{Authorization:'Bearer '+token}});const b=await r.json().catch(()=>({}));if(!r.ok||!b.success)throw Error(b.message||'Could not load Discover');return b},[token]);
 const load=useCallback(async(nextPage=1)=>{setLoading(true);setError('');try{if(activeQuery){const p=new URLSearchParams({q:activeQuery,type,page:String(nextPage),limit:String(PAGE_SIZE)});const b=await api('/discover/search?'+p);setPosts(b.posts||[]);setCreators(b.creators||[]);setPostPage(b.pagination.posts);setCreatorPage(b.pagination.creators);}else{const p=new URLSearchParams({page:String(nextPage),limit:String(PAGE_SIZE)});const b=await api('/discover/feed?'+p);setPosts(b.posts||[]);setCreators([]);setPostPage(b.pagination);setCreatorPage({page:1,limit:PAGE_SIZE,total:0,pages:0});}setPage(nextPage);}catch(e){setError(e.message);}finally{setLoading(false);}},[activeQuery,type,api]);
 useEffect(()=>{load(1);},[load]);
 const submit=e=>{e.preventDefault();const q=query.trim();if(q&&q.length<2){setError('Search needs at least 2 characters.');return;}setActiveQuery(q);setPage(1);};
 const clear=()=>{setQuery('');setActiveQuery('');setPage(1);};
 const maxPages=activeQuery?Math.max(type==='creators'?0:postPage.pages,type==='posts'?0:creatorPage.pages):postPage.pages;
 return <section className="discover-workspace">
  <div className="discover-heading"><div><span className="eyebrow">EXPLORE CREATOR SAATHI</span><h1>Discover</h1><p>Explore published creator content and find people to work with.</p></div><button className="secondary discover-refresh" onClick={()=>load(page)} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
  <form className="discover-search" onSubmit={submit}><Search size={19}/><input value={query} onChange={e=>setQuery(e.target.value)} maxLength={80} placeholder="Search posts, topics or creators" aria-label="Search posts and creators"/><button className="primary" disabled={loading||query.trim().length<2}>Search</button>{activeQuery&&<button type="button" className="secondary" onClick={clear}>Clear</button>}</form>
  <div className="discover-tabs" role="group" aria-label="Search category">{[['all','All'],['posts','Posts'],['creators','Creators']].map(([v,label])=><button type="button" key={v} className={type===v?'active':''} onClick={()=>setType(v)}>{label}</button>)}</div>
  {error&&<div className="profile-error" role="alert">{error}</div>}
  {loading?<section className="panel">Loading Discover…</section>:<>
   {!activeQuery&&<div className="discover-section-title"><h2>Latest published posts</h2><span>{postPage.total} posts</span></div>}
   {posts.length>0&&<><div className="discover-section-title"><h2>{activeQuery?'Matching posts':'Creator feed'}</h2><span>{postPage.total} results</span></div><div className="content-feed">{posts.map(post=><article className="feed-card" key={post.id}><div className="feed-author"><div className="feed-avatar">{post.creatorAvatar?<img src={post.creatorAvatar} alt=""/>:(post.creatorName||'C').slice(0,1).toUpperCase()}</div><div><strong>{post.creatorName}</strong><small>{new Date(post.createdAt).toLocaleDateString()}</small></div></div><h3>{post.title}</h3><p>{post.content||'No additional description.'}</p></article>)}</div></>}
   {creators.length>0&&<><div className="discover-section-title"><h2>Creators</h2><span>{creatorPage.total} results</span></div><div className="discover-creators">{creators.map(c=><article className="discover-creator-card" key={c.userId}><div className="feed-avatar">{c.avatarUrl?<img src={c.avatarUrl} alt=""/>:(c.displayName||'C').slice(0,1).toUpperCase()}</div><div><strong>{c.displayName}</strong><p>{c.bio||'Creator on Creator Saathi'}</p><small>{c.followersCount} followers</small></div></article>)}</div></>}
   {posts.length===0&&creators.length===0&&<section className="panel discover-empty"><FileText size={28}/><h2>{activeQuery?'No matching results':'No published posts yet'}</h2><p>{activeQuery?'Try a different name or search phrase.':'Published posts from active creators will appear here.'}</p></section>}
   {maxPages>1&&<div className="discover-pagination"><button className="secondary" onClick={()=>load(Math.max(1,page-1))} disabled={page<=1||loading}><ChevronLeft size={17}/> Previous</button><span>Page {page} of {maxPages}</span><button className="secondary" onClick={()=>load(page+1)} disabled={page>=maxPages||loading}>Next <ChevronRight size={17}/></button></div>}
  </>}
 </section>;
}
