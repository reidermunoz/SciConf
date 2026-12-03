import api from './client';

/**
 * Obtiene las métricas, datos para gráficos y fechas límite vigentes
 * filtradas en el servidor según el rol activo del usuario autenticado.
 */
export const getDashboardSummary = async (activeRole = '') => {
    const params = activeRole ? { role: activeRole } : {};
    return await api.get('/dashboard/summary/', { params });
};
