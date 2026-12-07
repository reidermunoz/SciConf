import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import AppLayout from '../components/layout/AppLayout';
import Home from '../pages/Home';
import Users from '../pages/users/Users';
import CreateUser from '../pages/users/CreateUser';
import LoginForm from '../pages/auth/LoginForm';
import RegisterForm from '../pages/auth/RegisterForm';
import ForgotPassword from '../pages/auth/ForgotPassword';
import useAuth from '../hooks/useAuth';
import Profile from '../pages/users/Profile';
import Articles from '../pages/articles/Articles';
import Versions from '../pages/articles/Versions';
import Agenda from '../pages/agenda/Agenda';

// Este componente verifica si hay algun usuario loggeado en localStorage

function ProtectedRoute() {
    const { isAuthenticated, hasMultipleRoles, activeRole } = useAuth();
    const hasValidRoleSelection = !hasMultipleRoles || Boolean(activeRole);
    return isAuthenticated && hasValidRoleSelection ? <Outlet /> : <Navigate to="/login" replace />
}

// Verifica si tiene permisos para gestionar/consultar usuarios
function ManageUsersRoute() {
    const { canManageUsers } = useAuth();
    return canManageUsers ? <Outlet /> : <Navigate to="/profile" replace />
}
export default function RoutesProjects() {
    return (
        <BrowserRouter>
            <Routes>
                {/* Rutas públicas de autenticación */}

                <Route path="/login" element={<LoginForm />} />
                <Route path="/register" element={<RegisterForm />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />

                {/* Rutas privadas con sesión */}
                <Route element={<ProtectedRoute />}>
                    <Route element={<AppLayout />}>
                        <Route path="/" element={<Home />} />
                        <Route path="/profile" element={<Profile />} />
                        
                        {/* Solo Admin y Comité pueden consultar el directorio y crear usuarios */}
                        <Route element={<ManageUsersRoute />}>
                            <Route path="/users" element={<Users />} />
                            <Route path="/create-user" element={<CreateUser />} />
                        </Route>
                        {/* Redirección automática de /dashboard hacia Inicio */}
                        <Route path="/dashboard" element={<Navigate to="/" replace />} />
                        <Route path="/articles" element={<Articles />} />
                        <Route path="/versions" element={<Versions />} />
                        <Route path="/agenda" element={<Agenda />} />
                    </Route>
                </Route>
            </Routes>
            <Toaster
                position="bottom-right"
                toastOptions={{
                    duration: 4000,
                    style: {
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        background: '#ffffff',
                        color: '#1e293b',
                        fontSize: '13px',
                        fontWeight: 500,
                        boxShadow: '0 10px 15px -3px rgba(15, 23, 42, 0.08), 0 4px 6px -4px rgba(15, 23, 42, 0.05)',
                    },
                }}
            />
        </BrowserRouter>
    );
}
