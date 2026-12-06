import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../services/api'

const categories = ['system', 'membership', 'payment', 'enquiry', 'billing', 'invitation']
export default function NotificationPreferences({ platform = false }) {
  const navigate = useNavigate()
  const endpoint = platform ? '/platform/auth/notification-preferences' : '/auth/notification-preferences'
  const [prefs, setPrefs] = useState({ emailEnabled: true, disabledCategories: [] })
  const [busy, setBusy] = useState(true); const [saving, setSaving] = useState(false); const [message, setMessage] = useState('')
  useEffect(() => { api.get(endpoint).then(({ data }) => setPrefs(data.preferences)).catch((error) => { if (error.response?.status === 401) navigate(platform ? '/platform-admin/login' : '/login', { replace: true }); else setMessage('Unable to load notification preferences.') }).finally(() => setBusy(false)) }, [endpoint, navigate, platform])
  const save = async () => { setSaving(true); setMessage(''); try { const { data } = await api.put(endpoint, prefs); setPrefs(data.preferences); setMessage('Preferences saved.') } catch (error) { setMessage(error.response?.data?.message || 'Unable to save preferences.') } finally { setSaving(false) } }
  const toggle = (category) => setPrefs((current) => ({ ...current, disabledCategories: current.disabledCategories.includes(category) ? current.disabledCategories.filter((value) => value !== category) : [...current.disabledCategories, category] }))
  return <main className="pc-page"><header className="pc-heading"><div><p className="pc-kicker">ACCOUNT SETTINGS</p><h1>Notification preferences</h1><p>Choose which in-app updates and email notices you want to receive.</p></div></header><section className="pc-panel notification-preferences">{busy ? <p>Loading preferences…</p> : <><label><input type="checkbox" checked={prefs.emailEnabled} onChange={(event) => setPrefs({ ...prefs, emailEnabled: event.target.checked })}/> Email notifications enabled</label><div className="notification-category-options">{categories.map((category) => <label key={category}><input type="checkbox" checked={!prefs.disabledCategories.includes(category)} onChange={() => toggle(category)}/>{category[0].toUpperCase() + category.slice(1)} notifications</label>)}</div><button className="pc-button" type="button" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save preferences'}</button>{message && <p role="status">{message}</p>}</>}</section></main>
}
