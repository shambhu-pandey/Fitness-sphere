import { useContext } from 'react'
import MemberAuthContext from '../context/MemberAuthState'

export default function useMemberAuth() {
  const value = useContext(MemberAuthContext)
  if (!value) throw new Error('useMemberAuth must be used inside MemberAuthProvider')
  return value
}
