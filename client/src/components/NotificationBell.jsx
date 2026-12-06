import { useCallback, useEffect, useState } from 'react'
import { Bell, Check, Settings2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import api from '../services/api'

const endpoint = (platform) => platform ? '/platform/auth/notifications' : '/auth/notifications'
const date = (value) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

export default function NotificationBell({ platform = false, preferencesHref }) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState([])
  const [unread, setUnread] = useState(0)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const { data } = await api.get(endpoint(platform), { params: { limit: 8 } })
      setItems(data.notifications || []); setUnread(data.unreadCount || 0); setError('')
    } catch { setError('Notifications are temporarily unavailable.') }
  }, [platform])
  useEffect(() => { load(); const timer = window.setInterval(load, 60000); return () => window.clearInterval(timer) }, [load])
  const markAll = async () => { await api.patch(`${endpoint(platform)}/read-all`); await load() }
  const markOne = async (item) => { if (!item.readAt) { await api.patch(`${endpoint(platform)}/${item.id}/read`); await load() } }
  return <div className="notification-bell-wrap">
    <button type="button" className="notification-bell-button" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open} onClick={() => { setOpen((value) => !value); if (!open) load() }}><Bell size={18}/>{unread > 0 && <span className="notification-badge">{unread > 99 ? '99+' : unread}</span>}</button>
    {open && <section className="notification-popover" aria-label="Notifications"><header><strong>Notifications</strong><div>{unread > 0 && <button type="button" onClick={markAll}><Check size={14}/> Mark all read</button>}<button type="button" aria-label="Close notifications" onClick={() => setOpen(false)}>×</button></div></header>
      {error ? <p className="notification-empty">{error}</p> : !items.length ? <p className="notification-empty">You’re all caught up.</p> : <ul>{items.map((item) => <li key={item.id} className={item.readAt ? '' : 'unread'}><Link to={item.href || (platform ? '/platform-admin' : '/admin')} onClick={() => { markOne(item); setOpen(false) }}><span className="notification-category">{item.category}</span><strong>{item.title}</strong><span>{item.preview}</span><time>{date(item.createdAt)}</time></Link></li>)}</ul>}
      {preferencesHref && <footer><Link to={preferencesHref}><Settings2 size={14}/> Notification preferences</Link></footer>}
    </section>}
  </div>
}
