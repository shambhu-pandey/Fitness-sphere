import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, CheckCircle2, Info, UserPlus } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import api from '../../services/api'

const initialForm = {
  gymName: '', legalName: '', description: '', email: '', phone: '',
  ownerName: '', ownerEmail: '', ownerPhone: '', planCode: '',
  street: '', city: '', state: '', postalCode: '', country: 'India',
  facilities: '', openingHours: '',
}

const validationMessage = (errors) => Object.values(errors || {}).flat().filter(Boolean).join(' ')

export default function PlatformAddGymOwner() {
  const navigate = useNavigate()
  const [form, setForm] = useState(initialForm)
  const [plans, setPlans] = useState([])
  const [loadingPlans, setLoadingPlans] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(null)

  useEffect(() => {
    let active = true
    api.get('/platform/control-center/plans')
      .then(({ data }) => {
        if (!active) return
        const available = (data.plans || []).filter((plan) => plan.isActive)
        setPlans(available)
        setForm((current) => ({ ...current, planCode: current.planCode || available[0]?.code || '' }))
      })
      .catch((err) => active && setError(err.response?.data?.message || 'Unable to load active SaaS plans.'))
      .finally(() => active && setLoadingPlans(false))
    return () => { active = false }
  }, [])

  const selectedPlan = useMemo(() => plans.find((plan) => plan.code === form.planCode), [plans, form.planCode])
  const update = (event) => setForm((current) => ({ ...current, [event.target.name]: event.target.value }))

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess(null)
    const body = {
      gymName: form.gymName,
      legalName: form.legalName,
      description: form.description,
      email: form.email,
      phone: form.phone,
      ownerName: form.ownerName,
      ownerEmail: form.ownerEmail,
      ownerPhone: form.ownerPhone,
      planCode: form.planCode,
      address: {
        street: form.street,
        city: form.city,
        state: form.state,
        postalCode: form.postalCode,
        country: form.country,
      },
      websiteDetails: {
        facilities: form.facilities.split(',').map((item) => item.trim()).filter(Boolean),
        openingHours: form.openingHours,
      },
    }
    try {
      const { data } = await api.post('/platform/applications/direct-provision', body)
      setSuccess(data)
      setForm({ ...initialForm, planCode: form.planCode })
    } catch (err) {
      const fieldMessage = validationMessage(err.response?.data?.errors)
      setError([err.response?.data?.message || 'Unable to register gym owner.', fieldMessage].filter(Boolean).join(' '))
    } finally { setBusy(false) }
  }

  return <main className="pc-page pc-add-owner-page">
    <header className="pc-heading">
      <div><p className="pc-kicker">TENANT ONBOARDING</p><h1>Add gym owner</h1><p>Register an approved gym directly and send its owner a secure password setup invitation.</p></div>
      <button className="pc-secondary" onClick={() => navigate('/platform-admin')}><ArrowLeft size={14} /> Back to overview</button>
    </header>
    <section className="pc-panel pc-add-owner-note"><Info size={17} /><div><strong>How this works</strong><p>Before creating the gym, Fitness Sphere verifies Gmail SMTP and sends a test email to your Platform Admin address. After the provider accepts it, the owner invitation is sent. The owner sets their password from that one-time link.</p></div></section>
    {error && <div className="pc-error" role="alert">{error}</div>}
    {success && <section className="pc-success pc-registration-success" role="status"><CheckCircle2 size={18} /><div><strong>{success.message}</strong><p>{success.application?.gym?.gymName || success.application?.gymName} is ready with a reserved subdomain <b>{success.application?.gym?.domains?.[0]?.hostname || 'pending'}</b>.</p><p>Invitation status: <b>{success.invitationDelivery?.replaceAll('_', ' ') || 'pending'}</b>.</p>{success.invitationUrl && <div className="pc-invitation-link"><span>Development invitation link (share securely with the owner):</span><a href={success.invitationUrl} target="_blank" rel="noreferrer">{success.invitationUrl}</a></div>}{success.deliveryError && <p>{success.deliveryError}</p>}<button className="pc-secondary" onClick={() => navigate('/platform-admin#applications')}>View in Gym Applications</button></div></section>}
    <form className="pc-panel pc-form-grid pc-add-owner-form" onSubmit={submit}>
      <div className="pc-form-section-title pc-span-2"><UserPlus size={17} /><div><h2>Gym details</h2><p>Use the legal and contact details supplied by the gym.</p></div></div>
      <label>Gym name *<input className="pc-input" name="gymName" required maxLength="120" value={form.gymName} onChange={update} /></label>
      <label>Legal business name<input className="pc-input" name="legalName" maxLength="160" value={form.legalName} onChange={update} /></label>
      <label>Gym email *<input className="pc-input" type="email" name="email" required value={form.email} onChange={update} /></label>
      <label>Gym phone *<input className="pc-input" name="phone" required minLength="7" maxLength="30" value={form.phone} onChange={update} /></label>
      <label className="pc-span-2">Description<textarea className="pc-textarea" name="description" rows="3" maxLength="2000" value={form.description} onChange={update} /></label>

      <div className="pc-form-section-title pc-span-2"><UserPlus size={17} /><div><h2>Owner account</h2><p>The owner will receive an invitation and set their own password.</p></div></div>
      <label>Owner full name *<input className="pc-input" name="ownerName" required maxLength="120" value={form.ownerName} onChange={update} /></label>
      <label>Owner email *<input className="pc-input" type="email" name="ownerEmail" required value={form.ownerEmail} onChange={update} /></label>
      <label>Owner phone *<input className="pc-input" name="ownerPhone" required minLength="7" maxLength="30" value={form.ownerPhone} onChange={update} /></label>
      <label>SaaS plan *<select className="pc-select" name="planCode" required disabled={loadingPlans || !plans.length} value={form.planCode} onChange={update}><option value="">{loadingPlans ? 'Loading plans…' : plans.length ? 'Select a plan' : 'No active plans'}</option>{plans.map((plan) => <option value={plan.code} key={plan.id}>{plan.name} · {plan.code}</option>)}</select>{selectedPlan && <small className="pc-field-help">{selectedPlan.description || 'Active plan'} · {selectedPlan.currency} {selectedPlan.monthlyPrice}/month</small>}</label>

      <div className="pc-form-section-title pc-span-2"><Info size={17} /><div><h2>Location and website defaults</h2><p>These details seed the gym profile. Website content remains centrally managed by Fitness Sphere Admin.</p></div></div>
      <label className="pc-span-2">Street address<input className="pc-input" name="street" maxLength="250" value={form.street} onChange={update} /></label>
      <label>City *<input className="pc-input" name="city" required value={form.city} onChange={update} /></label>
      <label>State *<input className="pc-input" name="state" required value={form.state} onChange={update} /></label>
      <label>Postal code<input className="pc-input" name="postalCode" maxLength="20" value={form.postalCode} onChange={update} /></label>
      <label>Country *<input className="pc-input" name="country" required maxLength="80" value={form.country} onChange={update} /></label>
      <label>Facilities (comma separated)<input className="pc-input" name="facilities" placeholder="Strength zone, Cardio, Changing rooms" value={form.facilities} onChange={update} /></label>
      <label>Opening hours<input className="pc-input" name="openingHours" placeholder="e.g. Mon–Sat, 6 AM–10 PM" value={form.openingHours} onChange={update} /></label>
      <div className="pc-span-2 pc-form-submit"><button className="pc-button" disabled={busy || loadingPlans || !plans.length}>{busy ? 'Registering gym…' : 'Register gym owner'}</button><span>Creates a real tenant and invitation; it does not create a fake success record.</span></div>
    </form>
  </main>
}
