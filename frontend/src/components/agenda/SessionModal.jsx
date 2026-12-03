import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { THEMATIC_LINES } from '../../api/articleApi';

const formatTimeForInput = (timeStr, fallback = '08:00') => {
    if (!timeStr) return fallback;
    return String(timeStr).slice(0, 5);
};

export default function SessionModal({
    isOpen,
    onClose,
    onSubmitSession,
    sessionToEdit = null,
    rooms = [],
    defaultDate = '',
    defaultRoomId = '',
    config = null,
    saving = false,
}) {
    const activeRooms = rooms.filter((r) => r.is_active);
    const [form, setForm] = useState({
        title: '',
        thematic_line: THEMATIC_LINES[0],
        room: '',
        date: '',
        start_time: '08:00',
        end_time: '12:00',
    });

    useEffect(() => {
        if (!isOpen) return;
        if (sessionToEdit) {
            setForm({
                title: sessionToEdit.title || '',
                thematic_line: sessionToEdit.thematic_line || THEMATIC_LINES[0],
                room: sessionToEdit.room || '',
                date: sessionToEdit.date || defaultDate || '',
                start_time: formatTimeForInput(sessionToEdit.start_time, '08:00'),
                end_time: formatTimeForInput(sessionToEdit.end_time, '12:00'),
            });
        } else {
            const initialRoom = defaultRoomId || (activeRooms[0]?.id ?? '');
            const initialTheme = THEMATIC_LINES[0];
            setForm({
                title: `Sesión ${initialTheme}`,
                thematic_line: initialTheme,
                room: initialRoom,
                date: defaultDate || config?.start_date || '',
                start_time: formatTimeForInput(config?.daily_start_time, '08:00'),
                end_time: formatTimeForInput(config?.lunch_start_time, '12:00'),
            });
        }
    }, [isOpen, sessionToEdit, defaultDate, defaultRoomId, config]);

    if (!isOpen) return null;

    const handleThemeChange = (newTheme) => {
        const autoTitle =
            !sessionToEdit && (!form.title || form.title.startsWith('Sesión '))
                ? `Sesión ${newTheme}`
                : form.title;
        setForm({
            ...form,
            thematic_line: newTheme,
            title: autoTitle,
        });
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!form.title.trim()) {
            toast.error('Ingresa un título para la sesión.');
            return;
        }
        if (!form.room) {
            toast.error('Selecciona una sala activa.');
            return;
        }
        if (!form.date) {
            toast.error('Selecciona la fecha de la sesión.');
            return;
        }
        onSubmitSession({
            title: form.title.trim(),
            thematic_line: form.thematic_line,
            room: Number(form.room),
            date: form.date,
            start_time: form.start_time,
            end_time: form.end_time,
        });
    };

    const hasAssignedSlots = (sessionToEdit?.slots?.length || 0) > 0;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
                <div className="mb-4 flex items-center justify-between border-b pb-3">
                    <div>
                        <h3 className="text-lg font-bold text-gray-800">
                            {sessionToEdit ? 'Editar Sesión Temática' : 'Nueva Sesión Temática'}
                        </h3>
                        <p className="text-xs text-gray-500">
                            Cada sesión agrupa ponencias de una única línea temática en una sala y bloque horario.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
                    >
                        ✕
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col gap-3.5 text-sm">
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700">
                            Línea Temática Exclusiva *
                        </label>
                        <select
                            value={form.thematic_line}
                            disabled={hasAssignedSlots}
                            onChange={(e) => handleThemeChange(e.target.value)}
                            className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500 disabled:bg-gray-100"
                        >
                            {THEMATIC_LINES.map((line) => (
                                <option key={line} value={line}>
                                    {line}
                                </option>
                            ))}
                        </select>
                        {hasAssignedSlots && (
                            <p className="mt-1 text-[11px] text-amber-700">
                                La línea temática está bloqueada porque la sesión ya tiene ponencias asignadas.
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700">
                            Título de la Sesión *
                        </label>
                        <input
                            type="text"
                            required
                            value={form.title}
                            onChange={(e) => setForm({ ...form, title: e.target.value })}
                            placeholder="Ej. Sesión Sistemas Inteligentes #1"
                            className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-700">
                                Sala *
                            </label>
                            <select
                                required
                                value={form.room}
                                onChange={(e) => setForm({ ...form, room: e.target.value })}
                                className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                            >
                                <option value="">Seleccionar sala...</option>
                                {activeRooms.map((r) => (
                                    <option key={r.id} value={r.id}>
                                        {r.name} (Cap. {r.capacity})
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-700">
                                Fecha *
                            </label>
                            <input
                                type="date"
                                required
                                min={config?.start_date || undefined}
                                max={config?.end_date || undefined}
                                value={form.date}
                                onChange={(e) => setForm({ ...form, date: e.target.value })}
                                className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-700">
                                Hora de inicio *
                            </label>
                            <input
                                type="time"
                                required
                                value={form.start_time}
                                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                                className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                            />
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-700">
                                Hora de fin *
                            </label>
                            <input
                                type="time"
                                required
                                value={form.end_time}
                                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                                className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                            />
                        </div>
                    </div>

                    {config && (
                        <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-[11px] text-gray-600">
                            Jornada permitida: <strong>{formatTimeForInput(config.daily_start_time)} - {formatTimeForInput(config.daily_end_time)}</strong> · Almuerzo protegido: <strong>{formatTimeForInput(config.lunch_start_time)} - {formatTimeForInput(config.lunch_end_time)}</strong>
                        </div>
                    )}

                    <div className="mt-2 flex justify-end gap-2 border-t pt-4">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            disabled={saving || activeRooms.length === 0}
                            className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
                        >
                            {saving ? 'Guardando...' : sessionToEdit ? 'Guardar cambios' : 'Crear sesión'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
