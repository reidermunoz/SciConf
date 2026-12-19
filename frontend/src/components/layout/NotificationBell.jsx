import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    Bell,
    Calendar,
    CheckCircle2,
    ClipboardCheck,
    Clock,
    FileText,
    FileUp,
    FileWarning,
    Star,
    Trash2,
} from 'lucide-react';
import Tooltip from '../ui/Tooltip';
import {
    getNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    deleteNotification,
    clearAllNotifications,
} from '../../api/notificationApi';

const POLL_INTERVAL_MS = 30000;

function formatRelativeTime(isoDate) {
    if (!isoDate) return '';
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return '';

    const diffSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (diffSeconds < 60) return 'Hace un momento';
    const diffMinutes = Math.floor(diffSeconds / 60);
    if (diffMinutes < 60) return `Hace ${diffMinutes} min`;

    const now = new Date();
    const isSameDay =
        date.getDate() === now.getDate() &&
        date.getMonth() === now.getMonth() &&
        date.getFullYear() === now.getFullYear();
    if (isSameDay) {
        const diffHours = Math.floor(diffMinutes / 60);
        return diffHours <= 1 ? 'Hoy · Hace 1 h' : `Hoy · Hace ${diffHours} h`;
    }

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
        date.getDate() === yesterday.getDate() &&
        date.getMonth() === yesterday.getMonth() &&
        date.getFullYear() === yesterday.getFullYear();
    if (isYesterday) return 'Ayer';

    const diffDays = Math.floor(diffSeconds / 86400);
    if (diffDays < 7) return `Hace ${diffDays} días`;

    return date.toLocaleDateString('es-CO', {
        day: '2-digit',
        month: 'short',
    });
}

function getNotificationVisual(type) {
    switch (type) {
        case 'REVIEW_REMINDER':
            return {
                Icon: Clock,
                wrapperCls: 'bg-amber-50 text-amber-600 border-amber-200/80',
            };
        case 'CORRECTIONS_REQUIRED':
            return {
                Icon: FileWarning,
                wrapperCls: 'bg-amber-50 text-amber-600 border-amber-200/80',
            };
        case 'ARTICLE_APPROVED':
            return {
                Icon: CheckCircle2,
                wrapperCls: 'bg-emerald-50 text-emerald-600 border-emerald-200/80',
            };
        case 'VERSION_UPDATED':
            return {
                Icon: FileUp,
                wrapperCls: 'bg-blue-50 text-blue-600 border-blue-200/80',
            };
        case 'ARTICLE_GRADED':
            return {
                Icon: Star,
                wrapperCls: 'bg-blue-50 text-blue-600 border-blue-200/80',
            };
        case 'ARTICLE_SUBMITTED':
            return {
                Icon: FileText,
                wrapperCls: 'bg-blue-50 text-blue-600 border-blue-200/80',
            };
        case 'AGENDA_PUBLISHED':
            return {
                Icon: Calendar,
                wrapperCls: 'bg-emerald-50 text-emerald-600 border-emerald-200/80',
            };
        case 'AGENDA_UPDATED':
            return {
                Icon: Calendar,
                wrapperCls: 'bg-amber-50 text-amber-600 border-amber-200/80',
            };
        case 'REVIEWS_COMPLETED':
        case 'REVIEW_ASSIGNED':
        default:
            return {
                Icon: ClipboardCheck,
                wrapperCls: 'bg-blue-50 text-blue-600 border-blue-200/80',
            };
    }
}

function getShortRoleLabel(roleName) {
    if (!roleName) return '';
    if (roleName.includes('Administrador')) return 'Admin';
    if (roleName.includes('Comité')) return 'Comité';
    return roleName;
}

function getNotificationTargetRoute(type) {
    if (type === 'ARTICLE_SUBMITTED') {
        return '/articles';
    }
    if (type === 'AGENDA_PUBLISHED' || type === 'AGENDA_UPDATED') {
        return '/agenda';
    }
    return '/versions';
}

export default function NotificationBell({ activeRole, roleName, roleBadgeStyle, isAuthenticated }) {
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [loading, setLoading] = useState(Boolean(isAuthenticated));
    const [markingAll, setMarkingAll] = useState(false);
    const [deletingId, setDeletingId] = useState(null);
    const [clearingAll, setClearingAll] = useState(false);

    const containerRef = useRef(null);
    const requestIdRef = useRef(0);

    const fetchNotifications = useCallback(async () => {
        if (!isAuthenticated) return;
        const currentReqId = ++requestIdRef.current;
        try {
            const res = await getNotifications(activeRole);
            if (requestIdRef.current !== currentReqId) return;
            setNotifications(Array.isArray(res.data?.results) ? res.data.results : []);
            setUnreadCount(Number(res.data?.unread_count) || 0);
        } catch {
            // Silencioso en polling en segundo plano
        } finally {
            if (requestIdRef.current === currentReqId) {
                setLoading(false);
            }
        }
    }, [activeRole, isAuthenticated]);

    // Recarga inicial y al cambiar de rol activo
    useEffect(() => {
        if (!isAuthenticated) return;
        let cancelled = false;
        getNotifications(activeRole)
            .then((res) => {
                if (cancelled) return;
                setNotifications(Array.isArray(res.data?.results) ? res.data.results : []);
                setUnreadCount(Number(res.data?.unread_count) || 0);
            })
            .catch(() => {})
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [activeRole, isAuthenticated]);

    // Recarga al enfocar la pestaña y cada 30 segundos
    useEffect(() => {
        if (!isAuthenticated) return;
        const handleFocus = () => fetchNotifications();
        const handleCustomRefresh = () => fetchNotifications();
        window.addEventListener('focus', handleFocus);
        window.addEventListener('notifications-updated', handleCustomRefresh);
        const intervalId = window.setInterval(() => {
            fetchNotifications();
        }, POLL_INTERVAL_MS);

        return () => {
            window.removeEventListener('focus', handleFocus);
            window.removeEventListener('notifications-updated', handleCustomRefresh);
            window.clearInterval(intervalId);
        };
    }, [fetchNotifications, isAuthenticated]);

    // Cierre al hacer clic fuera o presionar Escape
    useEffect(() => {
        if (!open) return;
        const handleClickOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [open]);

    const handleToggleMenu = () => {
        const nextOpen = !open;
        setOpen(nextOpen);
        if (nextOpen) {
            fetchNotifications();
        }
    };

    const handleMarkAllRead = async () => {
        if (markingAll || unreadCount === 0) return;
        setMarkingAll(true);
        try {
            await markAllNotificationsAsRead(activeRole);
            setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })));
            setUnreadCount(0);
        } catch {
            // Mantener estado actual si falla
        } finally {
            setMarkingAll(false);
        }
    };

    const handleItemClick = async (item) => {
        if (!item.is_read) {
            setNotifications((prev) =>
                prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
            );
            setUnreadCount((prev) => Math.max(0, prev - 1));
            markNotificationAsRead(item.id, activeRole)
                .then((res) => {
                    if (typeof res?.data?.unread_count === 'number') {
                        setUnreadCount(res.data.unread_count);
                    }
                })
                .catch(() => {});
        }
        setOpen(false);
        navigate(getNotificationTargetRoute(item.type));
    };

    const handleDeleteNotification = async (e, item) => {
        e.stopPropagation();
        if (deletingId === item.id || clearingAll) return;
        setDeletingId(item.id);
        try {
            const res = await deleteNotification(item.id, activeRole);
            setNotifications((prev) => prev.filter((n) => n.id !== item.id));
            if (typeof res?.data?.unread_count === 'number') {
                setUnreadCount(res.data.unread_count);
            } else if (!item.is_read) {
                setUnreadCount((prev) => Math.max(0, prev - 1));
            }
        } catch {
            fetchNotifications();
        } finally {
            setDeletingId(null);
        }
    };

    const handleClearAll = async () => {
        if (clearingAll || notifications.length === 0) return;
        setClearingAll(true);
        try {
            await clearAllNotifications(activeRole);
            setNotifications([]);
            setUnreadCount(0);
        } catch {
            fetchNotifications();
        } finally {
            setClearingAll(false);
        }
    };

    const shortRole = getShortRoleLabel(roleName || activeRole);

    return (
        <div ref={containerRef} className="relative">
            <Tooltip text="Notificaciones" position="bottom" align="right">
                <button
                    type="button"
                    onClick={handleToggleMenu}
                    aria-label="Notificaciones"
                    aria-expanded={open}
                    className="relative w-10 h-10 inline-flex items-center justify-center rounded-xl bg-slate-100/80 text-slate-600 border border-slate-200/80 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
                >
                    <Bell className="size-[18px]" aria-hidden="true" />
                    {unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center bg-red-500 text-white text-[10px] font-bold rounded-full ring-2 ring-white leading-none">
                            {unreadCount > 9 ? '9+' : unreadCount}
                        </span>
                    )}
                </button>
            </Tooltip>

            {open && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-xl border border-slate-200/80 overflow-hidden z-50">
                    {/* Cabecera del panel */}
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                        <div className="flex items-center gap-2 min-w-0">
                            <h3 className="text-sm font-bold text-slate-900">Notificaciones</h3>
                            {shortRole && (
                                <span
                                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                        roleBadgeStyle?.badge ||
                                        'border-slate-200 bg-slate-100 text-slate-600'
                                    }`}
                                >
                                    {roleBadgeStyle?.dot && (
                                        <span className={`size-1.5 rounded-full ${roleBadgeStyle.dot}`} />
                                    )}
                                    {shortRole}
                                </span>
                            )}
                        </div>

                        {unreadCount > 0 && (
                            <button
                                type="button"
                                onClick={handleMarkAllRead}
                                disabled={markingAll}
                                className="shrink-0 text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline disabled:opacity-50 cursor-pointer"
                            >
                                {markingAll ? 'Marcando...' : 'Marcar todas como leídas'}
                            </button>
                        )}
                    </div>

                    {/* Lista de items */}
                    {loading && notifications.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-slate-400">
                            Cargando notificaciones...
                        </div>
                    ) : notifications.length === 0 ? (
                        <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                            <div className="mb-2.5 flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                                <Bell className="size-5 opacity-70" aria-hidden="true" />
                            </div>
                            <p className="text-sm font-medium text-slate-600">
                                No tienes notificaciones pendientes en este rol
                            </p>
                        </div>
                    ) : (
                        <>
                            <ul className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                                {notifications.map((item) => {
                                    const { Icon, wrapperCls } = getNotificationVisual(item.type);
                                    const isDeleting = deletingId === item.id;
                                    return (
                                        <li
                                            key={item.id}
                                            className={`group flex items-start gap-1 pr-2 transition-colors hover:bg-slate-50 ${
                                                item.is_read ? 'bg-white' : 'bg-blue-50/40'
                                            }`}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => handleItemClick(item)}
                                                className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3 text-left cursor-pointer"
                                            >
                                                <span
                                                    className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl border ${wrapperCls}`}
                                                >
                                                    <Icon className="size-4" aria-hidden="true" />
                                                </span>

                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-start justify-between gap-2">
                                                        <p className="text-xs font-bold text-slate-900 leading-snug">
                                                            {item.title}
                                                        </p>
                                                        {!item.is_read && (
                                                            <span
                                                                className="mt-1 size-2 shrink-0 rounded-full bg-blue-500"
                                                                aria-label="No leída"
                                                            />
                                                        )}
                                                    </div>
                                                    <p className="mt-0.5 text-xs text-slate-600 leading-relaxed line-clamp-2">
                                                        {item.message}
                                                    </p>
                                                    <p className="mt-1 text-[11px] font-medium text-slate-400">
                                                        {formatRelativeTime(item.created_at)}
                                                    </p>
                                                </div>
                                            </button>

                                            <div className="pt-2.5 shrink-0">
                                                <Tooltip
                                                    text="Eliminar notificación"
                                                    position="top"
                                                    align="right"
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={(e) => handleDeleteNotification(e, item)}
                                                        disabled={isDeleting || clearingAll}
                                                        aria-label="Eliminar notificación"
                                                        className="inline-flex size-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-40 cursor-pointer"
                                                    >
                                                        <Trash2 className="size-3.5" aria-hidden="true" />
                                                    </button>
                                                </Tooltip>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>

                            <div className="flex items-center justify-end border-t border-slate-100 bg-slate-50/70 px-4 py-2">
                                <button
                                    type="button"
                                    onClick={handleClearAll}
                                    disabled={clearingAll}
                                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 cursor-pointer"
                                >
                                    <Trash2 className="size-3.5" aria-hidden="true" />
                                    {clearingAll ? 'Eliminando...' : 'Eliminar todas'}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
