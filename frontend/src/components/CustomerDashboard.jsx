import { useEffect, useState } from 'react';
import { MapPin, MessageSquare, Scissors, Star, Search, User as UserIcon } from 'lucide-react';
import { apiRequest } from '../api';
import { EmptyState, FeedbackBanner, StatusBadge } from './ui';
import ActiveBookingPanel from './ActiveBookingPanel';

const PRESET_AREAS = [
  { label: 'Gulberg III, Lahore', lat: 31.5105, lng: 74.3487 },
  { label: 'Liberty Market, Lahore', lat: 31.5114, lng: 74.3419 },
  { label: 'Model Town, Lahore', lat: 31.4834, lng: 74.3248 },
  { label: 'DHA Phase 5, Lahore', lat: 31.4676, lng: 74.4063 }
];

export default function CustomerDashboard({ user, socket, onUserUpdated }) {
  const [tab, setTab] = useState('request');
  const [services, setServices] = useState([]);
  const [requests, setRequests] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [nearbySalons, setNearbySalons] = useState([]);
  const [salonQuery, setSalonQuery] = useState('');
  const [selectedBooking, setSelectedBooking] = useState(null);

  // Request Form
  const [serviceId, setServiceId] = useState('');
  const [budget, setBudget] = useState('500');
  const [notes, setNotes] = useState('');
  const [address, setAddress] = useState(user.customer?.address || '');
  const [lat, setLat] = useState(user.customer?.latitude || 31.5105);
  const [lng, setLng] = useState(user.customer?.longitude || 74.3487);

  // Profile Form
  const [profName, setProfName] = useState(user.full_name);
  const [profPhone, setProfPhone] = useState(user.phone);
  const [profAddress, setProfAddress] = useState(user.customer?.address || '');
  const [profLat, setProfLat] = useState(user.customer?.latitude || 31.5105);
  const [profLng, setProfLng] = useState(user.customer?.longitude || 74.3487);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadAll() {
    try {
      const [svcRes, reqRes, bkRes, salRes] = await Promise.all([
        apiRequest('/services'),
        apiRequest('/requests/mine'),
        apiRequest('/bookings'),
        apiRequest(`/salons/nearby?lat=${lat}&lng=${lng}`)
      ]);
      setServices(svcRes.services || []);
      if (!serviceId && svcRes.services?.length) {
        setServiceId(String(svcRes.services[0].service_id));
        setBudget(String(svcRes.services[0].default_price));
      }
      setRequests(reqRes.requests || []);
      setBookings(bkRes.bookings || []);
      setNearbySalons(salRes.salons || []);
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
    socket.on('offer:new', refresh);
    socket.on('booking:updated', refresh);
    return () => {
      socket.off('offer:new', refresh);
      socket.off('booking:updated', refresh);
    };
  }, [socket, selectedBooking?.booking_id]);

  function useBrowserGps(forProfile = false) {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const newLat = Number(pos.coords.latitude.toFixed(6));
        const newLng = Number(pos.coords.longitude.toFixed(6));
        if (forProfile) {
          setProfLat(newLat);
          setProfLng(newLng);
        } else {
          setLat(newLat);
          setLng(newLng);
          setAddress('Live GPS Location');
        }
        setNotice('GPS coordinates updated.');
      },
      () => setError('Location permission denied. Choose a preset neighborhood or enter coordinates.')
    );
  }

  async function handleCreateRequest(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const data = await apiRequest('/requests', {
        method: 'POST',
        body: JSON.stringify({
          service_id: Number(serviceId),
          proposed_budget: Number(budget),
          notes,
          address,
          latitude: Number(lat),
          longitude: Number(lng)
        })
      });
      setNotes('');
      setNotice(`Service request broadcasted to ${data.broadcasts_count} nearby salons.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmOffer(offerId) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const data = await apiRequest('/bookings', {
        method: 'POST',
        body: JSON.stringify({ offer_id: offerId })
      });
      await loadAll();
      setSelectedBooking(data.booking);
      setTab('bookings');
      setNotice('Booking confirmed! Live map navigation and customer–salon chat are now unlocked.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelRequest(requestId) {
    setError('');
    setBusy(true);
    try {
      await apiRequest(`/requests/${requestId}/cancel`, { method: 'POST' });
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
          address: profAddress,
          latitude: Number(profLat),
          longitude: Number(profLng)
        })
      });
      onUserUpdated(data.user);
      setNotice('Profile saved successfully.');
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

  const activeBookings = bookings.filter((b) => !['completed', 'cancelled'].includes(b.status));
  const openRequestsCount = requests.filter((r) => r.status === 'open').length;
  const filteredSalons = nearbySalons.filter((s) =>
    `${s.salon_name} ${s.address} ${s.owner_name}`.toLowerCase().includes(salonQuery.trim().toLowerCase())
  );

  return (
    <main className="container dashboard-main">
      <section className="dashboard-hero-card">
        <div className="list-row-header">
          <div>
            <h1>Customer Workspace</h1>
            <p className="small-desc text-muted" style={{ marginBottom: 0 }}>
              Welcome, {user.full_name}. Submit grooming requests within your budget, compare nearby salon offers, and chat directly once confirmed.
            </p>
          </div>
          {user.ratingStats?.review_count > 0 && (
            <StatusBadge
              status="active"
              label={`Rating: ${user.ratingStats.avg_rating} / 5 (${user.ratingStats.review_count})`}
            />
          )}
        </div>

        <div className="metrics-strip">
          <div className="metric-card">
            <div className="metric-value">{openRequestsCount}</div>
            <div className="metric-label">Open Requests</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">{activeBookings.length}</div>
            <div className="metric-label">Active Bookings</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">{bookings.filter((b) => b.status === 'completed').length}</div>
            <div className="metric-label">Completed Visits</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">{nearbySalons.length}</div>
            <div className="metric-label">Nearby Salons</div>
          </div>
        </div>
      </section>

      <div className="tab-bar" role="tablist" aria-label="Customer Sections">
        <button type="button" role="tab" aria-selected={tab === 'request'} className={`tab-btn ${tab === 'request' ? 'active' : ''}`} onClick={() => setTab('request')}>
          <Scissors size={16} /> Request & Offers
          {openRequestsCount > 0 && <span className="tab-count">{openRequestsCount}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'bookings'} className={`tab-btn ${tab === 'bookings' ? 'active' : ''}`} onClick={() => setTab('bookings')}>
          <MessageSquare size={16} /> Bookings & Chat
          <span className="tab-count">{bookings.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'nearby'} className={`tab-btn ${tab === 'nearby' ? 'active' : ''}`} onClick={() => setTab('nearby')}>
          <MapPin size={16} /> Nearby Salons
          <span className="tab-count">{nearbySalons.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'profile'} className={`tab-btn ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>
          <UserIcon size={16} /> Profile
        </button>
      </div>

      <FeedbackBanner
        error={error}
        notice={notice}
        onClearError={() => setError('')}
        onClearNotice={() => setNotice('')}
      />

      {tab === 'request' && (
        <div className="dashboard-split">
          <section className="section-block">
            <h2>Create Service Request</h2>
            <p className="small-desc text-muted">
              Choose your grooming service and proposed PKR budget. Nearby approved salons are notified instantly.
            </p>

            <form onSubmit={handleCreateRequest} className="cards-stack">
              <div className="field">
                <label htmlFor="req-service">Grooming Service</label>
                <select
                  id="req-service"
                  value={serviceId}
                  onChange={(e) => {
                    setServiceId(e.target.value);
                    const match = services.find((s) => String(s.service_id) === e.target.value);
                    if (match) setBudget(String(match.default_price));
                  }}
                >
                  {services.map((s) => (
                    <option key={s.service_id} value={s.service_id}>
                      {s.service_name} (Typical: PKR {s.default_price})
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="req-budget">Proposed Budget (PKR)</label>
                <input
                  id="req-budget"
                  type="number"
                  min="100"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="req-address">Your Location / Area</label>
                <input
                  id="req-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Enter your area or street address"
                />
              </div>

              <div className="field">
                <label htmlFor="req-preset">Quick Area / GPS</label>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <select
                    id="req-preset"
                    onChange={(e) => {
                      const preset = PRESET_AREAS[Number(e.target.value)];
                      if (preset) {
                        setAddress(preset.label);
                        setLat(preset.lat);
                        setLng(preset.lng);
                      }
                    }}
                    defaultValue=""
                    style={{ flex: 1 }}
                  >
                    <option value="" disabled>Select preset neighborhood</option>
                    {PRESET_AREAS.map((p, i) => (
                      <option key={p.label} value={i}>{p.label}</option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => useBrowserGps(false)}>
                    Use GPS
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="req-notes">Style Notes / Requirements</label>
                <input
                  id="req-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Share any style preferences or visit timing"
                />
              </div>

              <div style={{ marginTop: '0.35rem' }}>
                <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: '100%' }}>
                  {busy ? 'Broadcasting...' : 'Send Request to Nearby Salons'}
                </button>
              </div>
            </form>
          </section>

          <section className="section-block">
            <h2>Your Service Requests &amp; Offers</h2>
            <p className="small-desc text-muted">
              Compare incoming salon offers and confirm one to unlock live tracking and chat.
            </p>
            {requests.length === 0 ? (
              <EmptyState
                icon={Scissors}
                title="No service requests yet"
                description="Submit your first request on the left to receive price offers from nearby salons."
              />
            ) : (
              <div className="cards-stack">
                {requests.map((r) => (
                  <div key={r.request_id} className="sub-card">
                    <div className="list-row-header">
                      <h3 style={{ marginBottom: 0 }}>
                        #{r.request_id} — {r.service_name}
                      </h3>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="meta-line" style={{ marginTop: '0.45rem' }}>
                      <span><strong>Budget: PKR {r.proposed_budget}</strong></span>
                      <span>Area: {r.address || 'Not specified'}</span>
                      <span>Sent to {r.broadcasts_count} salons</span>
                    </div>
                    {r.notes && (
                      <p className="small-desc text-muted" style={{ marginTop: '0.3rem', marginBottom: 0 }}>
                        Notes: {r.notes}
                      </p>
                    )}

                    {r.status === 'open' && (
                      <div style={{ marginTop: '0.6rem' }}>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={() => handleCancelRequest(r.request_id)}
                          disabled={busy}
                        >
                          Cancel Open Request
                        </button>
                      </div>
                    )}

                    {r.offers && r.offers.length > 0 ? (
                      <div style={{ marginTop: '0.85rem', paddingLeft: '0.9rem', borderLeft: '2px solid var(--maroon)' }}>
                        <p className="small-desc" style={{ marginBottom: '0.35rem' }}>
                          <strong>Received Salon Offers ({r.offers.length}):</strong>
                        </p>
                        {r.offers.map((o) => (
                          <div key={o.offer_id} className="list-row" style={{ padding: '0.65rem 0' }}>
                            <div className="list-row-header">
                              <div>
                                <strong>{o.salon_name}</strong> &middot;{' '}
                                {o.offer_type === 'accept' ? 'Accepted your budget' : 'Counter-Offer'}:{' '}
                                <strong>PKR {o.offered_price}</strong>
                                <p className="small-desc text-muted" style={{ margin: '0.2rem 0 0 0' }}>
                                  {o.salon_address} &middot; {o.distance_km ?? '?'} km away
                                  {o.avg_rating ? ` · ${o.avg_rating}/5 (${o.review_count} reviews)` : ''}
                                  {o.message ? ` · "${o.message}"` : ''}
                                </p>
                              </div>
                              {r.status === 'open' && o.status === 'pending' ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => handleConfirmOffer(o.offer_id)}
                                  disabled={busy}
                                >
                                  Confirm &amp; Chat
                                </button>
                              ) : (
                                <StatusBadge status={o.status} />
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="small-desc text-muted" style={{ marginTop: '0.65rem', marginBottom: 0 }}>
                        Waiting for nearby salons to respond...
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'bookings' && (
        <section className="section-block">
          <h2>Confirmed Bookings, Tracking &amp; Chat</h2>
          <p className="small-desc text-muted">
            Open any confirmed booking to navigate on the map, track arrival, and chat directly with the salon to share location or contact numbers.
          </p>

          {bookings.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No confirmed bookings yet"
              description="Confirm a salon offer to unlock live map navigation and direct chat."
              action={
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setTab('request')}>
                  View Requests &amp; Offers
                </button>
              }
            />
          ) : (
            <div className="cards-stack">
              {bookings.map((b) => (
                <div key={b.booking_id} className="sub-card">
                  <div className="list-row-header">
                    <div>
                      <h3 style={{ marginBottom: '0.3rem' }}>
                        Booking #{b.booking_id} — {b.service_name} at {b.salon_name}
                      </h3>
                      <div className="meta-line">
                        <span><strong>Agreed Fee: PKR {b.final_price}</strong></span>
                        <span>Address: {b.salon_address}</span>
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

      {tab === 'nearby' && (
        <section className="section-block">
          <div className="table-toolbar">
            <div>
              <h2>Nearby Approved Salons</h2>
              <p className="small-desc text-muted" style={{ marginBottom: 0 }}>
                Registered salons sorted by distance from your location ({Number(lat).toFixed(4)}, {Number(lng).toFixed(4)}).
              </p>
            </div>
            <div className="search-input-wrap">
              <Search size={15} />
              <input
                type="text"
                className="compact-input"
                placeholder="Search salon or area..."
                value={salonQuery}
                onChange={(e) => setSalonQuery(e.target.value)}
                aria-label="Search nearby salons"
              />
            </div>
          </div>

          {filteredSalons.length === 0 ? (
            <EmptyState
              icon={MapPin}
              title="No matching salons found"
              description="Try clearing your search filter or updating your GPS location."
            />
          ) : (
            <div className="cards-stack">
              {filteredSalons.map((s) => (
                <div key={s.salon_id} className="sub-card">
                  <div className="list-row-header">
                    <h3 style={{ marginBottom: 0 }}>{s.salon_name}</h3>
                    <StatusBadge status="info" label={`${s.distance_km} km away`} />
                  </div>
                  <div className="meta-line" style={{ marginTop: '0.4rem' }}>
                    <span>Address: {s.address}</span>
                    <span>Barber: {s.owner_name}</span>
                    <span className="meta-item">
                      <Star size={13} />
                      {s.avg_rating ? `${s.avg_rating} / 5 (${s.review_count} reviews)` : 'New Salon'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'profile' && (
        <section className="section-block">
          <h2>Customer Profile</h2>
          <p className="small-desc text-muted">
            Keep your contact number and default coordinates updated for accurate nearby salon matching.
          </p>
          <form onSubmit={handleSaveProfile} className="form-panel-inline">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="prof-name">Full Name</label>
                <input id="prof-name" type="text" value={profName} onChange={(e) => setProfName(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="prof-phone">Contact Number</label>
                <input id="prof-phone" type="text" value={profPhone} onChange={(e) => setProfPhone(e.target.value)} required />
              </div>
              <div className="field full">
                <label htmlFor="prof-address">Default Address</label>
                <input id="prof-address" type="text" value={profAddress} onChange={(e) => setProfAddress(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="prof-lat">Latitude</label>
                <input id="prof-lat" type="number" step="any" value={profLat} onChange={(e) => setProfLat(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="prof-lng">Longitude</label>
                <input id="prof-lng" type="number" step="any" value={profLng} onChange={(e) => setProfLng(e.target.value)} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', marginTop: '1.1rem', flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Save Profile
              </button>
              <button type="button" className="btn btn-outline" onClick={() => useBrowserGps(true)}>
                Detect My GPS
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}
