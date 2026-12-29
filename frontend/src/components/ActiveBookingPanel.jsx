import { useState } from 'react';
import { Navigation, CheckCircle2, XCircle, Star, AlertTriangle, ArrowLeft, Check } from 'lucide-react';
import { apiRequest } from '../api';
import { FeedbackBanner, StatusBadge } from './ui';
import BookingMap from './BookingMap';
import BookingChat from './BookingChat';

const BOOKING_STEPS = [
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'travel', label: 'On the Way' },
  { key: 'in_service', label: 'In Service' },
  { key: 'completed', label: 'Completed' }
];

function getStepState(booking) {
  if (booking.status === 'completed') return 4;
  if (['in_service', 'awaiting_completion'].includes(booking.status)) return 3;
  if (booking.latest_location && booking.latest_location.distance_meters !== null) return 2;
  return 1;
}

export default function ActiveBookingPanel({ booking, currentUser, socket, onBookingUpdated, onBack }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [showComplaint, setShowComplaint] = useState(false);
  const [complaintSubject, setComplaintSubject] = useState('');
  const [complaintDesc, setComplaintDesc] = useState('');

  const isCustomer = currentUser.role === 'customer';
  const currentCustLat = booking.latest_location?.latitude ?? booking.customer_request_lat;
  const currentCustLng = booking.latest_location?.longitude ?? booking.customer_request_lng;
  const trackingActive = ['confirmed', 'arrived'].includes(booking.status);

  const hasAlreadyReviewed = (booking.reviews || []).some((r) => r.reviewer_user_id === currentUser.user_id);
  const myCompletedFlag = isCustomer ? booking.customer_completed === 1 : booking.salon_completed === 1;
  const currentStep = getStepState(booking);

  async function sendLocationUpdate(lat, lng, arrive = false) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const data = await apiRequest(`/bookings/${booking.booking_id}/location`, {
        method: 'POST',
        body: JSON.stringify({ latitude: lat, longitude: lng, arrive })
      });
      onBookingUpdated(data.booking);
      if (data.arrived) {
        setNotice('Arrived at salon. Location sharing stopped automatically and service session started.');
      } else {
        setNotice(`Live position updated (${data.distance_meters} m away from salon).`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function handleRealGpsStep() {
    if (!navigator.geolocation) {
      setError('Geolocation is unavailable in this browser. Use Update Travel Progress instead.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        sendLocationUpdate(pos.coords.latitude, pos.coords.longitude, false);
      },
      () => {
        setError('Could not read GPS permission. Use Update Travel Progress or Arrive at Salon.');
      },
      { timeout: 4000 }
    );
  }

  function handleSimulateStep() {
    const nextLat = currentCustLat + (booking.salon_lat - currentCustLat) * 0.55;
    const nextLng = currentCustLng + (booking.salon_lng - currentCustLng) * 0.55;
    sendLocationUpdate(Number(nextLat.toFixed(6)), Number(nextLng.toFixed(6)), false);
  }

  async function handleComplete() {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const data = await apiRequest(`/bookings/${booking.booking_id}/complete`, { method: 'POST' });
      onBookingUpdated(data.booking);
      if (data.booking.status === 'completed') {
        setNotice('Service completed! 8% commission has been processed from the salon wallet.');
      } else {
        setNotice('Your completion confirmation is recorded. Waiting for the other party to confirm.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(e) {
    e.preventDefault();
    setError('');
    if (cancelReason.trim().length < 3) {
      setError('Please enter a valid cancellation reason.');
      return;
    }
    setBusy(true);
    try {
      const data = await apiRequest(`/bookings/${booking.booking_id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason.trim() })
      });
      onBookingUpdated(data.booking);
      setShowCancelForm(false);
      setNotice('Booking cancelled and recorded.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await apiRequest(`/bookings/${booking.booking_id}/review`, {
        method: 'POST',
        body: JSON.stringify({ rating: Number(rating), comment: reviewComment.trim() })
      });
      onBookingUpdated(data.booking);
      setNotice('Thank you! Your review has been published.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleComplaint(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest('/complaints', {
        method: 'POST',
        body: JSON.stringify({
          booking_id: booking.booking_id,
          subject: complaintSubject,
          description: complaintDesc
        })
      });
      setShowComplaint(false);
      setComplaintSubject('');
      setComplaintDesc('');
      setNotice('Complaint submitted to administration for review.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dashboard-main">
      <div className="section-block">
        <div className="list-row-header" style={{ marginBottom: '0.75rem' }}>
          <div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onBack} style={{ paddingLeft: 0, marginBottom: '0.35rem' }}>
              <ArrowLeft size={15} /> Back to List
            </button>
            <h2>
              Booking #{booking.booking_id} — {booking.service_name}
            </h2>
            <p className="small-desc text-muted" style={{ marginBottom: 0 }}>
              {booking.salon_name} ({booking.salon_address}) &middot; Customer: {booking.customer_name} &middot; Agreed Fee: <strong>PKR {booking.final_price}</strong>
            </p>
          </div>
          <StatusBadge status={booking.status} />
        </div>

        {/* Visual Progress Stepper */}
        {booking.status !== 'cancelled' && (
          <div className="booking-stepper" aria-label="Booking progress">
            {BOOKING_STEPS.map((st, idx) => {
              const stepNum = idx + 1;
              const isDone = currentStep > stepNum || (stepNum === 4 && booking.status === 'completed');
              const isCurrent = !isDone && currentStep === stepNum;
              return (
                <div key={st.key} className={`step-item ${isDone ? 'done' : isCurrent ? 'current' : ''}`}>
                  <span className="step-dot">{isDone ? <Check size={12} /> : stepNum}</span>
                  <span>{st.label}</span>
                </div>
              );
            })}
          </div>
        )}

        <FeedbackBanner
          error={error}
          notice={notice}
          onClearError={() => setError('')}
          onClearNotice={() => setNotice('')}
        />

        <div className="booking-split">
          {/* Left Column: Map, Navigation, Session Controls, Cancellation & Review */}
          <div className="cards-stack">
            <div className="sub-card">
              <h3>Salon Map & Live Travel Tracking</h3>
              <p className="small-desc text-muted">
                {trackingActive
                  ? 'Customer location is shared with the selected salon only during travel and stops automatically upon arrival.'
                  : booking.status === 'in_service'
                  ? 'Customer has arrived. Location sharing is stopped and service session is active.'
                  : `Booking status: ${booking.status.replace('_', ' ')}.`}
              </p>

              <BookingMap
                salonLat={booking.salon_lat}
                salonLng={booking.salon_lng}
                salonName={booking.salon_name}
                customerLat={currentCustLat}
                customerLng={currentCustLng}
                customerName={booking.customer_name}
                showCustomer={trackingActive}
              />

              {booking.latest_location?.distance_meters !== null && booking.latest_location?.distance_meters !== undefined && (
                <p className="small-desc" style={{ marginTop: '0.65rem', marginBottom: 0 }}>
                  Last measured distance to salon: <strong>{booking.latest_location.distance_meters} meters</strong>
                </p>
              )}

              {isCustomer && trackingActive && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.9rem' }}>
                  <button type="button" className="btn btn-outline btn-sm" onClick={handleRealGpsStep} disabled={busy}>
                    <Navigation size={14} /> Update GPS Position
                  </button>
                  <button type="button" className="btn btn-outline btn-sm" onClick={handleSimulateStep} disabled={busy}>
                    Update Travel Progress
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => sendLocationUpdate(booking.salon_lat, booking.salon_lng, true)}
                    disabled={busy}
                  >
                    Arrive at Salon (Auto-Start Service)
                  </button>
                </div>
              )}
            </div>

            <div className="sub-card">
              <h3>Service Session & Completion</h3>
              <p className="small-desc" style={{ marginBottom: '0.35rem' }}>
                Session state: <strong>{booking.session_status || 'waiting'}</strong>
                {booking.started_at ? ` · Started at ${booking.started_at}` : ''}
                {booking.ended_at ? ` · Ended at ${booking.ended_at}` : ''}
              </p>
              <p className="small-desc" style={{ marginBottom: '0.35rem' }}>
                Completion confirmations: Customer ({booking.customer_completed ? 'Confirmed' : 'Pending'}) &middot; Salon ({booking.salon_completed ? 'Confirmed' : 'Pending'})
              </p>

              {booking.commission_amount !== null && booking.commission_amount !== undefined && (
                <p className="small-desc" style={{ marginBottom: '0.35rem' }}>
                  8% Platform Commission: <strong>PKR {booking.commission_amount}</strong> ({booking.commission_status})
                </p>
              )}

              {booking.cancellation_reason && (
                <div className="banner banner-error" style={{ marginTop: '0.65rem' }}>
                  <span className="banner-text">Cancelled — Reason: &ldquo;{booking.cancellation_reason}&rdquo;</span>
                </div>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '0.85rem' }}>
                {['confirmed', 'arrived', 'in_service', 'awaiting_completion'].includes(booking.status) && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleComplete}
                    disabled={busy || myCompletedFlag}
                  >
                    <CheckCircle2 size={14} />
                    {myCompletedFlag ? 'Completion Confirmed by You' : 'Mark Service Completed'}
                  </button>
                )}

                {!['completed', 'cancelled'].includes(booking.status) && (
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() => setShowCancelForm((v) => !v)}
                    disabled={busy}
                  >
                    <XCircle size={14} /> Cancel Booking
                  </button>
                )}

                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowComplaint((v) => !v)}
                >
                  <AlertTriangle size={14} /> Report Issue
                </button>
              </div>

              {showCancelForm && (
                <form onSubmit={handleCancel} className="form-panel-inline" style={{ marginTop: '1rem' }}>
                  <div className="field">
                    <label htmlFor="cancel-reason">Cancellation Reason (Required)</label>
                    <input
                      id="cancel-reason"
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Provide a valid reason for cancellation..."
                      required
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                      Confirm Cancellation
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCancelForm(false)}>
                      Keep Booking
                    </button>
                  </div>
                </form>
              )}

              {showComplaint && (
                <form onSubmit={handleComplaint} className="form-panel-inline" style={{ marginTop: '1rem' }}>
                  <div className="form-grid">
                    <div className="field full">
                      <label htmlFor="complaint-subject">Complaint Subject</label>
                      <input
                        id="complaint-subject"
                        type="text"
                        value={complaintSubject}
                        onChange={(e) => setComplaintSubject(e.target.value)}
                        placeholder="Brief summary of the issue"
                        required
                      />
                    </div>
                    <div className="field full">
                      <label htmlFor="complaint-desc">Details</label>
                      <textarea
                        id="complaint-desc"
                        rows={2}
                        value={complaintDesc}
                        onChange={(e) => setComplaintDesc(e.target.value)}
                        placeholder="Describe what happened..."
                        required
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm" style={{ marginTop: '0.75rem' }} disabled={busy}>
                    Submit to Admin
                  </button>
                </form>
              )}
            </div>

            {booking.status === 'completed' && (
              <div className="sub-card">
                <h3>Ratings & Reviews</h3>
                {(booking.reviews || []).map((rev) => (
                  <div key={rev.review_id} className="list-row" style={{ padding: '0.6rem 0' }}>
                    <div className="meta-line">
                      <strong>{rev.reviewer_name} ({rev.reviewer_role})</strong>
                      <span>{rev.rating} / 5 Stars</span>
                    </div>
                    {rev.comment && <p className="small-desc" style={{ margin: 0 }}>{rev.comment}</p>}
                  </div>
                ))}

                {!hasAlreadyReviewed && (
                  <form onSubmit={handleReview} className="form-panel-inline" style={{ marginTop: '0.75rem' }}>
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="rev-rating">Rating (1 to 5)</label>
                        <select id="rev-rating" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                          <option value={5}>5 — Excellent</option>
                          <option value={4}>4 — Good</option>
                          <option value={3}>3 — Fair</option>
                          <option value={2}>2 — Poor</option>
                          <option value={1}>1 — Very Poor</option>
                        </select>
                      </div>
                      <div className="field">
                        <label htmlFor="rev-comment">Review Comment</label>
                        <input
                          id="rev-comment"
                          type="text"
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          placeholder={`Share feedback on ${isCustomer ? booking.salon_name : booking.customer_name}`}
                        />
                      </div>
                    </div>
                    <button type="submit" className="btn btn-primary btn-sm" style={{ marginTop: '0.75rem' }} disabled={busy}>
                      <Star size={14} /> Submit Review
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Post-Acceptance User & Salon Chat */}
          <div>
            <BookingChat booking={booking} currentUser={currentUser} socket={socket} />
          </div>
        </div>
      </div>
    </div>
  );
}
