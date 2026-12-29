import { useEffect, useState } from 'react';
import { Download, Search, ShieldCheck, BookOpen, Wallet, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../api';
import { EmptyState, FeedbackBanner, LoadingState, StatusBadge } from './ui';

export default function AdminDashboard() {
  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [query, setQuery] = useState('');
  const [resolutionText, setResolutionText] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadOverview() {
    try {
      const res = await apiRequest('/admin/overview');
      setData(res);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function toggleUserStatus(userId, currentStatus) {
    setError('');
    setNotice('');
    try {
      const next = currentStatus === 'active' ? 'suspended' : 'active';
      await apiRequest(`/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next })
      });
      setNotice(`Account #${userId} status updated to ${next}.`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateSalonApproval(salonId, approvalStatus) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/salons/${salonId}/approval`, {
        method: 'PATCH',
        body: JSON.stringify({ approval_status: approvalStatus })
      });
      setNotice(`Salon #${salonId} marked as ${approvalStatus}.`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  }

  async function resolveComplaint(complaintId, status) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/complaints/${complaintId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolution: resolutionText[complaintId] || 'Reviewed by admin.' })
      });
      setNotice(`Complaint #${complaintId} updated to ${status}.`);
      loadOverview();
    } catch (err) {
      setError(err.message);
    }
  }

  async function downloadCsvReport() {
    try {
      const csv = await apiRequest('/admin/report');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'queease-operations-report.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    }
  }

  if (!data) {
    return (
      <main className="container dashboard-main">
        <LoadingState label="Loading administrator console..." />
      </main>
    );
  }

  const { stats, customers, salons, bookings, transactions, complaints, auditLogs } = data;
  const q = query.trim().toLowerCase();

  const filteredSalons = salons.filter((s) =>
    `${s.salon_name} ${s.full_name} ${s.address} ${s.phone}`.toLowerCase().includes(q)
  );
  const filteredCustomers = customers.filter((c) =>
    `${c.full_name} ${c.email} ${c.phone}`.toLowerCase().includes(q)
  );
  const filteredBookings = bookings.filter((b) =>
    `#${b.booking_id} ${b.customer_name} ${b.salon_name} ${b.service_name} ${b.status}`.toLowerCase().includes(q)
  );

  return (
    <main className="container dashboard-main">
      <section className="dashboard-hero-card">
        <div className="list-row-header">
          <div>
            <h1>Administrator Console</h1>
            <p className="small-desc text-muted" style={{ marginBottom: 0 }}>
              Verify salons, manage users, monitor 8% commission revenue, handle complaints, and export operational reports.
            </p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={downloadCsvReport}>
            <Download size={14} /> Export CSV Report
          </button>
        </div>

        <div className="metrics-strip">
          <div className="metric-card">
            <div className="metric-value">{stats.total_customers}</div>
            <div className="metric-label">Customers</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">{stats.total_salons}</div>
            <div className="metric-label">Registered Salons</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">{stats.total_bookings}</div>
            <div className="metric-label">Total Bookings ({stats.completed_bookings} done)</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">PKR {stats.total_commissions_pkr}</div>
            <div className="metric-label">8% Commissions Collected</div>
          </div>
          <div className="metric-card">
            <div className="metric-value">{stats.open_complaints}</div>
            <div className="metric-label">Open Complaints</div>
          </div>
        </div>
      </section>

      <div className="tab-bar" role="tablist" aria-label="Admin Sections">
        <button type="button" role="tab" aria-selected={tab === 'overview'} className={`tab-btn ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>
          <ShieldCheck size={16} /> Salons &amp; Customers
        </button>
        <button type="button" role="tab" aria-selected={tab === 'bookings'} className={`tab-btn ${tab === 'bookings' ? 'active' : ''}`} onClick={() => setTab('bookings')}>
          <BookOpen size={16} /> Bookings &amp; Commissions
          <span className="tab-count">{bookings.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'transactions'} className={`tab-btn ${tab === 'transactions' ? 'active' : ''}`} onClick={() => setTab('transactions')}>
          <Wallet size={16} /> Wallet Transactions
        </button>
        <button type="button" role="tab" aria-selected={tab === 'complaints'} className={`tab-btn ${tab === 'complaints' ? 'active' : ''}`} onClick={() => setTab('complaints')}>
          <AlertTriangle size={16} /> Complaints &amp; Logs
          {stats.open_complaints > 0 && <span className="tab-count">{stats.open_complaints}</span>}
        </button>
      </div>

      <FeedbackBanner
        error={error}
        notice={notice}
        onClearError={() => setError('')}
        onClearNotice={() => setNotice('')}
      />

      {(tab === 'overview' || tab === 'bookings') && (
        <div className="table-toolbar" style={{ marginBottom: '1rem' }}>
          <div className="search-input-wrap" style={{ minWidth: '280px', flex: '0 1 360px' }}>
            <Search size={15} />
            <input
              type="text"
              className="compact-input"
              placeholder={tab === 'overview' ? 'Filter salons or customers...' : 'Filter bookings by customer, salon, or status...'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter records"
            />
          </div>
          {query && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQuery('')}>
              Clear filter
            </button>
          )}
        </div>
      )}

      {tab === 'overview' && (
        <>
          <section className="section-block">
            <h2>Registered Salons ({filteredSalons.length})</h2>
            <div className="clean-table-wrap">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Salon</th>
                    <th>Owner &amp; Phone</th>
                    <th>Wallet</th>
                    <th>Verification</th>
                    <th>Account</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSalons.map((s) => (
                    <tr key={s.salon_id}>
                      <td>
                        <strong>{s.salon_name}</strong>
                        <div className="small-desc text-muted">{s.address}</div>
                      </td>
                      <td>{s.full_name} &middot; {s.phone}</td>
                      <td><strong>PKR {s.wallet_balance}</strong></td>
                      <td><StatusBadge status={s.approval_status} /></td>
                      <td><StatusBadge status={s.status} /></td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          {s.approval_status !== 'approved' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => updateSalonApproval(s.salon_id, 'approved')}
                            >
                              Approve
                            </button>
                          )}
                          {s.approval_status !== 'rejected' && (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => updateSalonApproval(s.salon_id, 'rejected')}
                            >
                              Reject
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => toggleUserStatus(s.user_id, s.status)}
                          >
                            {s.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="section-block">
            <h2>Registered Customers ({filteredCustomers.length})</h2>
            <div className="clean-table-wrap">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email &amp; Phone</th>
                    <th>Bookings</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCustomers.map((c) => (
                    <tr key={c.customer_id}>
                      <td><strong>{c.full_name}</strong></td>
                      <td>{c.email} &middot; {c.phone}</td>
                      <td>{c.bookings_count}</td>
                      <td><StatusBadge status={c.status} /></td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => toggleUserStatus(c.user_id, c.status)}
                        >
                          {c.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {tab === 'bookings' && (
        <section className="section-block">
          <h2>All Bookings &amp; 8% Commissions</h2>
          {filteredBookings.length === 0 ? (
            <EmptyState icon={BookOpen} title="No matching bookings" description="No bookings match your current filter." />
          ) : (
            <div className="clean-table-wrap">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Booking</th>
                    <th>Customer</th>
                    <th>Salon</th>
                    <th>Service</th>
                    <th>Fee (PKR)</th>
                    <th>Commission (8%)</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBookings.map((b) => (
                    <tr key={b.booking_id}>
                      <td>#{b.booking_id}</td>
                      <td>{b.customer_name}</td>
                      <td>{b.salon_name}</td>
                      <td>{b.service_name}</td>
                      <td><strong>PKR {b.final_price}</strong></td>
                      <td>
                        {b.commission_amount ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                            PKR {b.commission_amount} <StatusBadge status={b.commission_status} />
                          </span>
                        ) : '—'}
                      </td>
                      <td><StatusBadge status={b.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'transactions' && (
        <section className="section-block">
          <h2>Salon Wallet Transactions</h2>
          {transactions.length === 0 ? (
            <EmptyState icon={Wallet} title="No transactions recorded" description="Wallet top-ups and commission deductions will appear here." />
          ) : (
            <div className="clean-table-wrap">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>TX</th>
                    <th>Salon</th>
                    <th>Type</th>
                    <th>Method &amp; Ref</th>
                    <th>Amount</th>
                    <th>Balance After</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((t) => (
                    <tr key={t.transaction_id}>
                      <td>#{t.transaction_id}</td>
                      <td>{t.salon_name}</td>
                      <td><StatusBadge status={t.type === 'topup' ? 'approved' : 'warn'} label={t.type.replace('_', ' ')} /></td>
                      <td>{t.payment_method} &middot; {t.reference_no}</td>
                      <td><strong>{t.amount > 0 ? `+${t.amount}` : t.amount}</strong></td>
                      <td>PKR {t.balance_after}</td>
                      <td>{t.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'complaints' && (
        <>
          <section className="section-block">
            <h2>Complaints &amp; Alerts</h2>
            {complaints.length === 0 ? (
              <EmptyState icon={AlertTriangle} title="No complaints recorded" description="User and salon issues submitted for review will appear here." />
            ) : (
              <div className="cards-stack">
                {complaints.map((cp) => (
                  <div key={cp.complaint_id} className="sub-card">
                    <div className="list-row-header">
                      <h3 style={{ marginBottom: 0 }}>#{cp.complaint_id} — {cp.subject}</h3>
                      <StatusBadge status={cp.status} />
                    </div>
                    <p className="small-desc" style={{ marginTop: '0.4rem', marginBottom: '0.4rem' }}>{cp.description}</p>
                    <div className="meta-line">
                      <span>Submitted by: {cp.submitted_by_name} ({cp.submitted_by_role})</span>
                      {cp.booking_id && <span>Booking #{cp.booking_id}</span>}
                      {cp.resolution && <span>Resolution: {cp.resolution}</span>}
                    </div>
                    {cp.status !== 'resolved' && (
                      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          className="compact-input"
                          placeholder="Resolution note..."
                          value={resolutionText[cp.complaint_id] || ''}
                          onChange={(e) => setResolutionText((p) => ({ ...p, [cp.complaint_id]: e.target.value }))}
                          style={{ minWidth: '240px', flex: '1 1 240px' }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => resolveComplaint(cp.complaint_id, 'resolved')}
                        >
                          Mark Resolved
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="section-block">
            <h2>System Audit Log</h2>
            <div className="clean-table-wrap">
              <table className="clean-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((l) => (
                    <tr key={l.log_id}>
                      <td>{l.created_at}</td>
                      <td>{l.actor_name || 'System'}</td>
                      <td><strong>{l.action}</strong></td>
                      <td>{l.entity_type} #{l.entity_id}</td>
                      <td>{l.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
