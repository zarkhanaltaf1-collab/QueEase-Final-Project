import { useState } from 'react';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { apiRequest } from '../api';
import { FeedbackBanner } from './ui';

export default function LandingPage({ authMode, onChangeAuthMode, onAuthSuccess }) {
  const [role, setRole] = useState('customer');
  const [fullName, setFullName] = useState('');
  const [salonName, setSalonName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = authMode === 'login' ? '/auth/login' : '/auth/register';
      const payload =
        authMode === 'login'
          ? { email, password }
          : {
              full_name: fullName,
              email,
              password,
              phone,
              role,
              address,
              salon_name: role === 'salon' ? salonName : '',
              latitude: role === 'salon' ? 31.5122 : 31.5105,
              longitude: role === 'salon' ? 74.3514 : 74.3487
            };

      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      onAuthSuccess(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleGetRegisteredClick() {
    onChangeAuthMode('register');
    setError('');
    const el = document.getElementById('auth-section');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <main className="container">
      {/* Hero Section */}
      <section className="landing-hero" id="home">
        <div className="hero-grid">
          <div className="hero-copy-block">
            <h1>QueEase</h1>
            <p style={{ marginBottom: '0.35rem' }}>
              Take quality men&apos;s grooming services at affordable rates tailored to your budget.
            </p>
            <p style={{ marginBottom: '0.35rem' }}>
              Set your own price, compare nearby salon offers, and finalize a deal according to your needs.
            </p>
            <div className="hero-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleGetRegisteredClick}
              >
                Get Registered <ArrowRight size={16} />
              </button>
              <a href="#services" className="btn btn-outline">
                Explore Services
              </a>
            </div>
          </div>

          <div className="hero-photo-frame">
            <img
              src="/images/hero-barbershop.jpg"
              alt="Men's traditional barbershop welcoming a customer"
            />
          </div>
        </div>
      </section>

      {/* Services Section */}
      <section className="landing-section" id="services">
        <div className="section-intro">
          <h2>Services</h2>
          <p className="small-desc">
            Select your grooming service and agree on a transparent rate with nearby barbers.
          </p>
        </div>
        <div className="two-col-media">
          <div className="media-feature">
            <img
              src="/images/service-haircut.jpg"
              alt="Barber cutting a man's hair with scissors and comb"
            />
            <h3>Haircuts</h3>
            <p className="small-desc">
              Classic and modern men&apos;s haircuts tailored to your style at a rate you choose.
            </p>
          </div>

          <div className="media-feature">
            <img
              src="/images/service-beard.jpg"
              alt="Barber trimming and shaping a man's beard"
            />
            <h3>Beard Setting</h3>
            <p className="small-desc">
              Clean beard trimming, shaping, and razor line-up agreed directly with your barber.
            </p>
          </div>
        </div>
      </section>

      {/* About Section */}
      <section className="landing-section" id="about">
        <div className="section-intro">
          <h2>About</h2>
          <p className="small-desc">
            Fair, upfront pricing so both customers and barbers agree with peace of mind.
          </p>
        </div>
        <div className="two-col-media">
          <div className="media-feature">
            <img
              src="/images/about-sad-pay.jpg"
              alt="Customer reluctantly handing a large bundle of cash to the barber"
            />
            <p className="small-desc">
              Paying high, unexpected salon charges leaves customers hesitant and dissatisfied.
            </p>
          </div>

          <div className="media-feature">
            <img
              src="/images/about-happy-pay.jpg"
              alt="Same customer happily handing a fair agreed amount to the barber"
            />
            <p className="small-desc">
              With QueEase, you agree on a fair rate beforehand and pay happily with peace of mind.
            </p>
          </div>
        </div>
      </section>

      {/* Authentication Section */}
      <section className="landing-section" id="auth-section">
        <div className="list-row-header" style={{ marginBottom: '1rem' }}>
          <div>
            <h2>{authMode === 'login' ? 'Sign In' : 'Get Registered'}</h2>
            <p className="small-desc" style={{ marginBottom: 0 }}>
              Sign in to your Customer or Salon account, or register to get started.
            </p>
          </div>
          <div className="segmented-control" role="tablist" aria-label="Authentication Mode">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'login'}
              className={`seg-btn ${authMode === 'login' ? 'active' : ''}`}
              onClick={() => {
                onChangeAuthMode('login');
                setError('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'register'}
              className={`seg-btn ${authMode === 'register' ? 'active' : ''}`}
              onClick={() => {
                onChangeAuthMode('register');
                setError('');
              }}
            >
              Register
            </button>
          </div>
        </div>

        <FeedbackBanner error={error} onClearError={() => setError('')} />

        <form onSubmit={handleSubmit} className="form-panel">
          <div className="form-grid">
            {authMode === 'register' && (
              <>
                <div className="field">
                  <label htmlFor="auth-role">Account Type</label>
                  <select id="auth-role" value={role} onChange={(e) => setRole(e.target.value)}>
                    <option value="customer">Customer</option>
                    <option value="salon">Salon / Barber</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="auth-fullname">Full Name</label>
                  <input
                    id="auth-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    required
                  />
                </div>
                {role === 'salon' && (
                  <div className="field">
                    <label htmlFor="auth-salonname">Salon Name</label>
                    <input
                      id="auth-salonname"
                      type="text"
                      value={salonName}
                      onChange={(e) => setSalonName(e.target.value)}
                      placeholder="Enter your salon name"
                      required
                    />
                  </div>
                )}
                <div className="field">
                  <label htmlFor="auth-phone">Contact Number</label>
                  <input
                    id="auth-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+92 300 0000000"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="auth-address">Area / Street Address</label>
                  <input
                    id="auth-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Enter your area or street address"
                  />
                </div>
              </>
            )}

            <div className="field">
              <label htmlFor="auth-email">Email Address</label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="example@domain.com"
                autoComplete="email"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <div className="input-with-toggle">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                  required
                />
                <button
                  type="button"
                  className="input-toggle-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>

          <div style={{ marginTop: '1.25rem' }}>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
