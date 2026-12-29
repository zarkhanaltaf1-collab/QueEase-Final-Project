import { useEffect, useRef, useState } from 'react';
import { Bell, LogOut, User as UserIcon } from 'lucide-react';
import { apiRequest, createSocket, getToken, setToken } from './api';
import { LoadingState } from './components/ui';
import LandingPage from './components/LandingPage';
import CustomerDashboard from './components/CustomerDashboard';
import SalonDashboard from './components/SalonDashboard';
import AdminDashboard from './components/AdminDashboard';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [socket, setSocket] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifs, setShowNotifs] = useState(false);
  const [authMode, setAuthMode] = useState('login');
  const notifRef = useRef(null);

  async function fetchNotifications() {
    try {
      const data = await apiRequest('/notifications');
      setNotifications(data.notifications || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // ignore if logged out
    }
  }

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }

    apiRequest('/auth/me')
      .then((data) => {
        setUser(data.user);
        fetchNotifications();
      })
      .catch(() => {
        setToken(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!user || !token) {
      if (socket) {
        socket.disconnect();
        setSocket(null);
      }
      return;
    }

    const s = createSocket(token);
    s.on('notification:new', (notif) => {
      setNotifications((prev) => [notif, ...prev]);
      setUnreadCount((c) => c + 1);
    });
    setSocket(s);

    return () => {
      s.disconnect();
    };
  }, [user?.user_id]);

  // Close notifications drawer on outside click or Escape key
  useEffect(() => {
    if (!showNotifs) return;
    function handleOutside(e) {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setShowNotifs(false);
      }
    }
    function handleKey(e) {
      if (e.key === 'Escape') setShowNotifs(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showNotifs]);

  function handleAuthSuccess(token, authedUser) {
    setToken(token);
    setUser(authedUser);
    fetchNotifications();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
    setNotifications([]);
    setUnreadCount(0);
    setShowNotifs(false);
  }

  async function markAllRead() {
    try {
      await apiRequest('/notifications/read-all', { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  }

  function scrollToAuth(mode) {
    setAuthMode(mode);
    const el = document.getElementById('auth-section');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  }

  const backdropImage = !user
    ? '/images/bg-landing.jpg'
    : user.role === 'customer'
    ? '/images/bg-customer.jpg'
    : user.role === 'salon'
    ? '/images/bg-salon.jpg'
    : '/images/bg-admin.jpg';

  return (
    <div className={`app-canvas ${!user ? 'is-landing' : ''}`}>
      <div
        className="bg-backdrop"
        style={{ backgroundImage: `url('${backdropImage}')` }}
        aria-hidden="true"
      />
      <div className="bg-veil" aria-hidden="true" />

      <header className="top-nav">
        <div className="top-nav-corner-bar">
          <img src="/images/ptut-logo.png" alt="PTUT Logo" className="corner-logo" />

          <div className="header-center">
            <a href="#home" className="brand-mark">
              <img src="/images/queease-icon.png" alt="QueEase Logo" className="queease-logo-img" />
              <span className="brand-title">QueEase</span>
            </a>

            {user ? (
              <div className="nav-actions">
                <span className="user-pill">
                  <UserIcon size={14} />
                  <span>{user.full_name}</span>
                  <span className="user-role-tag">{user.role}</span>
                </span>

                <div style={{ position: 'relative' }} ref={notifRef}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setShowNotifs((v) => !v)}
                    aria-expanded={showNotifs}
                    aria-haspopup="true"
                  >
                    <Bell size={15} />
                    {unreadCount > 0 ? `Alerts (${unreadCount})` : 'Alerts'}
                  </button>

                  {showNotifs && (
                    <div className="notif-dropdown" role="dialog" aria-label="Notifications">
                      <div className="list-row-header" style={{ marginBottom: '0.5rem' }}>
                        <strong style={{ fontFamily: 'var(--font-heading)', color: 'var(--maroon)' }}>
                          Notifications
                        </strong>
                        {unreadCount > 0 && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={markAllRead}>
                            Mark all read
                          </button>
                        )}
                      </div>
                      {notifications.length === 0 ? (
                        <p className="small-desc text-muted" style={{ margin: '0.5rem 0' }}>
                          No notifications yet.
                        </p>
                      ) : (
                        notifications.slice(0, 15).map((n) => (
                          <div
                            key={n.notification_id}
                            className={`notif-item ${!n.is_read ? 'unread' : ''}`}
                            style={{ opacity: n.is_read ? 0.72 : 1 }}
                          >
                            <div style={{ fontFamily: 'var(--font-heading)', fontSize: '0.82rem', color: 'var(--maroon)', fontWeight: 700 }}>
                              {n.title}
                            </div>
                            <p className="small-desc" style={{ margin: 0 }}>{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
                  <LogOut size={15} /> Sign Out
                </button>
              </div>
            ) : (
              <nav className="header-navlinks" aria-label="Primary Navigation">
                <a href="#home" className="nav-link">Home</a>
                <a href="#services" className="nav-link">Services</a>
                <a href="#about" className="nav-link">About</a>
                <a
                  href="#auth-section"
                  className="nav-link"
                  onClick={(e) => {
                    e.preventDefault();
                    scrollToAuth('login');
                  }}
                >
                  Sign In
                </a>
              </nav>
            )}
          </div>

          <img src="/images/astc-logo.png" alt="ASTC Logo" className="corner-logo" />
        </div>
      </header>

      {loading ? (
        <main className="container">
          <LoadingState label="Loading QueEase..." />
        </main>
      ) : !user ? (
        <LandingPage
          authMode={authMode}
          onChangeAuthMode={setAuthMode}
          onAuthSuccess={handleAuthSuccess}
        />
      ) : user.role === 'customer' ? (
        <CustomerDashboard user={user} socket={socket} onUserUpdated={setUser} />
      ) : user.role === 'salon' ? (
        <SalonDashboard user={user} socket={socket} onUserUpdated={setUser} />
      ) : (
        <AdminDashboard />
      )}

      <footer className="site-footer">
        <div className="footer-corner-bar">
          <a href="#home" className="brand-mark">
            <img src="/images/queease-icon.png" alt="QueEase Logo" className="queease-logo-img" />
            <span className="brand-title">QueEase</span>
          </a>

          {!user ? (
            <nav className="header-navlinks" aria-label="Footer Navigation">
              <a href="#home" className="nav-link">Home</a>
              <a href="#services" className="nav-link">Services</a>
              <a href="#about" className="nav-link">About</a>
              <a
                href="#auth-section"
                className="nav-link"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToAuth('login');
                }}
              >
                Sign In
              </a>
              <a
                href="#auth-section"
                className="nav-link"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToAuth('register');
                }}
              >
                Register
              </a>
            </nav>
          ) : (
            <nav className="header-navlinks" aria-label="Footer Navigation">
              <a
                href="#top"
                className="nav-link"
                onClick={(e) => {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Back to Top
              </a>
            </nav>
          )}
        </div>
      </footer>
    </div>
  );
}
