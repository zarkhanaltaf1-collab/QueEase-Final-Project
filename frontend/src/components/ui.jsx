import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';

const STATUS_CLASS_MAP = {
  open: 'badge-info',
  pending: 'badge-warn',
  accepted: 'badge-success',
  approved: 'badge-success',
  active: 'badge-success',
  confirmed: 'badge-info',
  arrived: 'badge-info',
  in_service: 'badge-maroon',
  awaiting_completion: 'badge-warn',
  in_review: 'badge-warn',
  completed: 'badge-success',
  resolved: 'badge-success',
  deducted: 'badge-success',
  cancelled: 'badge-danger',
  rejected: 'badge-danger',
  suspended: 'badge-danger',
  closed: 'badge-muted',
  pending_insufficient_balance: 'badge-danger'
};

export function StatusBadge({ status, label }) {
  const normalized = String(status || '').toLowerCase();
  const variant = STATUS_CLASS_MAP[normalized] || 'badge-muted';
  const text = label || String(status || '').replace(/_/g, ' ');
  return <span className={`status-badge ${variant}`}>{text}</span>;
}

export function FeedbackBanner({ error, notice, onClearError, onClearNotice }) {
  if (!error && !notice) return null;
  return (
    <div className="feedback-stack">
      {error && (
        <div className="banner banner-error" role="alert">
          <AlertCircle size={17} className="banner-icon" />
          <span className="banner-text">{error}</span>
          {onClearError && (
            <button type="button" className="banner-close" onClick={onClearError} aria-label="Dismiss error">
              <X size={15} />
            </button>
          )}
        </div>
      )}
      {notice && (
        <div className="banner banner-notice" role="status">
          <CheckCircle2 size={17} className="banner-icon" />
          <span className="banner-text">{notice}</span>
          {onClearNotice && (
            <button type="button" className="banner-close" onClick={onClearNotice} aria-label="Dismiss message">
              <X size={15} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="empty-state">
      {Icon && (
        <div className="empty-state-icon" aria-hidden="true">
          <Icon size={22} />
        </div>
      )}
      {title && <h4>{title}</h4>}
      {description && <p className="small-desc">{description}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading...' }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <Loader2 size={20} className="spin-icon" />
      <span>{label}</span>
    </div>
  );
}
