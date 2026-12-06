import { useEffect, useState } from 'react'
import { Check, Dumbbell, Sparkles } from 'lucide-react'
import api from '../../services/api'

const labels = { monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', yearly: 'Yearly', custom: 'Flexible duration' }
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value)

export default function PublicMembershipPlans() {
  const [plans, setPlans] = useState([])
  const [gym, setGym] = useState('Membership plans')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let mounted = true
    api.get('/public/gym/plans')
      .then(({ data }) => {
        if (!mounted) return
        setPlans(data.plans || [])
        setGym(data.gym?.name || 'Membership plans')
      })
      .catch((err) => { if (mounted) setError(err.response?.data?.message || 'Unable to load membership plans.') })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  return <main className="public-plans-page">
    <div className="public-plans-wrap">
      <header className="public-plans-header">
        <div className="public-plans-brand"><span><Dumbbell size={17} /></span>{gym}</div>
        <p className="dashboard-eyebrow"><Sparkles size={13} /> MEMBERSHIP OPTIONS</p>
        <h1>Find your rhythm.<br /><em>Build your strength.</em></h1>
        <p>Simple plans, built around your goals and your schedule.</p>
        <div className="public-plans-header-rule"><span /></div>
      </header>

      <section aria-labelledby="public-plan-heading">
        <div className="public-plans-section-heading"><div><p className="panel-kicker">A STRONGER YOU STARTS HERE</p><h2 id="public-plan-heading">Choose your membership</h2></div><span>{plans.length} {plans.length === 1 ? 'option' : 'options'}</span></div>
        {error && <div className="dashboard-alert" role="alert">{error}</div>}
        {loading ? <div className="plans-empty"><span className="plans-loading-pulse" /><strong>Finding your options</strong><p>Loading the latest plans from {gym}.</p></div> : plans.length === 0 ? <div className="plans-empty public-plans-empty"><span className="plans-empty-icon"><Dumbbell size={20} /></span><strong>Plans are on the way</strong><p>There are no active memberships available right now. Please check back soon.</p></div> : <div className="public-plans-grid">{plans.map((plan, index) => <article className={`public-plan-card ${index === 1 ? 'public-plan-card-featured' : ''}`} key={plan.id}>
          {index === 1 && <span className="public-plan-featured-label"><Sparkles size={12} /> POPULAR CHOICE</span>}
          <span className="public-plan-type">{labels[plan.type]}</span>
          <h3>{plan.name}</h3>
          <p className="public-plan-description">{plan.description || 'A flexible membership designed to help you stay consistent and keep progressing.'}</p>
          <div className="public-plan-price">{money(plan.price)}<small> / {plan.durationValue} {plan.durationUnit}</small></div>
          <div className="public-plan-includes">WHAT’S INCLUDED</div>
          {plan.benefits.length ? <ul className="public-plan-benefits">{plan.benefits.map((benefit) => <li key={benefit}><Check size={16} />{benefit}</li>)}</ul> : <p className="public-plan-no-benefits">Ask our team about the benefits included with this plan.</p>}
        </article>)}</div>}
      </section>
      <footer className="public-plans-footer"><span><Dumbbell size={15} /> {gym}</span><span>Stronger, together.</span></footer>
    </div>
  </main>
}
