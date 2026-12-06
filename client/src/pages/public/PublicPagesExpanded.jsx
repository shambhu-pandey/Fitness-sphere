import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  ArrowDown, ArrowRight, Check, Clock3, Dumbbell, MapPin, Sparkles,
} from 'lucide-react'
import api from '../../services/api'
import { PublicGymBrandMark, usePublicGym } from '../../layouts/PublicGymLayout'
import { useAuth } from '../../context/AuthContext'

const HERO_FALLBACK = '/images/gym-hero-men.jpg'
const DEFAULT_MEDIA = {
  hero: '/images/gym-hero-men.jpg',
  welcome: '/images/gym-welcome-men.jpg',
  mobility: '/images/gym-mobility-men.jpg',
  coaching: '/images/gym-coaching-men.jpg',
  group: '/images/gym-group-men.jpg',
  strength: '/images/gym-strength-men.jpg',
  machines: '/images/gym-machines.jpg',
  cardio: '/images/gym-cardio-men.jpg',
  mobilityStudio: '/images/gym-mobility-studio.jpg',
}
const money = (value) => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 0,
}).format(Number(value) || 0)
const textValue = (value) => typeof value === 'string' ? value.trim() : ''
const cleanCopy = (value) => {
  const text = textValue(value)
  return text && !/^(hi+i*|hello|hii+|test(?:ing)?|undefined|null)$/i.test(text) ? text : ''
}
const usableEmail = (value) => {
  const email = textValue(value)
  return email && !/example\.(com|org|net)$/i.test(email.split('@')[1] || '') ? email : ''
}
const normalizeRecords = (items = []) => items
  .map((item, index) => typeof item === 'string' ? { id: `item-${index}`, name: item } : item)
  .filter((item) => item && cleanCopy(item.name))
const swapToFallback = (event) => {
  if (event.currentTarget.dataset.fallbackApplied) return
  event.currentTarget.dataset.fallbackApplied = 'true'
  event.currentTarget.src = HERO_FALLBACK
}

const defaultFacilities = [
  { name: 'Strength training zone', description: 'A focused setting for compound lifts, controlled movement and steady progress.', image: DEFAULT_MEDIA.machines },
  { name: 'Cardio and conditioning', description: 'Build an energising routine with movement that meets you where you are.', image: DEFAULT_MEDIA.cardio },
  { name: 'Functional training space', description: 'Open floor space for mobility, circuits and full-body training sessions.', image: DEFAULT_MEDIA.mobilityStudio },
]
const defaultGallery = [
  { id: 'default-welcome', url: DEFAULT_MEDIA.welcome, alt: 'Athletes warming up in a premium gym', caption: 'A place to keep showing up.' },
  { id: 'default-mobility', url: DEFAULT_MEDIA.mobility, alt: 'Functional mobility training', caption: 'Move with intention.' },
  { id: 'default-coaching', url: DEFAULT_MEDIA.coaching, alt: 'Coach guiding a strength session', caption: 'Direction when you want it.' },
  { id: 'default-strength', url: DEFAULT_MEDIA.strength, alt: 'Strength training zone', caption: 'Strength, made intentional.' },
  { id: 'default-machines', url: DEFAULT_MEDIA.machines, alt: 'Plate-loaded strength machines', caption: 'Built for focused work.' },
  { id: 'default-group', url: DEFAULT_MEDIA.group, alt: 'Small group functional fitness training', caption: 'Move together.' },
  { id: 'default-cardio', url: DEFAULT_MEDIA.cardio, alt: 'Cardio and conditioning zone', caption: 'Find your pace.' },
  { id: 'default-studio', url: DEFAULT_MEDIA.mobilityStudio, alt: 'Premium mobility and recovery studio', caption: 'Make the space yours.' },
]
const questions = [
  ['How do I choose a membership?', 'Review the published options above. If you want help comparing them, send the gym a message and ask about the details that matter to you.'],
  ['Can I ask a question before joining?', 'Yes. Use the enquiry form and include the best way to reach you. The gym team can follow up with current information.'],
  ['What should I know before visiting?', 'Opening hours and location are shown here when the gym has published them. Contact the team to confirm visit details before you travel.'],
  ['Do I need previous training experience?', 'No. Start with a pace that feels appropriate for you, then ask the gym team about the kind of support available for your goals.'],
]

function SectionHeading({ eyebrow, title, description, light = false }) {
  return <div className={`site-section-heading${light ? ' is-light' : ''}`}>
    <p className="site-eyebrow">{eyebrow}</p>
    <h2>{title}</h2>
    {description && <p className="site-section-description">{description}</p>}
  </div>
}

function ContactForm({ plans }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '', interestedPlanId: '' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  const submit = async (event) => {
    event.preventDefault()
    setBusy(true); setError(''); setNotice('')
    try {
      await api.post('/public/gym/enquiries', { ...form, email: form.email.trim() || undefined, interestedPlanId: form.interestedPlanId || undefined })
      setNotice('Your message has been sent. The gym team can follow up using the details you provided.')
      setForm({ name: '', phone: '', email: '', message: '', interestedPlanId: '' })
    } catch (err) { setError(err.response?.data?.message || 'We could not send your message. Please try again.') }
    finally { setBusy(false) }
  }
  return <form className="site-contact-form" onSubmit={submit}>
    {error && <div className="site-form-alert" role="alert">{error}</div>}
    {notice && <div className="site-form-success" role="status"><Check size={17}/>{notice}</div>}
    <div className="site-form-row"><label>Your name<input required maxLength="100" autoComplete="name" value={form.name} onChange={(e) => update('name', e.target.value)}/></label><label>Phone<input required minLength="7" maxLength="20" autoComplete="tel" value={form.phone} onChange={(e) => update('phone', e.target.value)}/></label></div>
    <label>Email address <span>Optional</span><input type="email" maxLength="150" autoComplete="email" value={form.email} onChange={(e) => update('email', e.target.value)}/></label>
    {plans.length > 0 && <label>Membership you are asking about<select value={form.interestedPlanId} onChange={(e) => update('interestedPlanId', e.target.value)}><option value="">I am still exploring</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>}
    <label>Your message<textarea required rows="4" maxLength="1000" value={form.message} onChange={(e) => update('message', e.target.value)}/></label>
    <button className="site-button site-button-primary" type="submit" disabled={busy}>{busy ? 'Sending...' : <>Send an enquiry <ArrowRight size={17}/></>}</button><small className="site-form-privacy">Your information is sent to this gym to respond to your enquiry.</small>
  </form>
}

function FeatureSection({ id, number, eyebrow, title, description, image, imageAlt, children, reverse = false }) {
  return <section className={`site-feature-section${reverse ? ' is-reverse' : ''}`} id={id}><div className="site-section-wrap site-feature-grid"><div className="site-feature-image"><img src={image} alt={imageAlt} loading="lazy" decoding="async" onError={swapToFallback}/><span className="site-feature-index">{number}</span></div><div className="site-feature-copy"><p className="site-section-number">{number} / TRAINING EXPERIENCE</p><SectionHeading eyebrow={eyebrow} title={title} description={description}/>{children}</div></div></section>
}

export function Home() {
  const { gym, settings, plans = [] } = usePublicGym()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [heroImage, setHeroImage] = useState(settings.media?.cover?.url || HERO_FALLBACK)
  const media = settings.media || {}
  const facilities = useMemo(() => normalizeRecords(settings.facilities), [settings.facilities])
  const trainers = useMemo(() => normalizeRecords(settings.trainers), [settings.trainers])
  const gallery = Array.isArray(media.gallery) ? media.gallery.filter((item) => item?.url) : []
  const publicPlans = useMemo(() => plans.filter((plan) => cleanCopy(plan?.name) && Number(plan.price) > 2 && Number(plan.durationValue) > 0 && cleanCopy(plan.durationUnit)), [plans])
  const email = usableEmail(gym.email)
  const addressParts = [gym.address?.street, gym.address?.line1, gym.address?.line2, gym.address?.city, gym.address?.state, gym.address?.postalCode, gym.address?.country].map(textValue).filter(Boolean)
  const address = [...new Set(addressParts)].join(', ')
  const socialLinks = Object.entries(settings.socialLinks || {}).filter(([, url]) => typeof url === 'string' && /^https:\/\//i.test(url))
  const sectionItems = [
    { id: 'home', label: 'Home', show: true }, { id: 'about', label: 'Welcome', show: true }, { id: 'philosophy', label: 'Philosophy', show: true }, { id: 'why-us', label: 'Why us', show: true },
    { id: 'programs', label: 'Programs', show: true }, { id: 'facilities', label: 'Facilities', show: true }, { id: 'strength', label: 'Strength', show: true }, { id: 'cardio', label: 'Cardio', show: true },
    { id: 'coaching', label: 'Coaching', show: true }, { id: 'group-training', label: 'Group training', show: true }, { id: 'plans', label: 'Plans', show: true }, { id: 'results', label: 'Journey', show: true },
    { id: 'gallery', label: 'Gallery', show: true }, { id: 'trainers', label: 'Trainers', show: trainers.length > 0 }, { id: 'faqs', label: 'FAQs', show: true }, { id: 'contact', label: 'Contact', show: true },
  ].filter((item) => item.show)
  const navItems = sectionItems.filter((item) => ['home', 'about', 'programs', 'facilities', 'plans', 'gallery', 'faqs', 'contact'].includes(item.id))
  const facilityCards = facilities.length > 0 ? facilities.map((item, index) => ({ ...item, description: cleanCopy(item.description) || 'A considered space for a focused training session.', image: media.facilities?.find((asset) => asset.id === item.imageId && asset.url)?.url || [DEFAULT_MEDIA.machines, DEFAULT_MEDIA.cardio, DEFAULT_MEDIA.mobilityStudio][index % 3], alt: item.name })) : defaultFacilities
  const galleryItems = gallery.length > 0 ? gallery.slice(0, 8) : defaultGallery

  useEffect(() => {
    const targetId = decodeURIComponent(location.hash.replace(/^#/, ''))
    if (!targetId) return
    requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }, [location.hash])
  useEffect(() => { setHeroImage(settings.media?.cover?.url || HERO_FALLBACK) }, [settings.media?.cover?.url])

  const primaryColor = /^#[\da-f]{6}$/i.test(settings.primaryColor || '') ? settings.primaryColor : '#d7b35a'
  const themeStyle = { '--site-brand': primaryColor, '--site-gold': '#d9b65d' }
  const heading = cleanCopy(settings.headline) || gym.name
  const description = cleanCopy(settings.heroDescription) || cleanCopy(settings.description) || 'A focused space to move well, build a routine and make room for your next goal.'
  const aboutCopy = cleanCopy(settings.aboutContent) || cleanCopy(settings.description) || `At ${gym.name}, training can be part of a routine that works for you. Explore the space, ask a question and take your next step at your own pace.`

  return <main className="gym-site-home" style={themeStyle}>
    <section className="site-hero" id="home"><img className="site-hero-image" src={heroImage} alt={media.cover?.url ? (media.cover.alt || `${gym.name} cover`) : 'Modern strength training space'} fetchPriority="high" onError={() => setHeroImage(HERO_FALLBACK)}/><div className="site-hero-scrim"/><div className="site-hero-grid" aria-hidden="true"/><div className="site-hero-topline"><span><Dumbbell size={15}/> {gym.name}</span><span>MOVE WITH INTENTION</span></div><div className="site-hero-copy"><p className="site-eyebrow"><span/>{cleanCopy(settings.tagline) || 'TRAIN WITH PURPOSE'}</p><h1>{heading}<em>Find your strength.</em></h1><p className="site-hero-description">{description}</p><div className="site-hero-actions"><a className="site-button site-button-primary" href="#contact">{cleanCopy(settings.ctaText) || 'Start your journey'} <ArrowRight size={17}/></a><a className="site-button site-button-outline" href="#programs">Explore training</a></div></div><a className="site-scroll-cue" href="#about"><span>SCROLL TO EXPLORE</span><ArrowDown size={15}/></a><div className="site-hero-index"><span>01</span><i/> A BETTER ROUTINE STARTS HERE</div></section>

    <section className="site-welcome site-section-wrap" id="about"><div className="site-welcome-copy"><p className="site-section-number">02 / WELCOME</p><SectionHeading eyebrow="A PLACE TO BEGIN" title="Make room for your goals." description={aboutCopy}/><div className="site-welcome-actions"><a className="site-text-link" href="#philosophy">Explore the approach <ArrowRight size={15}/></a>{cleanCopy(settings.category) && <span className="site-category-chip"><Sparkles size={14}/>{cleanCopy(settings.category)}</span>}</div></div><div className="site-welcome-visual"><img src={DEFAULT_MEDIA.welcome} alt="Athletes warming up in a premium gym" loading="lazy" decoding="async" onError={swapToFallback}/><span>02 / YOUR NEXT CHAPTER</span></div></section>
    <section className="site-philosophy-section" id="philosophy"><div className="site-section-wrap site-philosophy-grid"><div><p className="site-section-number">03 / THE APPROACH</p><SectionHeading eyebrow="OUR TRAINING PHILOSOPHY" title="Progress has a rhythm." description="Build a practice that feels challenging, considered and sustainable. The best training plan is one you can keep returning to."/><a className="site-button site-button-outline" href="#contact">Ask about your first session <ArrowRight size={16}/></a></div><div className="site-principles"><article><span>01</span><h3>Move with intent</h3><p>Quality movement gives every session a clearer purpose.</p></article><article><span>02</span><h3>Earn your consistency</h3><p>Small, repeatable choices create space for meaningful progress.</p></article><article><span>03</span><h3>Train for your life</h3><p>Strength, energy and confidence belong beyond the gym floor.</p></article></div></div></section>
    <section className="site-why-section site-section-wrap" id="why-us"><div className="site-section-topline"><span>04 / WHY THIS SPACE</span><span>THE DIFFERENCE IS IN THE DETAIL</span></div><SectionHeading eyebrow="WHY CHOOSE THIS GYM" title="A better place to keep showing up." description="A premium training experience can still feel personal. Start with what you need today, then make the routine your own."/><div className="site-why-grid"><article><span className="site-why-icon"><Dumbbell size={20}/></span><h3>Focused training</h3><p>Clear spaces and purposeful sessions help you spend your time well.</p></article><article><span className="site-why-icon"><Sparkles size={20}/></span><h3>Room to grow</h3><p>Choose a pace that fits your goals and build from there.</p></article><article><span className="site-why-icon"><Clock3 size={20}/></span><h3>Your kind of routine</h3><p>Ask the team about current access, timings and ways to get started.</p></article></div></section>
    <section className="site-programs-section" id="programs"><div className="site-section-wrap"><div className="site-section-topline"><span>05 / TRAINING PROGRAMS</span><span>CHOOSE YOUR FOCUS</span></div><SectionHeading eyebrow="TRAINING PROGRAMS" title="Bring your next session into focus." description="Explore a few ways to train. The gym team can help you choose a starting point that fits."/><div className="site-program-grid"><article><div className="site-program-image"><img src={DEFAULT_MEDIA.strength} alt="Strength training equipment" loading="lazy" onError={swapToFallback}/></div><span>01 / STRENGTH</span><h3>Build strength</h3><p>Structured lifting, controlled tempo and a strong foundation for your routine.</p><a href="#strength">See the strength zone <ArrowRight size={15}/></a></article><article><div className="site-program-image"><img src={DEFAULT_MEDIA.cardio} alt="Cardio training equipment" loading="lazy" onError={swapToFallback}/></div><span>02 / CONDITIONING</span><h3>Raise your energy</h3><p>Cardio and conditioning options that let you find your own pace.</p><a href="#cardio">Explore cardio <ArrowRight size={15}/></a></article><article><div className="site-program-image"><img src={DEFAULT_MEDIA.mobility} alt="Functional mobility training" loading="lazy" onError={swapToFallback}/></div><span>03 / FUNCTIONAL</span><h3>Move with variety</h3><p>Functional patterns, mobility and full-body sessions for a balanced week.</p><a href="#group-training">See group training <ArrowRight size={15}/></a></article><article className="site-program-card-simple"><span>04 / COACHING</span><h3>Make it personal</h3><p>When you want more direction, ask about a coaching conversation with the gym team.</p><a href="#coaching">Explore coaching <ArrowRight size={15}/></a></article></div></div></section>
    <section className="site-content-section site-section-wrap" id="facilities"><div className="site-section-topline"><span>06 / THE SPACE</span><span>FACILITIES</span></div><SectionHeading eyebrow="GYM FACILITIES" title="Space to train with intention." description="Published facility details appear here when the gym has shared them. The visual layout stays useful while information grows."/><div className="site-facility-grid">{facilityCards.map((item, index) => <article className="site-facility-card" key={item.id || `${item.name}-${index}`}><img src={item.image} alt={item.alt || item.name} loading="lazy" decoding="async" onError={swapToFallback}/><div><span className="site-card-index">0{index + 1}</span><h3>{cleanCopy(item.name)}</h3><p>{cleanCopy(item.description) || 'A considered place for your next session.'}</p></div></article>)}</div></section>
    <FeatureSection id="strength" number="07" eyebrow="STRENGTH TRAINING ZONE" title="Build from the basics." description="Make every rep count with a calm, focused setting for strength work, weight training and steady progression." image="/images/gym-strength.jpg" imageAlt="Strength training zone"><div className="site-feature-points"><span><Check size={15}/> Compound movement</span><span><Check size={15}/> Room to find your pace</span><span><Check size={15}/> A stronger foundation</span></div></FeatureSection>
    <FeatureSection id="cardio" number="08" eyebrow="CARDIO & FITNESS ZONE" title="Find your pace." description="Use movement to reset your energy. From steady conditioning to a focused finish, make the session work for you." image="/images/gym-cardio.jpg" imageAlt="Cardio and conditioning zone" reverse><div className="site-feature-points"><span><Check size={15}/> Cardio variety</span><span><Check size={15}/> Full-body conditioning</span><span><Check size={15}/> Energy for the rest of your day</span></div></FeatureSection>
    <section className="site-coaching-section" id="coaching"><div className="site-section-wrap site-coaching-grid"><div className="site-coaching-visual"><img src={DEFAULT_MEDIA.coaching} alt="Coach guiding a strength session" loading="lazy" decoding="async" onError={swapToFallback}/><span>09 / COACHING</span></div><div><SectionHeading eyebrow="PERSONAL TRAINING & COACHING" title="More direction when you want it." description="A little more structure can make a big difference. Tell the gym team what you are working towards and ask about current coaching options."/><a className="site-button site-button-primary" href="#contact">Ask about coaching <ArrowRight size={16}/></a></div></div></section>
    <section className="site-group-section" id="group-training"><div className="site-section-wrap site-group-grid"><div><p className="site-section-number">10 / TOGETHER</p><SectionHeading eyebrow="GROUP TRAINING & FITNESS ACTIVITIES" title="Bring good energy to the room." description="For days when a shared session helps you move, learn and stay accountable, ask the gym team about current group activities."/><a className="site-text-link" href="#contact">Ask about group sessions <ArrowRight size={15}/></a></div><div className="site-group-visual"><img src={DEFAULT_MEDIA.group} alt="Small group functional fitness training" loading="lazy" decoding="async" onError={swapToFallback}/><div><span>MOVE TOGETHER</span><strong>Find your people.</strong></div></div></div></section>
    <section className="site-plans-section" id="plans"><div className="site-section-wrap"><div className="site-section-topline"><span>11 / MEMBERSHIPS</span><span>{publicPlans.length > 0 ? `${publicPlans.length} PUBLISHED ${publicPlans.length === 1 ? 'OPTION' : 'OPTIONS'}` : 'START WITH A CONVERSATION'}</span></div><SectionHeading eyebrow="MEMBERSHIP PLANS" title="Find your rhythm." description={publicPlans.length > 0 ? 'Published membership options from this gym. Contact the team if you need help with the details.' : 'Membership details are shared by the gym team. Send an enquiry and ask about the right way to begin.'}/>{publicPlans.length > 0 ? <div className="site-plan-grid">{publicPlans.map((plan, index) => <article className={`site-plan-card${index === 0 ? ' is-featured' : ''}`} key={plan.id}><div className="site-plan-card-top"><span>{cleanCopy(plan.type)?.replaceAll('_', ' ') || 'MEMBERSHIP'}</span>{index === 0 && <Sparkles size={16}/>}</div><h3>{cleanCopy(plan.name)}</h3><p className="site-plan-description">{cleanCopy(plan.description) || 'A published membership option. Contact the gym for current terms and availability.'}</p><div className="site-plan-price">{money(plan.price)}<small> / {plan.durationValue} {plan.durationUnit}</small></div>{Array.isArray(plan.benefits) && plan.benefits.length > 0 && <ul>{plan.benefits.map((benefit) => cleanCopy(benefit)).filter(Boolean).map((benefit) => <li key={benefit}><Check size={15}/>{benefit}</li>)}</ul>}<a href="#contact" className="site-plan-cta">Ask about this plan <ArrowRight size={16}/></a></article>)}</div> : <div className="site-plans-empty"><span className="site-plans-empty-mark"><Sparkles size={20}/></span><h3>Your next step can start with a question.</h3><p>There are no public membership prices to display yet. Contact the gym for current options, availability and terms.</p><a className="site-button site-button-primary" href="#contact">Ask about membership <ArrowRight size={16}/></a></div>}</div></section>
    <section className="site-results-section" id="results"><div className="site-section-wrap site-results-grid"><div><p className="site-section-number">12 / YOUR JOURNEY</p><SectionHeading eyebrow="RESULTS & FITNESS JOURNEY" title="Let the routine do the talking." description="Progress is personal. Use this space to build consistency, notice how you feel and keep choosing the next useful step."/><a className="site-text-link" href="#contact">Start a conversation <ArrowRight size={15}/></a></div><div className="site-journey-steps"><article><span>01</span><strong>Begin where you are</strong><p>Choose a first session that feels possible.</p></article><article><span>02</span><strong>Keep the promise small</strong><p>Return often enough for the routine to become yours.</p></article><article><span>03</span><strong>Notice what changes</strong><p>Let your energy, confidence and movement guide you.</p></article></div></div></section>
    <section className="site-gallery-section site-section-wrap" id="gallery"><div className="site-section-topline"><span>13 / INSIDE THE GYM</span><span>{gallery.length > 0 ? 'PUBLISHED IMAGES' : 'EDITORIAL VISUALS'}</span></div><SectionHeading eyebrow="GYM GALLERY" title="The space, in focus." description={gallery.length > 0 ? 'Images published by this gym.' : 'A visual preview of the training atmosphere. Gym-uploaded images will appear here when published.'}/><div className="site-gallery-grid">{galleryItems.map((image, index) => <figure className={`site-gallery-item gallery-item-${index % 4}`} key={image.id || image.url}><img src={image.url} alt={image.alt || image.caption || `${gym.name} training image`} loading="lazy" decoding="async" onError={swapToFallback}/><figcaption>{cleanCopy(image.caption) || 'Training with purpose.'}</figcaption></figure>)}</div></section>
    {trainers.length > 0 && <section className="site-trainers-section" id="trainers"><div className="site-section-wrap"><div className="site-section-topline"><span>14 / PEOPLE</span><span>TRAINERS</span></div><SectionHeading eyebrow="TRAINERS & COACHING TEAM" title="Meet the people behind the practice." description="Real profiles and details shared by the gym." light/><div className="site-trainer-grid">{trainers.map((trainer, index) => { const image = media.trainers?.find((asset) => asset.id === trainer.imageId && asset.url); return <article className="site-trainer-card" key={trainer.id || `${trainer.name}-${index}`}>{image ? <img src={image.url} alt={image.alt || trainer.name} loading="lazy" decoding="async" onError={swapToFallback}/> : <div className="site-trainer-placeholder"><Dumbbell size={25}/></div>}<div><span>TRAINER / 0{index + 1}</span><h3>{cleanCopy(trainer.name)}</h3>{cleanCopy(trainer.specialization) && <p>{cleanCopy(trainer.specialization)}</p>}{cleanCopy(trainer.biography) && <p className="site-trainer-bio">{cleanCopy(trainer.biography)}</p>}</div></article> })}</div></div></section>}
    <section className="site-faq-section site-section-wrap" id="faqs"><div className="site-section-topline"><span>{trainers.length > 0 ? '15' : '14'} / GOOD TO KNOW</span><span>FAQ</span></div><div className="site-faq-layout"><SectionHeading eyebrow="A FEW QUICK ANSWERS" title="Before you begin." description="For gym-specific terms or visit details, ask the team directly."/><div className="site-faq-list">{questions.map(([question, answer], index) => <details key={question}><summary><span>0{index + 1}</span>{question}<ArrowDown size={16}/></summary><p>{answer}</p></details>)}</div></div></section>
    <section className="site-contact-section" id="contact"><div className="site-section-wrap"><div className="site-section-topline"><span>{trainers.length > 0 ? '16' : '15'} / TAKE THE NEXT STEP</span><span>CONTACT</span></div><div className="site-contact-layout"><div className="site-contact-copy"><SectionHeading eyebrow="CONTACT, LOCATION & ENQUIRY" title="Your next step starts here." description="Send a question to the gym team. They can share current information and help you decide what works for you." light/><div className="site-contact-details">{gym.phone && <a href={`tel:${gym.phone}`}><span><Clock3 size={17}/></span><div><small>CALL THE GYM</small><strong>{gym.phone}</strong></div></a>}{email && <a href={`mailto:${email}`}><span><ArrowRight size={17}/></span><div><small>EMAIL</small><strong>{email}</strong></div></a>}{address && <div><span><MapPin size={17}/></span><div><small>LOCATION</small><strong>{address}</strong></div></div>}{settings.openingHours && <div><span><Clock3 size={17}/></span><div><small>OPENING HOURS</small><strong>{settings.openingHours}</strong></div></div>}{settings.mapLink && address && <a className="site-map-link" href={settings.mapLink} target="_blank" rel="noreferrer">Open map directions <ArrowRight size={15}/></a>}</div></div><ContactForm plans={publicPlans}/></div></div></section>
    <footer className="site-footer"><a className="site-footer-brand" href="#home"><span><PublicGymBrandMark gymName={gym.name} logoUrl={media.logo?.url}/></span><b>{gym.name}</b></a><p>Train with purpose. Find your strength.</p><div className="site-footer-links">{sectionItems.map((section) => <a key={section.id} href={`#${section.id}`}>{section.label}</a>)}</div>{socialLinks.length > 0 && <div className="site-social-links">{socialLinks.map(([network, url]) => <a key={network} href={url} target="_blank" rel="noreferrer" aria-label={network}>{network}</a>)}</div>}<small>Copyright {new Date().getFullYear()} {gym.name} · Powered by Fitness Sphere</small></footer>
    <nav className={`site-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation"><a className="site-nav-brand" href="#home"><span><PublicGymBrandMark gymName={gym.name} logoUrl={media.logo?.url}/></span><b>{gym.name}</b></a><div className="site-nav-links">{navItems.map((section) => <a key={section.id} href={`#${section.id}`} onClick={() => setMenuOpen(false)}>{section.label}</a>)}</div><div className="site-nav-actions"><a className="site-nav-contact" href="#contact">Get in touch</a><Link className="site-nav-member" to="/member/login">Member login <ArrowRight size={15}/></Link></div><button className="site-nav-toggle" type="button" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>{menuOpen ? 'Close' : 'Menu'}</button></nav>
  </main>
}

export function MemberLogin() {
  const { gym, settings } = usePublicGym()
  const { login, logout, user } = useAuth()
  const [form, setForm] = useState({ email: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [signedIn, setSignedIn] = useState(user?.role === 'GYM_MEMBER')
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const result = await login(form)
      if (result.user?.role !== 'GYM_MEMBER') { await logout(); setError('This account is not a gym member account.'); return }
      setSignedIn(true)
    } catch (err) { setError(err.response?.data?.message || 'Unable to sign in. Check your details and try again.') }
    finally { setBusy(false) }
  }
  const signOut = async () => { await logout(); setSignedIn(false) }
  return <main className="site-member-page"><div className="site-member-card"><Link className="site-member-brand" to="/"><span><PublicGymBrandMark gymName={gym.name} logoUrl={settings.media?.logo?.url}/></span>{gym.name}</Link><p className="site-eyebrow">MEMBER ACCESS</p><h1>Welcome back.</h1>{signedIn ? <><p>Your member account is signed in.</p><div className="site-member-payments-actions"><Link className="site-button site-button-primary" to="/member/payments">View payments <ArrowRight size={16}/></Link><button type="button" className="site-button site-button-outline" onClick={signOut}>Sign out</button></div></> : <form className="site-contact-form" onSubmit={submit}>{error && <div className="site-form-alert" role="alert">{error}</div>}<label>Email address<input required type="email" autoComplete="username" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}/></label><label>Password<input required type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })}/></label><button className="site-button site-button-primary" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'} <ArrowRight size={16}/></button></form>}</div></main>
}
