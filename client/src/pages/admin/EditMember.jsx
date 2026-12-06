import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Save } from 'lucide-react'
import api from '../../services/api'

const emptyForm = {
  name: '',
  email: '',
  phone: '',
  dateOfBirth: '',
  gender: '',
  street: '',
  city: '',
  state: '',
  postalCode: '',
  country: '',
  emergencyName: '',
  emergencyPhone: '',
  emergencyRelationship: '',
  notes: '',
}

function EditMember() {
  const { id } = useParams()
  const navigate = useNavigate()

  const [form, setForm] = useState(emptyForm)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [profileImageUrl, setProfileImageUrl] = useState(null)
  const [imageUploading, setImageUploading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const loadMember = async () => {
      try {
        const response = await api.get(`/members/${id}`)
        const member = response.data.member
        const user = member.userId || {}

        setForm({
          name: user.name || '',
          email: user.email || '',
          phone: user.phone || '',
          dateOfBirth: member.dateOfBirth
            ? new Date(member.dateOfBirth).toISOString().split('T')[0]
            : '',
          gender: member.gender || '',
          street: member.address?.street || '',
          city: member.address?.city || '',
          state: member.address?.state || '',
          postalCode: member.address?.postalCode || '',
          country: member.address?.country || '',
          emergencyName: member.emergencyContact?.name || '',
          emergencyPhone: member.emergencyContact?.phone || '',
          emergencyRelationship: member.emergencyContact?.relationship || '',
          notes: member.notes || '',
        })
        setProfileImageUrl(member.profileImageUrl || null)
      } catch (err) {
        setError(err.response?.data?.message || 'Unable to load member.')
      } finally {
        setLoading(false)
      }
    }

    loadMember()
  }, [id])

  const handleChange = (event) => {
    const { name, value } = event.target
    setForm(previous => ({ ...previous, [name]: value }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')

    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      dateOfBirth: form.dateOfBirth || null,
      ...(form.gender && { gender: form.gender }),
      address: {
        street: form.street.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        postalCode: form.postalCode.trim(),
        country: form.country.trim(),
      },
      emergencyContact: {
        name: form.emergencyName.trim(),
        phone: form.emergencyPhone.trim(),
        relationship: form.emergencyRelationship.trim(),
      },
      notes: form.notes.trim(),
    }

    try {
      setSaving(true)
      const response = await api.patch(`/members/${id}`, payload)
      navigate(`/admin/members/${id}`, {
        state: { updatedMember: response.data.member },
      })
    } catch (err) {
      setError(
        err.response?.data?.message ||
        'Unable to update member. Please check the entered details.'
      )
    } finally {
      setSaving(false)
    }
  }

  const handleProfileImage = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setError('')
    setImageUploading(true)
    const body = new FormData()
    body.append('file', file)
    try {
      const response = await api.post(`/members/${id}/profile-image`, body, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      setProfileImageUrl(response.data.imageUrl)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to upload member photo.')
    } finally {
      setImageUploading(false)
    }
  }

  const field = (label, name, options = {}) => (
    <div className="add-member-field">
      <label htmlFor={name}>{label}{options.required && <span> *</span>}</label>
      <input
        id={name}
        name={name}
        type={options.type || 'text'}
        value={form[name]}
        onChange={handleChange}
        placeholder={options.placeholder || ''}
        required={options.required || false}
        minLength={options.minLength}
        maxLength={options.maxLength}
      />
    </div>
  )

  if (loading) {
    return <div className="member-profile-loading">Loading member details...</div>
  }

  if (error && !form.name && !form.email) {
    return (
      <div className="member-profile-page">
        <div className="member-profile-error">{error}</div>
        <Link to={`/admin/members/${id}`} className="member-profile-back">
          <ArrowLeft size={16} /> Back to Profile
        </Link>
      </div>
    )
  }

  return (
    <div className="members-page add-member-page">
      <div className="members-heading">
        <div>
          <p className="dashboard-eyebrow">GYM MANAGEMENT</p>
          <h1>Edit Member</h1>
          <p className="dashboard-subtitle">Update member profile information.</p>
        </div>

        <Link to={`/admin/members/${id}`} className="add-member-back">
          <ArrowLeft size={17} /> Back to Profile
        </Link>
      </div>

      <form className="add-member-card" onSubmit={handleSubmit}>
        <div className="add-member-section">
          <h3>Personal Information</h3>
          <p>Update the member's basic details.</p>

          <div className="add-member-grid">
            {field('Full Name', 'name', {
              required: true,
              minLength: 2,
              maxLength: 100,
              placeholder: 'Full name',
            })}
            {field('Email Address', 'email', {
              required: true,
              type: 'email',
              maxLength: 150,
              placeholder: 'Email address',
            })}
            {field('Phone Number', 'phone', {
              required: true,
              minLength: 10,
              maxLength: 15,
              placeholder: 'Phone number',
            })}
            <div className="add-member-field">
              <label htmlFor="dateOfBirth">Date of Birth</label>
              <input
                id="dateOfBirth"
                name="dateOfBirth"
                type="date"
                value={form.dateOfBirth}
                onChange={handleChange}
                max={new Date().toISOString().split('T')[0]}
              />
            </div>
            <div className="add-member-field">
              <label htmlFor="gender">Gender</label>
              <select id="gender" name="gender" value={form.gender} onChange={handleChange}>
                <option value="">Select gender</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>
          </div>
          <div className="add-member-field mt-3">
            <label htmlFor="profileImage">Profile Photo</label>
            {profileImageUrl && (
              <img
                src={profileImageUrl}
                alt="Member profile"
                style={{ width: 88, height: 88, objectFit: 'cover', borderRadius: '50%', display: 'block', marginBottom: 10 }}
              />
            )}
            <input
              id="profileImage"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleProfileImage}
              disabled={imageUploading}
            />
            <small>JPEG, PNG, or WebP up to 5 MB. {imageUploading ? 'Uploading...' : ''}</small>
          </div>
        </div>

        <div className="add-member-section">
          <h3>Address Details</h3>
          <p>Update residential information.</p>
          <div className="add-member-grid">
            {field('Street / House Address', 'street')}
            {field('City', 'city')}
            {field('State', 'state')}
            {field('Postal Code', 'postalCode', { maxLength: 10 })}
            {field('Country', 'country')}
          </div>
        </div>

        <div className="add-member-section">
          <h3>Emergency Contact</h3>
          <p>Update emergency contact details.</p>
          <div className="add-member-grid">
            {field('Contact Person Name', 'emergencyName', { maxLength: 100 })}
            {field('Contact Phone', 'emergencyPhone', { maxLength: 15 })}
            {field('Relationship', 'emergencyRelationship', { maxLength: 50 })}
          </div>
        </div>

        <div className="add-member-section">
          <h3>Additional Notes</h3>
          <div className="add-member-field">
            <label htmlFor="notes">Notes</label>
            <textarea
              id="notes"
              name="notes"
              rows="4"
              maxLength="1000"
              value={form.notes}
              onChange={handleChange}
              placeholder="Additional information..."
            />
          </div>
        </div>

        {error && <div className="add-member-error">{error}</div>}

        <div className="add-member-actions">
          <Link to={`/admin/members/${id}`} className="add-member-cancel">
            Cancel
          </Link>
          <button type="submit" className="add-member-submit" disabled={saving}>
            <Save size={17} />
            {saving ? 'Saving Changes...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default EditMember
