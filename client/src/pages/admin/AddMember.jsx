import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, UserPlus, Save } from 'lucide-react'
import api from '../../services/api'

const initialForm = {
  name: '',
  email: '',
  phone: '',
  password: '',
  dateOfBirth: '',
  gender: '',
  street: '',
  city: '',
  state: '',
  postalCode: '',
  country: 'India',
  emergencyName: '',
  emergencyPhone: '',
  emergencyRelationship: '',
  notes: '',
}

function AddMember() {
  const navigate = useNavigate()
  const [form, setForm] = useState(initialForm)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleChange = (event) => {
    const { name, value } = event.target
    setForm((previous) => ({ ...previous, [name]: value }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')

    if (form.password.length < 12) {
      setError('Password must contain at least 12 characters.')
      return
    }

    const address = {
      street: form.street.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      postalCode: form.postalCode.trim(),
      country: form.country.trim(),
    }

    const emergencyContact = {
      name: form.emergencyName.trim(),
      phone: form.emergencyPhone.trim(),
      relationship: form.emergencyRelationship.trim(),
    }

    const payload = {
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      password: form.password,
      ...(form.dateOfBirth && { dateOfBirth: form.dateOfBirth }),
      ...(form.gender && { gender: form.gender }),
      ...(Object.values(address).some(Boolean) && { address }),
      ...(Object.values(emergencyContact).some(Boolean) && { emergencyContact }),
      ...(form.notes.trim() && { notes: form.notes.trim() }),
    }

    try {
      setSubmitting(true)
      await api.post('/members', payload)
      navigate('/admin/members', {
        state: { successMessage: 'Member created successfully.' },
      })
    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.response?.data?.error ||
        'Unable to create member. Please check the details and try again.'
      )
    } finally {
      setSubmitting(false)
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
        autoComplete={options.autoComplete || 'off'}
      />
    </div>
  )

  return (
    <div className="members-page add-member-page">
      <div className="members-heading">
        <div>
          <div className="page-eyebrow">GYM MANAGEMENT</div>
          <h1>Add New Member</h1>
          <p>Create a member profile and login account.</p>
        </div>
        <Link to="/admin/members" className="add-member-back">
          <ArrowLeft size={17} /> Back to Members
        </Link>
      </div>

      <form className="add-member-card" onSubmit={handleSubmit}>
        <div className="add-member-section">
          <h3><UserPlus size={19} /> Personal Information</h3>
          <p>Enter the member's basic details.</p>

          <div className="add-member-grid">
            {field('Full Name', 'name', {
              required: true,
              placeholder: 'Enter full name',
              minLength: 2,
              maxLength: 100,
            })}
            {field('Email Address', 'email', {
              required: true,
              type: 'email',
              placeholder: 'member@example.com',
              maxLength: 150,
            })}
            {field('Phone Number', 'phone', {
              required: true,
              placeholder: 'Enter phone number',
              minLength: 10,
              maxLength: 15,
            })}
            {field('Temporary Password', 'password', {
              required: true,
              type: 'password',
              placeholder: 'Minimum 12 characters',
              minLength: 12,
              maxLength: 128,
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
        </div>

        <div className="add-member-section">
          <h3>Address Details</h3>
          <p>Optional residential information.</p>
          <div className="add-member-grid">
            {field('Street / House Address', 'street', { placeholder: 'House number, street' })}
            {field('City', 'city', { placeholder: 'City' })}
            {field('State', 'state', { placeholder: 'State' })}
            {field('Postal Code', 'postalCode', { placeholder: 'PIN code', maxLength: 10 })}
            {field('Country', 'country', { placeholder: 'Country' })}
          </div>
        </div>

        <div className="add-member-section">
          <h3>Emergency Contact</h3>
          <p>Optional contact details in case of an emergency.</p>
          <div className="add-member-grid">
            {field('Contact Person Name', 'emergencyName', { placeholder: 'Full name' })}
            {field('Contact Phone', 'emergencyPhone', { placeholder: 'Phone number', maxLength: 15 })}
            {field('Relationship', 'emergencyRelationship', { placeholder: 'e.g. Parent, Spouse' })}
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
              placeholder="Any additional information about this member..."
            />
          </div>
        </div>

        {error && <div className="add-member-error">{error}</div>}

        <div className="add-member-actions">
          <Link to="/admin/members" className="add-member-cancel">Cancel</Link>
          <button type="submit" className="add-member-submit" disabled={submitting}>
            <Save size={17} />
            {submitting ? 'Creating Member...' : 'Create Member'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default AddMember
