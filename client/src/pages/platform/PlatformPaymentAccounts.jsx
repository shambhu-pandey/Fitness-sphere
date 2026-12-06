import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Save, WalletCards } from 'lucide-react'
import api from '../../services/api'

const STATUSES = ['not_started', 'pending', 'active', 'rejected', 'restricted']
const messageOf = (error, fallback) => error.response?.data?.message || fallback

export default function PlatformPaymentAccounts() {
  const [rows, setRows] = useState([])
  const [drafts, setDrafts] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [total, setTotal] = useState(0)

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/platform/control-center/payment-accounts', { params: { limit: 25, page, status, search: appliedSearch || undefined } })
      const accounts = data.accounts || []
      setRows(accounts)
      setPages(data.pages || 1)
      setTotal(data.total || 0)
      setDrafts((current) => Object.fromEntries(accounts.map(({ gym, account }) => [gym.id, {
        ...(current[gym.id] || {}),
        status: account.status || 'not_started',
        razorpayAccountId: account.razorpayAccountId || '',
        rejectionReason: account.rejectionReason || '',
      }])))
    } catch (requestError) {
      setError(messageOf(requestError, 'Unable to load gym payment accounts.'))
    } finally { setLoading(false) }
  }, [appliedSearch, page, status])

  useEffect(() => { load() }, [load])

  const updateDraft = (gymId, key, value) => setDrafts((current) => ({
    ...current,
    [gymId]: { ...current[gymId], [key]: value },
  }))

  const save = async (row) => {
    const draft = drafts[row.gym.id] || {}
    setSaving(row.gym.id)
    setError('')
    try {
      await api.patch(`/platform/control-center/payment-accounts/${row.gym.id}`, {
        status: draft.status,
        razorpayAccountId: draft.razorpayAccountId || null,
        rejectionReason: draft.rejectionReason || null,
      })
      setLoading(true)
      await load()
    } catch (requestError) {
      setError(messageOf(requestError, 'Unable to update the payment account status.'))
    } finally { setSaving('') }
  }

  return <main className="pc-page">
      <header className="pc-heading"><div><p className="pc-kicker">RAZORPAY ROUTE</p><h1>Gym payment accounts</h1><p>Verify linked-account onboarding before enabling member collection. Activation requires a linked Razorpay account ID.</p></div><button className="pc-secondary" onClick={() => { setLoading(true); setError(''); load() }} disabled={loading}><RefreshCw size={14}/> Refresh</button></header>
    {error && <div className="pc-error" role="alert">{error}</div>}
      <section className="pc-panel">
      <form className="pc-filters" onSubmit={(event) => { event.preventDefault(); setLoading(true); setError(''); setPage(1); setAppliedSearch(search.trim()) }}>
        <input className="pc-input" aria-label="Search gym payment accounts" placeholder="Search gym, slug, or email" value={search} onChange={(event) => setSearch(event.target.value)} />
        <select className="pc-select" aria-label="Filter payment account status" value={status} onChange={(event) => { setLoading(true); setError(''); setPage(1); setStatus(event.target.value) }}><option value="all">All account statuses</option>{STATUSES.map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select>
        <button className="pc-button">Apply filters</button>
      </form>
      {loading ? <div className="pc-empty">Loading payment accounts...</div> : !rows.length ? <div className="pc-empty">No gyms found.</div> : <div className="pc-table-wrap"><table className="pc-table"><thead><tr><th>Gym</th><th>Current state</th><th>Razorpay account ID</th><th>Review state</th><th>Action</th></tr></thead><tbody>{rows.map((row) => {
        const draft = drafts[row.gym.id] || { status: row.account.status || 'not_started', razorpayAccountId: row.account.razorpayAccountId || '', rejectionReason: row.account.rejectionReason || '' }
        return <tr key={row.gym.id}><td><strong>{row.gym.gymName}</strong><small>{row.gym.slug} · {row.gym.email || 'No gym email'}</small></td><td><span className={`pc-badge ${row.account.status}`}>{String(row.account.status || 'not_started').replaceAll('_', ' ')}</span></td><td><input className="pc-input" aria-label={`${row.gym.gymName} Razorpay account ID`} value={draft.razorpayAccountId} onChange={(event) => updateDraft(row.gym.id, 'razorpayAccountId', event.target.value)} placeholder="acc_..." /></td><td><select className="pc-select" value={draft.status} onChange={(event) => updateDraft(row.gym.id, 'status', event.target.value)}>{STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}</select>{draft.status === 'rejected' && <input className="pc-input mt-2" aria-label={`${row.gym.gymName} rejection reason`} value={draft.rejectionReason} onChange={(event) => updateDraft(row.gym.id, 'rejectionReason', event.target.value)} placeholder="Reason for rejection" />}</td><td><button className="pc-button" disabled={saving === row.gym.id} onClick={() => save(row)}><WalletCards size={14}/><Save size={14}/>{saving === row.gym.id ? 'Saving...' : 'Save status'}</button></td></tr>
      })}</tbody></table></div>}
      <div className="pc-pager"><span>{total.toLocaleString('en-IN')} accounts</span><button className="pc-secondary" disabled={loading || page <= 1} onClick={() => { setLoading(true); setPage((current) => current - 1) }}>Previous</button><span>Page {page} of {pages}</span><button className="pc-secondary" disabled={loading || page >= pages} onClick={() => { setLoading(true); setPage((current) => current + 1) }}>Next</button></div>
    </section>
  </main>
}
