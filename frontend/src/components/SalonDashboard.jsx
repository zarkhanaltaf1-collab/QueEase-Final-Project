import { useEffect, useState } from 'react';
import { Wallet, Inbox, MessageSquare, CheckCircle, XCircle, Settings, AlertCircle } from 'lucide-react';
import { apiRequest } from '../api';
import { EmptyState, FeedbackBanner, StatusBadge } from './ui';
import ActiveBookingPanel from './ActiveBookingPanel';

export default function SalonDashboard({ user, socket, onUserUpdated }) {
  const [tab, setTab] = useState('feed');
  const [feed, setFeed] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [walletData, setWalletData] = useState(null);
  const [selectedBooking, setSelectedBooking] = useState(null);

  // Counter offer inline inputs keyed by request_id
  const [counterPrices, setCounterPrices] = useState({});
  const [counterMessages, setCounterMessages] = useState({});

  // Wallet Top-up
  const [topupAmount, setTopupAmount] = useState('500');
  const [topupMethod, setTopupMethod] = useState('JazzCash');
  const [topupAccount, setTopupAccount] = useState(user.phone || '');

  // Profile & Services
  const [profName, setProfName] = useState(user.full_name);
  const [profPhone, setProfPhone] = useState(user.phone);
  const [salonName, setSalonName] = useState(user.salon?.salon_name || '');
  const [salonAddress, setSalonAddress] = useState(user.salon?.address || '');
  const [salonLat, setSalonLat] = useState(user.salon?.latitude || 31.5122);
  const [salonLng, setSalonLng] = useState(user.salon?.longitude || 74.3514);
  const [salonServices, setSalonServices] = useState(user.services || []);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadAll() {
    try {
      const [feedRes, bkRes, walRes] = await Promise.all([
        apiRequest('/requests/salon-feed'),
        apiRequest('/bookings'),
        apiRequest('/wallet')
      ]);
      setFeed(feedRes.requests || []);
      setBookings(bkRes.bookings || []);
      setWalletData(walRes);
      if (selectedBooking) {
        const updated = (bkRes.bookings || []).find((b) => b.booking_id === selectedBooking.booking_id);
        if (updated) setSelectedBooking(updated);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => loadAll();
    socket.on('request:new', refresh);
    socket.on('booking:updated', refresh);
    socket.on('location:updated', refresh);
    return () => {
      socket.off('request:new', refresh);
      socket.off('booking:updated', refresh);
      socket.off('location:updated', refresh);
    };
  }, [socket, selectedBooking?.booking_id]);

  async function respondToRequest(requestId, offerType, defaultBudget) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const offered_price =
        offerType === 'counter' ? Number(counterPrices[requestId] || defaultBudget) : defaultBudget;
      const message = counterMessages[requestId] || '';

      await apiRequest(`/requests/${requestId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ offer_type: offerType, offered_price, message })
      });
      setNotice(
        offerType === 'accept'
          ? 'Request accepted at customer budget. Waiting for customer confirmation.'
          : offerType === 'counter'
          ? `Counter-offer of PKR ${offered_price} sent to customer.`
          : 'Request rejected.'
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTopup(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const data = await apiRequest('/wallet/topup', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(topupAmount),
          payment_method: topupMethod,
          account_number: topupAccount
        })
      });
      setNotice(`Wallet topped up via ${topupMethod}. New balance: PKR ${data.wallet.balance}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const data = await apiRequest('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: profName,
          phone: profPhone,
          salon_name: salonName,
          address: salonAddress,
          latitude: Number(salonLat),
          longitude: Number(salonLng),
          services: salonServices
        })
      });
      onUserUpdated(data.user);
      setSalonServices(data.user.services || []);
      setNotice('Salon profile and service pricing saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (selectedBooking) {
    return (
      <main className="container">
        <ActiveBookingPanel
          booking={selectedBooking}
          currentUser={user}
          socket={socket}
          onBookingUpdated={(updated) => {
            setSelectedBooking(updated);
            loadAll();
          }}
          onBack={() => setSelectedBooking(null)}
        />
      </main>
    );
  }

  const walletBalance = walletData?.wallet?.balance ?? user.wallet?.balance ?? 0;
  const minRequired = walletData?.min_required_balance ?? 400;
  const walletEligible = walletBalance >= minRequired;
  const activeBookings = bookings.filter((b) => !['completed', 'cancelled'].includes(b.status));
  const openFeedCount = feed.filter((f) => f.status === 'open' && !f.offer_id).length;

  return (
    <main className="container dashboard-main">
      <section className="dashboard-hero-card">
        <div className="list-row-header">
          <div>
            <h1>{user.salon?.salon_name || 'Salon Workspace'}</h1>
            <p className="small-desc text-muted" style={{ marginBottom: 0 }}>
              {user.salon?.address} &middot; Verification: <strong>{user.salon?.approval_status}</strong>
              {user.ratingStats?.review_count > 0 ? ` · Rating: ${user.ratingStats.avg_rating}/5` : ''}
            </p>
          </div>
          <StatusBadge
            status={walletEligible ? 'approved' : 'suspended'}
            label={`Wallet: PKR ${walletBalance} (${walletEligible ? 'Eligible' : `Min PKR ${minRequired}`})`}
          />
        </div>

        <div className="metrics-strip">
          <div className="metric-card">
            <div className="metric-value">PKR {walletBalance}</div>
            <div className="metric-label">Wallet Balance (Min PKR {minRequired})</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">{openFeedCount}</div>
            <div className="metric-label">Pending Requests</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">{activeBookings.length}</div>
            <div className="metric-label">Active Bookings</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">PKR {walletData?.earningsSummary?.gross_earnings || 0}</div>
            <div className="metric-label">Gross Earnings</div>
          </div>
        </div>
      </section>

      {!walletEligible && (
        <div className="banner banner-error" role="alert" style={{ marginBottom: '1rem', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <AlertCircle size={18} className="banner-icon" />
            <span className="banner-text">
              Your wallet balance (PKR {walletBalance}) is below the minimum PKR {minRequired} required to accept requests or submit counter-offers.
            </span>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('wallet')}>
            Top Up Wallet
          </button>
        </div>
      )}

      <div className="tab-bar" role="tablist" aria-label="Salon Sections">
        <button type="button" role="tab" aria-selected={tab === 'feed'} className={`tab-btn ${tab === 'feed' ? 'active' : ''}`} onClick={() => setTab('feed')}>
          <Inbox size={16} /> Incoming Requests
          {openFeedCount > 0 && <span className="tab-count">{openFeedCount}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'bookings'} className={`tab-btn ${tab === 'bookings' ? 'active' : ''}`} onClick={() => setTab('bookings')}>
          <MessageSquare size={16} /> Bookings &amp; Chat
          <span className="tab-count">{bookings.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'wallet'} className={`tab-btn ${tab === 'wallet' ? 'active' : ''}`} onClick={() => setTab('wallet')}>
          <Wallet size={16} /> Wallet &amp; Commissions
        </button>
        <button type="button" role="tab" aria-selected={tab === 'profile'} className={`tab-btn ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>
          <Settings size={16} /> Profile &amp; Services
        </button>
      </div>

      <FeedbackBanner
        error={error}
        notice={notice}
        onClearError={() => setError('')}
        onClearNotice={() => setNotice('')}
      />

      {tab === 'feed' && (
        <section className="section-block">
          <h2>Broadcasted Customer Requests</h2>
          <p className="small-desc text-muted">
            Accept the customer&apos;s proposed budget, submit a counter-offer, or decline.
          </p>

          {feed.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No incoming requests right now"
              description="New nearby customer grooming requests will appear here automatically."
            />
          ) : (
            <div className="cards-stack">
              {feed.map((req) => (
                <div key={req.request_id} className="sub-card">
                  <div className="list-row-header">
                    <h3 style={{ marginBottom: 0 }}>
                      Request #{req.request_id} — {req.service_name}
                    </h3>
                    <StatusBadge status={req.offer_status || req.status} />
                  </div>
                  <div className="meta-line" style={{ marginTop: '0.45rem' }}>
                    <span><strong>Proposed: PKR {req.proposed_budget}</strong></span>
                    <span>Customer: {req.customer_name}</span>
                    <span>Distance: {req.distance_km} km</span>
                    <span>Area: {req.address}</span>
                  </div>
                  {req.notes && (
                    <p className="small-desc text-muted" style={{ marginTop: '0.3rem', marginBottom: 0 }}>
                      Notes: {req.notes}
                    </p>
                  )}

                  {req.status === 'open' && !req.offer_id && (
                    <div className="salon-respond-bar">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy || !walletEligible}
                        onClick={() => respondToRequest(req.request_id, 'accept', req.proposed_budget)}
                      >
                        <CheckCircle size={14} /> Accept PKR {req.proposed_budget}
                      </button>

                      <input
                        type="number"
                        className="compact-input"
                        placeholder="Counter PKR"
                        value={counterPrices[req.request_id] || ''}
                        onChange={(e) => setCounterPrices((p) => ({ ...p, [req.request_id]: e.target.value }))}
                        style={{ width: '125px' }}
                        aria-label={`Counter-offer price for request ${req.request_id}`}
                      />
                      <input
                        type="text"
                        className="compact-input"
                        placeholder="Optional note"
                        value={counterMessages[req.request_id] || ''}
                        onChange={(e) => setCounterMessages((p) => ({ ...p, [req.request_id]: e.target.value }))}
                        style={{ flex: '1 1 170px', maxWidth: '240px' }}
                        aria-label={`Note for request ${req.request_id}`}
                      />
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={busy || !walletEligible}
                        onClick={() => respondToRequest(req.request_id, 'counter', req.proposed_budget)}
                      >
                        Send Counter-Offer
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        disabled={busy}
                        onClick={() => respondToRequest(req.request_id, 'reject', req.proposed_budget)}
                      >
                        <XCircle size={14} /> Reject
                      </button>
                    </div>
                  )}

                  {req.offer_id && (
                    <p className="small-desc" style={{ marginTop: '0.65rem', marginBottom: 0 }}>
                      Your response: <strong>{req.offer_type}</strong> at PKR {req.offered_price}
                      {req.offer_message ? ` ("${req.offer_message}")` : ''}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'bookings' && (
        <section className="section-block">
          <h2>Salon Bookings, Customer Live Location &amp; Chat</h2>
          <p className="small-desc text-muted">
            Open any confirmed booking to track customer arrival, chat directly, and share your salon pin or contact number.
          </p>

          {bookings.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No confirmed bookings yet"
              description="Once a customer confirms your offer, the booking and direct chat will appear here."
            />
          ) : (
            <div className="cards-stack">
              {bookings.map((b) => (
                <div key={b.booking_id} className="sub-card">
                  <div className="list-row-header">
                    <div>
                      <h3 style={{ marginBottom: '0.3rem' }}>
                        Booking #{b.booking_id} — {b.service_name} for {b.customer_name}
                      </h3>
                      <div className="meta-line">
                        <span><strong>Agreed Fee: PKR {b.final_price}</strong></span>
                        <span>8% Commission: PKR {(b.final_price * 0.08).toFixed(2)}</span>
                        <span>Chat messages: {b.chat_count}</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <StatusBadge status={b.status} />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => setSelectedBooking(b)}
                      >
                        Open Map &amp; Chat
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'wallet' && (
        <section className="section-block">
          <h2>Salon Wallet Top-Up (JazzCash / EasyPaisa)</h2>
          <p className="small-desc text-muted">
            Maintain at least PKR {minRequired} to accept requests. QueEase automatically deducts an 8% service commission after each completed booking.
          </p>

          <form onSubmit={handleTopup} className="form-panel-inline">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="topup-method">Payment Method</label>
                <select id="topup-method" value={topupMethod} onChange={(e) => setTopupMethod(e.target.value)}>
                  <option value="JazzCash">JazzCash</option>
                  <option value="EasyPaisa">EasyPaisa</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="topup-amount">Amount (PKR)</label>
                <input id="topup-amount" type="number" min="100" value={topupAmount} onChange={(e) => setTopupAmount(e.target.value)} required />
              </div>
              <div className="field full">
                <label htmlFor="topup-account">{topupMethod} Mobile Account Number</label>
                <input
                  id="topup-account"
                  type="text"
                  value={topupAccount}
                  onChange={(e) => setTopupAccount(e.target.value)}
                  placeholder="Enter your mobile account number"
                  required
                />
              </div>
            </div>
            <button type="submit" className="btn btn-primary" style={{ marginTop: '1rem' }} disabled={busy}>
              Top Up Wallet
            </button>
          </form>

          <h3 style={{ marginTop: '1.75rem' }}>Wallet Transaction Ledger</h3>
          {(walletData?.transactions || []).length === 0 ? (
            <EmptyState icon={Wallet} title="No wallet transactions yet" description="Top up your wallet or complete a booking to see ledger entries." />
          ) : (
            <div className="clean-table-wrap">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Type</th>
                    <th>Method / Reference</th>
                    <th>Amount (PKR)</th>
                    <th>Balance After</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {(walletData?.transactions || []).map((tx) => (
                    <tr key={tx.transaction_id}>
                      <td>#{tx.transaction_id}</td>
                      <td><StatusBadge status={tx.type === 'topup' ? 'approved' : 'warn'} label={tx.type.replace('_', ' ')} /></td>
                      <td>{tx.payment_method} &middot; {tx.reference_no}</td>
                      <td><strong>{tx.amount > 0 ? `+${tx.amount}` : tx.amount}</strong></td>
                      <td>PKR {tx.balance_after}</td>
                      <td>{tx.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'profile' && (
        <section className="section-block">
          <h2>Salon Profile &amp; Service Pricing</h2>
          <form onSubmit={handleSaveProfile} className="form-panel-inline">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="sal-owner">Owner / Barber Name</label>
                <input id="sal-owner" type="text" value={profName} onChange={(e) => setProfName(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="sal-name">Salon Name</label>
                <input id="sal-name" type="text" value={salonName} onChange={(e) => setSalonName(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="sal-phone">Contact Number</label>
                <input id="sal-phone" type="text" value={profPhone} onChange={(e) => setProfPhone(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="sal-addr">Salon Address</label>
                <input id="sal-addr" type="text" value={salonAddress} onChange={(e) => setSalonAddress(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="sal-lat">Latitude</label>
                <input id="sal-lat" type="number" step="any" value={salonLat} onChange={(e) => setSalonLat(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="sal-lng">Longitude</label>
                <input id="sal-lng" type="number" step="any" value={salonLng} onChange={(e) => setSalonLng(e.target.value)} />
              </div>
            </div>

            <h3 style={{ marginTop: '1.5rem' }}>Service Prices (PKR)</h3>
            <div className="clean-table-wrap">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Service</th>
                    <th>Price (PKR)</th>
                    <th>Duration (Min)</th>
                    <th>Available</th>
                  </tr>
                </thead>
                <tbody>
                  {salonServices.map((svc, idx) => (
                    <tr key={svc.service_id}>
                      <td>{svc.service_name}</td>
                      <td>
                        <input
                          type="number"
                          className="compact-input"
                          value={svc.salon_price}
                          onChange={(e) => {
                            const copy = [...salonServices];
                            copy[idx] = { ...copy[idx], salon_price: Number(e.target.value) };
                            setSalonServices(copy);
                          }}
                          style={{ width: '100px' }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          className="compact-input"
                          value={svc.duration_minutes}
                          onChange={(e) => {
                            const copy = [...salonServices];
                            copy[idx] = { ...copy[idx], duration_minutes: Number(e.target.value) };
                            setSalonServices(copy);
                          }}
                          style={{ width: '90px' }}
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={Boolean(svc.is_available)}
                          onChange={(e) => {
                            const copy = [...salonServices];
                            copy[idx] = { ...copy[idx], is_available: e.target.checked ? 1 : 0 };
                            setSalonServices(copy);
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <button type="submit" className="btn btn-primary" style={{ marginTop: '1.1rem' }} disabled={busy}>
              Save Salon Settings
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
