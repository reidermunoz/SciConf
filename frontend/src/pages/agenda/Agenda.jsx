import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import {
    AlertTriangle,
    Building2,
    Calendar,
    CalendarDays,
    CheckCircle2,
    Clock,
    FileText,
    Mail,
    Megaphone,
    Mic,
    Pencil,
    Plus,
    RefreshCw,
    Settings,
    Sparkles,
    Star,
    Sun,
    Sunset,
    Timer,
    Trash2,
    Utensils,
    X,
} from 'lucide-react';
import useAuth from '../../hooks/useAuth';
import { THEMATIC_LINES } from '../../api/articleApi';
import {
    getAgendaOverview,
    createAgendaSession,
    updateAgendaSession,
    deleteAgendaSession,
    createAgendaSlot,
    updateAgendaSlot,
    deleteAgendaSlot,
    autoGenerateAgenda,
    publishAgenda,
} from '../../api/agendaApi';
import ConfirmActionModal from '../../components/common/ConfirmActionModal';
import ScheduleConfigModal from '../../components/agenda/ScheduleConfigModal';
import SessionModal from '../../components/agenda/SessionModal';
import SlotModal from '../../components/agenda/SlotModal';
import { AgendaSkeleton } from '../../components/ui/Skeletons';
import UserAvatar from '../../components/ui/UserAvatar';
import Tooltip from '../../components/ui/Tooltip';
import LoadingButton from '../../components/ui/LoadingButton';

const formatTime = (timeStr) => {
    if (!timeStr) return '';
    return String(timeStr).slice(0, 5);
};

const buildDaysRange = (startDateStr, endDateStr) => {
    if (!startDateStr || !endDateStr) return [];
    const start = new Date(`${startDateStr}T00:00:00`);
    const end = new Date(`${endDateStr}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
        return [];
    }
    const days = [];
    const curr = new Date(start);
    let idx = 1;
    while (curr <= end && idx <= 31) {
        const iso = curr.toISOString().slice(0, 10);
        const dayName = curr.toLocaleDateString('es-CO', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
        });
        days.push({
            iso,
            label: `Día ${idx}`,
            subtitle: dayName,
        });
        curr.setDate(curr.getDate() + 1);
        idx += 1;
    }
    return days;
};

const THEME_COLOR_MAP = {
    'Sistemas Inteligentes': {
        badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        border: 'border-l-4 border-l-indigo-500',
    },
    'Tecnologias en informática': {
        badge: 'bg-blue-50 text-blue-700 border-blue-200',
        border: 'border-l-4 border-l-blue-500',
    },
    'Educación en informática': {
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        border: 'border-l-4 border-l-emerald-500',
    },
    'Sistemas de software': {
        badge: 'bg-purple-50 text-purple-700 border-purple-200',
        border: 'border-l-4 border-l-purple-500',
    },
    'Software en la práctica': {
        badge: 'bg-teal-50 text-teal-700 border-teal-200',
        border: 'border-l-4 border-l-teal-500',
    },
};

const getThemeStyles = (theme) =>
    THEME_COLOR_MAP[theme] || {
        badge: 'bg-gray-100 text-gray-700 border-gray-200',
        border: 'border-l-4 border-l-brand-500',
    };

export default function Agenda() {
    const { user: currentUser, activeRole, isAdmin, isCommittee } = useAuth();
    const canManageAgenda = isAdmin || isCommittee;

    const [config, setConfig] = useState(null);
    const [rooms, setRooms] = useState([]);
    const [sessions, setSessions] = useState([]);
    const [eligibleArticles, setEligibleArticles] = useState([]);
    const [totalEligibleCount, setTotalEligibleCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [loadedRole, setLoadedRole] = useState(null);
    const requestIdRef = useRef(0);
    const [actionLoading, setActionLoading] = useState(false);
    const [activeAction, setActiveAction] = useState(null);

    // Día seleccionado en pestañas y filtros
    const [selectedDay, setSelectedDay] = useState('');
    const [roomFilter, setRoomFilter] = useState('');
    const [thematicFilter, setThematicFilter] = useState('');
    const [pendingSearch, setPendingSearch] = useState('');

    // Modales de gestión
    const [isConfigOpen, setIsConfigOpen] = useState(false);
    const [isSessionModalOpen, setIsSessionModalOpen] = useState(false);
    const [sessionToEdit, setSessionToEdit] = useState(null);
    const [defaultRoomForSession, setDefaultRoomForSession] = useState('');

    const [isSlotModalOpen, setIsSlotModalOpen] = useState(false);
    const [targetSessionForSlot, setTargetSessionForSlot] = useState(null);
    const [slotToEdit, setSlotToEdit] = useState(null);
    const [preselectedArticleForSlot, setPreselectedArticleForSlot] = useState(null);

    // Modales de confirmación (ConfirmActionModal)
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        confirmText: 'Confirmar',
        loadingText: 'Procesando...',
        variant: 'warning',
        onConfirm: null,
    });

    const fetchOverview = useCallback(async (isManual = false) => {
        const requestId = ++requestIdRef.current;
        setLoading(true);
        setSessions([]);
        setEligibleArticles([]);
        try {
            const res = await getAgendaOverview();
            if (requestIdRef.current !== requestId) return;
            const {
                config: cfg,
                rooms: rms = [],
                sessions: sess = [],
                eligible_articles: elig = [],
                total_eligible_count: totalElig,
            } = res.data;
            setConfig(cfg);
            setRooms(rms);
            setSessions(sess);
            setEligibleArticles(elig);
            setLoadedRole(activeRole);
            const scheduledSlotsCount = sess.reduce(
                (acc, s) => acc + (s.slots?.length || 0),
                0
            );
            setTotalEligibleCount(
                typeof totalElig === 'number'
                    ? totalElig
                    : elig.length + scheduledSlotsCount
            );

            const daysList = buildDaysRange(cfg?.start_date, cfg?.end_date);
            setSelectedDay((prev) => {
                if (prev && daysList.some((d) => d.iso === prev)) return prev;
                return daysList[0]?.iso || '';
            });

            if (isManual) {
                toast.success('Agenda actualizada');
            }
        } catch {
            if (requestIdRef.current === requestId) {
                setLoadedRole(activeRole);
                toast.error('Error al cargar la agenda de la conferencia.');
            }
        } finally {
            if (requestIdRef.current === requestId) {
                setLoading(false);
            }
        }
    }, [activeRole]);

    useEffect(() => {
        setLoading(true);
        setSessions([]);
        setEligibleArticles([]);
        fetchOverview();
    }, [activeRole, fetchOverview]);

    const conferenceDays = useMemo(
        () => buildDaysRange(config?.start_date, config?.end_date),
        [config?.start_date, config?.end_date]
    );

    const isPublished = config?.agenda_status === 'PUBLICADA';

    const extractErrorMessage = (err, fallback) => {
        const data = err?.response?.data;
        if (!data) return fallback;
        if (typeof data === 'string') return data;
        if (data.error) return Array.isArray(data.error) ? data.error[0] : data.error;
        if (data.non_field_errors?.[0]) return data.non_field_errors[0];
        const firstKey = Object.keys(data)[0];
        if (firstKey) {
            const val = data[firstKey];
            return Array.isArray(val) ? val[0] : String(val);
        }
        return fallback;
    };

    // Verifica si un slot pertenece al usuario actual (autor o coautor)
    const isMyPresentation = useCallback(
        (slot) => {
            if (!currentUser) return false;
            if (slot.author_id === currentUser.id) return true;
            const userEmail = (currentUser.email || '').trim().toLowerCase();
            if (userEmail && (slot.author_email || '').trim().toLowerCase() === userEmail) {
                return true;
            }
            return (slot.coauthors || []).some(
                (co) => userEmail && (co.email || '').trim().toLowerCase() === userEmail
            );
        },
        [currentUser]
    );

    // Ejecutar acción con confirmación previa si la agenda está PUBLICADA
    const runWithPublishedGuard = (actionDescription, executeFn) => {
        if (isPublished) {
            setConfirmModal({
                isOpen: true,
                title: 'La agenda ya está PUBLICADA',
                message: (
                    <div className="space-y-2">
                        <p>
                            Estás a punto de <strong>{actionDescription}</strong> mientras la agenda se encuentra en estado <strong>Publicada</strong>.
                        </p>
                        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                            <Mail className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                                Al guardar este cambio, el sistema enviará una notificación automática por correo electrónico a los autores y coautores afectados.
                            </span>
                        </p>
                    </div>
                ),
                confirmText: 'Confirmar y notificar autores',
                variant: 'warning',
                onConfirm: async () => {
                    await executeFn();
                },
            });
        } else {
            executeFn();
        }
    };

    // --- Creación y Edición de Sesiones ---
    const handleOpenCreateSession = (roomId = '') => {
        setSessionToEdit(null);
        setDefaultRoomForSession(roomId);
        setIsSessionModalOpen(true);
    };

    const handleOpenEditSession = (session) => {
        setSessionToEdit(session);
        setDefaultRoomForSession(session.room);
        setIsSessionModalOpen(true);
    };

    const handleSubmitSession = (payload) => {
        const executeSave = async () => {
            setActionLoading(true);
            try {
                if (sessionToEdit) {
                    const res = await updateAgendaSession(sessionToEdit.id, payload);
                    toast.success(
                        res.data?.notifications_sent
                            ? `Sesión actualizada (${res.data.notifications_sent} notificación(es) enviadas)`
                            : 'Sesión actualizada correctamente'
                    );
                } else {
                    await createAgendaSession(payload);
                    toast.success('Sesión temática creada');
                }
                setIsSessionModalOpen(false);
                setSessionToEdit(null);
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                await fetchOverview();
            } catch (err) {
                toast.error(extractErrorMessage(err, 'No se pudo guardar la sesión.'));
            } finally {
                setActionLoading(false);
            }
        };

        if (sessionToEdit && (sessionToEdit.slots?.length || 0) > 0) {
            runWithPublishedGuard(`modificar la sesión "${sessionToEdit.title}"`, executeSave);
        } else {
            executeSave();
        }
    };

    const handleDeleteSession = (session) => {
        const hasSlots = (session.slots?.length || 0) > 0;
        setConfirmModal({
            isOpen: true,
            title: 'Eliminar sesión temática',
            message: (
                <div className="space-y-2">
                    <p>
                        ¿Estás seguro de eliminar la sesión <strong>{session.title}</strong> ({session.thematic_line}) en <strong>{session.room_name}</strong>?
                    </p>
                    {hasSlots && (
                        <p className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                                Esta sesión tiene {session.slots.length} ponencia(s) asignadas que volverán al panel de artículos pendientes de programar.
                            </span>
                        </p>
                    )}
                </div>
            ),
            confirmText: 'Sí, eliminar sesión',
            variant: 'danger',
            onConfirm: async () => {
                setActionLoading(true);
                try {
                    await deleteAgendaSession(session.id);
                    toast.success('Sesión eliminada');
                    setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                    await fetchOverview();
                } catch (err) {
                    toast.error(extractErrorMessage(err, 'Error al eliminar la sesión.'));
                } finally {
                    setActionLoading(false);
                }
            },
        });
    };

    // --- Asignación, Edición y Eliminación de Ponencias (Slots) ---
    const handleOpenAssignSlot = (session = null, article = null) => {
        setSlotToEdit(null);
        setTargetSessionForSlot(session);
        setPreselectedArticleForSlot(article);
        setIsSlotModalOpen(true);
    };

    const handleOpenEditSlot = (slot, session) => {
        setSlotToEdit(slot);
        setTargetSessionForSlot(session);
        setPreselectedArticleForSlot(null);
        setIsSlotModalOpen(true);
    };

    const handleSubmitSlot = (payload) => {
        const executeSaveSlot = async () => {
            setActionLoading(true);
            try {
                if (slotToEdit) {
                    const res = await updateAgendaSlot(slotToEdit.id, payload);
                    toast.success(
                        res.data?.notifications_sent
                            ? `Horario actualizado y autor notificado por correo`
                            : 'Ponencia actualizada correctamente'
                    );
                } else {
                    const res = await createAgendaSlot(payload);
                    toast.success(
                        res.data?.notifications_sent
                            ? `Ponencia programada y autor notificado por correo`
                            : 'Ponencia asignada a la sesión'
                    );
                }
                setIsSlotModalOpen(false);
                setSlotToEdit(null);
                setPreselectedArticleForSlot(null);
                setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                await fetchOverview();
            } catch (err) {
                toast.error(extractErrorMessage(err, 'No se pudo programar la ponencia.'));
            } finally {
                setActionLoading(false);
            }
        };

        const actionText = slotToEdit
            ? `modificar el horario de la ponencia "${slotToEdit.article_title}"`
            : 'programar una nueva ponencia en la agenda publicada';

        runWithPublishedGuard(actionText, executeSaveSlot);
    };

    const handleDeleteSlot = (slot) => {
        setConfirmModal({
            isOpen: true,
            title: 'Retirar ponencia de la sesión',
            message: (
                <div className="space-y-2">
                    <p>
                        ¿Deseas retirar la ponencia <strong>"{slot.article_title}"</strong> ({formatTime(slot.start_time)} - {formatTime(slot.end_time)})?
                    </p>
                    <p className="text-xs text-gray-500">
                        El artículo volverá al listado de artículos pendientes de programar.
                    </p>
                    {isPublished && (
                        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                            <Mail className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                                Dado que la agenda ya está PUBLICADA, se enviará una notificación por correo a los autores informando el cambio.
                            </span>
                        </p>
                    )}
                </div>
            ),
            confirmText: isPublished ? 'Retirar y notificar autores' : 'Retirar ponencia',
            variant: 'danger',
            onConfirm: async () => {
                setActionLoading(true);
                try {
                    await deleteAgendaSlot(slot.id);
                    toast.success('Asignación eliminada de la sesión');
                    setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                    await fetchOverview();
                } catch (err) {
                    toast.error(extractErrorMessage(err, 'No se pudo retirar la ponencia.'));
                } finally {
                    setActionLoading(false);
                }
            },
        });
    };

    // --- Sugerir Agenda Automática ---
    const handleAutoGenerateClick = () => {
        setConfirmModal({
            isOpen: true,
            title: 'Sugerir Agenda Automática',
            message: (
                <div className="space-y-2">
                    <p>
                        El sistema generará una propuesta inicial de agenda en estado <strong>Borrador</strong> agrupando los artículos con aval por línea temática y distribuyéndolos en los días, salas activas y franjas horarias disponibles (respetando el bloque de almuerzo y evitando cruces de autores).
                    </p>
                    {sessions.length > 0 && (
                        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                                Esta acción reemplazará las sesiones y asignaciones actuales por la nueva propuesta automática en estado Borrador.
                            </span>
                        </p>
                    )}
                </div>
            ),
            confirmText: 'Generar propuesta automática',
            loadingText: 'Generando...',
            variant: 'warning',
            onConfirm: async () => {
                setActionLoading(true);
                setActiveAction('auto-generate');
                try {
                    const res = await autoGenerateAgenda();
                    toast.success(res.data?.message || 'Propuesta automática generada');
                    setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                    await fetchOverview();
                } catch (err) {
                    toast.error(
                        extractErrorMessage(err, 'No fue posible generar la agenda automática.')
                    );
                } finally {
                    setActionLoading(false);
                    setActiveAction(null);
                }
            },
        });
    };

    // --- Publicar Agenda Oficial ---
    const handlePublishClick = () => {
        setConfirmModal({
            isOpen: true,
            title: 'Publicar Agenda Oficial de la Conferencia',
            message: (
                <div className="space-y-2">
                    <p>
                        ¿Confirmas que deseas cambiar el estado de la agenda a <strong>PUBLICADA</strong>?
                    </p>
                    <p className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
                        <Megaphone className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                            La programación será visible inmediatamente para todos los autores y se enviarán notificaciones por correo electrónico con la fecha, sala y hora asignada a cada ponencia.
                        </span>
                    </p>
                </div>
            ),
            confirmText: 'Publicar Agenda y Notificar',
            loadingText: 'Publicando...',
            variant: 'warning',
            onConfirm: async () => {
                setActionLoading(true);
                setActiveAction('publish');
                try {
                    const res = await publishAgenda();
                    toast.success(res.data?.message || 'Agenda publicada exitosamente');
                    setConfirmModal((prev) => ({ ...prev, isOpen: false }));
                    await fetchOverview();
                } catch (err) {
                    toast.error(extractErrorMessage(err, 'No se pudo publicar la agenda.'));
                } finally {
                    setActionLoading(false);
                    setActiveAction(null);
                }
            },
        });
    };

    // Filtrado de salas y sesiones para el día activo
    const activeRooms = useMemo(
        () => rooms.filter((r) => r.is_active),
        [rooms]
    );

    const visibleRooms = useMemo(() => {
        if (!roomFilter) return activeRooms;
        return activeRooms.filter((r) => String(r.id) === String(roomFilter));
    }, [activeRooms, roomFilter]);

    const daySessions = useMemo(() => {
        return sessions.filter((s) => {
            if (selectedDay && s.date !== selectedDay) return false;
            if (roomFilter && String(s.room) !== String(roomFilter)) return false;
            if (thematicFilter && s.thematic_line !== thematicFilter) return false;
            return true;
        });
    }, [sessions, selectedDay, roomFilter, thematicFilter]);

    const filteredEligibleArticles = useMemo(() => {
        const q = pendingSearch.trim().toLowerCase();
        return eligibleArticles.filter((a) => {
            if (thematicFilter && a.thematic_line !== thematicFilter) return false;
            if (!q) return true;
            const titleMatch = (a.title || '').toLowerCase().includes(q);
            const authorMatch = (a.author_name || '').toLowerCase().includes(q);
            const coauthorMatch = (a.coauthors || []).some((c) =>
                `${c.first_name || ''} ${c.last_name || ''}`.toLowerCase().includes(q)
            );
            return titleMatch || authorMatch || coauthorMatch;
        });
    }, [eligibleArticles, pendingSearch, thematicFilter]);

    const totalScheduledSlotsCount = useMemo(
        () => sessions.reduce((acc, s) => acc + (s.slots?.length || 0), 0),
        [sessions]
    );

    const canAutoGenerate =
        activeRooms.length > 0 &&
        (eligibleArticles.length > 0 || totalScheduledSlotsCount > 0);
    const canPublishAgenda = totalScheduledSlotsCount > 0;

    const hasDatesDefined = Boolean(config?.start_date && config?.end_date);
    const hasDailyTimeDefined = Boolean(
        config?.daily_start_time && config?.daily_end_time
    );
    const hasLunchTimeDefined = Boolean(
        config?.lunch_start_time && config?.lunch_end_time
    );

    const lunchStart = formatTime(config?.lunch_start_time || '12:00');
    const lunchEnd = formatTime(config?.lunch_end_time || '14:00');

    // Contar cuántas ponencias propias tiene el autor en toda la agenda publicada
    const myPresentationsCount = useMemo(() => {
        let count = 0;
        sessions.forEach((sess) => {
            (sess.slots || []).forEach((slot) => {
                if (isMyPresentation(slot)) count += 1;
            });
        });
        return count;
    }, [sessions, isMyPresentation]);

    const showDraftBanner = !loading && !canManageAgenda && !isPublished;

    return (
        <div className="flex flex-col gap-6 transition-opacity duration-200">
            {/* Cabecera persistente desde el primer instante */}
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between lg:gap-10">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-2xl font-bold text-gray-800">
                            Agenda de la Conferencia
                        </h2>
                        {!loading && config && (canManageAgenda || isPublished) && (
                            <span
                                data-testid="agenda-status-badge"
                                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                                    isPublished
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                        : 'border-amber-300 bg-amber-50 text-amber-800'
                                }`}
                            >
                                <span
                                    className={`size-2 rounded-full ${
                                        isPublished ? 'bg-emerald-500' : 'bg-amber-500'
                                    }`}
                                />
                                {isPublished ? 'Publicada' : 'Borrador'}
                            </span>
                        )}
                        {!loading && !canManageAgenda && isPublished && myPresentationsCount > 0 && (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                                <Star className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Tienes {myPresentationsCount} ponencia(s) programada(s)</span>
                            </span>
                        )}
                    </div>

                    {loading || showDraftBanner ? (
                        <p className="mt-1.5 text-sm text-gray-500">
                            Consulta los horarios, salas y sesiones temáticas de presentación de ponencias.
                        </p>
                    ) : (
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200/80 bg-white px-2.5 py-1">
                                <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                <span>Fechas:</span>
                                <strong className="font-semibold text-slate-800">
                                    {hasDatesDefined
                                        ? `${config.start_date} a ${config.end_date}`
                                        : 'Sin definir'}
                                </strong>
                            </span>

                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200/80 bg-white px-2.5 py-1">
                                <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                <span>Jornada:</span>
                                <strong className="font-semibold text-slate-800">
                                    {hasDailyTimeDefined
                                        ? `${formatTime(config.daily_start_time)} - ${formatTime(config.daily_end_time)}`
                                        : 'Sin definir'}
                                </strong>
                            </span>

                            {hasLunchTimeDefined && (
                                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200/80 bg-white px-2.5 py-1">
                                    <Utensils className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                    <span>Almuerzo:</span>
                                    <strong className="font-semibold text-slate-800">
                                        {lunchStart} - {lunchEnd}
                                    </strong>
                                </span>
                            )}

                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200/80 bg-white px-2.5 py-1">
                                <Timer className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                                <span>Ponencia:</span>
                                <strong className="font-semibold text-slate-800">
                                    {config?.presentation_duration_minutes || 45} min
                                </strong>
                            </span>

                            {config?.published_at && (
                                <span className="whitespace-nowrap text-[11px] text-slate-400">
                                    (Publicada el {new Date(config.published_at).toLocaleString()})
                                </span>
                            )}
                        </div>
                    )}
                </div>

                {/* Botones de Acción (visibles desde el inicio) */}
                <div className="flex flex-col items-start lg:items-end gap-2 shrink-0">
                    {/* Fila superior: Control y configuración */}
                    <div className="flex flex-wrap items-center justify-start lg:justify-end gap-2">
                        {canManageAgenda && (
                            <button
                                type="button"
                                onClick={() => setIsConfigOpen(true)}
                                disabled={loading || actionLoading}
                                className="h-9 px-3.5 inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-xs font-medium leading-none whitespace-nowrap text-gray-700 shadow-xs transition-colors cursor-pointer hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>Horarios, Almuerzo y Salas</span>
                            </button>
                        )}

                        <Tooltip
                            text="Actualizar agenda"
                            position="bottom"
                            align="right"
                        >
                            <button
                                type="button"
                                onClick={() => fetchOverview(true)}
                                disabled={loading || actionLoading}
                                aria-label="Actualizar agenda"
                                className="h-9 px-3.5 inline-flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-xs font-medium leading-none whitespace-nowrap text-gray-700 shadow-xs transition-colors cursor-pointer hover:bg-gray-50 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                <RefreshCw
                                    className={`w-4 h-4 shrink-0 ${loading ? 'animate-spin text-brand-600' : ''}`}
                                    aria-hidden="true"
                                />
                                <span>Actualizar</span>
                            </button>
                        </Tooltip>
                    </div>

                    {/* Fila inferior: Flujo de armado y publicación */}
                    {canManageAgenda && (
                        <div className="flex flex-wrap items-center justify-start lg:justify-end gap-2">
                            <Tooltip
                                text={
                                    activeRooms.length === 0
                                        ? 'Configura al menos una sala activa para sugerir la agenda'
                                        : eligibleArticles.length === 0
                                        ? 'No hay artículos con aval pendientes de programar'
                                        : 'Generar propuesta automática de agenda'
                                }
                                position="bottom"
                                align="center"
                            >
                                <LoadingButton
                                    type="button"
                                    onClick={handleAutoGenerateClick}
                                    loading={activeAction === 'auto-generate'}
                                    loadingText="Generando..."
                                    disabled={
                                        loading ||
                                        actionLoading ||
                                        activeRooms.length === 0 ||
                                        eligibleArticles.length === 0
                                    }
                                    icon={Sparkles}
                                    variant="indigo-soft"
                                    size="header"
                                >
                                    Sugerir Agenda Automática
                                </LoadingButton>
                            </Tooltip>

                            <Tooltip
                                text={
                                    activeRooms.length === 0
                                        ? 'Configura al menos una sala activa para crear sesiones'
                                        : 'Crear nueva sesión temática'
                                }
                                position="bottom"
                                align="center"
                            >
                                <button
                                    type="button"
                                    onClick={() => handleOpenCreateSession()}
                                    disabled={loading || actionLoading || activeRooms.length === 0}
                                    className="h-9 px-3.5 inline-flex items-center justify-center gap-2 rounded-xl border border-brand-200 bg-brand-50 text-xs font-medium leading-none whitespace-nowrap text-brand-700 transition-colors cursor-pointer hover:bg-brand-100 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    <span>Nueva Sesión</span>
                                </button>
                            </Tooltip>

                            <Tooltip
                                text={
                                    !canPublishAgenda
                                        ? 'Debes programar al menos una ponencia antes de publicar la agenda'
                                        : 'Publicar agenda oficial y notificar a los autores'
                                }
                                position="bottom"
                                align="right"
                            >
                                <LoadingButton
                                    type="button"
                                    onClick={handlePublishClick}
                                    loading={activeAction === 'publish'}
                                    loadingText="Publicando..."
                                    disabled={loading || actionLoading || !canPublishAgenda}
                                    icon={Megaphone}
                                    variant="success"
                                    size="header"
                                >
                                    Publicar Agenda
                                </LoadingButton>
                            </Tooltip>
                        </div>
                    )}
                </div>
            </div>

            {(loading || loadedRole !== activeRole) ? (
                <AgendaSkeleton />
            ) : showDraftBanner ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-10 text-center shadow-xs">
                    <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                        <CalendarDays className="w-7 h-7 shrink-0" aria-hidden="true" />
                    </div>
                    <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                        ESTADO: EN ELABORACIÓN (BORRADOR)
                    </span>
                    <h3 className="mt-3 text-lg font-bold text-gray-800">
                        La programación oficial aún no ha sido publicada
                    </h3>
                    <p className="mx-auto mt-1.5 max-w-xl text-sm text-gray-600">
                        El Comité Científico se encuentra organizando las sesiones por línea temática, salas y horarios de presentación. Recibirás una notificación por correo electrónico tan pronto como la agenda oficial sea publicada.
                    </p>
                </div>
            ) : (
                <>
                    {/* Pestañas por cada día de la conferencia + Filtros */}
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-xs">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    {/* Pestañas de Días o Texto Guía */}
                    {conferenceDays.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                            {conferenceDays.map((day) => {
                                const isSelected = selectedDay === day.iso;
                                const countForDay = sessions.filter((s) => s.date === day.iso).length;
                                return (
                                    <button
                                        key={day.iso}
                                        type="button"
                                        onClick={() => setSelectedDay(day.iso)}
                                        className={`flex flex-col items-start rounded-xl border px-3.5 py-2 text-left transition ${
                                            isSelected
                                                ? 'border-brand-500 bg-brand-50 text-brand-700 shadow-2xs'
                                                : 'border-gray-200 bg-gray-50/70 text-gray-600 hover:bg-gray-100'
                                        }`}
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-bold">{day.label}</span>
                                            <span
                                                className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                                                    isSelected
                                                        ? 'bg-brand-100 text-brand-700'
                                                        : 'bg-gray-200 text-gray-600'
                                                }`}
                                            >
                                                {countForDay}
                                            </span>
                                        </div>
                                        <span className="text-[11px] capitalize opacity-80">
                                            {day.subtitle} ({day.iso})
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
                            <Calendar className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Configura las fechas del evento para ver los días</span>
                        </div>
                    )}

                    {/* Filtros por Sala y Línea Temática */}
                    <div className="flex flex-wrap items-center gap-2.5">
                        <select
                            value={roomFilter}
                            onChange={(e) => setRoomFilter(e.target.value)}
                            aria-label="Filtrar por sala"
                            className="h-9 rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                        >
                            <option value="">Todas las salas ({activeRooms.length})</option>
                            {activeRooms.map((r) => (
                                <option key={r.id} value={r.id}>
                                    {r.name}
                                </option>
                            ))}
                        </select>

                        <select
                            value={thematicFilter}
                            onChange={(e) => setThematicFilter(e.target.value)}
                            aria-label="Filtrar por línea temática"
                            className="h-9 rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                        >
                            <option value="">Todas las líneas temáticas</option>
                            {THEMATIC_LINES.map((line) => (
                                <option key={line} value={line}>
                                    {line}
                                </option>
                            ))}
                        </select>

                        {(roomFilter || thematicFilter) && (
                            <button
                                type="button"
                                onClick={() => {
                                    setRoomFilter('');
                                    setThematicFilter('');
                                }}
                                className="h-9 rounded-lg border border-gray-300 bg-gray-50 px-3 text-xs font-medium text-gray-600 hover:bg-gray-100"
                            >
                                Limpiar filtros
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Layout Principal: Panel de Artículos con Aval pendientes (solo Comité/Admin) + Grilla por Salas y Franjas */}
            <div
                className={`grid grid-cols-1 gap-6 ${
                    canManageAgenda ? 'xl:grid-cols-12' : ''
                }`}
            >
                {/* PANEL LATERAL: Artículos con Aval pendientes de programar (Comité / Admin) */}
                {canManageAgenda && (
                    <aside className="xl:col-span-4 flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-xs h-fit">
                        <div className="flex items-center justify-between border-b pb-3">
                            <div>
                                <h3 className="inline-flex items-center gap-2 text-sm font-bold text-gray-800">
                                    <FileText className="w-5 h-5 shrink-0" aria-hidden="true" />
                                    <span>Artículos con Aval Pendientes</span>
                                </h3>
                                <p className="text-[11px] text-gray-500">
                                    Elegibles para programar ({eligibleArticles.length} pendiente(s))
                                </p>
                            </div>
                            <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700 border border-brand-200">
                                {eligibleArticles.length}
                            </span>
                        </div>

                        {/* Búsqueda rápida por título o autor en el panel de pendientes */}
                        <input
                            type="search"
                            value={pendingSearch}
                            onChange={(e) => setPendingSearch(e.target.value)}
                            placeholder="Buscar por título o autor..."
                            aria-label="Buscar artículo pendiente por título o autor"
                            className="h-9 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                        />

                        <div className="flex max-h-[540px] flex-col gap-2.5 overflow-y-auto pr-1">
                            {filteredEligibleArticles.length === 0 ? (
                                <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 p-6 text-center text-xs text-gray-500">
                                    {totalEligibleCount === 0 ? (
                                        'Aún no hay artículos con aval de presentación listos para programar'
                                    ) : eligibleArticles.length === 0 ? (
                                        <span className="inline-flex items-center justify-center gap-1.5">
                                            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
                                            <span>Todos los artículos con aval ya están programados en la agenda.</span>
                                        </span>
                                    ) : (
                                        'No se encontraron artículos pendientes con los criterios de búsqueda.'
                                    )}
                                </div>
                            ) : (
                                filteredEligibleArticles.map((art) => {
                                    const themeStyle = getThemeStyles(art.thematic_line);
                                    return (
                                        <div
                                            key={art.id}
                                            className={`rounded-xl border border-gray-200 bg-white p-3 shadow-2xs transition hover:border-brand-300 ${themeStyle.border}`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <span
                                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${themeStyle.badge}`}
                                                >
                                                    {art.thematic_line}
                                                </span>
                                                <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
                                                    {art.status === 'CON_AVAL_PUBLICACION'
                                                        ? 'Aval Publicación'
                                                        : art.status === 'FINAL_ENTREGADO'
                                                        ? 'Final Entregado'
                                                        : 'Aval Presentación'}
                                                </span>
                                            </div>
                                            <p className="mt-1.5 text-xs font-bold text-gray-800 line-clamp-2">
                                                {art.title}
                                            </p>
                                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-gray-500">
                                                <UserAvatar
                                                    src={
                                                        art.author === currentUser?.id
                                                            ? currentUser?.avatar || art.author_avatar
                                                            : art.author_avatar
                                                    }
                                                    name={art.author_name}
                                                    size="xs"
                                                    variant="brand"
                                                />
                                                <span className="truncate">
                                                    Autor: <strong className="text-gray-700">{art.author_name}</strong>
                                                </span>
                                            </div>
                                            {art.coauthors?.length > 0 && (
                                                <p className="text-[10px] text-gray-400 truncate">
                                                    +{art.coauthors.length} coautor(es)
                                                </p>
                                            )}
                                            <div className="mt-2.5 flex justify-end">
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenAssignSlot(null, art)}
                                                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 border border-brand-200 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100 transition"
                                                >
                                                    <Calendar className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                    <span>Programar en sesión</span>
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </aside>
                )}

                {/* VISTA ORGANIZADA POR SALAS Y FRANJAS HORARIAS (Mañana / Almuerzo / Tarde) */}
                <div className={canManageAgenda ? 'xl:col-span-8' : 'w-full'}>
                    {activeRooms.length === 0 ? (
                        <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center">
                            <p className="text-sm font-semibold text-gray-700">
                                No hay salas activas configuradas para la conferencia.
                            </p>
                            {canManageAgenda && (
                                <button
                                    type="button"
                                    onClick={() => setIsConfigOpen(true)}
                                    className="mt-3 rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600"
                                >
                                    Configurar Salas y Horarios
                                </button>
                            )}
                        </div>
                    ) : (
                        <div
                            className={`grid grid-cols-1 gap-5 ${
                                visibleRooms.length > 1 ? 'lg:grid-cols-2' : ''
                            }`}
                        >
                            {visibleRooms.map((room) => {
                                const roomSessions = daySessions
                                    .filter((s) => Number(s.room) === Number(room.id))
                                    .sort((a, b) =>
                                        String(a.start_time).localeCompare(String(b.start_time))
                                    );

                                const morningSessions = roomSessions.filter(
                                    (s) => formatTime(s.end_time) <= lunchStart
                                );
                                const afternoonSessions = roomSessions.filter(
                                    (s) => formatTime(s.end_time) > lunchStart
                                );

                                const renderSessionCard = (sess) => {
                                    const themeStyle = getThemeStyles(sess.thematic_line);
                                    const sortedSlots = [...(sess.slots || [])].sort((a, b) =>
                                        String(a.start_time).localeCompare(String(b.start_time))
                                    );

                                    return (
                                        <div
                                            key={sess.id}
                                            className={`rounded-xl border border-gray-200 bg-white p-3.5 shadow-2xs ${themeStyle.border}`}
                                        >
                                            {/* Cabecera de la Sesión */}
                                            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-gray-100 pb-2.5">
                                                <div>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="inline-flex items-center gap-1.5 rounded bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-800">
                                                            <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                            <span>{formatTime(sess.start_time)} - {formatTime(sess.end_time)}</span>
                                                        </span>
                                                        <span
                                                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${themeStyle.badge}`}
                                                        >
                                                            {sess.thematic_line}
                                                        </span>
                                                    </div>
                                                    <h4 className="mt-1 text-sm font-bold text-gray-800">
                                                        {sess.title}
                                                    </h4>
                                                </div>

                                                {canManageAgenda && (
                                                    <div className="flex items-center gap-1">
                                                        <Tooltip text="Asignar artículo a esta sesión" position="top" align="right">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenAssignSlot(sess, null)}
                                                                className="rounded-lg bg-brand-50 border border-brand-200 px-2 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                                                            >
                                                                + Ponencia
                                                            </button>
                                                        </Tooltip>
                                                        <Tooltip text="Editar sesión" position="top" align="right">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenEditSession(sess)}
                                                                aria-label="Editar sesión"
                                                                className="inline-flex items-center justify-center rounded-lg p-1.5 text-xs text-blue-600 hover:bg-blue-50"
                                                            >
                                                                <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                            </button>
                                                        </Tooltip>
                                                        <Tooltip text="Eliminar sesión" position="top" align="right">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteSession(sess)}
                                                                aria-label="Eliminar sesión"
                                                                className="inline-flex items-center justify-center rounded-lg p-1.5 text-xs text-rose-600 hover:bg-rose-50"
                                                            >
                                                                <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                            </button>
                                                        </Tooltip>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Lista de Ponencias (Slots) dentro de la Sesión */}
                                            <div className="mt-2.5 flex flex-col gap-2">
                                                {sortedSlots.length === 0 ? (
                                                    <p className="rounded-lg border border-dashed border-gray-200 bg-gray-50/70 py-3 text-center text-xs text-gray-400">
                                                        Sin ponencias asignadas en esta sesión.
                                                    </p>
                                                ) : (
                                                    sortedSlots.map((slot) => {
                                                        const mine = isMyPresentation(slot);
                                                        return (
                                                            <div
                                                                key={slot.id}
                                                                className={`rounded-lg border p-2.5 text-xs transition ${
                                                                    mine
                                                                        ? 'border-brand-400 bg-brand-50/60 ring-1 ring-brand-300'
                                                                        : 'border-gray-200 bg-gray-50/60'
                                                                }`}
                                                            >
                                                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <span className="rounded bg-white border border-gray-200 px-2 py-0.5 font-bold text-gray-800">
                                                                            {formatTime(slot.start_time)} - {formatTime(slot.end_time)}
                                                                        </span>
                                                                        {mine && (
                                                                            <span
                                                                                data-testid="my-presentation-badge"
                                                                                className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-0.5 text-[10px] font-bold text-white shadow-2xs"
                                                                            >
                                                                                <Star className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                                                                <span>Mi Ponencia</span>
                                                                            </span>
                                                                        )}
                                                                    </div>

                                                                    {canManageAgenda && (
                                                                        <div className="flex items-center gap-1">
                                                                            <Tooltip text="Editar horario o ponente" position="top" align="right">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() =>
                                                                                        handleOpenEditSlot(slot, sess)
                                                                                    }
                                                                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-blue-600 hover:bg-blue-100/60"
                                                                                >
                                                                                    <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                                                                    <span>Editar</span>
                                                                                </button>
                                                                            </Tooltip>
                                                                            <Tooltip text="Eliminar asignación" position="top" align="right">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleDeleteSlot(slot)}
                                                                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-rose-600 hover:bg-rose-100/60"
                                                                                >
                                                                                    <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                                                                    <span>Quitar</span>
                                                                                </button>
                                                                            </Tooltip>
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                <p className="mt-1.5 font-bold text-gray-900">
                                                                    {slot.article_title}
                                                                </p>
                                                                {slot.article_abstract && (
                                                                    <details className="mt-1 group">
                                                                        <summary className="cursor-pointer select-none text-[11px] font-medium text-brand-700 hover:underline">
                                                                            Ver resumen del artículo
                                                                        </summary>
                                                                        <p className="mt-1 rounded-md border border-gray-200/80 bg-white p-2 text-[11px] leading-relaxed text-gray-600">
                                                                            {slot.article_abstract}
                                                                        </p>
                                                                    </details>
                                                                )}
                                                                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-gray-600">
                                                                    <UserAvatar
                                                                        src={
                                                                            slot.author_id === currentUser?.id
                                                                                ? currentUser?.avatar || slot.author_avatar
                                                                                : slot.author_avatar
                                                                        }
                                                                        name={slot.presenter || slot.author_name}
                                                                        size="xs"
                                                                        variant="brand"
                                                                    />
                                                                    <span className="inline-flex items-center gap-1">
                                                                        <Mic className="w-3.5 h-3.5 shrink-0 text-gray-500" aria-hidden="true" />
                                                                        <span>
                                                                            Ponente:{' '}
                                                                            <strong className="text-gray-800">
                                                                                {slot.presenter || slot.author_name}
                                                                            </strong>
                                                                        </span>
                                                                    </span>
                                                                </div>
                                                                {slot.coauthors?.length > 0 && (
                                                                    <p className="mt-0.5 text-[10px] text-gray-500">
                                                                        Coautores:{' '}
                                                                        {slot.coauthors
                                                                            .map((c) => `${c.first_name} ${c.last_name}`)
                                                                            .join(', ')}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        </div>
                                    );
                                };

                                return (
                                    <div
                                        key={room.id}
                                        className="flex flex-col rounded-2xl border border-gray-200 bg-white shadow-xs overflow-hidden"
                                    >
                                        {/* Encabezado de la Sala */}
                                        <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50 px-4 py-3">
                                            <div>
                                                <h3 className="inline-flex items-center gap-2 text-sm font-bold text-gray-800">
                                                    <Building2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                                                    <span>{room.name}</span>
                                                </h3>
                                                <p className="text-[11px] text-gray-500">
                                                    Capacidad: {room.capacity} asistentes · {roomSessions.length} sesión(es)
                                                </p>
                                            </div>
                                            {canManageAgenda && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenCreateSession(room.id)}
                                                    className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 transition"
                                                >
                                                    + Sesión aquí
                                                </button>
                                            )}
                                        </div>

                                        <div className="flex flex-col gap-3 p-4">
                                            {/* Franja de la Mañana */}
                                            <div className="flex flex-col gap-2.5">
                                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                                    <Sun className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                    <span>Franja Mañana ({formatTime(config?.daily_start_time)} - {lunchStart})</span>
                                                </span>
                                                {morningSessions.length === 0 ? (
                                                    <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 p-4 text-center text-xs text-gray-400">
                                                        Sin sesiones programadas en la mañana.
                                                    </div>
                                                ) : (
                                                    morningSessions.map(renderSessionCard)
                                                )}
                                            </div>

                                            {/* Bloque Visual de Almuerzo */}
                                            <div
                                                data-testid="lunch-break-block"
                                                className="my-1 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900"
                                            >
                                                <div className="flex items-center gap-2 font-semibold">
                                                    <Utensils className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                    <span>Receso de Almuerzo</span>
                                                </div>
                                                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                                                    {lunchStart} - {lunchEnd}
                                                </span>
                                            </div>

                                            {/* Franja de la Tarde */}
                                            <div className="flex flex-col gap-2.5">
                                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                                                    <Sunset className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                    <span>Franja Tarde ({lunchEnd} - {formatTime(config?.daily_end_time)})</span>
                                                </span>
                                                {afternoonSessions.length === 0 ? (
                                                    <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 p-4 text-center text-xs text-gray-400">
                                                        Sin sesiones programadas en la tarde.
                                                    </div>
                                                ) : (
                                                    afternoonSessions.map(renderSessionCard)
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
                </>
            )}

            {/* Modales de Configuración y Gestión */}
            <ScheduleConfigModal
                isOpen={isConfigOpen}
                onClose={() => setIsConfigOpen(false)}
                config={config}
                rooms={rooms}
                onSaved={fetchOverview}
            />

            <SessionModal
                isOpen={isSessionModalOpen}
                onClose={() => {
                    setIsSessionModalOpen(false);
                    setSessionToEdit(null);
                }}
                onSubmitSession={handleSubmitSession}
                sessionToEdit={sessionToEdit}
                rooms={rooms}
                defaultDate={selectedDay}
                defaultRoomId={defaultRoomForSession}
                config={config}
                saving={actionLoading}
            />

            <SlotModal
                isOpen={isSlotModalOpen}
                onClose={() => {
                    setIsSlotModalOpen(false);
                    setSlotToEdit(null);
                    setPreselectedArticleForSlot(null);
                }}
                onSubmitSlot={handleSubmitSlot}
                session={targetSessionForSlot}
                slotToEdit={slotToEdit}
                preselectedArticle={preselectedArticleForSlot}
                eligibleArticles={eligibleArticles}
                sessions={sessions}
                config={config}
                saving={actionLoading}
            />

            <ConfirmActionModal
                isOpen={confirmModal.isOpen}
                onClose={() => !actionLoading && setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
                onConfirm={confirmModal.onConfirm}
                title={confirmModal.title}
                message={confirmModal.message}
                confirmText={confirmModal.confirmText}
                loadingText={confirmModal.loadingText || 'Procesando...'}
                variant={confirmModal.variant}
                loading={actionLoading}
            />
        </div>
    );
}
