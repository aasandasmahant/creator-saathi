import React, { useState } from 'react';
import AuthScreen from './AuthScreen.jsx';
import CollabWorkspace from './CollabWorkspace.jsx';
import {
  Home, Compass, PlusSquare, MessageCircle, Bell,
  User, Settings, Briefcase, Users, Search,
  Menu, X, TrendingUp, Eye, Heart, Play,
  ChevronRight, LogOut, BarChart3
} from 'lucide-react';

const navigation = [
  ['Dashboard', Home],
  ['Discover', Compass],
  ['Create', PlusSquare],
  ['Messages', MessageCircle],
  ['Notifications', Bell],
  ['My Profile', User],
  ['Brand Deals', Briefcase],
  ['Collab-Match', Users],
  ['Settings', Settings]
];

function App() {
  const [active, setActive] = useState('Dashboard');
  const [session, setSession] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  if (!session) return <AuthScreen onAuthenticated={(user, token) => setSession({ user, token })} />;

  const changePage = (page) => {
    setActive(page);
    setMenuOpen(false);
  };

  const stats = [
    ['Total Views', '24.8K', Eye],
    ['Followers', '3,250', Users],
    ['Engagement', '8.6%', Heart],
    ['Growth', '+18.5%', TrendingUp]
  ];

  const renderContent = () => {
    if (active === 'Dashboard') {
      return (
        <>
          <div className="welcome">
            <div>
              <span className="eyebrow">CREATOR WORKSPACE</span>
              <h1>Welcome back, {session.user.name}!</h1>
              <p>Manage your creator journey from one place.</p>
            </div>
            <button className="primary" onClick={() => changePage('Create')}>
              <PlusSquare size={18}/> Create New
            </button>
          </div>

          <div className="stats">
            {stats.map(([name, value, Icon]) => (
              <article className="stat" key={name}>
                <Icon size={22}/>
                <p>{name}</p>
                <h2>{value}</h2>
              </article>
            ))}
          </div>

          <section className="panel">
            <h2>Quick Actions</h2>
            <div className="quick-grid">
              {navigation.slice(1, 5).map(([name, Icon]) => (
                <button key={name} onClick={() => changePage(name)}>
                  <Icon size={23}/>
                  <span>{name}</span>
                  <ChevronRight size={16}/>
                </button>
              ))}
            </div>
          </section>

          <section className="panel">
            <h2>Creator Activity</h2>
            <p>Your workspace is ready. Connect your backend to display live creator analytics.</p>
          </section>
        </>
      );
    }

    if (active === 'Collab-Match') return <CollabWorkspace token={session.token} user={session.user} />;\n\n    const descriptions = {
      'Discover': 'Explore creators, opportunities and trending content.',
      'Create': 'Start creating and managing your content.',
      'Messages': 'Your creator conversations will appear here.',
      'Notifications': 'Updates and important creator alerts.',
      'My Profile': 'Manage your creator identity and profile information.',
      'Brand Deals': 'Discover brand collaborations and sponsorship opportunities.',
      'Collab-Match': 'Find creators and manage collaboration requests.',
      'Settings': 'Manage your account and application preferences.'
    };

    return (
      <section className="panel page-panel">
        <span className="eyebrow">CREATOR SAATHI</span>
        <h1>{active}</h1>
        <p>{descriptions[active] || 'Manage your workspace.'}</p>

        {active === 'Discover' && (
          <input className="search" placeholder="Search creators and opportunities..." />
        )}

        {active === 'Create' && (
          <button className="primary" onClick={() => alert('Backend upload integration is pending.')}>
            <PlusSquare size={18}/> Start Creating
          </button>
        )}

        {active === 'My Profile' && (
          <div className="profile-circle"><User size={40}/></div>
        )}

        {active === 'Settings' && (
          <div className="settings-list">
            <p>Account Preferences</p>
            <p>Privacy and Security</p>
            <p>Notification Preferences</p>
          </div>
        )}

        <button className="secondary" onClick={() => changePage('Dashboard')}>
          ← Back to Dashboard
        </button>
      </section>
    );
  };

  return (
    <div className="app">
      <header className="topbar">
        <button className="icon-btn mobile-menu" onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X/> : <Menu/>}
        </button>
        <div className="brand">Creator <span>Saathi</span></div>
        <div className="top-actions">
          <button className="icon-btn" onClick={() => changePage('Notifications')}><Bell/></button>
          <button className="avatar" onClick={() => changePage('My Profile')}>C</button>
        </div>
      </header>

      <div className="layout">
        <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
          <div className="side-label">MAIN MENU</div>
          {navigation.map(([name, Icon]) => (
            <button key={name}
              className={`nav-item ${active === name ? 'selected' : ''}`}
              onClick={() => changePage(name)}>
              <Icon size={19}/>
              <span>{name}</span>
            </button>
          ))}
          <div className="side-footer">
            <BarChart3 size={18}/> Creator Workspace
          </div>
        </aside>

        <main className="content">
          {renderContent()}
        </main>
      </div>

      <nav className="bottom-nav">
        {navigation.slice(0, 5).map(([name, Icon]) => (
          <button key={name} className={active === name ? 'bottom-active' : ''}
            onClick={() => changePage(name)}>
            <Icon size={20}/>
            <small>{name}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}

export default App;
