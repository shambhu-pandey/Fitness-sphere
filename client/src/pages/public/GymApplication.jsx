import { useEffect, useState } from 'react'
import { Building2, CheckCircle2 } from 'lucide-react'
import api from '../../services/api'

const initial = {
  gymName: '', legalName: '', description: '', email: '', phone: '',
  ownerName: '', ownerEmail: '', ownerPhone: '',
  address: { street: '', city: '', state: '', postalCode: '', country: 'India' },
  facilitiesText: '', trainersText: '', openingHours: '', instagram: '', facebook: '', websiteUrl: '',
  plansText: '', primaryColor: '#e2b95f', secondaryColor: '#151719',
}

export default function GymApplication() {
  useEffect(() => { document.title = 'Apply to Fitness Sphere | Gym Partner Application' }, [])
  const [form, setForm] = useState(initial)
  const [state, setState] = useState({ busy: false, error: '', submitted: false })
  const [mediaFiles, setMediaFiles] = useState({ logo: null, cover: null, gallery: [] })
  const [pendingUpload, setPendingUpload] = useState(null)
  const [uploadedFiles, setUploadedFiles] = useState([])
  const [uploadProgress, setUploadProgress] = useState(0)
  const update = (event) => setForm((value) => ({ ...value, [event.target.name]: event.target.value }))
  const updateAddress = (event) => setForm((value) => ({ ...value, address: { ...value.address, [event.target.name]: event.target.value } }))
  const uploadApplicationImages = async (application, files) => {
    const items = [files.logo && { kind: 'logo', file: files.logo }, files.cover && { kind: 'cover', file: files.cover }, ...files.gallery.map((file) => ({ kind: 'gallery', file }))].filter(Boolean)
    const pendingItems = items.filter(({ file }) => !uploadedFiles.includes(`${file.name}:${file.size}:${file.lastModified}`))
    for (let index = 0; index < pendingItems.length; index += 1) {
      const { kind, file } = pendingItems[index]
      const data = new FormData()
      data.append('file', file)
      data.append('alt', `${form.gymName} ${kind}`)
      await api.post(`/gym-applications/${application.id}/media/${kind}`, data, {
        headers: { 'Content-Type': 'multipart/form-data', 'X-Application-Upload-Token': application.mediaUploadToken },
        onUploadProgress: (event) => setUploadProgress(Math.round(((index + (event.total ? event.loaded / event.total : 0)) / pendingItems.length) * 100)),
      })
      setUploadedFiles((current) => [...current, `${file.name}:${file.size}:${file.lastModified}`])
    }
    if (items.length) setUploadProgress(100)
  }

  const submit = async (event) => {
    event.preventDefault()
    setState({ busy: true, error: '', submitted: false })
    let applicationSubmitted = Boolean(pendingUpload)
    try {
      let application = pendingUpload
      if (!application) {
      const websiteDetails = {
        facilities: form.facilitiesText.split(',').map((item) => item.trim()).filter(Boolean),
        trainers: form.trainersText.split(',').map((item) => item.trim()).filter(Boolean),
        openingHours: form.openingHours,
        socialLinks: Object.fromEntries(Object.entries({ instagram: form.instagram, facebook: form.facebook, website: form.websiteUrl }).filter(([, value]) => value.trim())),
        membershipPlans: form.plansText.split('\n').map((line) => line.split('|').map((item) => item.trim())).filter(([name, price, duration]) => name && price && duration).map(([name, price, duration]) => ({ name, price: Number(price), duration })),
        brandColors: { primary: form.primaryColor, secondary: form.secondaryColor },
      }
      const response = await api.post('/gym-applications', {
        gymName: form.gymName, legalName: form.legalName, description: form.description,
        email: form.email, phone: form.phone, ownerName: form.ownerName,
        ownerEmail: form.ownerEmail, ownerPhone: form.ownerPhone, address: form.address, websiteDetails,
      })
        application = { id: response.data.application.id, mediaUploadToken: response.data.mediaUploadToken }
        applicationSubmitted = true
        setPendingUpload(application)
      }
      await uploadApplicationImages(application, mediaFiles)
      setState({ busy: false, error: '', submitted: true })
      setForm(initial)
      setMediaFiles({ logo: null, cover: null, gallery: [] })
      setPendingUpload(null)
      setUploadedFiles([])
      setUploadProgress(0)
    } catch (error) {
      const validationErrors = error.response?.data?.errors ? Object.values(error.response.data.errors).flat().filter(Boolean).join(' ') : ''
      const message = applicationSubmitted
        ? 'Your application is saved, but some images did not upload. Retry the image upload; do not submit the application again.'
        : [error.response?.data?.message || 'Unable to submit your application. Please try again.', validationErrors].filter(Boolean).join(' ')
      setState({ busy: false, error: message, submitted: false })
    }
  }

  return <main className="application-page">
    <header className="platform-admin-topbar"><div className="platform-admin-brand"><span><Building2 size={19} /></span><div><strong>Fitness <em>Sphere</em></strong><small>GYM PARTNER APPLICATION</small></div></div><a href="/">Back to Fitness Sphere</a></header>
    <section className="application-card">
      <p className="dashboard-eyebrow">JOIN FITNESS SPHERE</p><h1>Bring your gym online.</h1>
      <p className="application-intro">Share your gym and owner details. Our team reviews every application before creating a gym workspace.</p>
      {state.submitted && <div className="application-success"><CheckCircle2 size={19} /> Application received. The Fitness Sphere team will review your details.</div>}
      {state.error && <div className="dashboard-alert" role="alert">{state.error}</div>}
      <form onSubmit={submit} className="application-form">
        <h2>Gym information</h2>
        <label>Gym name<input name="gymName" required maxLength="120" value={form.gymName} onChange={update} /></label>
        <label>Legal business name<input name="legalName" maxLength="160" value={form.legalName} onChange={update} /></label>
        <label className="application-wide">Description<textarea name="description" rows="3" maxLength="2000" value={form.description} onChange={update} /></label>
        <h2>Brand images</h2>
        <p className="application-wide application-footnote">JPEG, PNG or WebP, up to 5 MB each. Images stay private while your application is reviewed.</p>
        <label>Gym logo<input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(pendingUpload) || state.busy} onChange={(event) => setMediaFiles((value) => ({ ...value, logo: event.target.files?.[0] || null }))} /></label>
        <label>Website cover<input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(pendingUpload) || state.busy} onChange={(event) => setMediaFiles((value) => ({ ...value, cover: event.target.files?.[0] || null }))} /></label>
        <label className="application-wide">Gallery images (up to 12)<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={Boolean(pendingUpload) || state.busy} onChange={(event) => setMediaFiles((value) => ({ ...value, gallery: Array.from(event.target.files || []).slice(0, 12) }))} /></label>
        <label>Gym email<input type="email" name="email" required value={form.email} onChange={update} /></label>
        <label>Gym phone<input name="phone" required value={form.phone} onChange={update} /></label>
        <h2>Website and gym details</h2>
        <label className="application-wide">Facilities, separated by commas<input name="facilitiesText" placeholder="Strength training, Cardio, Locker rooms" value={form.facilitiesText} onChange={update} /></label>
        <label className="application-wide">Trainer names, separated by commas<input name="trainersText" value={form.trainersText} onChange={update} /></label>
        <label>Opening hours<input name="openingHours" placeholder="Mon–Sat, 6 AM–10 PM" value={form.openingHours} onChange={update} /></label>
        <label>Website URL<input name="websiteUrl" type="url" value={form.websiteUrl} onChange={update} /></label>
        <label>Instagram URL<input name="instagram" type="url" value={form.instagram} onChange={update} /></label>
        <label>Facebook URL<input name="facebook" type="url" value={form.facebook} onChange={update} /></label>
        <label className="application-wide">Proposed plans (one per line: Name | price | duration)<textarea name="plansText" rows="3" placeholder={'Monthly | 1500 | 1 month\nAnnual | 12000 | 12 months'} value={form.plansText} onChange={update} /></label>
        <label>Primary brand color<input name="primaryColor" type="color" value={form.primaryColor} onChange={update} /></label>
        <label>Secondary brand color<input name="secondaryColor" type="color" value={form.secondaryColor} onChange={update} /></label>
        <h2>Owner contact</h2>
        <label>Owner name<input name="ownerName" required value={form.ownerName} onChange={update} /></label>
        <label>Owner email<input type="email" name="ownerEmail" required value={form.ownerEmail} onChange={update} /></label>
        <label>Owner phone<input name="ownerPhone" required value={form.ownerPhone} onChange={update} /></label>
        <h2>Gym address</h2>
        <label className="application-wide">Street address<input name="street" value={form.address.street} onChange={updateAddress} /></label>
        <label>City<input name="city" required value={form.address.city} onChange={updateAddress} /></label>
        <label>State<input name="state" required value={form.address.state} onChange={updateAddress} /></label>
        <label>PIN code<input name="postalCode" value={form.address.postalCode} onChange={updateAddress} /></label>
        <label>Country<input name="country" required value={form.address.country} onChange={updateAddress} /></label>
        {state.busy && uploadProgress > 0 && <div className="application-wide" role="status">Uploading images: {uploadProgress}%</div>}
        <button className="application-submit" disabled={state.busy}>{state.busy ? 'Submitting…' : pendingUpload ? 'Retry image uploads' : 'Submit application'}</button>
      </form>
      <small className="application-footnote">Submitting an application does not create an active gym account. Activation follows platform review and provisioning.</small>
    </section>
  </main>
}
