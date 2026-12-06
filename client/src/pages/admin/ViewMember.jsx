import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Pencil, UserRound, Phone, Mail, MapPin, CalendarDays, ShieldCheck } from 'lucide-react'
import api from '../../services/api'

function Detail({ label, value }) {
  return (
    <div className="member-detail-item">
      <span>{label}</span>
      <strong>{value || 'Not provided'}</strong>
    </div>
  )
}

function ViewMember() {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [updatedMember] = useState(() => {
    const candidate = location.state?.updatedMember
    return candidate && (candidate._id === id || candidate.id === id)
      ? candidate
      : null
  })
  const hasUpdatedMember = updatedMember?._id === id || updatedMember?.id === id
  const [member, setMember] = useState(updatedMember)
  const [loading, setLoading] = useState(!hasUpdatedMember)
  const [error, setError] = useState('')

  useEffect(() => {
    if (hasUpdatedMember) {
      navigate(location.pathname, { replace: true, state: null })
      return
    }

    const loadMember = async () => {
      try {
        setLoading(true)
        const response = await api.get(`/members/${id}`)
        setMember(response.data.member)
      } catch (err) {
        setError(err.response?.data?.message || 'Unable to load member details.')
      } finally {
        setLoading(false)
      }
    }

    loadMember()
  }, [hasUpdatedMember, id, location.pathname, navigate])

  if (loading) return <div className="member-profile-loading">Loading member profile...</div>

  if (error || !member) {
    return (
      <div className="member-profile-page">
        <div className="member-profile-error">{error || 'Member not found.'}</div>
        <Link to="/admin/members" className="member-profile-back">
          <ArrowLeft size={16} /> Back to Members
        </Link>
      </div>
    )
  }

  const user = member.userId || {}
  const name = user.name || 'Unknown Member'
  const initials = name.split(' ').filter(Boolean).map(part => part[0]).join('').slice(0, 2).toUpperCase()
  const address = member.address || {}
  const emergency = member.emergencyContact || {}
  const fullAddress = [
    address.street,
    address.city,
    address.state,
    address.postalCode,
    address.country,
  ].filter(Boolean).join(', ')

  const formatDate = (value) => value
    ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' })
    : 'Not provided'

  return (
    <div className="member-profile-page">
      <div className="members-heading">
        <div>
          <p className="dashboard-eyebrow">GYM MANAGEMENT</p>
          <h1>Member Profile</h1>
          <p className="dashboard-subtitle">View complete member information.</p>
        </div>
        <div className="member-profile-heading-actions">
          <Link to="/admin/members" className="member-profile-back">
            <ArrowLeft size={16} /> Back
          </Link>
          <Link to={`/admin/members/${id}/edit`} className="member-profile-edit">
            <Pencil size={16} /> Edit Member
          </Link>
        </div>
      </div>

      <section className="member-profile-hero">
        <div className="member-profile-avatar">
          {member.profileImageUrl
            ? <img src={member.profileImageUrl} alt={`${name} profile`} />
            : initials}
        </div>
        <div className="member-profile-identity">
          <h2>{name}</h2>
          <p>{member.memberCode || 'Member ID unavailable'}</p>
          <span className={`member-status ${member.status === 'active' ? 'status-active' : 'status-inactive'}`}>
            {member.status || 'Unknown'}
          </span>
        </div>
      </section>

      <div className="member-profile-grid">
        <section className="member-profile-card">
          <h3><UserRound size={19} /> Personal Information</h3>
          <div className="member-detail-list">
            <Detail label="Full Name" value={name} />
            <Detail label="Email Address" value={user.email} />
            <Detail label="Phone Number" value={user.phone} />
            <Detail label="Date of Birth" value={formatDate(member.dateOfBirth)} />
            <Detail label="Gender" value={member.gender?.replaceAll('_', ' ')} />
          </div>
        </section>

        <section className="member-profile-card">
          <h3><CalendarDays size={19} /> Membership Information</h3>
          <div className="member-detail-list">
            <Detail label="Member ID" value={member.memberCode} />
            <Detail label="Joining Date" value={formatDate(member.joiningDate)} />
            <Detail label="Account Status" value={user.status || member.status} />
            <Detail label="Created On" value={formatDate(member.createdAt)} />
          </div>
        </section>

        <section className="member-profile-card">
          <h3><MapPin size={19} /> Address Information</h3>
          <div className="member-detail-list">
            <Detail label="Complete Address" value={fullAddress} />
            <Detail label="City" value={address.city} />
            <Detail label="State" value={address.state} />
            <Detail label="Postal Code" value={address.postalCode} />
            <Detail label="Country" value={address.country} />
          </div>
        </section>

        <section className="member-profile-card">
          <h3><ShieldCheck size={19} /> Emergency Contact</h3>
          <div className="member-detail-list">
            <Detail label="Contact Person" value={emergency.name} />
            <Detail label="Phone Number" value={emergency.phone} />
            <Detail label="Relationship" value={emergency.relationship} />
          </div>
        </section>

        <section className="member-profile-card member-profile-notes">
          <h3>Additional Notes</h3>
          <p>{member.notes || 'No additional notes available.'}</p>
        </section>
      </div>
    </div>
  )
}

export default ViewMember


