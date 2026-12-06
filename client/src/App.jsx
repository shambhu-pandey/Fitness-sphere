import AppRoutes from './routes/AppRoutes'
import { AuthProvider } from './context/AuthContext'
import { MemberAuthProvider } from './context/MemberAuthContext'
import './App.css'
import './styles/member-portal.css'

function App() {
  return (
    <AuthProvider>
      <MemberAuthProvider>
        <AppRoutes />
      </MemberAuthProvider>
    </AuthProvider>
  )
}

export default App
