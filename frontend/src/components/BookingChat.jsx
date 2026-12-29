import { useEffect, useRef, useState } from 'react';
import { MapPin, Phone, Send, MessageSquare } from 'lucide-react';
import { apiRequest } from '../api';
import { FeedbackBanner } from './ui';

export default function BookingChat({ booking, currentUser, socket }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [canSend, setCanSend] = useState(true);
  const [customPhone, setCustomPhone] = useState(currentUser.phone || '');
  const [showPhoneEditor, setShowPhoneEditor] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  async function loadMessages() {
    try {
      const data = await apiRequest(`/bookings/${booking.booking_id}/chat`);
      setMessages(data.messages || []);
      setCanSend(data.can_send);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadMessages();
  }, [booking.booking_id, booking.status]);

  useEffect(() => {
    if (!socket) return;
    socket.emit('booking:join', booking.booking_id);

    const onIncoming = (msg) => {
      if (Number(msg.booking_id) !== Number(booking.booking_id)) return;
      setMessages((prev) => {
        if (prev.some((m) => m.message_id === msg.message_id)) return prev;
        return [...prev, msg];
      });
    };

    socket.on('chat:message', onIncoming);
    return () => {
      socket.off('chat:message', onIncoming);
      socket.emit('booking:leave', booking.booking_id);
    };
  }, [socket, booking.booking_id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function sendText(e) {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setError('');
    setSending(true);
    try {
      const data = await apiRequest(`/bookings/${booking.booking_id}/chat`, {
        method: 'POST',
        body: JSON.stringify({ message_type: 'text', content: text.trim() })
      });
      setMessages((prev) => (prev.some((m) => m.message_id === data.message.message_id) ? prev : [...prev, data.message]));
      setText('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function shareLocation() {
    setError('');
    setSending(true);

    const sendCoords = async (lat, lng, label) => {
      try {
        const data = await apiRequest(`/bookings/${booking.booking_id}/chat`, {
          method: 'POST',
          body: JSON.stringify({
            message_type: 'location',
            latitude: lat,
            longitude: lng,
            location_label: label
          })
        });
        setMessages((prev) => (prev.some((m) => m.message_id === data.message.message_id) ? prev : [...prev, data.message]));
      } catch (err) {
        setError(err.message);
      } finally {
        setSending(false);
      }
    };

    if (currentUser.role === 'salon') {
      await sendCoords(booking.salon_lat, booking.salon_lng, `${booking.salon_name} — ${booking.salon_address}`);
      return;
    }

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          sendCoords(
            Number(pos.coords.latitude.toFixed(6)),
            Number(pos.coords.longitude.toFixed(6)),
            'Customer Live GPS Pin'
          );
        },
        () => {
          const fallbackLat = booking.latest_location?.latitude || booking.customer_request_lat;
          const fallbackLng = booking.latest_location?.longitude || booking.customer_request_lng;
          sendCoords(fallbackLat, fallbackLng, booking.customer_address || 'Customer Location');
        },
        { timeout: 3500 }
      );
    } else {
      const fallbackLat = booking.latest_location?.latitude || booking.customer_request_lat;
      const fallbackLng = booking.latest_location?.longitude || booking.customer_request_lng;
      await sendCoords(fallbackLat, fallbackLng, booking.customer_address || 'Customer Location');
    }
  }

  async function shareContact() {
    setError('');
    setSending(true);
    try {
      const numberToShare = customPhone.trim() || currentUser.phone;
      const data = await apiRequest(`/bookings/${booking.booking_id}/chat`, {
        method: 'POST',
        body: JSON.stringify({
          message_type: 'contact',
          contact_number: numberToShare
        })
      });
      setMessages((prev) => (prev.some((m) => m.message_id === data.message.message_id) ? prev : [...prev, data.message]));
      setShowPhoneEditor(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="chat-container">
      <div className="list-row-header">
        <div>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.2rem' }}>
            <MessageSquare size={18} />
            Direct Booking Chat
          </h3>
          <p className="small-desc text-muted" style={{ marginBottom: 0 }}>
            With {currentUser.role === 'customer' ? booking.salon_name : booking.customer_name}. Share location pins or contact numbers anytime.
          </p>
        </div>
        <span className={`status-badge ${canSend ? 'badge-success' : 'badge-muted'}`}>
          {canSend ? 'Active' : 'Read Only'}
        </span>
      </div>

      <FeedbackBanner error={error} onClearError={() => setError('')} />

      <div className="chat-messages">
        {messages.length === 0 ? (
          <p className="small-desc text-muted" style={{ margin: 'auto', textAlign: 'center' }}>
            No messages yet. Say hello, share your live location, or share your contact number.
          </p>
        ) : (
          messages.map((m) => {
            const isSelf = m.sender_user_id === currentUser.user_id;
            return (
              <div key={m.message_id} className={`chat-msg ${isSelf ? 'self' : ''}`}>
                <div className="chat-msg-meta">
                  {m.sender_name} ({m.sender_role}) &middot;{' '}
                  {new Date(m.created_at + 'Z').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
                {m.message_type === 'location' && (
                  <div>
                    <p style={{ marginBottom: '0.25rem' }}>
                      <strong>Location Shared:</strong> {m.location_label}
                    </p>
                    <p className="small-desc text-muted" style={{ marginBottom: '0.4rem' }}>
                      Coordinates: {Number(m.latitude).toFixed(5)}, {Number(m.longitude).toFixed(5)}
                    </p>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${m.latitude},${m.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-outline btn-sm"
                    >
                      <MapPin size={14} /> View Pin on Map
                    </a>
                  </div>
                )}
                {m.message_type === 'contact' && (
                  <div>
                    <p style={{ marginBottom: '0.4rem' }}>
                      <strong>Contact Number Shared:</strong> {m.contact_number}
                    </p>
                    <a href={`tel:${m.contact_number}`} className="btn btn-outline btn-sm">
                      <Phone size={14} /> Call {m.contact_number}
                    </a>
                  </div>
                )}
                {m.message_type === 'text' && <p style={{ marginBottom: 0 }}>{m.content}</p>}
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {canSend ? (
        <>
          <div className="chat-share-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={shareLocation} disabled={sending}>
              <MapPin size={14} /> Share My Location
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={shareContact} disabled={sending}>
              <Phone size={14} /> Share My Contact ({customPhone || currentUser.phone})
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowPhoneEditor((v) => !v)}
            >
              {showPhoneEditor ? 'Hide Number Edit' : 'Change Number'}
            </button>
          </div>

          {showPhoneEditor && (
            <div className="chat-input-row">
              <input
                type="text"
                value={customPhone}
                onChange={(e) => setCustomPhone(e.target.value)}
                placeholder="Enter contact number"
              />
              <button type="button" className="btn btn-outline btn-sm" onClick={shareContact} disabled={sending}>
                Send Number
              </button>
            </div>
          )}

          <form onSubmit={sendText} className="chat-input-row">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a concise message..."
              disabled={sending}
              aria-label="Chat message"
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={sending || !text.trim()}>
              <Send size={14} /> Send
            </button>
          </form>
        </>
      ) : (
        <p className="small-desc text-muted" style={{ marginBottom: 0 }}>
          This chat is now read-only because the booking is {booking.status}.
        </p>
      )}
    </div>
  );
}
