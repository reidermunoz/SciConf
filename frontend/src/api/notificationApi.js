import api from './client';

export const getNotifications = async (activeRole) => {
    const params = activeRole ? { active_role: activeRole } : {};
    return await api.get('/notifications/', { params });
};

export const markNotificationAsRead = async (id, activeRole) => {
    const params = activeRole ? { active_role: activeRole } : {};
    return await api.patch(`/notifications/${id}/read/`, null, { params });
};

export const markAllNotificationsAsRead = async (activeRole) => {
    const params = activeRole ? { active_role: activeRole } : {};
    return await api.post('/notifications/mark-all-read/', null, { params });
};

export const deleteNotification = async (id, activeRole) => {
    const params = activeRole ? { active_role: activeRole } : {};
    return await api.delete(`/notifications/${id}/`, { params });
};

export const clearAllNotifications = async (activeRole) => {
    const params = activeRole ? { active_role: activeRole } : {};
    return await api.delete('/notifications/clear/', { params });
};
