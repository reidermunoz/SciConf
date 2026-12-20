import { useState, useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import { MenuIcon } from "./icons";
import useAuth, { ROLES } from "../../hooks/useAuth";
import { getAgendaConfig } from "../../api/agendaApi";
import { getConferences } from "../../api/articleApi";
import UserAvatar from "../ui/UserAvatar";
import Tooltip from "../ui/Tooltip";
import NotificationBell from "./NotificationBell";
import ConferenceModal from "./ConferenceModal";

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
        isAdmin,
        isCommittee,
        isAuthenticated,
        updateUser,
    } = useAuth();

    const canManageConferences = isAdmin || isCommittee;
    const [agendaConfig, setAgendaConfig] = useState(null);
    const [conferences, setConferences] = useState([]);
    const [activeConferenceId, setActiveConferenceId] = useState(() => {
        const saved = localStorage.getItem("active_conference_id");
        return saved ? Number(saved) : null;
    });
    const [confMenuOpen, setConfMenuOpen] = useState(false);
    const [confModalOpen, setConfModalOpen] = useState(false);
    const [roleMenuOpen, setRoleMenuOpen] = useState(false);
    const roleDropdownRef = useRef(null);
    const confDropdownRef = useRef(null);

    const currentSection = ROUTE_TITLES[location.pathname] || "Panel";

    const loadConferences = async (selectId = null) => {
        if (!isAuthenticated) return;
        try {
            const res = await getConferences();
            const list = Array.isArray(res?.data) ? res.data : [];
            setConferences(list);
            if (list.length === 0) return;

            const savedId = selectId ?? Number(localStorage.getItem("active_conference_id") || 0);
            const matched =
                list.find((c) => c.id === savedId) ||
                list.find((c) => c.is_active) ||
                list[0];

            if (matched) {
                setActiveConferenceId(matched.id);
                const prev = localStorage.getItem("active_conference_id");
                localStorage.setItem("active_conference_id", String(matched.id));
                if (selectId !== null || (prev && Number(prev) !== matched.id)) {
                    window.dispatchEvent(new Event("conference-changed"));
                }
            }
        } catch {
            // Silencioso si no se pudo cargar el listado de ediciones
        }
    };

    useEffect(() => {
        loadConferences();
    }, [isAuthenticated]);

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
        window.addEventListener("conference-changed", loadAgendaStatus);
        return () => {
            ignore = true;
            window.removeEventListener("agenda-config-updated", loadAgendaStatus);
            window.removeEventListener("conference-changed", loadAgendaStatus);
        };
    }, [location.pathname, activeConferenceId]);

    useEffect(() => {
        if (!roleMenuOpen && !confMenuOpen) return;
        const handleClickOutside = (e) => {
            if (roleDropdownRef.current && !roleDropdownRef.current.contains(e.target)) {
                setRoleMenuOpen(false);
            }
            if (confDropdownRef.current && !confDropdownRef.current.contains(e.target)) {
                setConfMenuOpen(false);
            }
        };
        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setRoleMenuOpen(false);
                setConfMenuOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [roleMenuOpen, confMenuOpen]);

    const displayName = user?.first_name
        ? `${user.first_name} ${user.last_name || ""}`.trim()
        : user?.username || "Usuario";

    const currentRoleStyle = getRoleBadgeStyle(activeRole || roleName);

    const activeConference =
        conferences.find((c) => c.id === activeConferenceId) ||
        conferences.find((c) => c.is_active) ||
        conferences[0] ||
        null;
    const conferenceLabel = activeConference
        ? activeConference.name
        : `Conferencia ${agendaConfig?.start_date ? String(agendaConfig.start_date).slice(0, 4) : "2026"}`;
    const isAgendaPublished = agendaConfig?.agenda_status === "PUBLICADA";

    const handleSelectConference = (confId) => {
        setConfMenuOpen(false);
        const numericId = Number(confId);
        if (!numericId || numericId === activeConferenceId) return;
        const target = conferences.find((c) => c.id === numericId);
        setActiveConferenceId(numericId);
        localStorage.setItem("active_conference_id", String(numericId));
        window.dispatchEvent(new Event("conference-changed"));
        if (target) {
            toast.success(`Edición cambiada a: ${target.name}`);
        }
    };

    const handleSelectRole = (newRole) => {
        setRoleMenuOpen(false);
        if (!user || newRole === activeRole) return;
        updateUser({
            ...user,
            active_role: newRole,
        });
        toast.success(`Rol activo cambiado a: ${newRole}`);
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

                <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
                    <div ref={confDropdownRef} className="relative">
                        <Tooltip text="Cambiar o gestionar edición de conferencia" position="bottom" align="left">
                            <button
                                type="button"
                                onClick={() => setConfMenuOpen((prev) => !prev)}
                                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 cursor-pointer"
                            >
                                <span className="max-w-[140px] truncate">{conferenceLabel}</span>
                                <svg
                                    className={`size-3 text-slate-400 transition-transform ${confMenuOpen ? "rotate-180" : ""}`}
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

                        {confMenuOpen && (
                            <div className="absolute left-0 z-40 mt-1.5 w-64 origin-top-left rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                                <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                    Ediciones de conferencia
                                </p>
                                <div className="max-h-56 overflow-y-auto">
                                    {conferences.map((conf) => {
                                        const isSelected = conf.id === activeConference?.id;
                                        return (
                                            <button
                                                key={conf.id}
                                                type="button"
                                                onClick={() => handleSelectConference(conf.id)}
                                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                                                    isSelected
                                                        ? "bg-blue-50/80 font-semibold text-blue-700"
                                                        : "text-slate-700 hover:bg-slate-50"
                                                }`}
                                            >
                                                <span className="min-w-0 flex-1 truncate">
                                                    <span className="block truncate">{conf.name}</span>
                                                    <span className="block text-[10px] font-normal text-slate-400">
                                                        {conf.articles_count ?? 0} artículo(s)
                                                        {conf.is_active ? " · Activa" : ""}
                                                    </span>
                                                </span>
                                                {isSelected && (
                                                    <span className="text-[11px] font-bold text-blue-600">✓</span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                                {canManageConferences && (
                                    <div className="mt-1 border-t border-slate-100 pt-1">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setConfMenuOpen(false);
                                                setConfModalOpen(true);
                                            }}
                                            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 cursor-pointer"
                                        >
                                            + Gestionar / nueva edición
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="hidden md:block">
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
            </div>

            {/* Derecha: Notificaciones + Bloque de usuario con selector de rol activo + divisoria + botón Cerrar sesión */}
            <div className="flex items-center gap-4">
                <NotificationBell
                    key={activeRole || "default"}
                    activeRole={activeRole}
                    roleName={roleName}
                    roleBadgeStyle={currentRoleStyle}
                    isAuthenticated={isAuthenticated}
                />

                <div className="flex items-center gap-2 sm:gap-3">
                    <div className="text-right">
                        <Link
                            to="/profile"
                            className="hidden text-sm font-semibold text-slate-800 transition hover:text-brand-600 sm:block"
                        >
                            {displayName}
                        </Link>

                        {hasMultipleRoles ? (
                            <div ref={roleDropdownRef} className="relative mt-0.5 inline-block text-left">
                                <Tooltip text="Cambiar rol activo" position="bottom" align="right">
                                    <button
                                        type="button"
                                        onClick={() => setRoleMenuOpen((prev) => !prev)}
                                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition sm:px-2.5 ${currentRoleStyle.badge}`}
                                    >
                                        <span className={`size-1.5 rounded-full ${currentRoleStyle.dot}`} />
                                        <span className="max-w-[90px] truncate sm:max-w-none">{roleName || "Sin rol"}</span>
                                        <svg
                                            className={`size-3 shrink-0 transition-transform ${roleMenuOpen ? "rotate-180" : ""}`}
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
            </div>

            <ConferenceModal
                isOpen={confModalOpen}
                onClose={() => setConfModalOpen(false)}
                conferences={conferences}
                activeConferenceId={activeConference?.id}
                isAdmin={isAdmin}
                onSelectConference={handleSelectConference}
                onUpdated={(newId) => loadConferences(newId)}
            />
        </header>
    );
}
