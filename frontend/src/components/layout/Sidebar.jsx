import { useState } from "react";
import { NavLink } from "react-router-dom";
import { LogOut } from "lucide-react";
import { HomeIcon, UsersIcon, DocumentIcon, LayersIcon, CalendarIcon, CloseIcon } from "./icons";
import SciConfBrand from "./SciConfBrand";
import useAuth from "../../hooks/useAuth";
import ConfirmActionModal from "../common/ConfirmActionModal";

export default function Sidebar({ open, onClose }) {
    const { canManageUsers, logout } = useAuth();
    const [logoutModalOpen, setLogoutModalOpen] = useState(false);

    const handleLogout = () => {
        setLogoutModalOpen(true);
    };

    const confirmLogout = () => {
        setLogoutModalOpen(false);
        logout();
    };
    const menu = [
        { to: "/", label: "Inicio", icon: HomeIcon, end: true },
        canManageUsers
            ? { to: "/users", label: "Usuarios", icon: UsersIcon }
            : { to: "/profile", label: "Mi Perfil", icon: UsersIcon },
        { to: "/articles", label: "Artículos", icon: DocumentIcon },
        { to: "/versions", label: "Versiones y revisiones", icon: LayersIcon },
        { to: "/agenda", label: "Agenda", icon: CalendarIcon },
    ];
    return (
        <>
            {/* Fondo oscuro detrás del menú en celular */}
            {open && (
                <div className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-[1px] lg:hidden" onClick={onClose} />
            )}

            <aside
                className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-800/80 bg-gradient-to-b from-slate-900 via-[#0f172a] to-[#172554] text-white shadow-xl
                    transition-transform duration-300 lg:translate-x-0
                    ${open ? "translate-x-0" : "-translate-x-full"}`}
            >
                <div className="mb-4 flex items-center justify-between gap-2 border-b border-white/10 px-4 pt-4 pb-4">
                    <NavLink
                        to="/"
                        onClick={onClose}
                        className="flex w-full items-center justify-center gap-1 rounded-xl border border-white/10 bg-slate-800/70 px-3.5 py-2.5 transition-colors hover:bg-slate-800 focus:outline-none"
                    >
                        <SciConfBrand iconSize="h-9 w-9" textSize="text-xl" />
                    </NavLink>
                    <button
                        className="shrink-0 rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white lg:hidden"
                        onClick={onClose}
                        aria-label="Cerrar menú"
                    >
                        <CloseIcon />
                    </button>
                </div>

                <nav className="flex-1 overflow-y-auto px-4 pb-5">
                    <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Menú Principal
                    </p>
                    <ul className="flex flex-col gap-1.5">
                        {menu.map(({ to, label, icon: ItemIcon, end }) => (
                            <li key={to}>
                                <NavLink
                                    to={to}
                                    end={end}
                                    onClick={onClose}
                                    className={({ isActive }) =>
                                        `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                                            isActive
                                                ? "bg-blue-600 text-white shadow-md shadow-blue-950/40"
                                                : "text-slate-300 hover:bg-white/10 hover:text-white"
                                        }`
                                    }
                                >
                                    <ItemIcon />
                                    {label}
                                </NavLink>
                            </li>
                        ))}
                    </ul>
                </nav>

                <div className="mt-auto">
                    <div className="px-4 pb-2.5">
                        <p className="truncate px-3.5 text-[11px] font-medium text-slate-300/85">
                            SciConf · Gestión Científica
                        </p>
                    </div>

                    <div className="border-t border-white/10 px-4 py-3.5">
                        <button
                            type="button"
                            onClick={handleLogout}
                            aria-label="Cerrar sesión"
                            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-red-400/20 bg-red-500/10 px-3.5 py-2.5 text-sm font-medium text-red-300 transition-all hover:border-red-400/35 hover:bg-red-500/20 hover:text-red-200 focus:outline-none focus:ring-2 focus:ring-red-400/30 cursor-pointer"
                        >
                            <LogOut className="size-4 shrink-0" aria-hidden="true" />
                            <span>Cerrar sesión</span>
                        </button>
                    </div>
                </div>
            </aside>

            <ConfirmActionModal
                isOpen={logoutModalOpen}
                onClose={() => setLogoutModalOpen(false)}
                onConfirm={confirmLogout}
                title="Cerrar sesión"
                message="¿Estás seguro de que deseas salir de tu cuenta en SciConf?"
                confirmText="Sí, cerrar sesión"
                cancelText="Cancelar"
                variant="danger"
                iconType="logout"
            />
        </>
    );
}
