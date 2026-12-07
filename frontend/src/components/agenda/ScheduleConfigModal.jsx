import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
    saveAgendaConfig,
    createRoom,
    updateRoom,
    deleteRoom,
} from '../../api/agendaApi';

const formatTimeForInput = (timeStr, fallback = '08:00') => {
    if (!timeStr) return fallback;
    return String(timeStr).slice(0, 5);
};

export default function ScheduleConfigModal({
    isOpen,
    onClose,
    config,
    rooms = [],
    onSaved,
}) {
    const [activeTab, setActiveTab] = useState('schedule');
    const [form, setForm] = useState({
        start_date: '',
        end_date: '',
        daily_start_time: '08:00',
        daily_end_time: '18:00',
        lunch_start_time: '12:00',
        lunch_end_time: '14:00',
        presentation_duration_minutes: 45,
    });
    const [savingConfig, setSavingConfig] = useState(false);

    // Estado para creación/edición de salas
    const [newRoomName, setNewRoomName] = useState('');
    const [newRoomCapacity, setNewRoomCapacity] = useState(60);
    const [editingRoomId, setEditingRoomId] = useState(null);
    const [editRoomForm, setEditRoomForm] = useState({ name: '', capacity: 50, is_active: true });
    const [roomLoading, setRoomLoading] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        if (config) {
            setForm({
                start_date: config.start_date || '',
                end_date: config.end_date || '',
                daily_start_time: formatTimeForInput(config.daily_start_time, '08:00'),
                daily_end_time: formatTimeForInput(config.daily_end_time, '18:00'),
                lunch_start_time: formatTimeForInput(config.lunch_start_time, '12:00'),
                lunch_end_time: formatTimeForInput(config.lunch_end_time, '14:00'),
                presentation_duration_minutes: config.presentation_duration_minutes || 45,
            });
        }
        setEditingRoomId(null);
    }, [isOpen, config]);

    if (!isOpen) return null;

    const handleSaveConfig = async (e) => {
        e.preventDefault();
        if (!form.start_date || !form.end_date) {
            toast.error('Debes indicar la fecha de inicio y fin de la conferencia.');
            return;
        }
        setSavingConfig(true);
        try {
            await saveAgendaConfig({
                ...form,
                presentation_duration_minutes: Number(form.presentation_duration_minutes) || 45,
            });
            toast.success('Configuración de horarios y fechas actualizada');
            if (onSaved) await onSaved();
            onClose();
        } catch (err) {
            const data = err.response?.data || {};
            const firstMsg =
                data.end_date?.[0] ||
                data.daily_end_time?.[0] ||
                data.lunch_end_time?.[0] ||
                data.lunch_start_time?.[0] ||
                data.presentation_duration_minutes?.[0] ||
                data.error ||
                'Error al guardar la configuración de horarios.';
            toast.error(firstMsg);
        } finally {
            setSavingConfig(false);
        }
    };

    const handleCreateRoom = async (e) => {
        e.preventDefault();
        if (!newRoomName.trim()) {
            toast.error('Ingresa el nombre de la sala.');
            return;
        }
        setRoomLoading(true);
        try {
            await createRoom({
                name: newRoomName.trim(),
                capacity: Number(newRoomCapacity) || 50,
                is_active: true,
            });
            setNewRoomName('');
            setNewRoomCapacity(60);
            toast.success('Sala agregada correctamente');
            if (onSaved) await onSaved();
        } catch (err) {
            toast.error(
                err.response?.data?.name?.[0] ||
                    err.response?.data?.capacity?.[0] ||
                    'No se pudo crear la sala.'
            );
        } finally {
            setRoomLoading(false);
        }
    };

    const handleStartEditRoom = (room) => {
        setEditingRoomId(room.id);
        setEditRoomForm({
            name: room.name,
            capacity: room.capacity,
            is_active: room.is_active,
        });
    };

    const handleUpdateRoom = async (roomId) => {
        if (!editRoomForm.name.trim()) {
            toast.error('El nombre de la sala es obligatorio.');
            return;
        }
        setRoomLoading(true);
        try {
            await updateRoom(roomId, {
                name: editRoomForm.name.trim(),
                capacity: Number(editRoomForm.capacity) || 50,
                is_active: editRoomForm.is_active,
            });
            setEditingRoomId(null);
            toast.success('Sala actualizada');
            if (onSaved) await onSaved();
        } catch (err) {
            toast.error(
                err.response?.data?.name?.[0] || 'Error al actualizar la sala.'
            );
        } finally {
            setRoomLoading(false);
        }
    };

    const handleToggleRoomActive = async (room) => {
        setRoomLoading(true);
        try {
            await updateRoom(room.id, { is_active: !room.is_active });
            toast.success(room.is_active ? 'Sala desactivada' : 'Sala activada');
            if (onSaved) await onSaved();
        } catch {
            toast.error('No se pudo cambiar el estado de la sala.');
        } finally {
            setRoomLoading(false);
        }
    };

    const handleDeleteRoom = async (room) => {
        setRoomLoading(true);
        try {
            await deleteRoom(room.id);
            toast.success(`Sala "${room.name}" eliminada`);
            if (onSaved) await onSaved();
        } catch {
            toast.error('No se pudo eliminar la sala.');
        } finally {
            setRoomLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
                {/* Encabezado */}
                <div className="mb-4 flex items-center justify-between border-b pb-3">
                    <div>
                        <h3 className="text-lg font-bold text-gray-800">
                            Configurar Horarios, Almuerzo y Salas
                        </h3>
                        <p className="text-xs text-gray-500">
                            Define los días de la conferencia, franja diaria, bloque de almuerzo y salas paralelas.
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

                {/* Pestañas internas */}
                <div className="mb-4 flex border-b border-gray-200">
                    <button
                        type="button"
                        onClick={() => setActiveTab('schedule')}
                        className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                            activeTab === 'schedule'
                                ? 'border-brand-500 text-brand-600'
                                : 'border-transparent text-gray-500 hover:text-gray-700'
                        }`}
                    >
                        🕒 Fechas, Jornada y Almuerzo
                    </button>
                    <button
                        type="button"
                        onClick={() => setActiveTab('rooms')}
                        className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition ${
                            activeTab === 'rooms'
                                ? 'border-brand-500 text-brand-600'
                                : 'border-transparent text-gray-500 hover:text-gray-700'
                        }`}
                    >
                        🏛️ Salas en Paralelo ({rooms.length})
                    </button>
                </div>

                {activeTab === 'schedule' ? (
                    <form onSubmit={handleSaveConfig} className="flex flex-col gap-4 text-sm">
                        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                            <div>
                                <label className="mb-1 block text-xs font-semibold text-gray-700">
                                    Fecha de inicio de conferencia *
                                </label>
                                <input
                                    type="date"
                                    required
                                    value={form.start_date}
                                    onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                                    className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-semibold text-gray-700">
                                    Fecha de fin de conferencia *
                                </label>
                                <input
                                    type="date"
                                    required
                                    value={form.end_date}
                                    onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                                    className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                                />
                            </div>
                        </div>

                        <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                            <p className="mb-2.5 text-xs font-semibold text-gray-700">
                                ☀️ Jornada Diaria de Ponencias
                            </p>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-xs text-gray-600">
                                        Hora inicio de jornada *
                                    </label>
                                    <input
                                        type="time"
                                        required
                                        value={form.daily_start_time}
                                        onChange={(e) =>
                                            setForm({ ...form, daily_start_time: e.target.value })
                                        }
                                        className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs outline-none focus:border-brand-500"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs text-gray-600">
                                        Hora fin de jornada *
                                    </label>
                                    <input
                                        type="time"
                                        required
                                        value={form.daily_end_time}
                                        onChange={(e) =>
                                            setForm({ ...form, daily_end_time: e.target.value })
                                        }
                                        className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs outline-none focus:border-brand-500"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                            <p className="mb-2.5 text-xs font-semibold text-amber-900">
                                🍽️ Franja de Almuerzo (Bloque protegido sin ponencias)
                            </p>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block text-xs text-amber-800">
                                        Inicio de almuerzo *
                                    </label>
                                    <input
                                        type="time"
                                        required
                                        value={form.lunch_start_time}
                                        onChange={(e) =>
                                            setForm({ ...form, lunch_start_time: e.target.value })
                                        }
                                        className="h-10 w-full rounded-lg border border-amber-300 bg-white px-3 text-xs outline-none focus:border-brand-500"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs text-amber-800">
                                        Fin de almuerzo *
                                    </label>
                                    <input
                                        type="time"
                                        required
                                        value={form.lunch_end_time}
                                        onChange={(e) =>
                                            setForm({ ...form, lunch_end_time: e.target.value })
                                        }
                                        className="h-10 w-full rounded-lg border border-amber-300 bg-white px-3 text-xs outline-none focus:border-brand-500"
                                    />
                                </div>
                            </div>
                        </div>

                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-700">
                                Duración estándar por ponencia (minutos) *
                            </label>
                            <input
                                type="number"
                                min={10}
                                max={240}
                                required
                                value={form.presentation_duration_minutes}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        presentation_duration_minutes: e.target.value,
                                    })
                                }
                                className="h-10 w-full max-w-xs rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500"
                            />
                            <p className="mt-1 text-[11px] text-gray-500">
                                Se usa como referencia al sugerir horarios y en la generación automática (ej. 45 min).
                            </p>
                        </div>

                        <div className="mt-2 flex justify-end gap-2 border-t pt-4">
                            <button
                                type="button"
                                onClick={onClose}
                                disabled={savingConfig}
                                className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                            >
                                Cerrar
                            </button>
                            <button
                                type="submit"
                                disabled={savingConfig}
                                className="rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
                            >
                                {savingConfig ? 'Guardando...' : 'Guardar Horarios'}
                            </button>
                        </div>
                    </form>
                ) : (
                    <div className="flex flex-col gap-4">
                        {/* Formulario para crear nueva sala */}
                        <form
                            onSubmit={handleCreateRoom}
                            className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3.5 sm:flex-row sm:items-end"
                        >
                            <div className="flex-1">
                                <label className="mb-1 block text-xs font-semibold text-gray-700">
                                    Nombre de la sala *
                                </label>
                                <input
                                    type="text"
                                    value={newRoomName}
                                    onChange={(e) => setNewRoomName(e.target.value)}
                                    placeholder="Ej. Auditorio Principal, Sala B..."
                                    className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs outline-none focus:border-brand-500"
                                />
                            </div>
                            <div className="w-full sm:w-32">
                                <label className="mb-1 block text-xs font-semibold text-gray-700">
                                    Capacidad
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    value={newRoomCapacity}
                                    onChange={(e) => setNewRoomCapacity(e.target.value)}
                                    className="h-9 w-full rounded-lg border border-gray-300 bg-white px-3 text-xs outline-none focus:border-brand-500"
                                />
                            </div>
                            <button
                                type="submit"
                                disabled={roomLoading}
                                className="h-9 shrink-0 rounded-lg bg-brand-500 px-4 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
                            >
                                + Agregar Sala
                            </button>
                        </form>

                        {/* Lista de salas */}
                        <div className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
                            {rooms.length === 0 ? (
                                <p className="p-6 text-center text-xs text-gray-500">
                                    No hay salas registradas. Agrega al menos una sala para programar sesiones.
                                </p>
                            ) : (
                                rooms.map((room) => (
                                    <div
                                        key={room.id}
                                        className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                                    >
                                        {editingRoomId === room.id ? (
                                            <div className="flex flex-1 flex-wrap items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={editRoomForm.name}
                                                    onChange={(e) =>
                                                        setEditRoomForm({
                                                            ...editRoomForm,
                                                            name: e.target.value,
                                                        })
                                                    }
                                                    className="h-8 flex-1 rounded-lg border border-gray-300 px-2.5 text-xs"
                                                />
                                                <input
                                                    type="number"
                                                    min={1}
                                                    value={editRoomForm.capacity}
                                                    onChange={(e) =>
                                                        setEditRoomForm({
                                                            ...editRoomForm,
                                                            capacity: e.target.value,
                                                        })
                                                    }
                                                    className="h-8 w-24 rounded-lg border border-gray-300 px-2.5 text-xs"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => handleUpdateRoom(room.id)}
                                                    disabled={roomLoading}
                                                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                                                >
                                                    Guardar
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setEditingRoomId(null)}
                                                    className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs text-gray-600 hover:bg-gray-50"
                                                >
                                                    Cancelar
                                                </button>
                                            </div>
                                        ) : (
                                            <>
                                                <div className="flex items-center gap-2.5">
                                                    <span className="font-semibold text-gray-800 text-sm">
                                                        {room.name}
                                                    </span>
                                                    <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-[11px] font-medium text-gray-600">
                                                        Capacidad: {room.capacity}
                                                    </span>
                                                    <span
                                                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                                            room.is_active
                                                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                                : 'bg-gray-100 text-gray-500 border border-gray-200'
                                                        }`}
                                                    >
                                                        {room.is_active ? 'Activa' : 'Inactiva'}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleStartEditRoom(room)}
                                                        className="rounded-lg px-2.5 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50"
                                                    >
                                                        Editar
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleRoomActive(room)}
                                                        className="rounded-lg px-2.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50"
                                                    >
                                                        {room.is_active ? 'Desactivar' : 'Activar'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteRoom(room)}
                                                        className="rounded-lg px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                                                    >
                                                        Eliminar
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="flex justify-end border-t pt-3">
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-lg border border-gray-300 px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
