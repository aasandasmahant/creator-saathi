import React, { useState } from 'react';
import './styles/global.css';

const menu = [
  'Dashboard',
  'My Profile',
  'Collab-Match',
  'Creator Community',
  'Campaigns',
  'Brand Deals',
  'Earnings',
  'Analytics',
  'Messages',
  'Notifications',
  'Settings',
  'Help'
];

const stats = [
  { title: 'Followers', value: '12,450', change: '+12.5%' },
  { title: 'Engagement', value: '8.6%', change: '+2.4%' },
  { title: 'Monthly Reach', value: '85.2K', change: '+18%' },
  { title: 'Earnings', value: '₹12,500', change: '+8.2%' }
];

function App() {
  const [active, setActive] = useState('Dashboard');

  return (
    <div className="app">
      <header className="topbar">
        <h2>✦ Creator Saathi</h2>
        <div className="top-actions">
          <button aria-label="Notifications"
            onClick={() => setActive('Notifications')}>🔔</button>
          <span className="avatar">AD</span>
        </div>
      </header>

      <div className="layout">
        <aside className="sidebar">
          <p className="menu-title">MAIN MENU</p>
          {menu.map(item => (
            <button key={item}
              className={active === item ? 'selected' : ''}
              onClick={() => setActive(item)}>
              {item}
            </button>
          ))}
        </aside>

        <main className="content">
          <section className="welcome">
            <div>
              <p className="muted">CREATOR WORKSPACE</p>
              <h1>
                {active === 'Dashboard'
                  ? 'Welcome to Creator Saathi!'
                  : active}
              </h1>
              <p>Connect. Collaborate. Create. Grow.</p>
            </div>
            <span className="avatar large">AD</span>
          </section>

          {active === 'Dashboard' ? (
            <>
              <h2>Your Performance</h2>
              <div className="stats">
                {stats.map(stat => (
                  <article className="stat" key={stat.title}>
                    <p>{stat.title}</p>
                    <h2>{stat.value}</h2>
                    <span>{stat.change} this month</span>
                  </article>
                ))}
              </div>

              <h2 className="section-title">Discover Opportunities</h2>

              <div className="cards">
                <article className="feature">
                  <span>🤝</span>
                  <h3>Collab-Match</h3>
                  <p>Find creators with similar interests and audiences.</p>
                  <button onClick={() => setActive('Collab-Match')}>
                    Explore Creators →
                  </button>
                </article>

                <article className="feature">
                  <span>🏢</span>
                  <h3>Brand Deals</h3>
                  <p>Discover brand partnerships and campaigns.</p>
                  <button onClick={() => setActive('Brand Deals')}>
                    Explore Deals →
                  </button>
                </article>

                <article className="feature">
                  <span>👥</span>
                  <h3>Creator Community</h3>
                  <p>Connect and grow with other creators.</p>
                  <button onClick={() => setActive('Creator Community')}>
                    Explore Community →
                  </button>
                </article>
              </div>

              <section className="activity">
                <h2>Recent Activity</h2>
                <p>✨ Welcome to your Creator Saathi workspace.</p>
                <p>📊 Your demo performance dashboard is ready.</p>
                <p>🤝 Discover new collaboration opportunities.</p>
                <small>Demo data only. Real account data is not connected.</small>
              </section>
            </>
          ) : (
            <section className="activity">
              <h2>{active}</h2>
              <p>This section will receive its complete functionality in upcoming development steps.</p>
              <button onClick={() => setActive('Dashboard')}>
                ← Back to Dashboard
              </button>
            </section>
          )}
        </main>
      </div>

      <nav className="mobile-nav">
        {[
          ['⌂', 'Dashboard'],
          ['🤝', 'Collab-Match'],
          ['📢', 'Campaigns'],
          ['✉', 'Messages'],
          ['👤', 'My Profile']
        ].map(([icon, name]) => (
          <button key={name} onClick={() => setActive(name)}>
            <span>{icon}</span>
            <small>{name}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}

export default App;
