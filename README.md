# SciConf

Sistema web para la gestión integral de conferencias científicas (**SciConf**), que incluye autenticación multi-rol basada en permisos (RBAC), tokens JWT con renovación automática, verificación CAPTCHA, perfil de usuario con foto ajustada automáticamente, panel analítico por rol (Dashboard con ApexCharts), postulación de artículos con coautores y control de versiones en PDF, evaluación ciega por pares con rúbrica (3 jurados), emisión de avales con cesión de copyright y programación de la agenda oficial del evento.

---

## 📋 Requisitos previos

Asegúrate de contar con lo siguiente instalado en tu equipo:

- **Python 3.10 o superior** (se recomienda 3.12 o 3.13)
- **Node.js 18+ LTS y npm**
- **Git**
- Cuenta o base de datos en **PostgreSQL / Supabase**
- *(Opcional para correos reales)* Cuenta de correo electrónico con acceso SMTP (ej. Gmail con contraseña de aplicación)

---

## 📁 Estructura del proyecto

```text
SciConf/
├── crud/                                  # Configuración principal de Django (settings, urls, wsgi, asgi)
├── users/                                 # App Django: usuarios, multi-rol, JWT, CAPTCHA y recuperación con PIN
│   ├── migrations/                        # Historial de migraciones (hasta 0007_user_expertise_lines)
│   ├── authentication.py                  # Autenticación JWT personalizada (tolerancia ante usuarios/tokens)
│   ├── models.py                          # Modelos: User (con M2M roles, avatar y expertise_lines), Role, PasswordResetCode
│   ├── permissions.py                     # Clases de permisos DRF y jerarquía de roles
│   ├── serializers.py                     # Serializadores DRF, resolución de URL de avatar y blindaje de roles
│   ├── tests.py                           # Pruebas automatizadas de usuarios, perfiles, roles y JWT
│   ├── urls.py                            # Rutas de login, refresh token, captcha, reset, users y roles
│   └── views.py                           # Controladores de login, captcha, usuarios, roles y recuperación
├── articles/                              # App Django: conferencias, artículos, versiones PDF, revisiones, notificaciones, agenda y dashboard
│   ├── migrations/                        # Migraciones del módulo editorial, notificaciones, agenda y multi-conferencia (hasta 0009)
│   ├── models.py                          # Conference, Article, ArticleCoAuthor, ArticleVersion, ArticleReview, ConferenceDeadline, ConferenceScheduleConfig, Room, AgendaSession, AgendaSlot, Notification
│   ├── permissions.py                     # Permisos por rol para artículos, comité y administración
│   ├── serializers.py                     # Serializadores con control de evaluación ciega y avatares
│   ├── services.py                        # Lógica de negocio: asignación de jurados, avales, recordatorios, notificaciones, auto-agenda, correos y métricas del Dashboard
│   ├── tests.py                           # Pruebas automatizadas de artículos, revisión ciega, recordatorios, notificaciones, agenda y dashboard
│   ├── urls.py                            # Rutas de conferencias, artículos, revisiones, deadlines, notificaciones, agenda y dashboard/summary
│   └── views.py                           # ViewSets y vistas de negocio
├── media/                                 # Archivos PDF subidos (versiones, copyright y plantillas)
├── frontend/                              # Frontend en React 19 + Vite + TailwindCSS v4
│   ├── public/                            # Ícono público estático (SciConfLogo.png)
│   ├── src/
│   │   ├── api/                           # Cliente Axios centralizado con auto-refresh JWT
│   │   │   ├── agendaApi.js               # Endpoints de configuración, salas, sesiones, ponencias y publicación
│   │   │   ├── articleApi.js              # Endpoints de conferencias, artículos, versiones PDF, evaluadores, revisiones, recordatorios y plazos
│   │   │   ├── client.js                  # Instancia Axios e interceptores (JWT, X-Active-Role, X-Conference-Id y refresh 401)
│   │   │   ├── dashboardApi.js            # Endpoint de métricas filtradas por rol activo
│   │   │   ├── notificationApi.js         # Endpoints de notificaciones internas (In-App)
│   │   │   └── userApi.js                 # Endpoints de autenticación, usuarios, roles, CAPTCHA y recuperación
│   │   ├── assets/                        # Recursos gráficos, diagramas y plantilla oficial de copyright
│   │   ├── components/
│   │   │   ├── agenda/                    # ScheduleConfigModal, SessionModal, SlotModal
│   │   │   ├── articles/                  # ArticleModal, ArticleDetailModal, AssignEvaluatorsModal, DeadlinesConfigModal, DisableArticleModal, ReminderEvaluatorsModal, ReviewModal, UploadVersionModal
│   │   │   ├── common/                    # ConfirmActionModal, PasswordInput
│   │   │   ├── layout/                    # AppLayout, AuthLayout, ConferenceModal, Header, NotificationBell, SciConfBrand, Sidebar, icons
│   │   │   ├── ui/                        # LoadingButton, Pagination, PickerInput, Skeletons, Tooltip, UserAvatar
│   │   │   └── users/                     # CreateUserModal, UsersList
│   │   ├── constants/                     # Constantes compartidas (roles.js)
│   │   ├── hooks/                         # Hook reactivo de autenticación, multi-rol y permisos (useAuth.js)
│   │   ├── pages/
│   │   │   ├── agenda/                    # Agenda.jsx (programación por salas y franjas horarias)
│   │   │   ├── articles/                  # Articles.jsx (gestión y filtros) y Versions.jsx (versiones, revisiones y recordatorios)
│   │   │   ├── auth/                      # LoginForm.jsx, RegisterForm.jsx, ForgotPassword.jsx
│   │   │   ├── users/                     # Users.jsx, Profile.jsx (datos y foto de perfil)
│   │   │   └── Home.jsx                   # Dashboard analítico diferenciado por rol (ApexCharts)
│   │   ├── routes/                        # Rutas públicas y protegidas (RoutesProjects.jsx)
│   │   └── schemas/                       # Esquemas de validación con Zod (userSchema.js)
│   ├── .env.example                       # Plantilla de variables de entorno del frontend
│   └── vercel.json                        # Rewrites SPA para despliegue en Vercel
├── tests_selenium/                        # Pruebas E2E automatizadas con Selenium 4
│   └── test_e2e_sciconf.py                # Suite de pruebas E2E
├── arquitectura-capas-actualizada.drawio  # Diagrama de arquitectura en capas
├── modelo-despliegue-actualizado.drawio   # Diagrama de modelo de despliegue
├── evidencia_pruebas_e2e.txt              # Registro de evidencia de ejecución E2E
├── evidencia_pruebas_unitarias_hu31.txt   # Registro de evidencia de pruebas unitarias HU-31
├── build.sh                               # Script de build para despliegue en Render
├── render.yaml                            # Configuración de servicio web en Render
├── manage.py                              # CLI de gestión de Django
├── requirements.txt                       # Dependencias de Python (ejecución y despliegue)
├── .env.example                           # Plantilla de variables de entorno del backend
└── .env                                   # Variables de entorno locales (NO subir a Git)
```

---

## 🚀 Instalación y puesta en marcha

### 1. Clonar el repositorio y ubicarse en el proyecto

```bash
git clone https://github.com/reidermunoz/SciConf.git
cd SciConf
```

---

### 2. Configurar el Backend (Django)

#### A. Crear y activar el entorno virtual

- **Windows (PowerShell):**
  ```powershell
  python -m venv venv
  .\venv\Scripts\Activate.ps1
  ```
  *(Si PowerShell restringe scripts, ejecuta primero: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`)*

- **Windows (CMD):**
  ```cmd
  python -m venv venv
  venv\Scripts\activate.bat
  ```

- **Linux / macOS:**
  ```bash
  python3 -m venv venv
  source venv/bin/activate
  ```

#### B. Instalar dependencias del backend

Con el entorno virtual activado y desde la carpeta raíz:
```bash
pip install -r requirements.txt
```

#### C. Configurar las variables de entorno (`.env`)

Crea un archivo `.env` en la raíz del proyecto tomando como base `.env.example`:

- **Windows (PowerShell):**
  ```powershell
  Copy-Item .env.example .env
  ```
- **Linux / macOS / CMD:**
  ```bash
  cp .env.example .env
  ```

Edita el archivo `.env` con las credenciales de tu base de datos y la configuración de correo:

```ini
# Configuración de Django
SECRET_KEY=clave-secreta-de-django
DEBUG=True
ALLOWED_HOSTS=127.0.0.1,localhost

# Orígenes permitidos (frontend local o URL de Vercel en producción)
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174
CSRF_TRUSTED_ORIGINS=http://localhost:5173,http://localhost:5174

# Base de datos (PostgreSQL / Supabase)
# Puedes usar variables DB_* o descomentar DATABASE_URL
# DATABASE_URL=postgresql://postgres.tu_identificador:tu_password@aws-0-us-east-1.pooler.supabase.com:6543/postgres
DB_NAME=postgres
DB_USER=postgres.xxxxxxxxxxxxxxxxxxxx
DB_PASSWORD=tu_password_de_base_de_datos
DB_HOST=aws-0-us-east-1.pooler.supabase.com
DB_PORT=6543
DB_SSLMODE=require
# DB_CONN_MAX_AGE=0

# Configuración de Correo Electrónico (SMTP - Remitente del Sistema)
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_HOST_USER=correo_general_del_proyecto@gmail.com
EMAIL_HOST_PASSWORD=contraseña_de_aplicacion_del_proyecto
DEFAULT_FROM_EMAIL=SciConf <correo_general_del_proyecto@gmail.com>

# (Opcional) Imprimir correos en terminal en desarrollo en vez de enviarlos por SMTP:
# EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend

# Servir archivos MEDIA en despliegues simples (ej. Render sin S3/Supabase Storage)
SERVE_MEDIA=True

# Modo pruebas: omitir validación de CAPTCHA en login (solo funciona si DEBUG=True)
BYPASS_CAPTCHA=False
```

> 🔑 **Notas de configuración del `.env`:**
> 1. **`SECRET_KEY`:** Puedes generar una clave aleatoria ejecutando:
>    ```powershell
>    python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
>    ```
> 2. **Correo centralizado del proyecto (`EMAIL_HOST_*`):**
>    - Si no necesitas enviar correos reales en local, activa `EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend` para ver los códigos PIN y notificaciones en la terminal.

#### D. Ejecutar migraciones en la base de datos

Aplica los modelos de usuarios, roles, avatares, artículos, versiones, revisiones y agenda:
```bash
python manage.py migrate
```

#### E. Crear usuario y asignarse rol de Administrador

1. Crea un usuario desde el registro web (`/register`) o un superusuario en terminal:
   ```bash
   python manage.py createsuperuser
   ```
2. Para asignarle el rol de **Administrador del Sistema** en la base de datos (modelo multi-rol `roles` Many-to-Many):
   ```powershell
   python manage.py shell -c "from users.models import User, Role; u = User.objects.get(email='TU_CORREO'); u.roles.add(Role.objects.get(name='Administrador del Sistema')); u.is_staff = True; u.is_superuser = True; u.save(); print(f'Listo: {u.email} ahora tiene rol Administrador')"
   ```

#### F. Iniciar el servidor backend

```bash
python manage.py runserver
```
El servidor backend quedará disponible en: **`http://127.0.0.1:8000/`**

---

### 3. Configurar el Frontend (React + Vite)

Abre **otra terminal** independiente para el frontend:

#### A. Ingresar a la carpeta del frontend
```bash
cd frontend
```

#### B. Instalar dependencias de Node.js y variables de entorno
```bash
npm install
```
*(Opcional)* Copia `frontend/.env.example` a `frontend/.env` si deseas configurar `VITE_API_URL` (por defecto apunta a `http://<hostname>:8000/api/v1/`) o `VITE_BYPASS_CAPTCHA`.

#### C. Iniciar el servidor de desarrollo
```bash
npm run dev
```
La interfaz web estará disponible en: **`http://localhost:5173/`**

---

## 👥 Sistema Multi-Rol y Permisos (RBAC)

Un usuario puede tener **uno o varios roles asignados** simultáneamente (`User.roles`). Al iniciar sesión con múltiples roles, elige el rol con el que operará en un modal dedicado y puede cambiar su **rol activo** en tiempo real desde el menú en la barra superior (`Header.jsx`).

| Rol | Alcance y Permisos |
|---|---|
| **Administrador del Sistema** | Acceso de supervisión global. Gestiona usuarios y puede asignar cualquier rol (único rol que puede asignar o modificar a otro Administrador). Supervisa artículos, asigna jurados (individual, asistida o masiva), consulta revisiones, configura plazos, agenda y métricas globales. |
| **Miembro Comité Científico** | Puede gestionar usuarios con rol Autor o Comité (sin modificar Administradores), **deshabilitar artículos** registrando el motivo, autoasignarse o asignar jurados, **evaluar artículos asignados con rúbrica (1–5)**, emitir **avales de presentación y publicación**, y gestionar/publicar la **agenda oficial**. |
| **Autor** | Rol por defecto en registro público. Puede editar todos sus datos personales y foto de perfil, **proponer y editar sus propios artículos** con coautores, subir **versiones en PDF** (inicial, corregida y final con copyright) y consultar la agenda publicada destacando sus propias ponencias. |

---

## ✨ Avances y Módulos Implementados

### 1. 🔐 Autenticación, Seguridad y Diseño Split-Screen (`AuthLayout.jsx`)
- **Layout dividido (`AuthLayout.jsx`):** Diseño moderno de 2 columnas en escritorio para **Iniciar Sesión** (`/login`), **Registro** (`/register`) y **Recuperar Contraseña** (`/forgot-password`), con identidad visual de **SciConf** (`SciConfBrand.jsx` con `SciConfLogo.png`) y resumen de capacidades del sistema en el panel izquierdo.
- **JWT con Auto-Refresh transparente (`client.js`):**
  - El inicio de sesión emite un `access_token` (8 horas) y un `refresh_token` rotativo (7 días).
  - Ante respuestas `401`, el interceptor de Axios encola peticiones concurrentes (`failedQueue`), renueva el token en `/api/v1/token/refresh/` y reintenta automáticamente sin perder sesión.
- **CAPTCHA visual SVG (`/api/v1/captcha/`):**
  - Reto firmado con `TimestampSigner` (5 minutos de vigencia) y botón de recarga; soporta bypass controlado en entorno de pruebas (`BYPASS_CAPTCHA=True` con `DEBUG=True`).
- **Multi-rol y Recuperación de contraseña:** Modal de selección de rol tras login para cuentas multi-rol, componente `PasswordInput` para mostrar/ocultar clave y recuperación en 2 pasos con PIN de 6 dígitos por correo (15 min de validez).

### 2. 👤 Gestión de Usuarios, Foto de Perfil y `UserAvatar`
- **Foto de perfil con ajuste automático (`/profile`):**
  - Al seleccionar una imagen desde **Mi Perfil**, se recorta automáticamente al centro en formato cuadrado (`1:1`, `256x256 px` mediante `<canvas>`), se ajusta al contenedor y se guarda inmediatamente en el campo `User.avatar` del backend (con soporte también para eliminarla).
- **Componente reutilizable `UserAvatar.jsx`:**
  - Unifica la renderización de avatares circulares (`object-cover`, `onError` con fallback automático a la inicial del usuario) en `Header`, `Mi Perfil`, `Home`, `LoginForm`, la tabla y modal de `Usuarios`, `Artículos`, `Versiones y revisiones` y `Agenda`.
  - Respeta estrictamente las reglas de anonimato: un **Autor** nunca ve nombres ni fotos de los jurados evaluadores.
- **Directorio de Usuarios (`/users`):**
  - Búsqueda por nombre, usuario o correo, filtros por rol y estado, edición modal, activación/desactivación con historial protegido, eliminación con confirmación (`ConfirmActionModal.jsx`) y esqueletos de carga (`Skeletons.jsx`).

### 3. 📊 Dashboard Analítico por Rol (`/` — `Home.jsx` + ApexCharts)
- **Vista filtrada en servidor (`/api/v1/dashboard/summary/`):**
  - **Administrador / Comité:** Tira compacta de fechas límite vigentes, 5 KPIs clicables (*Artículos Postulados*, *Tasa de Aceptación*, *Avance de Revisiones*, *Artículos con Aval* y *Jurados Activos*) y 4 gráficos interactivos con **ApexCharts**:
    1. *Artículos por Estado* (barras con etiquetas multilínea horizontales y tooltip detallado).
    2. *Artículos por Línea Temática* (donut con centro fijo mostrando el total general).
    3. *Carga de Evaluaciones por Jurado* (asignados sobre cupo máximo de 3 vs evaluados).
    4. *Ponencias Programadas en Agenda* (agrupación intercambiable por Sala y Día, Por Sala o Por Día).
  - **Autor:** Tira de fechas límite, 4 KPIs personales clicables, gráfico de estado de sus propios artículos (como autor o coautor) y tarjeta detallada de cronograma oficial.

### 4. 📄 Módulo de Artículos (`/articles`)
- **Postulación y Edición (`ArticleModal.jsx`):** Registro de título, resumen, palabras clave, una de las **5 líneas temáticas oficiales**, PDF inicial obligatorio y lista dinámica de **coautores** (`ArticleCoAuthor`).
- **Filtros combinados:** Búsqueda por título, filtro por línea temática y estado real en el flujo editorial.
- **Deshabilitación para la Conferencia (`DisableArticleModal.jsx`):** Exclusivo de **Comité Científico** (y Admin en API), con motivo obligatorio, confirmación irreversible y retiro automático de la agenda si ya estaba programado.
- **Detalle completo (`ArticleDetailModal.jsx`):** Ficha integral con datos del autor (y su avatar), resumen, palabras clave en chips, coautores, historial cronológico de versiones PDF y evaluaciones recibidas.

### 5. 📑 Módulo de Versiones, Revisiones y Avales (`/versions`)
- **Plazos Globales y Plantilla de Copyright (`DeadlinesConfigModal.jsx`):** Configuración de fechas límite para postulación, evaluaciones, correcciones y entrega final, junto con carga y descarga pública de la plantilla PDF oficial de copyright.
- **Asignación de Evaluadores (`AssignEvaluatorsModal.jsx`):** Asignación manual, sugerida por afinidad temática o aleatoria de **3 jurados del comité** por artículo (respetando tope máximo de 3 artículos por jurado, sin conflicto de interés como autor/coautor y preservando evaluaciones ya emitidas).
- **Evaluación Ciega y Rúbrica 1–5 (`ReviewModal.jsx`):**
  - Calificación por criterios (*Originalidad*, *Pertinencia*, *Calidad Técnica* de 1 a 5), observaciones y veredicto definitivo (*Aprobado* / *Rechazado*).
  - **Revisión ciega:** Los autores nunca ven identidades de jurados; los miembros del comité solo ven las calificaciones de sus pares tras enviar su propio voto (`is_hidden_until_own_vote`).
  - Decisión automática por mayoría (2+ votos).
- **Ciclo de Versiones y Avales (`UploadVersionModal.jsx`):**
  - Entrega de **Versión Corregida** (`CORREGIDA`) → votación de **Aval para Presentación** (requiere 2 de 3 avales → `CON_AVAL_PRESENTACION`).
  - Entrega de **Versión Final + Cesión de Copyright PDF** (`FINAL`) → emisión de **Aval para Publicación** (1 miembro del comité → `CON_AVAL_PUBLICACION`).

### 6. 🗓️ Módulo de Agenda Oficial (`/agenda`)
- **Configuración del Evento (`ScheduleConfigModal.jsx`):** Rango de fechas de la conferencia, jornada diaria, bloque de almuerzo, duración estándar de ponencias y CRUD de **salas activas** (`Room`).
- **Sesiones y Ponencias (`SessionModal.jsx`, `SlotModal.jsx`):**
  - Sesiones temáticas por sala, fecha y franja horaria (Mañana / Almuerzo / Tarde).
  - Validación estricta en servidor contra traslapes en la misma sala, horario de almuerzo, coherencia temática y **cruces de autores/coautores/ponentes en salas paralelas**.
- **Generación Automática y Publicación:**
  - Generación automática de propuesta en estado `BORRADOR` agrupando artículos con aval por línea temática.
  - Publicación oficial (`PUBLICADA`) con envío automático de correos de notificación a autores y coautores (y alertas si se modifica un bloque ya publicado).
  - Los autores visualizan la agenda publicada con insignia destacada `⭐ Mi Ponencia` en sus participaciones.

### 7. 🌐 Multi-Edición de Conferencias, Notificaciones In-App y Recordatorios (HU-31)
- **Soporte multi-conferencia (`Conference`, `ConferenceModal.jsx`):** Creación, edición, activación y selección de ediciones desde la barra superior (enviando la cabecera `X-Conference-Id` desde `client.js`).
- **Notificaciones internas (`NotificationBell.jsx`, `NotificationViewSet`):** Panel en tiempo real por usuario y rol activo con conteo de no leídas, marcado individual o masivo y eliminación/limpieza.
- **Recordatorios a evaluadores (`ReminderEvaluatorsModal.jsx` — HU-31):** Vista previa de jurados con evaluaciones pendientes y envío selectivo de recordatorios por correo y notificación interna (exclusivo de **Administrador**, antes de la fecha límite de revisión).
- **Líneas de experiencia y componentes UI estandarizados:** Registro de líneas de experiencia de jurados (`User.expertise_lines`), modal de creación de usuarios (`CreateUserModal.jsx`) y componentes reutilizables (`LoadingButton.jsx`, `PickerInput.jsx`, `Pagination.jsx`, `Tooltip.jsx`).

---

## ☁️ Despliegue (Render + Vercel)

- **Backend (Render):** Incluye `render.yaml` y `build.sh` (`pip install -r requirements.txt`, `collectstatic --no-input` y `migrate`), ejecutando `gunicorn crud.wsgi:application --bind 0.0.0.0:$PORT` con `whitenoise` para archivos estáticos. Configura en Render `SECRET_KEY`, `DEBUG=False`, `DB_SSLMODE=require`, credenciales `DB_*` o `DATABASE_URL`, `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, variables SMTP y `SERVE_MEDIA=True`.
- **Frontend (Vercel):** Incluye `frontend/vercel.json` con rewrite SPA hacia `/index.html`. Configura en Vercel `VITE_API_URL` apuntando a `https://<tu-servicio>.onrender.com/api/v1/` y `VITE_BYPASS_CAPTCHA=false`.

---

## 🧪 Ejecución de pruebas automatizadas

El proyecto está configurado para ejecutar pruebas unitarias en una base de datos SQLite en memoria (sin afectar ni requerir conexión a Supabase):

```powershell
.\venv\Scripts\python.exe manage.py test
```
*(Para correr solo un módulo: `.\venv\Scripts\python.exe manage.py test users` o `articles`)*

---

## 🧪 Pruebas E2E con Selenium (Guía paso a paso)

El proyecto cuenta con pruebas automatizadas de navegador en `tests_selenium/test_e2e_sciconf.py` usando **Selenium 4** (Selenium Manager gestiona el driver automáticamente si tienes **Google Chrome** instalado).

### Paso 1: Instalar dependencias y aplicar migraciones
```powershell
pip install -r requirements.txt
pip install selenium
.\venv\Scripts\python.exe manage.py migrate
```
*(Se mantiene `selenium` fuera de `requirements.txt` para no sobrecargar el despliegue en producción.)*

### Paso 2: Habilitar el bypass de CAPTCHA en pruebas locales
1. En `.env` (raíz):
   ```env
   DEBUG=True
   BYPASS_CAPTCHA=True
   ```
2. En `frontend/.env`:
   ```env
   VITE_BYPASS_CAPTCHA=true
   ```
*(En producción ambos deben quedar en `False` / `false`).*

### Paso 3: Levantar Backend y Frontend
- **Terminal 1 (Django API):** `.\venv\Scripts\python.exe manage.py runserver`
- **Terminal 2 (React / Vite):** `npm --prefix frontend run dev`

### Paso 4: Configurar credenciales y ejecutar Selenium
En una **tercera terminal** (PowerShell):
```powershell
$env:SELENIUM_ADMIN_USER="correo_admin@sciconf.com"
$env:SELENIUM_ADMIN_PASSWORD="tu_password_admin"
$env:SELENIUM_COMMITTEE_USER="correo_comite@sciconf.com"
$env:SELENIUM_COMMITTEE_PASSWORD="tu_password_comite"
# Opcional: título exacto o parcial del artículo de prueba
$env:SELENIUM_ARTICLE_TITLE="Mi articulo de prueba"
# Opcional: ejecutar en modo headless
# $env:SELENIUM_HEADLESS="true"

.\venv\Scripts\python.exe -m unittest tests_selenium/test_e2e_sciconf.py -v
```

### Casos validados
- `test_01_solo_comite_puede_deshabilitar_admin_no_ve_boton`: Verifica que el Administrador no visualiza el botón `Deshabilitar` en `/articles`.
- `test_02_comite_deshabilita_articulo_con_confirmacion_y_desaparece`: Valida motivo obligatorio, confirmación irreversible en `ConfirmActionModal` y desaparición del artículo de los listados.
- `test_03_comite_registra_evaluacion_y_queda_bloqueada`: Valida rúbrica (1–5), comentarios y envío definitivo con bloqueo en solo lectura tras evaluar.

---

## 📱 Acceso desde celular en la misma red Wi-Fi

1. **Conocer tu IP local (IPv4):** Ejecuta `ipconfig` en PowerShell.
2. **Backend (Terminal 1):** `.\venv\Scripts\python manage.py runserver 0.0.0.0:8000`
3. **Frontend (Terminal 2):** `npm --prefix frontend run dev -- --host`
4. **En el celular:** Abre `http://TU_IP_LOCAL:5173` (Axios redirige automáticamente las peticiones al puerto `8000`).

---

## 🔌 API Endpoints principales

La API REST del backend responde bajo el prefijo `/api/v1/`:

| Módulo | Endpoint | Método | Descripción | Permisos |
|---|---|---|---|---|
| **Auth** | `/api/v1/login/` | `POST` | Inicia sesión con usuario/correo, contraseña y CAPTCHA | Público |
| **Auth** | `/api/v1/token/refresh/` | `POST` | Renueva el `access_token` usando el `refresh_token` | Público |
| **Seguridad** | `/api/v1/captcha/` | `GET` | Genera un reto visual CAPTCHA en SVG firmado | Público |
| **Recuperación** | `/api/v1/password-reset/request/` | `POST` | Solicita envío de PIN de 6 dígitos al correo | Público |
| **Confirmación** | `/api/v1/password-reset/confirm/` | `POST` | Valida PIN y actualiza la contraseña | Público |
| **Usuarios** | `/api/v1/users/` | `GET`, `POST` | Listado con filtros (`?role=`, `?search=`) y registro | Autenticado / Abierto |
| **Usuario** | `/api/v1/users/{id}/` | `GET`, `PATCH`, `DELETE` | Detalle, edición de datos personales, avatar, rol y estado | Autenticado / Propio / Admin-Comité |
| **Roles** | `/api/v1/roles/` | `GET` | Listado de roles del sistema | Autenticado |
| **Dashboard** | `/api/v1/dashboard/summary/` | `GET` | KPIs, gráficos y fechas límite filtrados por rol activo | Autenticado |
| **Artículos** | `/api/v1/articles/` | `GET`, `POST` | Listado con filtros (`?thematic_line=`, `?status=`, `?search=`) y creación | Autenticado / Autor |
| **Artículo** | `/api/v1/articles/{id}/` | `GET`, `PATCH` | Detalle y modificación de artículo | Autor dueño / Admin |
| **Habilitación** | `/api/v1/articles/{id}/disable/` | `PATCH`, `POST` | Deshabilitar artículo y retirarlo de la agenda | Comité / Admin |
| **Versiones PDF** | `/api/v1/articles/{id}/upload-version/` | `POST` | Subida de PDF (`INICIAL`, `CORREGIDA`, `FINAL` + copyright) | Autor dueño |
| **Evaluadores** | `/api/v1/articles/{id}/suggest-evaluators/` | `GET` | Lista candidatos del comité con carga (`X/3`), afinidad y conflictos | Comité / Admin |
| **Evaluadores** | `/api/v1/articles/{id}/assign-evaluators/` | `POST` | Asigna 3 evaluadores (manual o aleatoria) | Comité / Admin |
| **Evaluadores** | `/api/v1/articles/assign-all-evaluators/` | `POST` | Asignación masiva de 3 jurados a artículos postulados | Comité / Admin |
| **Conferencias** | `/api/v1/conferences/` | `GET`, `POST`, `PATCH`, `DELETE` | Lista y gestiona ediciones de conferencia (`/{id}/activate/` para activar) | Autenticado / Comité-Admin (`DELETE` solo Admin) |
| **Notificaciones** | `/api/v1/notifications/` | `GET`, `DELETE` | Notificaciones In-App por rol activo (`/{id}/read/`, `/mark-all-read/`, `/clear/`) | Autenticado |
| **Recordatorios** | `/api/v1/reviews/pending-reminders/` | `GET` | Vista previa de jurados con evaluaciones pendientes (HU-31) | Admin |
| **Recordatorios** | `/api/v1/reviews/send-reminders/` | `POST` | Envía recordatorios por correo y notificación In-App (HU-31) | Admin |
| **Revisiones** | `/api/v1/reviews/` | `GET` | Consulta revisiones asignadas (o todas con `?all=true` para Admin) | Comité / Admin |
| **Evaluar** | `/api/v1/reviews/{id}/submit-evaluation/` | `POST`, `PATCH` | Registra rúbrica (1–5), comentarios y veredicto definitivo | Jurado asignado / Admin |
| **Avales** | `/api/v1/reviews/{id}/endorse-presentation/` | `POST` | Emite decisión sobre aval de presentación | Jurado asignado / Admin |
| **Avales** | `/api/v1/reviews/{id}/endorse-publication/` | `POST` | Emite aval final de publicación | Jurado asignado / Admin |
| **Plazos** | `/api/v1/deadlines/` | `GET`, `POST` | Consulta y configuración de fechas límite y plantilla | Autenticado / Comité-Admin |
| **Copyright** | `/api/v1/deadlines/copyright-template/` | `GET` | Descarga la plantilla oficial de cesión de copyright en PDF | Autenticado |
| **Agenda** | `/api/v1/agenda/overview/` | `GET` | Estado consolidado (configuración, salas, sesiones y elegibles) | Autenticado |
| **Agenda** | `/api/v1/agenda/eligible-articles/` | `GET` | Artículos con aval pendientes por programar | Comité / Admin |
| **Agenda** | `/api/v1/agenda/auto-generate/` | `POST` | Genera propuesta automática en estado `BORRADOR` | Comité / Admin |
| **Agenda** | `/api/v1/agenda/publish/` | `POST` | Publica la agenda oficial y notifica por correo a autores | Comité / Admin |
| **Agenda CRUD** | `/api/v1/agenda/{config,rooms,sessions,slots}/` | `GET`, `POST`, `PATCH`, `DELETE` | Gestión de horarios, salas, sesiones temáticas y ponencias | Autenticado / Comité-Admin |

---

## 🛠️ Solución de problemas comunes

| Error | Causa | Solución |
|---|---|---|
| Redirección a `/login` | Sesión expirada o `refresh_token` vencido tras 7 días | Inicia sesión nuevamente con tus credenciales. |
| `El código CAPTCHA es incorrecto o ha expirado` | El CAPTCHA superó los 5 minutos o se escribió mal | Haz clic en el botón circular de recarga junto al CAPTCHA para generar uno nuevo. |
| `OperationalError: could not translate host name...` | Sin conexión a internet o `DB_HOST` incorrecto | Verifica que `DB_HOST` en `.env` sea el de Supabase y tengas acceso a internet. |
| `SMTPAuthenticationError` al recuperar clave | Credenciales de correo inválidas en `.env` | En Gmail debes usar una Contraseña de Aplicación de 16 caracteres, o usar el backend de consola en desarrollo. |
| No carga en el celular con la IP de red | El Firewall de Windows bloquea el puerto `8000` o `5173` | Asegúrate de correr Django con `0.0.0.0:8000`, Vite con `--host` y permitir Python/Node en redes privadas del Firewall. |
| `Scripts deshabilitados` en PowerShell | Política de ejecución de Windows | Ejecuta `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` en PowerShell. |
