import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ExternalLink, ImageUp, Plus, Save, Send, Trash2 } from 'lucide-react'
import api from '../../services/api'

const dayNames = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
const dayLabel = (day) => day[0].toUpperCase() + day.slice(1)
const emptyDay = () => ({ open: '', close: '', closed: false })
const emptyHours = () => Object.fromEntries(dayNames.map((day) => [day, emptyDay()]))
const fallback = { profile: { gymName: '', email: '', phone: '', whatsappNumber: '', address: { country: 'India' }, establishedYear: '', category: '', mapLink: '', openingHours: emptyHours(), closedDays: [], holidayClosure: '' }, settings: { description: '', tagline: '', headline: '', heroDescription: '', aboutContent: '', ctaText: 'Start your journey', primaryColor: '#e2b95f', secondaryColor: '#151719', accentColor: '#f3d27f', themePreference: 'dark', template: 'classic', socialLinks: {}, media: { logo: null, favicon: null, cover: null, gallery: [], facilities: [], trainers: [] } }, facilities: [], trainers: [] }
const imageKinds = { gallery: 'gallery', facilities: 'facility', trainers: 'trainer' }
const errorMessage = (error) => error.response?.data?.message || 'Unable to save your changes. Please try again.'

function DraftWebsitePreview({ profile, settings, facilities, trainers, gallery }) {
  const cover = settings.media?.cover?.url || '/images/gym-hero-fallback.jpg'
  const publicFacilities = facilities.filter((item) => item.isActive !== false)
  const publicTrainers = trainers.filter((item) => item.isActive !== false)
  const publicGallery = gallery.filter((item) => item.isActive !== false && item.url)
  return <section className="website-draft-preview" data-testid="private-website-preview">
    <div className="website-draft-hero" style={{ '--draft-brand': settings.primaryColor || '#d7b35a' }}>
      <img src={cover} alt={settings.media?.cover?.alt || ''} onError={(event) => { event.currentTarget.src = '/images/gym-hero-fallback.jpg' }}/>
      <div className="website-draft-hero-copy"><span className="website-draft-preview-label">Private draft preview</span><h2>{settings.headline || profile.gymName}</h2><p>{settings.heroDescription || settings.description || 'Your published website introduction will appear here.'}</p><span>{settings.ctaText || 'Start your journey'}</span></div>
    </div>
    <div className="website-draft-preview-content">
      <section><span className="website-draft-preview-label">About</span><h3>{profile.gymName}</h3><p>{settings.aboutContent || settings.description || 'Your gym story will appear here when you add it to the draft.'}</p></section>
      {publicFacilities.length > 0 && <section><h3>Facilities</h3><div className="website-draft-preview-images">{publicFacilities.map((item) => { const image = settings.media?.facilities?.find((asset) => asset.id === item.imageId && asset.url); return <article key={item.id || item.name}>{image && <img src={image.url} alt={image.alt || item.name}/>}<strong>{item.name}</strong>{item.description && <p>{item.description}</p>}</article> })}</div></section>}
      {publicTrainers.length > 0 && <section><h3>Trainers</h3><div className="website-draft-preview-images">{publicTrainers.map((item) => { const image = settings.media?.trainers?.find((asset) => asset.id === item.imageId && asset.url); return <article key={item.id || item.name}>{image && <img src={image.url} alt={image.alt || item.name}/>}<strong>{item.name}</strong>{item.specialization && <p>{item.specialization}</p>}</article> })}</div></section>}
      {publicGallery.length > 0 && <section><h3>Gallery</h3><div className="website-draft-preview-images">{publicGallery.map((item) => <img key={item.id} src={item.url} alt={item.alt || item.caption || ''}/>)}</div></section>}
      <p className="dashboard-subtitle mb-0">This preview uses the selected gym’s saved draft. Public visitors continue to see only the published version.</p>
    </div>
  </section>
}

function GymWebsiteManager({ section = 'branding', platformAdmin = false }) {
  const { gymId } = useParams()
  const apiRoot = platformAdmin ? `/platform/control-center/websites/${encodeURIComponent(gymId || '')}` : '/gyms'
  const readPath = platformAdmin ? apiRoot : `${apiRoot}/website`
  const [profile, setProfile] = useState(fallback.profile)
  const [settings, setSettings] = useState(fallback.settings)
  const [facilities, setFacilities] = useState([])
  const [trainers, setTrainers] = useState([])
  const [gallery, setGallery] = useState([])
  const [publicPlans, setPublicPlans] = useState([])
  const [domains, setDomains] = useState([])
  const [draftStatus, setDraftStatus] = useState({ hasUnpublishedChanges: false, publishedAt: null })
  const [slug, setSlug] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState([])
  const [notice, setNotice] = useState('')
  const [customHostname, setCustomHostname] = useState('')

  const load = async () => {
    setLoading(true); setError('')
    try {
      const requests = [api.get(readPath)]
      if (platformAdmin) requests.push(api.get(`${apiRoot}/plans`))
      const [websiteResponse, plansResponse] = await Promise.all(requests)
      const { data } = websiteResponse
      const sourceProfile = data.profile || data.gym || fallback.profile
      setProfile({ ...fallback.profile, ...sourceProfile, address: { ...fallback.profile.address, ...sourceProfile.address }, openingHours: { ...emptyHours(), ...sourceProfile.openingHours } })
      setSettings({ ...fallback.settings, ...data.settings, media: { ...fallback.settings.media, ...data.settings?.media } })
      setFacilities(Array.isArray(data.facilities) ? data.facilities : [])
      setTrainers(Array.isArray(data.trainers) ? data.trainers : [])
      setGallery(Array.isArray(data.settings?.media?.gallery) ? data.settings.media.gallery : [])
      setDomains(data.domains || [])
      setDraftStatus(data.draftStatus || { hasUnpublishedChanges: false, publishedAt: null })
      setSlug(data.slug || data.gym?.slug || '')
      if (platformAdmin) setPublicPlans(plansResponse.data.plans || [])
    } catch (err) { setError(errorMessage(err)) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [readPath])

  const liveDomain = useMemo(() => domains.find((domain) => domain.isPrimary && domain.status === 'active' && domain.verifiedAt && domain.activatedAt), [domains])
  const previewUrl = !platformAdmin && liveDomain
    ? `${window.location.protocol}//${liveDomain.hostname}/`
    : import.meta.env.DEV && slug ? `${window.location.origin}/?tenant=${encodeURIComponent(slug)}` : null

  const saveProfile = async (event) => {
    event.preventDefault(); setSaving(true); setError(''); setFieldErrors([]); setNotice('')
    const body = {
      gymName: profile.gymName, email: profile.email, phone: profile.phone, whatsappNumber: profile.whatsappNumber,
      address: profile.address, establishedYear: profile.establishedYear === '' || profile.establishedYear == null || Number(profile.establishedYear) === 0 ? null : Number(profile.establishedYear),
      category: profile.category, mapLink: profile.mapLink, openingHours: profile.openingHours,
      closedDays: dayNames.filter((day) => profile.openingHours?.[day]?.closed), holidayClosure: profile.holidayClosure,
    }
    try { await api.patch(`${apiRoot}/profile`, body); setNotice('Profile saved as a draft. Publish when ready.'); await load() }
    catch (err) {
      const errors = err.response?.data?.errors || {}
      setFieldErrors(Object.entries(errors).flatMap(([field, messages]) => (Array.isArray(messages) ? messages : []).map((message) => `${field}: ${message}`)))
      setError(errorMessage(err))
    }
    finally { setSaving(false) }
  }

  const saveSettings = async (event) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('')
    const body = Object.fromEntries(['description','tagline','headline','heroDescription','aboutContent','ctaText','primaryColor','secondaryColor','accentColor','themePreference','template'].map((key) => [key, settings[key]]))
    const socialLinks = Object.fromEntries(Object.entries(settings.socialLinks || {}).filter(([, url]) => url?.trim()))
    body.socialLinks = socialLinks
    try { await api.patch(`${apiRoot}/website`, body); setNotice('Website settings saved as a draft. Publish when ready.'); await load() }
    catch (err) { setError(errorMessage(err)) }
    finally { setSaving(false) }
  }

  const saveContent = async (patch) => {
    setSaving(true); setError(''); setNotice('')
    try { await api.patch(`${apiRoot}/content`, patch); setNotice('Website content saved as a draft.'); await load() }
    catch (err) { setError(errorMessage(err)) }
    finally { setSaving(false) }
  }

  const publish = async () => {
    setSaving(true); setError(''); setNotice('')
    try { const { data } = await api.post(`${apiRoot}/publish`); setNotice(data.message || 'Website changes published.'); await load() }
    catch (err) { setError(errorMessage(err)) }
    finally { setSaving(false) }
  }

  const setPlanVisibility = async (plan, isPublic) => {
    setSaving(true); setError(''); setNotice('')
    try {
      await api.patch(`${apiRoot}/plans/${plan.id}/visibility`, { isPublic })
      setPublicPlans((current) => current.map((item) => item.id === plan.id ? { ...item, isPublic } : item))
      setNotice(`Public visibility updated for ${plan.name}.`)
    } catch (err) { setError(errorMessage(err)) }
    finally { setSaving(false) }
  }

  const addCustomDomain = async (event) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('')
    try {
      const { data } = await api.post(`${apiRoot}/domains`, { hostname: customHostname })
      setNotice(`${data.message} Add CNAME ${data.dns.name} → ${data.dns.target}.`)
      setCustomHostname('')
      await load()
    } catch (err) { setError(errorMessage(err)) }
    finally { setSaving(false) }
  }

  const verifyDomain = async (domain) => {
    setSaving(true); setError(''); setNotice('')
    try {
      const { data } = await api.post(`${apiRoot}/domains/${encodeURIComponent(domain.id)}/verify`)
      setNotice(data.live ? `${domain.hostname} passed DNS, HTTPS and gym-tenant verification.` : `${domain.hostname} remains ${data.domain.status.replaceAll('_', ' ')}: ${data.deployment.error}`)
      await load()
    } catch (err) { setError(errorMessage(err)) }
    finally { setSaving(false) }
  }

  const upload = async (kind, files) => {
    if (!files?.length) return
    setSaving(true); setError(''); setNotice(''); setUploadProgress(0)
    const body = new FormData()
    if (['logo', 'favicon'].includes(kind)) body.append(kind === 'logo' ? 'file' : 'files', files[0])
    else Array.from(files).forEach((file) => body.append('files', file))
    try {
      await api.post(kind === 'logo' ? `${apiRoot}/logo` : `${apiRoot}/media/${kind}`, body, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (event) => setUploadProgress(event.total ? Math.round(event.loaded / event.total * 100) : 0),
      })
      setNotice('Image added to your draft. Publish the website to make it public.')
      await load()
    } catch (err) { setError(errorMessage(err)) }
    finally { setSaving(false); setUploadProgress(0) }
  }

  const removeImage = async (kind, item) => {
    if (!window.confirm('Remove this image from the website draft?')) return
    setSaving(true); setError(''); setNotice('')
    try {
      await api.delete(kind === 'logo' ? `${apiRoot}/logo` : `${apiRoot}/media/${imageKinds[kind] || kind}/${item.id}`)
      setNotice('Image removed from the draft. Publish to update the public website.')
      await load()
    } catch (err) { setError(errorMessage(err)) }
    finally { setSaving(false) }
  }

  const updateHours = (day, field, value) => setProfile((current) => ({ ...current, openingHours: { ...current.openingHours, [day]: { ...current.openingHours[day], [field]: value } } }))
  const changeRecord = (setter, index, key, value) => setter((current) => current.map((item, i) => i === index ? { ...item, [key]: value } : item))
  const title = ({ profile: 'Gym profile', branding: 'Website & branding', facilities: 'Facilities', trainers: 'Trainers', gallery: 'Gallery', preview: 'Website preview' })[section] || 'Website & branding'

  if (loading) return <div className="dashboard-page"><div className="dashboard-empty">Loading gym website settings…</div></div>

  return <div className={`dashboard-page website-studio${platformAdmin ? ' platform-website-studio' : ''}`}>
    <header className="dashboard-heading"><div><p className="dashboard-eyebrow">{platformAdmin ? 'FITNESS SPHERE ADMIN WEBSITE STUDIO' : 'GYM PROFILE & PUBLIC WEBSITE'}</p><h1>{title}</h1><p className="dashboard-subtitle">{platformAdmin ? `Central website management for ${profile.gymName}. Drafts stay private until Fitness Sphere Admin publishes.` : 'Edit your gym’s public information. Saved drafts stay private until you publish.'}</p>{platformAdmin && <Link to="/platform-admin/websites" className="text-decoration-none">← All gym websites</Link>}</div><div className="d-flex flex-wrap gap-2"><button type="button" className="add-member-cancel" onClick={load} disabled={saving}>Refresh</button>{previewUrl && <a className="add-member-cancel text-decoration-none" href={previewUrl} target="_blank" rel="noreferrer"><ExternalLink size={15}/> Preview website</a>}{platformAdmin && <Link className="add-member-cancel text-decoration-none" to={`/platform-admin/websites/${gymId}/preview`}>Preview draft</Link>}<button type="button" className="members-add-button" onClick={publish} disabled={saving || !draftStatus.hasUnpublishedChanges}><Send size={15}/> {saving ? 'Please wait…' : 'Publish changes'}</button></div></header>
    <div className="dashboard-panel p-3 mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2"><div><strong>{draftStatus.hasUnpublishedChanges ? 'Draft changes saved' : 'No unpublished changes'}</strong><p className="dashboard-subtitle mb-0">{draftStatus.publishedAt ? `Last published ${new Date(draftStatus.publishedAt).toLocaleString()}` : 'Your current website values are published.'}</p></div><span className={`badge ${draftStatus.hasUnpublishedChanges ? 'text-bg-warning' : 'text-bg-success'}`}>{draftStatus.hasUnpublishedChanges ? 'DRAFT' : 'PUBLISHED'}</span></div>
    {platformAdmin && <section className="dashboard-panel p-4 mb-3"><h2 className="h5">Public membership plans</h2><p className="dashboard-subtitle">Plan details remain in the gym’s operations catalog. Control only whether an active plan appears on its public website.</p>{!publicPlans.length ? <p className="dashboard-empty">This gym has no membership plans yet.</p> : publicPlans.map((plan) => <label key={plan.id} className="d-flex justify-content-between align-items-center border-bottom py-2 gap-3"><span><strong>{plan.name}</strong><small className="d-block text-secondary">{plan.status} · {plan.isPublic ? 'Public' : 'Hidden'}</small></span><input type="checkbox" aria-label={`Show ${plan.name} on public website`} disabled={saving || plan.status !== 'active'} checked={Boolean(plan.isPublic)} onChange={(event) => setPlanVisibility(plan, event.target.checked)}/></label>)}</section>}
    {platformAdmin && <section className="dashboard-panel p-4 mb-3"><h2 className="h5">Domains and verification</h2><p className="dashboard-subtitle">A domain becomes active only after public DNS, HTTPS and this gym’s published content verify successfully. Custom domains also require an active Cloudflare hostname and certificate.</p>{domains.map((domain) => <article key={domain.id} className="border-bottom py-3 d-flex flex-wrap align-items-center justify-content-between gap-3"><div><strong>{domain.hostname}</strong><small className="d-block text-secondary">{domain.isPrimary ? 'Platform subdomain' : 'Custom domain'} · {domain.status.replaceAll('_', ' ')}</small><small className="d-block text-secondary">DNS {domain.dnsVerifiedAt ? 'verified' : 'pending'} · HTTPS {domain.httpsVerifiedAt ? 'verified' : 'pending'}{domain.verificationError ? ` · ${domain.verificationError}` : ''}</small></div><button type="button" className="add-member-cancel" disabled={saving} onClick={() => verifyDomain(domain)}>Verify DNS, SSL & tenant</button></article>)}<form className="d-flex flex-wrap align-items-end gap-2 mt-3" onSubmit={addCustomDomain}><label className="form-label mb-0 flex-grow-1">Custom hostname<input className="form-control" type="text" autoComplete="off" required maxLength="253" placeholder="www.example.com" value={customHostname} onChange={(event) => setCustomHostname(event.target.value)}/></label><button className="members-add-button" disabled={saving || !customHostname.trim()}>Register custom domain</button></form><small className="d-block text-secondary mt-2">Registration requires Cloudflare for SaaS setup. The API returns the exact CNAME target to configure in the customer’s DNS.</small></section>}
    {error && <div className="dashboard-alert" role="alert">{error}{fieldErrors.length > 0 && <ul className="mb-0 mt-2">{fieldErrors.map((message, index) => <li key={`${message}-${index}`}>{message}</li>)}</ul>}</div>}{notice && <div className="plans-notice" role="status">{notice}</div>}{uploadProgress > 0 && <p role="status">Uploading image: {uploadProgress}%</p>}
    {platformAdmin && <form className="dashboard-panel p-3 mb-3 d-flex flex-wrap align-items-end gap-3" onSubmit={saveSettings}><label className="form-label mb-0">Website template<select className="form-select" value={settings.template || 'classic'} onChange={(event) => setSettings({ ...settings, template: event.target.value })}><option value="classic">Classic</option><option value="editorial">Editorial</option><option value="performance">Performance</option></select></label><button className="members-add-button" disabled={saving}><Save size={15}/> Save template</button></form>}

    {section === 'profile' && <form className="dashboard-panel p-4 d-grid gap-3" onSubmit={saveProfile}>
      <div className="row g-3"><div className="col-md-6"><label className="form-label">Gym name<input className="form-control" required minLength="2" maxLength="120" value={profile.gymName} onChange={(e) => setProfile({ ...profile, gymName: e.target.value })}/></label></div><div className="col-md-6"><label className="form-label">Gym category/type<input className="form-control" maxLength="80" value={profile.category} onChange={(e) => setProfile({ ...profile, category: e.target.value })}/></label></div><div className="col-md-4"><label className="form-label">Contact email<input className="form-control" type="email" maxLength="150" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })}/></label></div><div className="col-md-4"><label className="form-label">Contact phone<input className="form-control" maxLength="30" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })}/></label></div><div className="col-md-4"><label className="form-label">WhatsApp number<input className="form-control" maxLength="30" value={profile.whatsappNumber} onChange={(e) => setProfile({ ...profile, whatsappNumber: e.target.value })}/></label></div><div className="col-md-4"><label className="form-label">Established year<input className="form-control" type="number" min="1800" max={new Date().getFullYear()} value={profile.establishedYear || ''} onChange={(e) => setProfile({ ...profile, establishedYear: e.target.value })}/></label></div><div className="col-md-8"><label className="form-label">Google Maps link<input className="form-control" type="url" placeholder="https://maps.google.com/..." value={profile.mapLink} onChange={(e) => setProfile({ ...profile, mapLink: e.target.value })}/></label></div></div>
      <h3 className="h5 mt-2">Address</h3><div className="row g-3">{[['Street','street'],['Address line 1','line1'],['Address line 2','line2'],['City','city'],['State','state'],['Postal code','postalCode'],['Country','country']].map(([label,key])=><div className="col-md-6" key={key}><label className="form-label">{label}<input className="form-control" maxLength="160" value={profile.address?.[key] || ''} onChange={(e) => setProfile({ ...profile, address: { ...profile.address, [key]: e.target.value } })}/></label></div>)}</div>
      <h3 className="h5 mt-2">Weekly hours</h3><div className="table-responsive"><table className="table align-middle"><thead><tr><th>Day</th><th>Opening</th><th>Closing</th><th>Closed</th></tr></thead><tbody>{dayNames.map((day) => <tr key={day}><th>{dayLabel(day)}</th><td><input aria-label={`${dayLabel(day)} opening time`} className="form-control" type="time" disabled={profile.openingHours?.[day]?.closed} value={profile.openingHours?.[day]?.open || ''} onChange={(e) => updateHours(day, 'open', e.target.value)}/></td><td><input aria-label={`${dayLabel(day)} closing time`} className="form-control" type="time" disabled={profile.openingHours?.[day]?.closed} value={profile.openingHours?.[day]?.close || ''} onChange={(e) => updateHours(day, 'close', e.target.value)}/></td><td><input aria-label={`${dayLabel(day)} closed`} type="checkbox" checked={Boolean(profile.openingHours?.[day]?.closed)} onChange={(e) => updateHours(day, 'closed', e.target.checked)}/></td></tr>)}</tbody></table></div><label className="form-label">Holiday or temporary closure notes<textarea className="form-control" rows="2" maxLength="1000" value={profile.holidayClosure || ''} onChange={(e) => setProfile({ ...profile, holidayClosure: e.target.value })}/></label><button className="members-add-button" disabled={saving}><Save size={15}/> Save profile draft</button>
    </form>}

    {section === 'branding' && <>
      <div className="dashboard-panel p-4 mb-3"><h2 className="h5">Logo, favicon and hero image</h2><p className="dashboard-subtitle">JPEG, PNG or WebP images are validated and stored privately in this gym’s R2 folder. Public URLs are short-lived signed links.</p><div className="d-flex flex-wrap gap-4 align-items-start">{[['logo','Logo',settings.media?.logo],['favicon','Favicon',settings.media?.favicon],['cover','Hero / cover',settings.media?.cover]].map(([kind,label,item])=><div key={kind} className="d-flex flex-column gap-2"><strong>{label}</strong>{item?.url ? <img src={item.url} alt={item.alt || label} style={{width:kind==='favicon'?64:220,height:kind==='favicon'?64:130,objectFit:'contain',borderRadius:12}}/> : <div className="dashboard-empty">No {label.toLowerCase()} uploaded</div>}<div className="d-flex gap-2"><label className="members-add-button" style={{cursor:'pointer'}}><ImageUp size={15}/> Upload<input hidden type="file" accept="image/jpeg,image/png,image/webp" disabled={saving} onChange={(e) => { upload(kind, e.target.files); e.target.value = '' }}/></label>{item && <button className="add-member-cancel" disabled={saving} onClick={() => removeImage(kind, item)}><Trash2 size={14}/> Remove</button>}</div></div>)}</div></div>
      <form className="dashboard-panel p-4 d-grid gap-3" onSubmit={saveSettings}><div className="row g-3">{[['Website tagline','tagline',180],['Homepage headline','headline',180],['Call-to-action text','ctaText',60]].map(([label,key,max])=><div className="col-md-4" key={key}><label className="form-label">{label}<input className="form-control" maxLength={max} value={settings[key] || ''} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })}/></label></div>)}<div className="col-md-6"><label className="form-label">Homepage description<textarea className="form-control" rows="3" maxLength="1000" value={settings.heroDescription || ''} onChange={(e) => setSettings({ ...settings, heroDescription: e.target.value })}/></label></div><div className="col-md-6"><label className="form-label">About section<textarea className="form-control" rows="3" maxLength="5000" value={settings.aboutContent || ''} onChange={(e) => setSettings({ ...settings, aboutContent: e.target.value })}/></label></div><div className="col-12"><label className="form-label">Short description<textarea className="form-control" rows="2" maxLength="2000" value={settings.description || ''} onChange={(e) => setSettings({ ...settings, description: e.target.value })}/></label></div>{[['Primary color','primaryColor'],['Secondary color','secondaryColor'],['Accent color','accentColor']].map(([label,key])=><div className="col-md-4" key={key}><label className="form-label">{label}<input className="form-control form-control-color d-block" type="color" value={settings[key]} onChange={(e) => setSettings({ ...settings, [key]: e.target.value })}/></label></div>)}<div className="col-md-4"><label className="form-label">Website theme<select className="form-select" value={settings.themePreference} onChange={(e) => setSettings({ ...settings, themePreference: e.target.value })}><option value="dark">Dark</option><option value="light">Light</option></select></label></div></div><h3 className="h5">Social links</h3><div className="row g-3">{['instagram','facebook','youtube','tiktok','website'].map((key) => <div className="col-md-6" key={key}><label className="form-label text-capitalize">{key}<input className="form-control" type="url" placeholder="https://" value={settings.socialLinks?.[key] || ''} onChange={(e) => setSettings({ ...settings, socialLinks: { ...settings.socialLinks, [key]: e.target.value } })}/></label></div>)}</div><button className="members-add-button" disabled={saving}><Save size={15}/> Save branding draft</button></form>
    </>}

    {section === 'facilities' && <section className="dashboard-panel p-4"><div className="d-flex justify-content-between align-items-center"><div><h2 className="h5">Public facilities</h2><p className="dashboard-subtitle">Add, edit, reorder, hide or remove facility details.</p></div><button className="members-add-button" type="button" onClick={() => setFacilities((items) => [...items, { name: '', description: '', imageId: null, displayOrder: items.length, isActive: true }])}><Plus size={15}/> Add facility</button></div>{facilities.length === 0 ? <div className="dashboard-empty">No facilities yet. Add your first facility.</div> : facilities.map((item,index) => <article className="dashboard-panel p-3 mt-3" key={item.id || index}><div className="row g-3"><div className="col-md-4"><label className="form-label">Facility name<input className="form-control" maxLength="100" value={item.name} onChange={(e) => changeRecord(setFacilities,index,'name',e.target.value)}/></label></div><div className="col-md-5"><label className="form-label">Description<textarea className="form-control" rows="2" maxLength="1000" value={item.description || ''} onChange={(e) => changeRecord(setFacilities,index,'description',e.target.value)}/></label></div><div className="col-md-3"><label className="form-label">Display order<input className="form-control" type="number" min="0" max="999" value={item.displayOrder ?? index} onChange={(e) => changeRecord(setFacilities,index,'displayOrder',Number(e.target.value))}/></label></div><div className="col-md-6"><label className="form-label">Optional image<select className="form-select" value={item.imageId || ''} onChange={(e) => changeRecord(setFacilities,index,'imageId',e.target.value || null)}><option value="">No image</option>{settings.media?.facilities?.map((image) => <option key={image.id} value={image.id}>{image.alt || image.id}</option>)}</select></label></div><div className="col-md-3 form-check mt-4"><input className="form-check-input" id={`facility-active-${index}`} type="checkbox" checked={item.isActive !== false} onChange={(e) => changeRecord(setFacilities,index,'isActive',e.target.checked)}/><label className="form-check-label" htmlFor={`facility-active-${index}`}>Visible publicly</label></div><div className="col-md-3 text-end"><button className="add-member-cancel" type="button" onClick={() => setFacilities((items) => items.filter((_,i) => i !== index))}><Trash2 size={14}/> Remove</button></div></div></article>)}<div className="mt-3"><label className="members-add-button" style={{cursor:'pointer'}}><ImageUp size={15}/> Upload facility image<input hidden type="file" accept="image/jpeg,image/png,image/webp" disabled={saving} onChange={(e) => { upload('facility',e.target.files);e.target.value = '' }}/></label><button className="members-add-button ms-2" type="button" disabled={saving} onClick={() => saveContent({ facilities })}><Save size={15}/> Save facilities draft</button></div></section>}

    {section === 'trainers' && <section className="dashboard-panel p-4"><div className="d-flex justify-content-between align-items-center"><div><h2 className="h5">Trainer profiles</h2><p className="dashboard-subtitle">Manage public trainer details and optionally show their contact information.</p></div><button className="members-add-button" type="button" onClick={() => setTrainers((items) => [...items, { name: '', specialization: '', experience: '', biography: '', contact: '', showContact: false, imageId: null, displayOrder: items.length, isActive: true }])}><Plus size={15}/> Add trainer</button></div>{trainers.length === 0 ? <div className="dashboard-empty">No trainer profiles yet. Add your first trainer.</div> : trainers.map((item,index) => <article className="dashboard-panel p-3 mt-3" key={item.id || index}><div className="row g-3">{[['Trainer name','name',120],['Specialization','specialization',120],['Experience','experience',80],['Public contact','contact',150]].map(([label,key,max])=><div className="col-md-3" key={key}><label className="form-label">{label}<input className="form-control" maxLength={max} value={item[key] || ''} onChange={(e) => changeRecord(setTrainers,index,key,e.target.value)}/></label></div>)}<div className="col-md-8"><label className="form-label">Biography<textarea className="form-control" rows="2" maxLength="1000" value={item.biography || ''} onChange={(e) => changeRecord(setTrainers,index,'biography',e.target.value)}/></label></div><div className="col-md-4"><label className="form-label">Profile image<select className="form-select" value={item.imageId || ''} onChange={(e) => changeRecord(setTrainers,index,'imageId',e.target.value || null)}><option value="">No image</option>{settings.media?.trainers?.map((image) => <option key={image.id} value={image.id}>{image.alt || image.id}</option>)}</select></label></div><div className="col-md-3"><label className="form-label">Display order<input className="form-control" type="number" min="0" max="999" value={item.displayOrder ?? index} onChange={(e) => changeRecord(setTrainers,index,'displayOrder',Number(e.target.value))}/></label></div><div className="col-md-3 form-check mt-4"><input className="form-check-input" id={`trainer-contact-${index}`} type="checkbox" checked={Boolean(item.showContact)} onChange={(e) => changeRecord(setTrainers,index,'showContact',e.target.checked)}/><label className="form-check-label" htmlFor={`trainer-contact-${index}`}>Show contact</label></div><div className="col-md-3 form-check mt-4"><input className="form-check-input" id={`trainer-active-${index}`} type="checkbox" checked={item.isActive !== false} onChange={(e) => changeRecord(setTrainers,index,'isActive',e.target.checked)}/><label className="form-check-label" htmlFor={`trainer-active-${index}`}>Visible publicly</label></div><div className="col-md-3 text-end"><button className="add-member-cancel" type="button" onClick={() => setTrainers((items) => items.filter((_,i) => i !== index))}><Trash2 size={14}/> Remove</button></div></div></article>)}<div className="mt-3"><label className="members-add-button" style={{cursor:'pointer'}}><ImageUp size={15}/> Upload trainer image<input hidden type="file" accept="image/jpeg,image/png,image/webp" disabled={saving} onChange={(e) => { upload('trainer',e.target.files);e.target.value = '' }}/></label><button className="members-add-button ms-2" type="button" disabled={saving} onClick={() => saveContent({ trainers })}><Save size={15}/> Save trainers draft</button></div></section>}

    {section === 'gallery' && <section className="dashboard-panel p-4"><div className="d-flex justify-content-between align-items-center"><div><h2 className="h5">Website gallery</h2><p className="dashboard-subtitle">Upload images, edit captions, reorder or hide images before publishing.</p></div><label className="members-add-button" style={{cursor:'pointer'}}><ImageUp size={15}/> Upload images<input hidden type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={saving} onChange={(e) => { upload('gallery',e.target.files);e.target.value = '' }}/></label></div>{gallery.length === 0 ? <div className="dashboard-empty">No gallery images yet.</div> : gallery.map((item,index) => <article key={item.id} className="dashboard-panel p-3 mt-3"><div className="row g-3 align-items-center"><div className="col-md-3">{item.url && <img src={item.url} alt={item.alt || item.caption || 'Gym gallery'} style={{width:'100%',maxHeight:180,objectFit:'cover',borderRadius:10}}/>}</div><div className="col-md-3"><label className="form-label">Caption<input className="form-control" maxLength="200" value={item.caption || ''} onChange={(e) => changeRecord(setGallery,index,'caption',e.target.value)}/></label></div><div className="col-md-3"><label className="form-label">Alt text<input className="form-control" maxLength="160" value={item.alt || ''} onChange={(e) => changeRecord(setGallery,index,'alt',e.target.value)}/></label></div><div className="col-md-1"><label className="form-label">Order<input className="form-control" type="number" min="0" max="999" value={item.displayOrder ?? index} onChange={(e) => changeRecord(setGallery,index,'displayOrder',Number(e.target.value))}/></label></div><div className="col-md-2"><div className="form-check"><input className="form-check-input" id={`gallery-active-${index}`} type="checkbox" checked={item.isActive !== false} onChange={(e) => changeRecord(setGallery,index,'isActive',e.target.checked)}/><label className="form-check-label" htmlFor={`gallery-active-${index}`}>Show image</label></div><button className="add-member-cancel mt-2" disabled={saving} onClick={() => removeImage('gallery',item)}><Trash2 size={14}/> Remove</button></div></div></article>)}{gallery.length > 0 && <button className="members-add-button mt-3" type="button" disabled={saving} onClick={() => saveContent({ gallery: gallery.map(({ id, caption, alt, displayOrder, isActive }) => ({ id, caption, alt, displayOrder: Number(displayOrder) || 0, isActive: isActive !== false })) })}><Save size={15}/> Save gallery draft</button>}</section>}

    {section === 'preview' && (platformAdmin ? <DraftWebsitePreview profile={profile} settings={settings} facilities={facilities} trainers={trainers} gallery={gallery}/> : <section className="dashboard-panel p-4"><h2 className="h5">Preview your public website</h2>{liveDomain ? <><p>Your primary domain is verified and active.</p><a className="members-add-button text-decoration-none" href={previewUrl} target="_blank" rel="noreferrer"><ExternalLink size={15}/> Open public website</a></> : import.meta.env.DEV && previewUrl ? <><p>The reserved domain is not live. This local preview selects your gym through a development-only tenant header; it shows the published website.</p><a className="members-add-button text-decoration-none" href={previewUrl} target="_blank" rel="noreferrer"><ExternalLink size={15}/> Open local gym preview</a></> : <p className="dashboard-empty">No verified active domain is available. Local tenant preview is enabled only during development.</p>}<p className="dashboard-subtitle mt-3">Unpublished edits are not visible to public visitors. Publish your saved draft before checking it here.</p></section>)}
  </div>
}

export default GymWebsiteManager
