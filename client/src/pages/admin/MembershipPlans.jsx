import { useCallback, useEffect, useState } from 'react'
import {
  BadgeIndianRupee, Check, ChevronLeft, ChevronRight, Clock3, Crown,
  Edit3, Plus, Search, Sparkles, X,
} from 'lucide-react'
import api from '../../services/api'
import { useAuth } from '../../context/AuthContext'

const emptyForm = { name: '', description: '', type: 'monthly', durationValue: 1, durationUnit: 'months', price: '', benefits: '', status: 'active' }
const standardDurations = { monthly: [1, 'months'], quarterly: [3, 'months'], half_yearly: [6, 'months'], yearly: [12, 'months'] }
const typeLabels = { monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', yearly: 'Yearly', custom: 'Custom duration' }
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value)

function MembershipPlans() {
  const { user } = useAuth()
  const canManage = user?.role === 'GYM_OWNER' || user?.permissions?.includes('plans:manage')
  const [plans, setPlans] = useState([])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const loadPlans = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ page: String(page), limit: '9', status })
      if (search.trim()) params.set('search', search.trim())
      const { data } = await api.get(`/plans?${params}`)
      setPlans(data.plans || [])
      setTotal(data.total || 0)
      setPages(data.pages || 1)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load membership plans.')
    } finally { setLoading(false) }
  }, [page, search, status])

  useEffect(() => { loadPlans() }, [loadPlans])

  const startCreate = () => { setEditing('new'); setForm(emptyForm); setNotice(''); setError('') }
  const startEdit = (plan) => {
    setEditing(plan.id)
    setForm({ ...plan, price: String(plan.price), benefits: plan.benefits.join('\n') })
    setNotice('')
    setError('')
  }
  const changeType = (type) => setForm((current) => ({ ...current, type, ...(standardDurations[type] ? { durationValue: standardDurations[type][0], durationUnit: standardDurations[type][1] } : { durationValue: 1, durationUnit: 'days' }) }))

  const save = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    const benefits = form.benefits.split('\n').map((item) => item.trim()).filter(Boolean)
    if (form.name.trim().length < 2 || form.name.trim().length > 80) return setError('Plan name must be 2 to 80 characters.')
    if (!Number.isFinite(Number(form.price)) || Number(form.price) < 0) return setError('Enter a valid, non-negative price.')
    if (benefits.length > 20 || benefits.some((item) => item.length > 120)) return setError('Add up to 20 benefits, each no longer than 120 characters.')
    const body = { name: form.name, description: form.description, type: form.type, durationValue: Number(form.durationValue), durationUnit: form.durationUnit, price: Number(form.price), benefits, status: form.status }
    setSaving(true)
    try {
      if (editing === 'new') await api.post('/plans', body)
      else await api.patch(`/plans/${editing}`, body)
      setEditing(null)
      setNotice(editing === 'new' ? 'Membership plan created.' : 'Membership plan updated.')
      await loadPlans()
    } catch (err) { setError(err.response?.data?.message || 'Unable to save the membership plan.') }
    finally { setSaving(false) }
  }

  const deactivate = async (plan) => {
    if (!window.confirm(`Deactivate “${plan.name}”? It will no longer appear on the public plans page.`)) return
    setError('')
    setNotice('')
    try {
      await api.patch(`/plans/${plan.id}/deactivate`)
      setNotice('Membership plan deactivated.')
      await loadPlans()
    } catch (err) { setError(err.response?.data?.message || 'Unable to deactivate the plan.') }
  }

  return <div className="members-page plans-admin-page">
    <header className="plans-admin-hero">
      <div><p className="dashboard-eyebrow">GROW YOUR MEMBERSHIP</p><h1>Membership plans</h1><p>Build clear, flexible options that help members find their fit.</p></div>
      <div className="plans-hero-symbol"><div><Crown size={31} /></div><span /><span /></div>
      {canManage && <button className="members-add-button plans-add-button" onClick={startCreate}><Plus size={17} /> Create a plan</button>}
    </header>
    {error && <div className="dashboard-alert" role="alert">{error}</div>}
    {notice && <div className="plans-notice" role="status"><Check size={16} />{notice}</div>}

    <div className="plans-summary">
      <article><span className="plans-summary-icon"><Sparkles size={17} /></span><div><small>Plans in this view</small><strong>{total}</strong></div></article>
      <article><span className="plans-summary-icon plans-summary-green"><Check size={17} /></span><div><small>Active plans</small><strong>{plans.filter((plan) => plan.status === 'active').length}</strong></div></article>
      <article><span className="plans-summary-icon plans-summary-blue"><Clock3 size={17} /></span><div><small>Current page</small><strong>{page}<small className="plans-page-total"> / {pages}</small></strong></div></article>
    </div>

    {editing && canManage && <form className="dashboard-panel plans-editor" onSubmit={save}>
      <div className="plans-editor-heading"><div><span className="plans-editor-icon"><Edit3 size={17} /></span><div><h2>{editing === 'new' ? 'Create a membership plan' : 'Edit membership plan'}</h2><p>Set the details members will see when choosing a plan.</p></div></div><button type="button" className="plans-close-button" aria-label="Close form" onClick={() => setEditing(null)}><X size={18} /></button></div>
      <div className="row g-3">
        <div className="col-md-6"><label className="form-label" htmlFor="plan-name">Plan name</label><input id="plan-name" className="form-control" required minLength={2} maxLength={80} placeholder="e.g. Performance Plus" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div className="col-md-3"><label className="form-label" htmlFor="plan-type">Duration type</label><select id="plan-type" className="form-select" value={form.type} onChange={(e) => changeType(e.target.value)}>{Object.entries(typeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        <div className="col-md-3"><label className="form-label" htmlFor="plan-price">Price (₹)</label><div className="plans-price-input"><BadgeIndianRupee size={16} /><input id="plan-price" type="number" min="0" max="99999999.99" step="0.01" required placeholder="0.00" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></div></div>
        {form.type === 'custom' && <><div className="col-md-3"><label className="form-label" htmlFor="duration-value">Duration</label><input id="duration-value" className="form-control" type="number" min="1" max="1200" required value={form.durationValue} onChange={(e) => setForm({ ...form, durationValue: e.target.value })} /></div><div className="col-md-3"><label className="form-label" htmlFor="duration-unit">Duration unit</label><select id="duration-unit" className="form-select" value={form.durationUnit} onChange={(e) => setForm({ ...form, durationUnit: e.target.value })}><option value="days">Days</option><option value="months">Months</option></select></div></>}
        <div className="col-12"><label className="form-label" htmlFor="plan-description">Description</label><textarea id="plan-description" className="form-control" rows="2" maxLength={1000} placeholder="A short introduction to this plan" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
        <div className="col-md-8"><label className="form-label" htmlFor="plan-benefits">Member benefits <small>One benefit per line</small></label><textarea id="plan-benefits" className="form-control" rows="3" maxLength={2500} placeholder={'Unlimited gym access\nGroup classes included'} value={form.benefits} onChange={(e) => setForm({ ...form, benefits: e.target.value })} /></div>
        {editing !== 'new' && <div className="col-md-4"><label className="form-label" htmlFor="plan-status">Plan status</label><select id="plan-status" className="form-select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="active">Active</option><option value="inactive">Inactive</option></select></div>}
      </div>
      <div className="plans-editor-actions"><button type="button" className="plans-cancel-button" onClick={() => setEditing(null)}>Cancel</button><button className="members-add-button" type="submit" disabled={saving}>{saving ? 'Saving…' : <><Check size={16} /> Save plan</>}</button></div>
    </form>}

    <section className="plans-catalog">
      <div className="plans-catalog-heading"><div><p className="panel-kicker">YOUR CATALOG</p><h2>Plan lineup</h2><p>Review and refine your gym’s membership options.</p></div>
        <div className="plans-filters"><label className="plans-search"><Search size={17} /><input aria-label="Search plans" placeholder="Search plans" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value) }} /></label><select aria-label="Filter plan status" value={status} onChange={(e) => { setPage(1); setStatus(e.target.value) }}><option value="all">All statuses</option><option value="active">Active only</option><option value="inactive">Inactive only</option></select></div>
      </div>
      {loading ? <div className="plans-empty"><span className="plans-loading-pulse" /><strong>Loading your plans</strong><p>Getting your membership catalog ready.</p></div> : plans.length === 0 ? <div className="plans-empty"><span className="plans-empty-icon"><ClipboardIcon /></span><strong>No plans found</strong><p>{search || status !== 'all' ? 'Try changing your search or status filter.' : 'Create your first plan to start building your membership catalog.'}</p>{canManage && !search && status === 'all' && <button className="members-add-button" onClick={startCreate}><Plus size={16} /> Create your first plan</button>}</div> : <div className="plans-admin-grid">{plans.map((plan) => <article className={`plans-admin-card ${plan.status === 'inactive' ? 'plans-admin-card-inactive' : ''}`} key={plan.id}>
        <div className="plans-card-top"><span className="plans-type-pill">{typeLabels[plan.type]}</span><span className={`plans-status-pill ${plan.status === 'active' ? 'is-active' : 'is-inactive'}`}><i />{plan.status}</span></div>
        <h3>{plan.name}</h3><p className="plans-card-description">{plan.description || 'A flexible membership option for your gym community.'}</p><small className={plan.isPublic ? 'text-success' : 'text-muted'}>{plan.isPublic ? 'Visible on public website' : 'Hidden from public website'}</small>
        <div className="plans-card-price">{money(plan.price)}<span>/ {plan.durationValue} {plan.durationUnit}</span></div>
        <div className="plans-card-benefits"><span className="plans-card-label">INCLUDED</span>{plan.benefits.length ? <ul>{plan.benefits.slice(0, 3).map((benefit) => <li key={benefit}><Check size={14} />{benefit}</li>)}</ul> : <p>Benefits can be added when you edit this plan.</p>}{plan.benefits.length > 3 && <small>+{plan.benefits.length - 3} more benefits</small>}</div>
        {canManage && <div className="plans-card-actions"><button className="plans-edit-button" onClick={() => startEdit(plan)}><Edit3 size={15} /> Edit plan</button>{plan.status === 'active' && <button className="plans-deactivate-button" onClick={() => deactivate(plan)}>Deactivate</button>}</div>}
      </article>)}</div>}
      <div className="plans-pagination"><span>Showing <strong>{plans.length ? ((page - 1) * 9) + 1 : 0}–{Math.min(page * 9, total)}</strong> of <strong>{total}</strong> plans</span><div><button disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} aria-label="Previous page"><ChevronLeft size={17} /></button><span>Page {page} of {pages}</span><button disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)} aria-label="Next page"><ChevronRight size={17} /></button></div></div>
    </section>
  </div>
}

function ClipboardIcon() { return <Clock3 size={20} /> }

export default MembershipPlans
