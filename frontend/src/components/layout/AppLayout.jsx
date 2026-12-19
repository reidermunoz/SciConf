import { useState, useEffect } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import Header from "./Header";

// Estructura común de las páginas internas: menú lateral + encabezado + contenido
export default function AppLayout() {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [conferenceKey, setConferenceKey] = useState(
        () => localStorage.getItem("active_conference_id") || "default"
    );

    useEffect(() => {
        const handleConferenceChanged = () => {
            setConferenceKey(localStorage.getItem("active_conference_id") || String(Date.now()));
        };
        window.addEventListener("conference-changed", handleConferenceChanged);
        return () => window.removeEventListener("conference-changed", handleConferenceChanged);
    }, []);

    return (
        <div className="min-h-screen bg-slate-100 text-slate-800">
            <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
            <div className="lg:pl-64">
                <Header onMenuClick={() => setSidebarOpen(true)} />
                <main className="p-4 md:p-6">
                    <Outlet key={conferenceKey} />
                </main>
            </div>
        </div>
    );
}
