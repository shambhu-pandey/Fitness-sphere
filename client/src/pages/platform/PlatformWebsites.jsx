import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ExternalLink, RefreshCw, Search } from 'lucide-react'
import api from '../../services/api'

const labels = {
  website_not_created: 'Website not created', draft: 'Draft', ready_for_review: 'Ready for review',
  published: 'Published', deployment_pending: 'Deployment pending', deployment_failed: 'Deployment failed', suspended: 'Suspended', live: 'Live',
}
const notice = (e) => e.response?.data?.message || 'Unable to load gym websites.'

export default function PlatformWebsites() {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 })
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState('')
  const [deploymentErrors, setDeploymentErrors] = useState({})
  const [deploymentChecks, setDeploymentChecks] = useState({})
  const [error, setError] = useState('')
  const load = async (nextPage = page, searchTerm = search) => {
    setLoading(true); setError('')
    try {
      const { data } = await api.get('/platform/control-center/websites', { params: { page: nextPage, limit: 50, search: searchTerm } })
      setRows(data.websites || []); setPagination(data.pagination || { page: nextPage, pages: 1, total: (data.websites || []).length })
    }
    catch (e) { if (e.response?.status === 401) navigate('/platform-admin/login', { replace: true }); else setError(notice(e)) }
    finally { setLoading(false) }
  }
  useEffect(() => { const timer = setTimeout(() => load(page, search), search ? 250 : 0); return () => clearTimeout(timer) }, [page, search])
  const verify = async (gymId) => {
    setChecking(gymId); setDeploymentErrors((current) => ({ ...current, [gymId]: '' }))
    try {
      const { data } = await api.get(`/platform/control-center/websites/${gymId}/deployment-status`)
      setRows((current) => current.map((row) => row.id === gymId ? { ...row, websiteStatus: data.status, domain: data.domain || row.domain } : row))
      if (data.deployment) setDeploymentChecks((current) => ({ ...current, [gymId]: data.deployment }))
      if (data.error) setDeploymentErrors((current) => ({ ...current, [gymId]: data.error }))
    } catch (e) { setDeploymentErrors((current) => ({ ...current, [gymId]: notice(e) })) }
    finally { setChecking('') }
  }
  const shown = rows
  return <main className="pc-page">
    <header className="pc-heading"><div><p className="pc-kicker">CENTRAL WEBSITE MANAGEMENT</p><h1>Gym websites</h1><p>Fitness Sphere creates and maintains each gym’s shared-hosted public website.</p></div><button className="pc-secondary" onClick={load}><RefreshCw size={14}/> Refresh</button></header>
      <section className="pc-panel"><div className="pc-filters"><div className="pc-search-wrap"><Search size={15}/><input className="pc-input" placeholder="Search gym, slug, or domain" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }}/></div></div>
      {error && <div className="pc-error" role="alert">{error}</div>}
      {loading ? <div className="pc-empty">Loading gym websites…</div> : !shown.length ? <div className="pc-empty">No gym websites match this search.</div> : <div className="pc-table-wrap"><table className="pc-table"><thead><tr><th>Gym</th><th>Website status</th><th>Domain and deployment</th><th>Last published</th><th>Actions</th></tr></thead><tbody>{shown.map((row) => <tr key={row.id}>
        <td><strong>{row.gymName}</strong><small>{row.slug} · {row.gymStatus}</small></td>
        <td><span className={`pc-badge ${row.websiteStatus}`}>{labels[row.websiteStatus] || row.websiteStatus}</span>{row.hasDraft && <small>Unpublished draft exists</small>}</td>
        <td>{row.domain ? <><strong>{row.domain.hostname}</strong><small>Domain mapping: {row.domain.status} · {row.domain.verifiedAt ? 'mapping verified' : 'not verified'}</small>{deploymentChecks[row.id] && <small>DNS: {deploymentChecks[row.id].dns ? 'resolved' : 'failed'} · HTTPS: {deploymentChecks[row.id].https ? 'verified' : 'failed'} · Gym content: {deploymentChecks[row.id].correctGymContent ? 'matched' : 'not matched'}</small>}</> : <small>No reserved primary domain</small>}</td>
        <td>{row.publishedAt ? new Date(row.publishedAt).toLocaleString() : 'Not published'}</td>
        <td><div className="pc-inline-admin"><Link className="pc-secondary" to={`/platform-admin/websites/${row.id}`}>Open Website Studio</Link><button className="pc-secondary" disabled={checking === row.id} onClick={() => verify(row.id)}>{checking === row.id ? 'Verifying…' : 'Verify deployment'}</button>{row.websiteStatus === 'live' && row.domain?.hostname && <a className="pc-secondary" href={`https://${row.domain.hostname}`} target="_blank" rel="noreferrer"><ExternalLink size={14}/> Open live website</a>}</div>{deploymentErrors[row.id] && <small className="d-block text-warning mt-2" role="status">{deploymentErrors[row.id]}</small>}</td>
      </tr>)}</tbody></table></div>}
      {!loading && pagination.pages > 1 && <div className="d-flex justify-content-between align-items-center mt-3"><small>{pagination.total} gyms · Page {pagination.page} of {pagination.pages}</small><div className="d-flex gap-2"><button className="pc-secondary" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button><button className="pc-secondary" disabled={page >= pagination.pages} onClick={() => setPage((current) => Math.min(pagination.pages, current + 1))}>Next</button></div></div>}
      <p className="pc-muted">A domain is marked Live only after the HTTPS endpoint responds with the selected gym’s published slug. Pending and failed checks include the latest verification error.</p>
    </section>
  </main>
}
