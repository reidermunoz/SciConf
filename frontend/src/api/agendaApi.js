import api from './client';

// --- Vista consolidada (config, rooms, sessions, eligible_articles) ---
export const getAgendaOverview = async () => {
    return await api.get('/agenda/overview/');
};

// --- Configuración de horarios, fechas, almuerzo y duración ---
export const getAgendaConfig = async () => {
    return await api.get('/agenda/config/');
};

export const saveAgendaConfig = async (data) => {
    const res = await api.post('/agenda/config/', data);
    window.dispatchEvent(new Event('agenda-config-updated'));
    return res;
};

// --- Gestión de Salas ---
export const getRooms = async (params = {}) => {
    return await api.get('/agenda/rooms/', { params });
};

export const createRoom = async (data) => {
    return await api.post('/agenda/rooms/', data);
};

export const updateRoom = async (id, data) => {
    return await api.patch(`/agenda/rooms/${id}/`, data);
};

export const deleteRoom = async (id) => {
    return await api.delete(`/agenda/rooms/${id}/`);
};

// --- Sesiones Temáticas ---
export const getAgendaSessions = async (params = {}) => {
    return await api.get('/agenda/sessions/', { params });
};

export const createAgendaSession = async (data) => {
    return await api.post('/agenda/sessions/', data);
};

export const updateAgendaSession = async (id, data) => {
    return await api.patch(`/agenda/sessions/${id}/`, data);
};

export const deleteAgendaSession = async (id) => {
    return await api.delete(`/agenda/sessions/${id}/`);
};

// --- Bloques de Ponencias (Slots) ---
export const createAgendaSlot = async (data) => {
    return await api.post('/agenda/slots/', data);
};

export const updateAgendaSlot = async (id, data) => {
    return await api.patch(`/agenda/slots/${id}/`, data);
};

export const deleteAgendaSlot = async (id) => {
    return await api.delete(`/agenda/slots/${id}/`);
};

// --- Artículos elegibles pendientes de programar ---
export const getEligibleArticlesForAgenda = async () => {
    return await api.get('/agenda/eligible-articles/');
};

// --- Acciones globales: Sugerir Agenda Automática y Publicar Agenda ---
export const autoGenerateAgenda = async () => {
    const res = await api.post('/agenda/auto-generate/');
    window.dispatchEvent(new Event('agenda-config-updated'));
    return res;
};

export const publishAgenda = async () => {
    const res = await api.post('/agenda/publish/');
    window.dispatchEvent(new Event('agenda-config-updated'));
    return res;
};
