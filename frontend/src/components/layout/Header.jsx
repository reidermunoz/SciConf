import { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import { MenuIcon } from "./icons";
import useAuth, { ROLES } from "../../hooks/useAuth";
import { getAgendaConfig } from "../../api/agendaApi";
import ConfirmActionModal from "../common/ConfirmActionModal";
import UserAvatar from "../ui/UserAvatar";
import Tooltip from "../ui/Tooltip";

const ROUTE_TITLES = {
    "/": "Inicio",
    "/dashboard": "Inicio",
    "/users": "Usuarios",
    "/create-user": "Crear usuario",
    "/profile": "Mi Perfil",
    "/articles": "Artículos",
    "/versions": "Versiones y revisiones",
    "/agenda": "Agenda",
};

function getRoleBadgeStyle(role) {
    if (role === ROLES.ADMIN) {
        return {
            badge: "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100/80",
            dot: "bg-indigo-500",
        };
    }
    if (role === ROLES.COMMITTEE || role === "Miembro del Comité Científico") {
        return {
            badge: "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/80",
            dot: "bg-emerald-500",
        };
    }
    return {
        badge: "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100/80",
        dot: "bg-sky-500",
    };
}

export default function Header({ onMenuClick }) {
    const location = useLocation();
    const {
        user,
        userRoles,
        activeRole,
        hasMultipleRoles,
        roleName,
        updateUser,
        logout,
    } = useAuth();

    const [agendaConfig, setAgendaConfig] = useState(null);
    const [roleMenuOpen, setRoleMenuOpen] = useState(false);
    const [logoutModalOpen, setLogoutModalOpen] = useState(false);
    const roleDropdownRef = useRef(null);

    const currentSection = ROUTE_TITLES[location.pathname] || "Panel";

    useEffect(() => {
        let ignore = false;
        const loadAgendaStatus = () => {
            getAgendaConfig()
                .then((res) => {
                    if (!ignore && res?.data) {
                        setAgendaConfig(res.data);
                    }
                })
                .catch(() => {});
        };

        loadAgendaStatus();
        window.addEventListener("agenda-config-updated", loadAgendaStatus);
        return () => {
            ignore = true;
            window.removeEventListener("agenda-config-updated", loadAgendaStatus);
        };
    }, [location.pathname]);

    useEffect(() => {
        if (!roleMenuOpen) return;
        const handleClickOutside = (e) => {
            if (roleDropdownRef.current && !roleDropdownRef.current.contains(e.target)) {
                setRoleMenuOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [roleMenuOpen]);

    const displayName = user?.first_name
        ? `${user.first_name} ${user.last_name || ""}`.trim()
        : user?.username || "Usuario";

    const initialLetter = displayName.charAt(0).toUpperCase();
    const currentRoleStyle = getRoleBadgeStyle(activeRole || roleName);

    const conferenceYear = agendaConfig?.start_date
        ? String(agendaConfig.start_date).slice(0, 4)
        : "2026";
    const isAgendaPublished = agendaConfig?.agenda_status === "PUBLICADA";

    const handleSelectRole = (newRole) => {
        setRoleMenuOpen(false);
        if (!user || newRole === activeRole) return;
        updateUser({
            ...user,
            active_role: newRole,
        });
        toast.success(`Rol activo cambiado a: ${newRole}`);
    };

    const handleLogout = () => {
        setLogoutModalOpen(true);
    };

    const confirmLogout = () => {
        setLogoutModalOpen(false);
        logout();
    };

    return (
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 shadow-2xs md:px-6">
            {/* Izquierda: Botón menú móvil + Breadcrumb dinámico + Etiqueta de conferencia y estado de agenda */}
            <div className="flex min-w-0 items-center gap-3">
                <button
                    className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
                    onClick={onMenuClick}
                    aria-label="Abrir menú"
                >
                    <MenuIcon className="size-6" />
                </button>

                <h1 className="truncate text-base font-semibold text-slate-800">
                    {currentSection}
                </h1>

                <div className="hidden items-center gap-2 border-l border-slate-200 pl-3 md:flex">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                        Conferencia {conferenceYear}
                    </span>
                    <Tooltip
                        text={
                            isAgendaPublished
                                ? "La agenda oficial de la conferencia está publicada"
                                : "La agenda de la conferencia se encuentra en borrador"
                        }
                        position="bottom"
                        align="left"
                    >
                        <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                isAgendaPublished
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                    : "border-amber-200 bg-amber-50 text-amber-800"
                            }`}
                        >
                            <span
                                className={`size-1.5 rounded-full ${
                                    isAgendaPublished ? "bg-emerald-500" : "bg-amber-500"
                                }`}
                            />
                            Agenda: {isAgendaPublished ? "Publicada" : "Borrador"}
                        </span>
                    </Tooltip>
                </div>
            </div>

            {/* Derecha: Bloque de usuario con selector de rol activo + divisoria + botón Cerrar sesión */}
            <div className="flex items-center gap-4">
                <div className="flex items-center gap-3">
                    <div className="hidden text-right sm:block">
                        <Link
                            to="/profile"
                            className="block text-sm font-semibold text-slate-800 transition hover:text-brand-600"
                        >
                            {displayName}
                        </Link>

                        {hasMultipleRoles ? (
                            <div ref={roleDropdownRef} className="relative mt-0.5 inline-block text-left">
                                <Tooltip text="Cambiar rol activo" position="bottom" align="right">
                                    <button
                                        type="button"
                                        onClick={() => setRoleMenuOpen((prev) => !prev)}
                                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${currentRoleStyle.badge}`}
                                    >
                                        <span className={`size-1.5 rounded-full ${currentRoleStyle.dot}`} />
                                        <span>{roleName || "Sin rol"}</span>
                                        <svg
                                            className={`size-3 transition-transform ${roleMenuOpen ? "rotate-180" : ""}`}
                                            viewBox="0 0 20 20"
                                            fill="currentColor"
                                            aria-hidden="true"
                                        >
                                            <path
                                                fillRule="evenodd"
                                                d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                                                clipRule="evenodd"
                                            />
                                        </svg>
                                    </button>
                                </Tooltip>

                                {roleMenuOpen && (
                                    <div className="absolute right-0 z-30 mt-1.5 w-56 origin-top-right rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                                        <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                            Cambiar rol activo
                                        </p>
                                        {userRoles.map((role) => {
                                            const isCurrent = role === activeRole;
                                            const style = getRoleBadgeStyle(role);
                                            return (
                                                <button
                                                    key={role}
                                                    type="button"
                                                    onClick={() => handleSelectRole(role)}
                                                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                                                        isCurrent
                                                            ? "bg-blue-50/80 font-semibold text-blue-700"
                                                            : "text-slate-700 hover:bg-slate-50"
                                                    }`}
                                                >
                                                    <span className="flex items-center gap-2 truncate">
                                                        <span className={`size-2 shrink-0 rounded-full ${style.dot}`} />
                                                        <span className="truncate">{role}</span>
                                                    </span>
                                                    {isCurrent && (
                                                        <span className="text-[11px] font-bold text-blue-600">✓</span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <span
                                className={`mt-0.5 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${currentRoleStyle.badge}`}
                            >
                                <span className={`size-1.5 rounded-full ${currentRoleStyle.dot}`} />
                                {roleName || "Sin rol"}
                            </span>
                        )}
                    </div>

                    <Tooltip text="Ir a Mi Perfil" position="bottom" align="right">
                        <Link
                            to="/profile"
                            className="rounded-full transition hover:opacity-90"
                        >
                            <UserAvatar
                                user={user}
                                name={displayName}
                                size="md"
                                variant="gradient"
                                className="size-10"
                            />
                        </Link>
                    </Tooltip>
                </div>

                <div className="border-l border-slate-200 pl-4">
                    <Tooltip text="Cerrar sesión" position="bottom" align="right">
                        <button
                            type="button"
                            onClick={handleLogout}
                            aria-label="Cerrar sesión"
                            className="flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50/70 text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-200"
                        >
                            <svg
                                className="size-4"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                                <polyline points="16 17 21 12 16 7" />
                                <line x1="21" y1="12" x2="9" y2="12" />
                            </svg>
                        </button>
                    </Tooltip>
                </div>
            </div>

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
        </header>
    );
}
